-- Telefono obbligatorio per ogni consegna (almeno 6 cifre).
-- Le consegne vecchie senza numero restano com'erano: si possono ancora segnare come fatte o spostare,
-- ma non si può togliere un numero già scritto. Si può lanciare più volte senza problemi.

create or replace function public.telefono_obbligatorio() returns trigger
language plpgsql as $$
declare
  cifre_nuove int := length(regexp_replace(coalesce(new.telefono, ''), '\D', '', 'g'));
  cifre_prima int;
begin
  if new.blocco or cifre_nuove >= 6 then return new; end if;
  if tg_op = 'UPDATE' then
    cifre_prima := length(regexp_replace(coalesce(old.telefono, ''), '\D', '', 'g'));
    if cifre_prima < 6 then return new; end if;   -- consegna vecchia senza numero: nessun blocco
  end if;
  raise exception 'Il numero di telefono è obbligatorio.' using errcode = '23514';
end $$;

drop trigger if exists telefono_ok on public.prenotazioni;
create trigger telefono_ok before insert or update on public.prenotazioni
  for each row execute function public.telefono_obbligatorio();
