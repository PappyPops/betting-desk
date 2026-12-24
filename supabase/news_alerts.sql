-- News Before the Line: when a line-moving NFL player (QB1, RB1, RB2, WR1, WR2, TE1) is ruled out or comes back,
-- log it with his team's next game and the line at that moment, so the page can show whether the line has caught up
-- and grade, after kickoff, whether it moved the way the news says it should. nfl_status refreshes hourly from ESPN
-- (late-news overrides included), so an alert lands within the hour.

create or replace function public.sidelined(s text) returns boolean language sql immutable as
$$ select coalesce(s ~* '^(out|doubtful|injured|susp|pup)', false) $$;

create table if not exists public.news_alerts (
  id bigserial primary key,
  created_at timestamptz not null default now(),
  athlete_id text not null,
  team text not null,
  name text not null,
  role text not null,                 -- QB1 RB1 RB2 WR1 WR2 TE1
  change text not null check (change in ('out', 'back')),
  status_from text,
  status_to text,
  game_id text,
  start_time timestamptz,
  home text, away text,
  spread_at numeric,                  -- the team's own spread when the news landed (e.g. -9.5)
  total_at numeric,
  spread_before numeric,              -- the team's spread six hours earlier, to show a move that came first
  total_before numeric
);
create index if not exists news_alerts_created on public.news_alerts (created_at desc);
alter table public.news_alerts enable row level security;
drop policy if exists news_alerts_read on public.news_alerts;
create policy news_alerts_read on public.news_alerts for select using (true);
grant select on public.news_alerts to anon, authenticated;

-- His role before the change: QB/RB/TE by depth chart, WR by season targets, counting only teammates who are
-- available (plus himself), so a starter already on IR doesn't hold a spot.
create or replace function public.key_role(p_team text, p_id text, p_pos text, p_depth_pos text, p_depth_rank int)
returns text language plpgsql stable set search_path = public as $$
declare k int;
begin
  if p_depth_pos in ('QB', 'RB', 'TE') and p_depth_rank is not null then
    select 1 + count(*) into k from nfl_status s
      where s.team = p_team and s.depth_pos = p_depth_pos and s.athlete_id <> p_id and not sidelined(s.inj) and s.depth_rank < p_depth_rank;
    if p_depth_pos = 'QB' and k = 1 then return 'QB1'; end if;
    if p_depth_pos = 'RB' and k <= 2 then return 'RB' || k; end if;
    if p_depth_pos = 'TE' and k = 1 then return 'TE1'; end if;
    return null;
  end if;
  if p_pos = 'WR' then
    with tg as (select r->>0 pid, sum((r->>7)::int) n from blobs, jsonb_array_elements(data->'rows') r where key = 'nfl_players_2026' group by 1),
    w as (select s.athlete_id, coalesce(tg.n, 0) n from nfl_status s left join athletes a on a.id::text = s.athlete_id left join tg on tg.pid = a.gsis
          where s.team = p_team and s.pos = 'WR' and (s.athlete_id = p_id or not sidelined(s.inj)))
    select 1 + count(*) into k from w where w.n > (select n from w where athlete_id = p_id);
    if k <= 2 then return 'WR' || k; end if;
  end if;
  return null;
end $$;

create or replace function public.news_alert_on_status() returns trigger language plpgsql security definer set search_path = public as $$
declare r text; chg text; g record; b record;
begin
  chg := case when sidelined(new.inj) then 'out' else 'back' end;
  r := key_role(new.team, new.athlete_id, coalesce(old.pos, new.pos), old.depth_pos, old.depth_rank);
  if r is null then return new; end if;
  if exists (select 1 from news_alerts where athlete_id = new.athlete_id and change = chg and created_at > now() - interval '24 hours') then return new; end if;
  select * into g from games where league = 'nfl' and state = 'pre' and new.team in (home, away) and start_time > now() and start_time < now() + interval '8 days' order by start_time limit 1;
  if g.id is null then return new; end if;
  select * into b from line_snaps where game_id = g.id::text and ts <= now() - interval '6 hours' order by ts desc limit 1;
  insert into news_alerts (athlete_id, team, name, role, change, status_from, status_to, game_id, start_time, home, away, spread_at, total_at, spread_before, total_before)
  values (new.athlete_id, new.team, new.name, r, chg, old.inj, new.inj, g.id::text, g.start_time, g.home, g.away,
    case when g.spread_home is null then null when g.home = new.team then g.spread_home::numeric else -g.spread_home::numeric end,
    case when g.total::text ~ '^[0-9.]+$' then g.total::numeric end,
    case when b.spread_home is null then null when g.home = new.team then b.spread_home::numeric else -b.spread_home::numeric end,
    b.total::numeric);
  return new;
end $$;

drop trigger if exists news_alert on public.nfl_status;
create trigger news_alert after update on public.nfl_status
  for each row when (sidelined(old.inj) is distinct from sidelined(new.inj))
  execute function public.news_alert_on_status();
