-- Redzone FIRST history (apply once, then deploy supabase/functions/firsttd and call it until remaining = 0).
create table if not exists public.first_tds (
  game_id text primary key,
  start_time timestamptz not null,
  day text not null,
  player text,
  team text,
  period int,
  clock text,
  elapsed int,
  day_first boolean not null default false,
  updated_at timestamptz not null default now()
);
alter table public.first_tds enable row level security;
drop policy if exists first_tds_read on public.first_tds;
create policy first_tds_read on public.first_tds for select to anon, authenticated using (true);
grant select on public.first_tds to anon, authenticated;
-- daily top-up after the games finish (09:30 UTC = 3:30 AM CT); a no-op when nothing new has finished
-- select cron.schedule('firsttd', '30 9 * * *', $$select public.call_fn('firsttd', 60000)$$);
