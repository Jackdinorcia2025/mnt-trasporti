-- Nuovi dati della consegna richiesti dai negozi: doppia (2 pezzi), montaggio a incasso, pollici della TV.
-- Si può lanciare più volte senza problemi. Le consegne già inserite restano come sono.
alter table public.prenotazioni add column if not exists doppia boolean not null default false;
alter table public.prenotazioni add column if not exists montaggio boolean not null default false;
alter table public.prenotazioni add column if not exists pollici smallint;
alter table public.prenotazioni drop constraint if exists pollici_validi;
alter table public.prenotazioni add constraint pollici_validi check (pollici is null or pollici between 10 and 120);
