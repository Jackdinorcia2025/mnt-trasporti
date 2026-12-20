-- Excel che arrivano per email: la posta del trasportatore li passa all'app, il titolare li controlla e li importa.
-- Si può lanciare più volte senza problemi. Eseguire dopo aggiornamento-telefono.sql.

-- email da cui ogni negozio manda l'Excel
alter table public.profili add column if not exists email_ordini text;
create unique index if not exists profili_email_ordini on public.profili (lower(email_ordini)) where email_ordini is not null;

-- codice segreto che serve allo script della posta (si vede solo nell'app del titolare)
create table if not exists public.impostazioni (chiave text primary key, valore text not null);
alter table public.impostazioni enable row level security;
revoke all on public.impostazioni from anon, authenticated;
insert into public.impostazioni (chiave, valore)
  values ('codice_email', replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''))
  on conflict do nothing;

-- Excel ricevuti. Il contenuto del file si cancella appena è importato o scartato.
create table if not exists public.excel_ricevuti (
  id          uuid primary key default gen_random_uuid(),
  ricevuto_il timestamptz not null default now(),
  mittente    text not null,
  cliente_id  uuid references public.profili(id) on delete set null,
  nome_file   text not null check (length(nome_file) <= 200),
  message_id  text not null unique,
  dati        text,
  stato       text not null default 'nuovo' check (stato in ('nuovo', 'importato', 'scartato'))
);
alter table public.excel_ricevuti enable row level security;
revoke all on public.excel_ricevuti from anon, authenticated;
grant select on public.excel_ricevuti to authenticated;
drop policy if exists excel_lettura on public.excel_ricevuti;
create policy excel_lettura on public.excel_ricevuti for select to authenticated
  using (public.mio_ruolo() = 'admin');

-- chiamata dallo script della posta: accetta solo file dai negozi registrati e con il codice giusto
create or replace function public.ricevi_excel(token text, mittente text, nome_file text, message_id text, dati text)
returns text language plpgsql security definer set search_path = '' as $$
declare cliente uuid; m text := lower(trim(mittente));
begin
  if token is distinct from (select valore from public.impostazioni where chiave = 'codice_email') then
    raise exception 'Non autorizzato' using errcode = '42501';
  end if;
  if length(coalesce(dati, '')) > 2000000 then return 'troppo grande'; end if;
  if nome_file !~* '\.xlsx?$' then return 'non excel'; end if;
  select id into cliente from public.profili where lower(email_ordini) = m;
  if cliente is null then return 'sconosciuto'; end if;
  insert into public.excel_ricevuti (mittente, cliente_id, nome_file, message_id, dati)
    values (m, cliente, left(nome_file, 200), message_id, dati) on conflict on constraint excel_ricevuti_message_id_key do nothing;
  return case when found then 'ok' else 'duplicato' end;
end $$;
revoke all on function public.ricevi_excel(text, text, text, text, text) from public;
grant execute on function public.ricevi_excel(text, text, text, text, text) to anon, authenticated;

-- scarica il contenuto di un solo file (per aprirlo nell'anteprima)
create or replace function public.excel_dati(id_ uuid) returns text
language sql security definer set search_path = '' as
$$ select dati from public.excel_ricevuti where id = id_ and stato = 'nuovo' and public.mio_ruolo() = 'admin' $$;
revoke all on function public.excel_dati(uuid) from public;
grant execute on function public.excel_dati(uuid) to authenticated;

create or replace function public.segna_excel(id_ uuid, nuovo text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if public.mio_ruolo() is distinct from 'admin' then raise exception 'Non autorizzato' using errcode = '42501'; end if;
  if nuovo not in ('importato', 'scartato') then raise exception 'Stato non valido'; end if;
  update public.excel_ricevuti set stato = nuovo, dati = null where id = id_;
end $$;
revoke all on function public.segna_excel(uuid, text) from public;
grant execute on function public.segna_excel(uuid, text) to authenticated;

create or replace function public.imposta_email_ordini(cliente uuid, email text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if public.mio_ruolo() is distinct from 'admin' then raise exception 'Non autorizzato' using errcode = '42501'; end if;
  begin
    update public.profili set email_ordini = nullif(lower(trim(email)), '') where id = cliente and ruolo = 'cliente';
  exception when unique_violation then
    raise exception 'Questa email è già assegnata a un altro negozio.';
  end;
end $$;
revoke all on function public.imposta_email_ordini(uuid, text) from public;
grant execute on function public.imposta_email_ordini(uuid, text) to authenticated;

create or replace function public.codice_email(rigenera boolean default false) returns text
language plpgsql security definer set search_path = '' as $$
declare v text;
begin
  if public.mio_ruolo() is distinct from 'admin' then raise exception 'Non autorizzato' using errcode = '42501'; end if;
  if rigenera then
    update public.impostazioni set valore = replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '') where chiave = 'codice_email';
  end if;
  select valore into v from public.impostazioni where chiave = 'codice_email';
  return v;
end $$;
revoke all on function public.codice_email(boolean) from public;
grant execute on function public.codice_email(boolean) to authenticated;
