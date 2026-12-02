create table if not exists public.nba_board (
  game_id text not null, athlete_id text not null, stat text not null,
  name text, team text, opp text,
  line numeric not null, line_open numeric,
  n int, l10 numeric, season numeric, sd numeric, proj numeric, p_over numeric, hits10 int, last jsonb,
  updated_at timestamptz default now(),
  primary key (game_id, athlete_id, stat)
);
alter table public.nba_board enable row level security;
drop policy if exists nba_board_read on public.nba_board;
create policy nba_board_read on public.nba_board for select using (true);
