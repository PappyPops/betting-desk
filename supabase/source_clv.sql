-- Best-bet sources against the closing line: for every logged best bet (best_bets) on a finished game, the line when
-- the desk first saw the bet (latest line_snaps row at or before first_seen) against the close. best_bets.line itself
-- is refreshed until kickoff, so it can't be used. One row per source short name; bets.js halves the weight of a source
-- that loses to the close more often than it beats it on 20+ moved lines (clvAdjust).
create or replace view public.source_clv as
with b as (
  select b.sources, b.market, b.side, g.close_spread_home::numeric csp,
    case when g.close_total::text ~ '^[0-9.]+$' and g.close_total::numeric > 0 then g.close_total::numeric end ctot,
    (select s.spread_home from line_snaps s where s.game_id = b.espn_id and s.ts <= b.first_seen order by s.ts desc limit 1)::numeric sp0,
    (select s.total from line_snaps s where s.game_id = b.espn_id and s.ts <= b.first_seen order by s.ts desc limit 1)::numeric tot0
  from best_bets b join games g on g.id::text = b.espn_id
  where g.state = 'post' and b.market in ('sp', 'tot')
), c as (
  select sources,
    case when market = 'tot' and tot0 is not null and ctot is not null then sign(case when side = 'over' then ctot - tot0 else tot0 - ctot end)
         when market = 'sp' and sp0 is not null and csp is not null then sign(case when side = 'home' then sp0 - csp else csp - sp0 end) end clv
  from b
)
select trim(x) as short, count(*) filter (where clv > 0)::int beat, count(*) filter (where clv = 0)::int same, count(*) filter (where clv < 0)::int worse
from c, unnest(string_to_array(sources, ',')) x where clv is not null group by 1;
grant select on public.source_clv to anon, authenticated;
