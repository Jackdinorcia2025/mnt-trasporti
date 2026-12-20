-- Nuovi dati della consegna richiesti dai negozi: doppia (2 pezzi), montaggio a incasso, pollici della TV.
-- Si può lanciare più volte senza problemi. Le consegne già inserite restano come sono.
alter table public.prenotazioni add column if not exists doppia boolean not null default false;
alter table public.prenotazioni add column if not exists montaggio boolean not null default false;
alter table public.prenotazioni add column if not exists pollici smallint;
alter table public.prenotazioni drop constraint if exists pollici_validi;
alter table public.prenotazioni add constraint pollici_validi check (pollici is null or pollici between 10 and 120);
-- secondo articolo, quando la consegna è "doppia"
alter table public.prenotazioni add column if not exists articolo2 text not null default '';
alter table public.prenotazioni drop constraint if exists articolo2_lungo;
alter table public.prenotazioni add constraint articolo2_lungo check (length(articolo2) <= 200);
alter table public.prenotazioni add column if not exists pollici2 smallint;
alter table public.prenotazioni drop constraint if exists pollici2_validi;
alter table public.prenotazioni add constraint pollici2_validi check (pollici2 is null or pollici2 between 10 and 120);
