-- Copia di sicurezza su Google Calendar e Fogli Google.
-- Uno script nell'account Google del titolare legge le consegne ogni 10 minuti con un codice segreto
-- e le copia nel suo calendario e in un foglio. Si può lanciare più volte senza problemi.
-- Va lanciato dopo aggiornamento-articolo.sql.

create table if not exists public.impostazioni (chiave text primary key, valore text not null);
alter table public.impostazioni enable row level security;
revoke all on public.impostazioni from anon, authenticated;

insert into public.impostazioni (chiave, valore)
  values ('codice_backup', replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''))
  on conflict do nothing;
insert into public.impostazioni (chiave, valore) values ('backup_email', '') on conflict do nothing;
insert into public.impostazioni (chiave, valore) values ('backup_ultimo', '') on conflict do nothing;

-- chiamata dallo script Google: con il codice giusto restituisce tutte le consegne, con il nome del negozio
create or replace function public.backup_dati(token text) returns json
language plpgsql security definer set search_path = '' as $$
begin
  if token is distinct from (select valore from public.impostazioni where chiave = 'codice_backup') then
    raise exception 'Non autorizzato' using errcode = '42501';
  end if;
  return coalesce((select json_agg(r order by r.giorno, r.ora) from (
    select p.id, p.giorno, p.ora, p.durata, p.blocco, p.nome, p.indirizzo, p.comune, p.telefono, p.articolo,
           p.ritiro, p.doppia, p.articolo2, p.pollici2, p.montaggio, p.pollici, p.incasso, p.note, p.preferenza, p.fascia, p.confermata, p.fatto, p.creata_il,
           coalesce(c.nome, '') as negozio
    from public.prenotazioni p left join public.profili c on c.id = p.cliente_id) r), '[]'::json);
end $$;
revoke all on function public.backup_dati(text) from public;
grant execute on function public.backup_dati(text) to anon, authenticated;

-- lo script segnala com'è andata: il titolare lo vede nell'app
create or replace function public.backup_esito(token text, account text, info text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if token is distinct from (select valore from public.impostazioni where chiave = 'codice_backup') then
    raise exception 'Non autorizzato' using errcode = '42501';
  end if;
  update public.impostazioni
     set valore = json_build_object('quando', now(), 'account', left(coalesce(account, ''), 120), 'info', left(coalesce(info, ''), 500))::text
   where chiave = 'backup_ultimo';
end $$;
revoke all on function public.backup_esito(text, text, text) from public;
grant execute on function public.backup_esito(text, text, text) to anon, authenticated;

-- per la schermata del titolare
create or replace function public.backup_stato(email text default null, rigenera boolean default false) returns json
language plpgsql security definer set search_path = '' as $$
begin
  if public.mio_ruolo() is distinct from 'admin' then raise exception 'Non autorizzato' using errcode = '42501'; end if;
  if email is not null then
    update public.impostazioni set valore = left(lower(trim(email)), 120) where chiave = 'backup_email';
  end if;
  if rigenera then
    update public.impostazioni set valore = replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '') where chiave = 'codice_backup';
  end if;
  return json_build_object(
    'email',  (select valore from public.impostazioni where chiave = 'backup_email'),
    'codice', (select valore from public.impostazioni where chiave = 'codice_backup'),
    'ultimo', (select nullif(valore, '') from public.impostazioni where chiave = 'backup_ultimo'));
end $$;
revoke all on function public.backup_stato(text, boolean) from public;
grant execute on function public.backup_stato(text, boolean) to authenticated;
