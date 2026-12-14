// The Booth: builds a fact sheet each morning for every game the booth covers today (see sheet.ts), so the
// writer (a scheduled Claude task) quotes only numbers that code pulled. ?dry=1 returns the sheets without saving.
// booth.js here is a symlink to js/booth.js (shared grading); deploy the real file contents with this function.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { covered, buildSheet, isIndoor, starters, lastGameQB, streaks, playedNames } from './sheet.ts';
import { standings } from './booth.js';

const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const H = { 'User-Agent': 'BettingDesk/1.0 (personal research)', 'Accept': 'application/json' };
const PATH: Record<string, string> = { nfl: 'nfl', cfb: 'college-football' };
const STAT: Record<string, string> = { pass_yds: 'passing yards', pass_cmp: 'completions', pass_att: 'pass attempts', pass_td: 'passing TDs', rush_att: 'carries', rush_yds: 'rushing yards', rec: 'receptions', rec_yds: 'receiving yards', pass_rush_yds: 'passing + rushing yards', rush_rec_yds: 'rushing + receiving yards' };
const json = (o: unknown) => new Response(JSON.stringify(o), { headers: { 'content-type': 'application/json' } });

// Forecast at the kickoff hour from Open-Meteo, only when ESPN gave none and the venue is open-air.
async function meteo(venue: any, kickoff: string) {
  try {
    const city = venue?.address?.city, state = venue?.address?.state; if (!city) return undefined;
    const geo = await (await fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}&count=10&country=US`, { signal: AbortSignal.timeout(8000) })).json();
    const hit = (geo.results ?? []).find((r: any) => !state || r.admin1_code === state || String(r.admin1 ?? '').toLowerCase().startsWith(String(state).toLowerCase())) ?? geo.results?.[0];
    if (!hit) return undefined;
    const day = kickoff.slice(0, 10);
    const f = await (await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${hit.latitude}&longitude=${hit.longitude}&hourly=temperature_2m,wind_speed_10m,wind_gusts_10m,precipitation_probability&temperature_unit=fahrenheit&wind_speed_unit=mph&timezone=UTC&start_date=${day}&end_date=${day}`, { signal: AbortSignal.timeout(8000) })).json();
    const i = (f.hourly?.time ?? []).indexOf(kickoff.slice(0, 13) + ':00'); if (i < 0) return undefined;
    return { temp_f: Math.round(f.hourly.temperature_2m[i]), wind_mph: Math.round(f.hourly.wind_speed_10m[i]), gust_mph: Math.round(f.hourly.wind_gusts_10m[i]), precip_pct: f.hourly.precipitation_probability[i] };
  } catch { return undefined; }
}

Deno.serve(async (req) => {
  const q = new URL(req.url).searchParams, dry = q.get('dry') === '1', hours = dry ? Math.min(Number(q.get('hours') ?? 24) || 24, 168) : 24;
  const now = Date.now();
  const { data: games } = await sb.from('games').select('id,league,season,state,start_time,away,home,spread_home,total,data')
    .in('league', ['nfl', 'cfb']).eq('state', 'pre').gte('start_time', new Date(now).toISOString()).lte('start_time', new Date(now + hours * 3600e3).toISOString());
  const todo = (games ?? []).filter((g: any) => covered(g, now, hours));
  if (!todo.length) return json({ built: 0, note: 'no covered games in the next 24 hours' });
  const ids = todo.map((g: any) => String(g.id));

  // desk reads, all optional
  const [{ data: splits }, { data: reads }, { data: slant }, { data: tds }, booth] = await Promise.all([
    sb.from('splits_latest').select('action_id,espn_id,num_bets').in('espn_id', ids),
    sb.from('juice_bets').select('action_id,espn_id,market,side,line,odds,money,tix,rlm').in('espn_id', ids).eq('is_top', true).eq('locked', false),
    sb.from('nfl_picks').select('game_id,athlete_id,stat,side,line,ev').in('game_id', ids).order('ev', { ascending: false }),
    sb.from('td_odds').select('game_id,athlete_id,american').in('game_id', ids).not('american', 'is', null).order('american', { ascending: true }),
    sb.from('booth').select('game_id,league,picks'),
  ]);
  // NFL depth charts (kept hourly by nflstatus) → likely starting QBs
  const nflTeams = [...new Set(todo.filter((g: any) => g.league === 'nfl').flatMap((g: any) => [g.away, g.home]))];
  const { data: depth } = nflTeams.length ? await sb.from('nfl_status').select('team,name,inj,depth_pos,depth_rank').in('team', nflTeams).eq('depth_pos', 'QB') : { data: [] };
  const startQB = starters(depth ?? []);
  // every sidelined player on these teams (overrides already applied by the nfl_status trigger)
  const { data: status } = nflTeams.length ? await sb.from('nfl_status').select('team,name,pos,inj').in('team', nflTeams).not('inj', 'is', null).limit(5000) : { data: [] };
  // every finished game this season for the teams playing, for real win/loss streaks
  const teams = [...new Set(todo.flatMap((g: any) => [g.away, g.home]))];
  const fin: any[] = [];
  for (const lg of [...new Set(todo.map((g: any) => g.league))]) {
    const season = todo.find((g: any) => g.league === lg).season;
    for (const side of ['away', 'home']) {
      const { data } = await sb.from('games').select('start_time,state,away,home,away_score,home_score').eq('league', lg).eq('season', season).eq('state', 'post').in(side, teams).limit(1000);
      fin.push(...(data ?? []));
    }
  }
  const streakBy = Object.fromEntries(teams.map((t) => [t, streaks(fin.filter((g) => g.away === t || g.home === t), t)]));
  const athIds = [...new Set([...(slant ?? []), ...(tds ?? [])].map((x: any) => x.athlete_id))];
  const { data: aths } = athIds.length ? await sb.from('athletes').select('id,name,team').in('id', athIds) : { data: [] };
  const ath = new Map((aths ?? []).map((a: any) => [String(a.id), a]));
  let stand: any;
  if (!booth.error && booth.data?.length) {
    const gids = [...new Set(booth.data.map((r: any) => String(r.game_id)))];
    const { data: fin } = await sb.from('games').select('id,league,season,state,away,home,away_score,home_score,completed:data->completed').in('id', gids);
    const s = standings(booth.data, new Map((fin ?? []).map((g: any) => [String(g.id), g])), todo[0].season);
    const rec = (x: any) => `${x.w}-${x.l}${x.p ? '-' + x.p : ''}`;
    stand = Object.fromEntries(['all', 'nfl', 'cfb'].map((k) => [k, { hoyt: rec(s[k].hoyt), layne: rec(s[k].layne) }]));
  }

  const out: any[] = [], skipped: string[] = [];
  for (let i = 0; i < todo.length; i += 8) {
    await Promise.all(todo.slice(i, i + 8).map(async (g: any) => {
      try {
        const r = await fetch(`https://site.api.espn.com/apis/site/v2/sports/football/${PATH[g.league]}/summary?event=${g.id}`, { headers: H, signal: AbortSignal.timeout(15000) });
        if (!r.ok) { skipped.push(String(g.id)); return; }
        const summary = await r.json();
        const sp = (splits ?? []).find((x: any) => String(x.espn_id) === String(g.id));
        const rd = sp && (reads ?? []).find((x: any) => String(x.action_id) === String(sp.action_id));
        const sl = (slant ?? []).find((x: any) => String(x.game_id) === String(g.id));
        const td = (tds ?? []).find((x: any) => String(x.game_id) === String(g.id));
        const venue = summary?.gameInfo?.venue;
        // each team's QB line from its most recent game's box score
        const lastQB: Record<string, string> = {}, played: Record<string, string[]> = {};
        await Promise.all((summary?.lastFiveGames ?? []).map(async (t: any) => {
          const ev = [...(t.events ?? [])].sort((a: any, b: any) => String(b.gameDate).localeCompare(String(a.gameDate)))[0];
          if (!ev?.id || !t.team?.abbreviation) return;
          try {
            const lr = await fetch(`https://site.api.espn.com/apis/site/v2/sports/football/${PATH[g.league]}/summary?event=${ev.id}`, { headers: H, signal: AbortSignal.timeout(12000) });
            if (lr.ok) { const ls = await lr.json(); const q = lastGameQB(ls, t.team.abbreviation); if (q) lastQB[t.team.abbreviation] = q; const pn = playedNames(ls, t.team.abbreviation); if (pn?.length) played[t.team.abbreviation] = pn; }
          } catch { /* optional */ }
        }));
        const extras: any = {
          juice: rd ? { ...rd, num_bets: sp.num_bets } : undefined,
          slant: sl && ath.get(String(sl.athlete_id)) ? { player: ath.get(String(sl.athlete_id)).name, prop: STAT[sl.stat] ?? sl.stat, side: sl.side, line: Number(sl.line) } : undefined,
          td: td && ath.get(String(td.athlete_id)) ? { player: ath.get(String(td.athlete_id)).name, anytime: td.american } : undefined,
          standings: stand,
          starters: startQB,
          streaks: streakBy,
          lastQB,
          played,
          status: status ?? [],
          weather: !isIndoor(venue) && !summary?.gameInfo?.weather ? await meteo(venue, g.start_time) : undefined,
        };
        out.push({ game_id: String(g.id), league: g.league, start_time: g.start_time, built_at: new Date().toISOString(), sheet: buildSheet(summary, g, extras) });
      } catch { skipped.push(String(g.id)); }
    }));
  }
  if (dry) return json({ built: out.length, skipped, sheets: out });
  if (out.length) { const { error } = await sb.from('booth_sheets').upsert(out, { onConflict: 'game_id' }); if (error) return json({ error: error.message }); }
  return json({ built: out.length, skipped });
});
