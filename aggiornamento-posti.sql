-- Posto in più: il titolare può riaprire un'ora già presa (consegna veloce) per una seconda consegna.
-- I negozi rivedono quell'ora libera finché il secondo posto non viene preso.
-- Si può lanciare più volte senza problemi. Eseguire dopo aggiornamento-festivi.sql.

create table if not exists public.posti_extra (
  giorno date not null,
  ora    smallint not null,
  primary key (giorno, ora)
);
alter table public.posti_extra enable row level security;
revoke all on public.posti_extra from anon, authenticated;
grant select, insert, delete on public.posti_extra to authenticated;
drop policy if exists extra_lettura on public.posti_extra;
create policy extra_lettura on public.posti_extra for select to authenticated using (public.mio_ruolo() = 'admin');
drop policy if exists extra_scrittura on public.posti_extra;
create policy extra_scrittura on public.posti_extra for insert to authenticated with check (public.mio_ruolo() = 'admin');
drop policy if exists extra_cancella on public.posti_extra;
create policy extra_cancella on public.posti_extra for delete to authenticated using (public.mio_ruolo() = 'admin');

-- non si chiude un posto in più già preso
create or replace function public.extra_in_uso() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.prenotazioni where giorno = old.giorno and ora = old.ora and posto = 2) then
    raise exception 'Il secondo posto è già prenotato: annulla prima quella consegna.';
  end if;
  return old;
end $$;
drop trigger if exists extra_protetto on public.posti_extra;
create trigger extra_protetto before delete on public.posti_extra for each row execute function public.extra_in_uso();

-- ogni consegna sta nel posto 1 o nel posto 2 della sua ora
alter table public.prenotazioni add column if not exists posto smallint not null default 1;
alter table public.prenotazioni drop constraint if exists posto_valido;
alter table public.prenotazioni add constraint posto_valido
  check (posto = 1 or (posto = 2 and durata = 1 and fascia = '' and not blocco));
alter table public.prenotazioni drop constraint if exists slot_libero;
alter table public.prenotazioni add constraint slot_libero exclude using gist (
  giorno with =, posto with =, int4range(ora::int, ora::int + durata::int) with &&
) deferrable initially deferred;

-- prima di salvare: orario valido, e se il posto 1 è preso ma c'è un posto in più libero, si usa quello
create or replace function public.blocca_giorno() returns trigger
language plpgsql security definer set search_path = '' as $$
declare cambia boolean := tg_op = 'INSERT' or new.giorno <> old.giorno or new.ora <> old.ora or new.durata <> old.durata;
begin
  perform pg_advisory_xact_lock(hashtext('consegne ' || new.giorno::text));
  if cambia then
    if not (int4range(new.ora::int, new.ora::int + new.durata::int) <@ public.ore_giorno(new.giorno)) then
      raise exception 'Questo orario non è disponibile' using errcode = '23P01';
    end if;
    new.posto := 1;
    if new.fascia = '' and new.durata = 1 and not new.blocco
       and exists (select 1 from public.prenotazioni p
                    where p.giorno = new.giorno and p.id <> new.id and p.posto = 1
                      and new.ora >= p.ora and new.ora < p.ora + p.durata) then
      -- posto 1 preso: il secondo si può usare solo se il titolare l'ha aperto e il primo non è un blocco
      if exists (select 1 from public.posti_extra x where x.giorno = new.giorno and x.ora = new.ora)
         and not exists (select 1 from public.prenotazioni p
                          where p.giorno = new.giorno and p.id <> new.id and p.posto = 1 and p.blocco
                            and new.ora >= p.ora and new.ora < p.ora + p.durata)
         and not exists (select 1 from public.prenotazioni p
                          where p.giorno = new.giorno and p.id <> new.id and p.posto = 2 and p.ora = new.ora) then
        new.posto := 2;
        return new;
      end if;
    end if;
  elsif new.posto = 2 then
    return new;
  end if;
  if new.fascia = '' then
    if tg_op = 'UPDATE' then
      if new.giorno = old.giorno and new.ora = old.ora and new.durata = old.durata and old.fascia = '' then
        return new;
      end if;
    end if;
    if exists (select 1 from public.prenotazioni p
                where p.giorno = new.giorno and p.id <> new.id and p.fascia <> '' and not p.confermata and not p.fatto
                  and p.ora >= new.ora and p.ora < new.ora + new.durata) then
      raise exception 'Orario già occupato' using errcode = '23P01';
    end if;
  end if;
  return new;
end $$;

-- quello che vedono i negozi: un'ora con il posto in più ancora libero non risulta occupata
create or replace function public.stato_giorno(g date) returns table (ora int, mobile text)
language sql stable security definer set search_path = '' as
$$ with righe as (
     select h, case when p.confermata or p.fatto then '' else p.fascia end as mob, p.blocco
       from public.prenotazioni p, generate_series(p.ora::int, p.ora + p.durata - 1) h
      where p.giorno = g and public.mio_ruolo() is not null)
   select h, mob from righe r
    where not (exists (select 1 from public.posti_extra x where x.giorno = g and x.ora = r.h)
               and (select count(*) from righe r2 where r2.h = r.h) = 1
               and r.mob = '' and not r.blocco) $$;

create or replace function public.ore_occupate(g date) returns setof int
language sql stable security definer set search_path = '' as
$$ select distinct ora from public.stato_giorno(g) $$;

revoke execute on function public.extra_in_uso() from public, anon;
