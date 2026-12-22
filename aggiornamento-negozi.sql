-- Più articoli e più pezzi per consegna, e modifica delle prenotazioni da parte dei negozi.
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

-- il titolare modifica tutto; il negozio solo le proprie, da domani in poi e non ancora consegnate
drop policy if exists pren_modifica on public.prenotazioni;
create policy pren_modifica on public.prenotazioni for update to authenticated
  using (
    public.mio_ruolo() = 'admin'
    or (public.mio_ruolo() = 'cliente' and cliente_id = auth.uid()
        and not blocco and not fatto and giorno > public.oggi())
  )
  with check (
    public.mio_ruolo() = 'admin'
    or (public.mio_ruolo() = 'cliente' and cliente_id = auth.uid()
        and not blocco and not fatto and giorno > public.oggi())
  );

-- quello che un negozio non può cambiare resta com'era.
-- Il nome la fa partire prima di "prima_blocca", che poi sceglie il posto se l'orario cambia.
create or replace function public.modifica_negozio() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- profondità > 1: è il riordino automatico delle consegne a fascia, non una modifica del negozio
  if pg_trigger_depth() > 1 or public.mio_ruolo() is distinct from 'cliente' then return new; end if;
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
create trigger negozio_modifica before update on public.prenotazioni
  for each row execute function public.modifica_negozio();
revoke execute on function public.modifica_negozio() from public, anon;

commit;
