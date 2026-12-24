-- Run after supabase/news_alerts.sql is applied, as one statement block; everything rolls back.
-- Expected: one row per case with ok = true.
begin;
create temp table t(name text, ok boolean) on commit drop;
do $$
declare tm text; qb1 text; qb2 text; wr text; wrn text; n int; a record;
begin
  -- a team with an NFL game in the next 8 days and a healthy depth-chart QB1 and QB2
  select x.team into tm from nfl_status x join games g on g.league = 'nfl' and g.state = 'pre' and g.start_time between now() and now() + interval '8 days' and x.team in (g.home, g.away)
    where x.depth_pos = 'QB' and x.depth_rank = 1 and x.inj is null
      and exists (select 1 from nfl_status y where y.team = x.team and y.depth_pos = 'QB' and y.depth_rank = 2 and y.inj is null) limit 1;
  select athlete_id into qb1 from nfl_status where team = tm and depth_pos = 'QB' and depth_rank = 1;
  select athlete_id into qb2 from nfl_status where team = tm and depth_pos = 'QB' and depth_rank = 2;
  delete from news_alerts;

  update nfl_status set inj = 'Out' where athlete_id = qb2;
  insert into t values ('QB2 ruled out while the starter is healthy: no alert', not exists (select 1 from news_alerts where athlete_id = qb2));
  update nfl_status set inj = null where athlete_id = qb2;

  update nfl_status set inj = 'Out' where athlete_id = qb1;
  select * into a from news_alerts where athlete_id = qb1;
  insert into t values ('QB1 ruled out: alert with role, change, game and line', a.role = 'QB1' and a.change = 'out' and a.game_id is not null and a.total_at is not null and a.spread_at is not null);
  insert into t values ('spread stored from that team''s side', a.spread_at = (select case when g.home = tm then g.spread_home::numeric else -g.spread_home::numeric end from games g where g.id::text = a.game_id));

  update nfl_status set inj = 'Out' where athlete_id = qb2;
  insert into t values ('backup ruled out after the starter is out: he was QB1 now, alert', exists (select 1 from news_alerts where athlete_id = qb2 and role = 'QB1' and change = 'out'));

  update nfl_status set inj = 'Injured Reserve' where athlete_id = qb1;
  select count(*) into n from news_alerts where athlete_id = qb1;
  insert into t values ('Out to IR: still out, no new alert', n = 1);

  update nfl_status set inj = 'Questionable' where athlete_id = qb1;
  insert into t values ('back to Questionable: a "back" alert', exists (select 1 from news_alerts where athlete_id = qb1 and change = 'back'));

  update nfl_status set inj = 'Out' where athlete_id = qb1;
  select count(*) into n from news_alerts where athlete_id = qb1 and change = 'out';
  insert into t values ('same player out again within a day: no repeat alert', n = 1);

  -- the team's top WR by season targets among healthy receivers
  select x.athlete_id, x.name into wr, wrn from nfl_status x left join athletes at on at.id::text = x.athlete_id
    left join (select r->>0 pid, sum((r->>7)::int) tg from blobs, jsonb_array_elements(data->'rows') r where key = 'nfl_players_2026' group by 1) s on s.pid = at.gsis
    where x.team = tm and x.pos = 'WR' and x.inj is null order by s.tg desc nulls last limit 1;
  update nfl_status set inj = 'Out' where athlete_id = wr;
  insert into t values ('WR1 by targets ruled out: role WR1', exists (select 1 from news_alerts where athlete_id = wr and role = 'WR1'));

  update nfl_status set inj = 'Questionable' where team = tm and pos = 'K';
  insert into t values ('kicker questionable: no alert', not exists (select 1 from news_alerts a join nfl_status s using (athlete_id) where s.pos = 'K'));
  insert into t values ('team tested: ' || coalesce(tm, 'none'), tm is not null);
end $$;
select * from t;
rollback;
