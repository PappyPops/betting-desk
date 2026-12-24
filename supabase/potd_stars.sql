-- Confidence stars (1-5, js/stars.js) on each logged best bet and Pick of the Day.
alter table public.potd add column if not exists stars smallint check (stars between 1 and 5);
alter table public.best_bets add column if not exists stars smallint check (stars between 1 and 5);
