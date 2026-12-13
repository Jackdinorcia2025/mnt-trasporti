-- Consegne a slot: database e regole di accesso per Supabase.
-- Si esegue UNA volta sola in: Supabase > SQL Editor > New query > Run.

create extension if not exists btree_gist;

-- Chi può usare l'app. Un utente senza riga qui non vede e non fa nulla.
create table public.profili (
  id    uuid primary key references auth.users(id) on delete cascade,
  nome  text not null,
  ruolo text not null default 'cliente' check (ruolo in ('admin','cliente'))
);

create table public.prenotazioni (
  id          uuid primary key default gen_random_uuid(),
  giorno      date not null,
  ora         smallint not null check (ora between 8 and 17),
  durata      smallint not null default 1 check (durata between 1 and 10),
  cliente_id  uuid not null references public.profili(id),
  blocco      boolean not null default false,
  nome        text not null default '' check (length(nome) <= 120),
  indirizzo   text not null default '' check (length(indirizzo) <= 200),
  comune      text not null default '' check (length(comune) <= 80),
  telefono    text not null default '' check (length(telefono) <= 40),
  articolo    text not null default '' check (length(articolo) <= 200),
  ritiro      boolean not null default false,
  incasso     text not null default '' check (length(incasso) <= 60),
  note        text not null default '' check (length(note) <= 500),
  preferenza  text not null default '' check (length(preferenza) <= 60),
  lat         double precision,
  lon         double precision,
  fatto       boolean not null default false,
  creata_il   timestamptz not null default now(),
  check (ora + durata <= 18),
  check (blocco or (nome <> '' and indirizzo <> '')),
  -- impedisce due prenotazioni sovrapposte, anche se arrivano nello stesso istante
  constraint slot_libero exclude using gist (
    giorno with =,
    int4range(ora::int, ora::int + durata::int) with &&
  )
);

create function public.mio_ruolo() returns text
language sql stable security definer set search_path = '' as
$$ select ruolo from public.profili where id = auth.uid() $$;

create function public.oggi() returns date
language sql stable set search_path = '' as
$$ select (now() at time zone 'Europe/Rome')::date $$;

-- L'unica informazione sugli altri che un cliente riceve: quali ore sono occupate.
create function public.ore_occupate(g date) returns setof int
language sql stable security definer set search_path = '' as
$$ select h
     from public.prenotazioni p,
          generate_series(p.ora::int, p.ora::int + p.durata::int - 1) h
    where p.giorno = g and public.mio_ruolo() is not null $$;

alter table public.profili enable row level security;
alter table public.prenotazioni enable row level security;

create policy profili_lettura on public.profili for select to authenticated
  using (id = auth.uid() or public.mio_ruolo() = 'admin');

create policy pren_lettura on public.prenotazioni for select to authenticated
  using (public.mio_ruolo() = 'admin' or cliente_id = auth.uid());

create policy pren_inserimento on public.prenotazioni for insert to authenticated
  with check (
    public.mio_ruolo() = 'admin'
    or (public.mio_ruolo() = 'cliente' and cliente_id = auth.uid()
        and not blocco and not fatto and durata <= 2 and giorno > public.oggi())
  );

create policy pren_modifica on public.prenotazioni for update to authenticated
  using (public.mio_ruolo() = 'admin') with check (public.mio_ruolo() = 'admin');

create policy pren_cancella on public.prenotazioni for delete to authenticated
  using (
    public.mio_ruolo() = 'admin'
    or (public.mio_ruolo() = 'cliente' and cliente_id = auth.uid() and giorno > public.oggi())
  );

revoke all on public.profili, public.prenotazioni from anon, authenticated;
grant select on public.profili to authenticated;
grant select, insert, update, delete on public.prenotazioni to authenticated;
revoke execute on function public.mio_ruolo(), public.ore_occupate(date), public.oggi() from public, anon;
grant execute on function public.mio_ruolo(), public.ore_occupate(date), public.oggi() to authenticated;
