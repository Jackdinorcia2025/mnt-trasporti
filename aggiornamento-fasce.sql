-- Aggiunge le fasce "mattina / pomeriggio / giornata". Si esegue UNA volta, dopo schema.sql.
-- Le prenotazioni esistenti restano com'erano (orario preciso).
begin;

alter table public.prenotazioni
  add column fascia text not null default '' check (fascia in ('','mattina','pomeriggio','giornata')),
  add column confermata boolean not null default false,
  add constraint fascia_un_ora check (fascia = '' or durata = 1);

-- il controllo sovrapposizioni avviene a fine operazione, così le consegne a fascia si possono spostare
alter table public.prenotazioni drop constraint slot_libero;
alter table public.prenotazioni add constraint slot_libero exclude using gist (
  giorno with =, int4range(ora::int, ora::int + durata::int) with &&
) deferrable initially deferred;

-- una modifica alla volta per giorno: niente doppie prenotazioni simultanee
create function public.blocca_giorno() returns trigger
language plpgsql set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtext('consegne ' || new.giorno::text));
  return new;
end $$;

-- ridà un'ora alle consegne a fascia non ancora confermate (prima le fasce più strette)
create function public.riordina() returns trigger
language plpgsql security definer set search_path = '' as $$
declare r record; h int; prese int[];
begin
  if pg_trigger_depth() > 1 or coalesce(current_setting('consegne.conferma', true), '') = '1' then
    return null;
  end if;
  select coalesce(array_agg(x), '{}') into prese
    from public.prenotazioni p, generate_series(p.ora::int, p.ora + p.durata - 1) x
   where p.giorno = new.giorno and (p.fascia = '' or p.confermata or p.fatto);
  for r in select id, fascia from public.prenotazioni
            where giorno = new.giorno and fascia <> '' and not confermata and not fatto
            order by (fascia = 'giornata'), creata_il, id
  loop
    select max(x) into h
      from generate_series(case r.fascia when 'pomeriggio' then 13 else 8 end,
                           case r.fascia when 'mattina' then 12 else 17 end) x
     where not (x = any(prese));
    if h is null then
      raise exception 'Non c''è più posto in questa fascia' using errcode = '23P01';
    end if;
    prese := prese || h;
    update public.prenotazioni set ora = h where id = r.id and ora <> h;
  end loop;
  return null;
end $$;

create trigger prima_blocca before insert or update on public.prenotazioni
  for each row execute function public.blocca_giorno();
create trigger poi_riordina after insert or update on public.prenotazioni
  for each row execute function public.riordina();

-- ai negozi: per ogni ora occupata, solo se è spostabile (e in quale fascia)
create function public.stato_giorno(g date) returns table (ora int, mobile text)
language sql stable security definer set search_path = '' as
$$ select h, case when p.confermata or p.fatto then '' else p.fascia end
     from public.prenotazioni p, generate_series(p.ora::int, p.ora + p.durata - 1) h
    where p.giorno = g and public.mio_ruolo() is not null $$;

-- "Conferma orari": solo il titolare, tutto insieme
create function public.conferma_orari(orari jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if public.mio_ruolo() is distinct from 'admin' then raise exception 'Non consentito'; end if;
  perform set_config('consegne.conferma', '1', true);
  update public.prenotazioni p set ora = o.ora, confermata = true
    from jsonb_to_recordset(orari) as o(id uuid, ora smallint)
   where p.id = o.id and p.fascia <> '' and not p.fatto
     and o.ora >= case p.fascia when 'pomeriggio' then 13 else 8 end
     and o.ora <= case p.fascia when 'mattina' then 12 else 17 end;
  perform set_config('consegne.conferma', '', true);
end $$;

drop policy pren_inserimento on public.prenotazioni;
create policy pren_inserimento on public.prenotazioni for insert to authenticated
  with check (
    public.mio_ruolo() = 'admin'
    or (public.mio_ruolo() = 'cliente' and cliente_id = auth.uid()
        and not blocco and not fatto and not confermata and durata <= 2 and giorno > public.oggi())
  );

revoke execute on function public.stato_giorno(date), public.conferma_orari(jsonb), public.riordina(), public.blocca_giorno() from public, anon;
grant execute on function public.stato_giorno(date), public.conferma_orari(jsonb) to authenticated;

commit;
