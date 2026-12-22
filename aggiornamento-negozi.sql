-- Più articoli e più pezzi per consegna; i negozi modificano le proprie prenotazioni e prenotano anche in giornata.
-- Contiene anche aggiornamento-articolo.sql: basta lanciare questo. Si può lanciare più volte senza problemi.
-- Le consegne già inserite restano come sono. Eseguire dopo aggiornamento-posti.sql, PRIMA di caricare la nuova versione.
begin;

-- Nuovi dati della consegna richiesti dai negozi: doppia (2 pezzi), montaggio a incasso, pollici della TV.
-- Si può lanciare più volte senza problemi. Le consegne già inserite restano come sono.
alter table public.prenotazioni add column if not exists doppia boolean not null default false;
alter table public.prenotazioni add column if not exists montaggio boolean not null default false;
alter table public.prenotazioni add column if not exists pollici smallint;
alter table public.prenotazioni drop constraint if exists pollici_validi;
alter table public.prenotazioni add constraint pollici_validi check (pollici is null or pollici between 10 and 120);
-- secondo articolo, quando la consegna è "doppia"
alter table public.prenotazioni add column if not exists articolo2 text not null default '';
alter table public.prenotazioni drop constraint if exists articolo2_lungo;
alter table public.prenotazioni add constraint articolo2_lungo check (length(articolo2) <= 200);
alter table public.prenotazioni add column if not exists pollici2 smallint;
alter table public.prenotazioni drop constraint if exists pollici2_validi;
alter table public.prenotazioni add constraint pollici2_validi check (pollici2 is null or pollici2 between 10 and 120);
-- elenco dei pezzi (articolo, quantità, pollici): una consegna può avere più articoli e più pezzi
alter table public.prenotazioni add column if not exists articoli jsonb;
alter table public.prenotazioni drop constraint if exists articoli_elenco;
alter table public.prenotazioni add constraint articoli_elenco
  check (articoli is null or (jsonb_typeof(articoli) = 'array' and jsonb_array_length(articoli) <= 30 and length(articoli::text) <= 4000));

-- quando il negozio ha cambiato la prenotazione l'ultima volta: il titolare la rivede tra le "Nuove"
alter table public.prenotazioni add column if not exists modificata_il timestamptz;

-- ora corrente in Italia: per i negozi un'ora di oggi vale finché non è iniziata
create or replace function public.ora_adesso() returns int
language sql stable set search_path = '' as
$$ select extract(hour from now() at time zone 'Europe/Rome')::int $$;
revoke execute on function public.ora_adesso() from public, anon;
grant execute on function public.ora_adesso() to authenticated;

-- i negozi prenotano anche per oggi (che l'ora non sia già iniziata lo controlla modifica_negozio)
drop policy if exists pren_inserimento on public.prenotazioni;
create policy pren_inserimento on public.prenotazioni for insert to authenticated
  with check (
    public.mio_ruolo() = 'admin'
    or (public.mio_ruolo() = 'cliente' and cliente_id = auth.uid()
        and not blocco and not fatto and not confermata and durata <= 2 and giorno >= public.oggi())
  );

drop policy if exists pren_cancella on public.prenotazioni;
create policy pren_cancella on public.prenotazioni for delete to authenticated
  using (
    public.mio_ruolo() = 'admin'
    or (public.mio_ruolo() = 'cliente' and cliente_id = auth.uid() and not fatto
        and (giorno > public.oggi() or (giorno = public.oggi() and ora > public.ora_adesso())))
  );

-- il titolare modifica tutto; il negozio solo le proprie, non ancora iniziate e non ancora consegnate
drop policy if exists pren_modifica on public.prenotazioni;
create policy pren_modifica on public.prenotazioni for update to authenticated
  using (
    public.mio_ruolo() = 'admin'
    or (public.mio_ruolo() = 'cliente' and cliente_id = auth.uid()
        and not blocco and not fatto
        and (giorno > public.oggi() or (giorno = public.oggi() and ora > public.ora_adesso())))
  )
  with check (
    public.mio_ruolo() = 'admin'
    or (public.mio_ruolo() = 'cliente' and cliente_id = auth.uid()
        and not blocco and not fatto and giorno >= public.oggi())
  );

-- quello che un negozio non può cambiare resta com'era.
-- Il nome la fa partire prima di "prima_blocca", che poi sceglie il posto se l'orario cambia.
create or replace function public.modifica_negozio() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- profondità > 1: è il riordino automatico delle consegne a fascia, non una modifica del negozio
  if pg_trigger_depth() > 1 or public.mio_ruolo() is distinct from 'cliente' then return new; end if;
  -- orario preciso di oggi: solo se non è già iniziato (alle fasce l'ora la dà riordina)
  if new.fascia = '' and new.giorno = public.oggi() and new.ora <= public.ora_adesso() then
    raise exception 'Questo orario è già passato: scegline un altro.';
  end if;
  if tg_op = 'INSERT' then return new; end if;
  new.id := old.id;
  new.cliente_id := old.cliente_id;
  new.creata_il := old.creata_il;
  new.blocco := old.blocco;
  new.fatto := old.fatto;
  new.posto := old.posto;
  new.modificata_il := old.modificata_il;
  -- un orario confermato resta tale solo se il negozio non lo tocca
  new.confermata := old.confermata and new.confermata
    and (new.giorno, new.ora, new.durata, new.fascia) = (old.giorno, old.ora, old.durata, old.fascia);
  if new.durata > 2 and new.durata <> old.durata then
    raise exception 'Puoi prenotare al massimo 2 ore.';
  end if;
  if new is distinct from old then new.modificata_il := now(); end if;
  return new;
end $$;
drop trigger if exists negozio_modifica on public.prenotazioni;
create trigger negozio_modifica before insert or update on public.prenotazioni
  for each row execute function public.modifica_negozio();
revoke execute on function public.modifica_negozio() from public, anon;

-- come prima, ma quando un negozio prenota per oggi si usano solo le ore non ancora iniziate
-- e le consegne di oggi già passate restano dove sono
create or replace function public.riordina() returns trigger
language plpgsql security definer set search_path = '' as $$
declare r record; h int; prese int[]; lim int4range; adesso int := -1;
begin
  if pg_trigger_depth() > 1 or coalesce(current_setting('consegne.conferma', true), '') = '1' then
    return null;
  end if;
  if public.mio_ruolo() = 'cliente' and new.giorno = public.oggi() then adesso := public.ora_adesso(); end if;
  select coalesce(array_agg(x), '{}') into prese
    from public.prenotazioni p, generate_series(p.ora::int, p.ora + p.durata - 1) x
   where p.giorno = new.giorno
     and (p.fascia = '' or p.confermata or p.fatto or (p.ora <= adesso and p.id <> new.id));
  for r in select id, fascia from public.prenotazioni
            where giorno = new.giorno and fascia <> '' and not confermata and not fatto
              and (ora > adesso or id = new.id)
            order by (fascia = 'giornata'), creata_il, id
  loop
    lim := public.ore_fascia(new.giorno, r.fascia);
    select max(x) into h from generate_series(lower(lim), upper(lim) - 1) x where x > adesso and not (x = any(prese));
    if h is null then
      raise exception 'Non c''è più posto in questa fascia' using errcode = '23P01';
    end if;
    prese := prese || h;
    update public.prenotazioni set ora = h where id = r.id and ora <> h;
  end loop;
  return null;
end $$;

commit;
