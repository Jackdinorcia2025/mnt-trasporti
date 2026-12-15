-- L'ora tenuta da una consegna "a fascia" risulta occupata: un orario preciso non può prenderla.
-- Si esegue dopo aggiornamento-fasce.sql (si può rieseguire senza danni).
create or replace function public.blocca_giorno() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtext('consegne ' || new.giorno::text));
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
