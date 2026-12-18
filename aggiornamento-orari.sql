-- Nuovo orario: lunedì-venerdì 9-19, sabato 9-15, domenica chiusa.
-- Si esegue dopo aggiornamento-sabato.sql. Si può rieseguire senza danni; le prenotazioni esistenti non vengono toccate.

-- i controlli generici della tabella diventano larghi: l'orario del giorno lo decide blocca_giorno()
do $$ declare c record; begin
  for c in select conname from pg_constraint
            where conrelid = 'public.prenotazioni'::regclass and contype = 'c'
              and (pg_get_constraintdef(oid) like '%ora >= 8%' or pg_get_constraintdef(oid) like '%ora <= 17%'
                   or pg_get_constraintdef(oid) like '%durata) <= 18%' or pg_get_constraintdef(oid) like '%ora + durata%')
  loop execute format('alter table public.prenotazioni drop constraint %I', c.conname); end loop;
end $$;
alter table public.prenotazioni add constraint ora_valida check (ora between 8 and 18);
alter table public.prenotazioni add constraint fine_valida check (ora + durata <= 19);

create or replace function public.ore_giorno(g date) returns int4range
language sql immutable set search_path = '' as
$$ select case extract(dow from g)::int when 0 then 'empty'::int4range when 6 then int4range(9, 15) else int4range(9, 19) end $$;

-- il controllo dell'orario vale solo per prenotazioni nuove o spostate
create or replace function public.blocca_giorno() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtext('consegne ' || new.giorno::text));
  if tg_op = 'INSERT' or new.giorno <> old.giorno or new.ora <> old.ora or new.durata <> old.durata then
    if not (int4range(new.ora::int, new.ora::int + new.durata::int) <@ public.ore_giorno(new.giorno)) then
      raise exception 'Questo orario non è disponibile' using errcode = '23P01';
    end if;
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
