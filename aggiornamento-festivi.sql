-- Giorni festivi chiusi (ogni anno): 1 gennaio, 6 gennaio, 25 dicembre, 26 dicembre.
-- Non si può prenotare né bloccare orari in quei giorni. Le prenotazioni già esistenti non vengono toccate.
-- Si può lanciare più volte. Eseguire dopo aggiornamento-orari.sql.

create or replace function public.ore_giorno(g date) returns int4range
language sql immutable set search_path = '' as
$$ select case
     when to_char(g, 'MM-DD') in ('01-01', '01-06', '12-25', '12-26') then 'empty'::int4range
     when extract(dow from g)::int = 0 then 'empty'::int4range
     when extract(dow from g)::int = 6 then int4range(9, 15)
     else int4range(9, 19) end $$;
