-- Calendario: domenica chiusa, sabato 6 slot (9-15), lunedì-venerdì 8-18 come prima.
-- Si esegue dopo aggiornamento-fasce.sql e aggiornamento-slot.sql. Si può rieseguire senza danni.
-- Le prenotazioni esistenti non vengono toccate.

-- ore prenotabili del giorno e della fascia, come intervalli [da, a)
create or replace function public.ore_giorno(g date) returns int4range
language sql immutable set search_path = '' as
$$ select case extract(dow from g)::int when 0 then 'empty'::int4range when 6 then int4range(9, 15) else int4range(8, 18) end $$;

create or replace function public.ore_fascia(g date, f text) returns int4range
language sql immutable set search_path = '' as
$$ select case when public.ore_giorno(g) = 'empty'::int4range then 'empty'::int4range
  else case f when 'mattina' then int4range(lower(public.ore_giorno(g)), 13)
              when 'pomeriggio' then int4range(13, upper(public.ore_giorno(g)))
              else public.ore_giorno(g) end end $$;

create or replace function public.blocca_giorno() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtext('consegne ' || new.giorno::text));
  if not (int4range(new.ora::int, new.ora::int + new.durata::int) <@ public.ore_giorno(new.giorno)) then
    raise exception 'Questo orario non è disponibile' using errcode = '23P01';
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

create or replace function public.riordina() returns trigger
language plpgsql security definer set search_path = '' as $$
declare r record; h int; prese int[]; lim int4range;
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
    lim := public.ore_fascia(new.giorno, r.fascia);
    select max(x) into h from generate_series(lower(lim), upper(lim) - 1) x where not (x = any(prese));
    if h is null then
      raise exception 'Non c''è più posto in questa fascia' using errcode = '23P01';
    end if;
    prese := prese || h;
    update public.prenotazioni set ora = h where id = r.id and ora <> h;
  end loop;
  return null;
end $$;

create or replace function public.conferma_orari(orari jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if public.mio_ruolo() is distinct from 'admin' then raise exception 'Non consentito'; end if;
  perform set_config('consegne.conferma', '1', true);
  update public.prenotazioni p set ora = o.ora, confermata = true
    from jsonb_to_recordset(orari) as o(id uuid, ora smallint)
   where p.id = o.id and p.fascia <> '' and not p.fatto
     and o.ora::int <@ public.ore_fascia(p.giorno, p.fascia);
  perform set_config('consegne.conferma', '', true);
end $$;

revoke execute on function public.ore_giorno(date), public.ore_fascia(date, text), public.blocca_giorno(), public.riordina(), public.conferma_orari(jsonb) from public, anon;
grant execute on function public.conferma_orari(jsonb) to authenticated;
