-- Betting Council: did each pick beat the closing line? One row per posted pick (members' cards and the Final Card)
-- that can be matched to a desk game with a closing number. Spreads and totals compare points; moneylines compare
-- payout. NHL and props have no closing data here, alt lines aren't comparable: those picks are left out.
create or replace view public.council_clv as
with f as (
  select substr(b.key, 13) as d,
         case when e.key ~ ' Final Card$' then 'Final Card' else split_part(e.key, ' ', 2) end as member,
         e.value as txt
  from blobs b cross join lateral jsonb_each_text(b.data -> 'files') e(key, value)
  where b.key like 'council:day:%' and e.key ~ ' ((Grok|Muse|Gemini|Claude) Picks|Final Card)$'
), blk as (
  select f.d, f.member, x
  from f, lateral regexp_split_to_table(f.txt, 'PICK [0-9]+[^\n]*\n') x
  where x ~ 'Selection:'
), p as (
  select d, member,
    case upper(trim(substring(x, 'Sport: ([^\n]+)'))) when 'NBA' then 'nba' when 'NFL' then 'nfl' when 'CFB' then 'cfb'
      when 'NCAAF' then 'cfb' when 'CBB' then 'cbb' when 'NCAAB' then 'cbb' end as league,
    lower(trim(substring(x, 'Bet: ([^\n]+)'))) as bet,
    trim(substring(x, 'Selection: ([^\n]+)')) as sel,
    trim(substring(x, 'Game: ([^\n]+)')) as game,
    nullif(substring(substring(x, 'Odds: ([^\n]+)'), '([+-]?[0-9]{3,})'), '')::int as odds
  from blk
  where x !~* '\nPlayer: '
), pg as (
  select p.*, trim(split_part(regexp_replace(game, '\s+(@|at|vs\.?)\s+', '|', 'i'), '|', 1)) as away_s,
              trim(split_part(regexp_replace(game, '\s+(@|at|vs\.?)\s+', '|', 'i'), '|', 2)) as home_s
  from p where league is not null and bet !~ 'alt|prop|player' and game ~* '\s(@|at|vs)'
), m as (
  select distinct on (pg.d, pg.member, pg.sel) pg.*, g.id as game_id, g.start_time,
    g.data->'home' as h, g.data->'away' as a,
    case when g.close_spread_home::text ~ '^-?[0-9.]+$' then g.close_spread_home::numeric end as c_sp,
    case when g.close_total::text ~ '^[0-9.]+$' and g.close_total::numeric > 0 then g.close_total::numeric end as c_tot,
    g.close_ml_home::int as c_mlh, g.close_ml_away::int as c_mla
  from pg join games g on g.league = pg.league
    and g.start_time >= (pg.d || 'T05:00:00Z')::timestamptz and g.start_time < (pg.d || 'T05:00:00Z')::timestamptz + interval '31 hours'
    and (lower(pg.home_s) like '%' || lower(g.data->'home'->>'name') || '%' or lower(g.data->'home'->>'name') like '%' || lower(pg.home_s) || '%' or lower(pg.home_s) = lower(g.data->'home'->>'short'))
    and (lower(pg.away_s) like '%' || lower(g.data->'away'->>'name') || '%' or lower(g.data->'away'->>'name') like '%' || lower(pg.away_s) || '%' or lower(pg.away_s) = lower(g.data->'away'->>'short'))
  order by pg.d, pg.member, pg.sel, g.start_time
), s as (
  select m.*,
    -- the side: which team's name the selection carries (totals have none)
    case when lower(sel) like '%' || lower(h->>'name') || '%' or lower(sel) like '%' || lower(home_s) || '%' then 'home'
         when lower(sel) like '%' || lower(a->>'name') || '%' or lower(sel) like '%' || lower(away_s) || '%' then 'away' end as side,
    substring(sel, '([+-]?[0-9]+(?:\.[0-9]+)?)\s*$')::numeric as num
  from m
), c as (
  select d as date, member, league, bet, sel, game_id, start_time,
    case when bet ~ 'total' or sel ~* '^(over|under)\b' then 'total' when bet ~ 'money' or sel ~ '\mML\M' then 'ml' else 'spread' end as kind,
    side, num, odds, c_sp, c_tot, c_mlh, c_mla
  from s
)
select date, member, league, kind, sel, game_id, start_time,
  case kind when 'ml' then odds else num end as pick_num,
  case kind
    when 'total'  then c_tot
    when 'spread' then case side when 'home' then c_sp when 'away' then -c_sp end
    when 'ml'     then case side when 'home' then c_mlh when 'away' then c_mla end end as close_num,
  -- +1 got a better number than the close, 0 same, -1 worse
  case
    when kind = 'total' and num is not null and c_tot is not null then sign(case when sel ~* '^under' then num - c_tot else c_tot - num end)
    when kind = 'spread' and side is not null and num is not null and c_sp is not null then sign(num - case side when 'home' then c_sp else -c_sp end)
    when kind = 'ml' and side is not null and odds is not null and (case side when 'home' then c_mlh else c_mla end) is not null then
      sign(round((case when odds > 0 then odds / 100.0 else 100.0 / abs(odds) end)
                 - (case when (case side when 'home' then c_mlh else c_mla end) > 0 then (case side when 'home' then c_mlh else c_mla end) / 100.0 else 100.0 / abs(case side when 'home' then c_mlh else c_mla end) end), 4))
  end::int as clv
from c;
grant select on public.council_clv to anon, authenticated;
