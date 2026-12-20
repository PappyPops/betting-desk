// The Booth fact sheet: turns one ESPN game summary plus the desk's own reads into the facts Lincoln Hoyt and
// Coach Layne may quote. Pure (no Deno or network), so Node tests import it. Missing sections are left out,
// never filled with nulls, so the writer can't mistake "no data" for a number.

export const JUICE_PLAY = 2500; // same bar as JUICE_MIN.play in js/core.js

// Venues with a fixed roof (by name fragment). A retractable roof counts: the forecast doesn't decide play there.
const INDOOR = ['superdome', 'mercedes-benz stadium', 'state farm stadium', 'at&t stadium', 'ford field', 'lucas oil', 'allegiant',
  'nrg stadium', 'u.s. bank', 'sofi stadium', 'alamodome', 'caesars', 'dome', 'fieldhouse'];
export const isIndoor = (venue: any) => venue?.indoor === true || INDOOR.some((k) => String(venue?.fullName ?? '').toLowerCase().includes(k));

// A game the booth covers today: every NFL game, college when either team is ranked; pregame, starting within 24 hours
// (dry runs may look further ahead).
export function covered(game: any, now: number, hours = 24): boolean {
  if (game?.state !== 'pre') return false;
  const dt = Date.parse(game.start_time) - now;
  if (!(dt > 0 && dt <= hours * 3600e3)) return false;
  if (game.league === 'nfl') return true;
  return game.league === 'cfb' && !!(game.data?.home?.rank || game.data?.away?.rank);
}

export function espnWeather(summary: any) {
  const w = summary?.gameInfo?.weather;
  if (!w || w.temperature === undefined) return undefined;
  return { temp_f: Number(w.temperature), gust_mph: w.gust !== undefined ? Number(w.gust) : undefined, precip_pct: w.precipitation !== undefined ? Number(w.precipitation) : undefined };
}

// Likely starting QB per team: the highest QB on the depth chart who isn't Out, Doubtful or on IR. ESPN's depth
// chart can keep an injured starter at #1, so the man he's replacing is noted too.
const SIDELINED = /^(out|doubtful|injured)/i;
export function starters(depth: any[]) {
  const by: Record<string, any[]> = {};
  for (const r of depth ?? []) if (String(r.depth_pos ?? '').toUpperCase() === 'QB') (by[r.team] ??= []).push(r);
  const out: Record<string, any> = {};
  for (const [team, rows] of Object.entries(by)) {
    rows.sort((a, b) => (a.depth_rank ?? 99) - (b.depth_rank ?? 99));
    const i = rows.findIndex((r) => !SIDELINED.test(String(r.inj ?? '')));
    if (i < 0) continue;
    out[team] = { qb: rows[i].name };
    if (i > 0) out[team].replacing = `${rows[0].name} (${rows[0].inj})`;
  }
  return out;
}

// That team's passing leader in its most recent game, from that game's box score summary.
export function lastGameQB(summary: any, abbr: string): string | undefined {
  const t = (summary?.leaders ?? []).find((x: any) => x.team?.abbreviation === abbr);
  const c = (t?.leaders ?? []).find((x: any) => x.name === 'passingYards');
  const p = c?.leaders?.[0];
  return p ? `${p.athlete?.displayName} ${p.displayValue}` : undefined;
}

// names with any stat line for a team in a finished game's box score; undefined if the team isn't in it
export function playedNames(summary: any, abbr: string): string[] | undefined {
  const t = (summary?.boxscore?.players ?? []).find((x: any) => x.team?.abbreviation === abbr);
  if (!t) return undefined;
  return [...new Set((t.statistics ?? []).flatMap((c: any) => (c.athletes ?? []).map((a: any) => a.athlete?.displayName)).filter(Boolean))] as string[];
}

// A team's current streak and the run before it, from its finished games this season (the last five alone can't
// show a streak longer than five, or where one started).
export function streaks(games: any[], abbr: string): { now?: string; before?: string } {
  const uniq = new Map((games ?? []).map((g) => [`${g.start_time}|${g.away}|${g.home}`, g]));
  const res = [...uniq.values()].filter((g) => g.state === 'post' && (g.away === abbr || g.home === abbr) && g.away_score !== null && g.home_score !== null)
    .sort((a, b) => String(b.start_time).localeCompare(String(a.start_time)))
    .map((g) => { const us = g.away === abbr ? g.away_score : g.home_score, them = g.away === abbr ? g.home_score : g.away_score; return us > them ? 'won' : us < them ? 'lost' : 'tied'; });
  const runs: [string, number][] = [];
  for (const r of res) { if (runs.length && runs[runs.length - 1][0] === r) runs[runs.length - 1][1]++; else runs.push([r, 1]); if (runs.length > 2) break; }
  const out: any = {};
  if (runs[0]) out.now = `${runs[0][0]} ${runs[0][1]}`;
  if (runs[1]) out.before = `${runs[1][0]} ${runs[1][1]}`;
  return out;
}

const put = (o: any, k: string, v: any) => { if (v !== undefined && v !== null && !(Array.isArray(v) && !v.length) && !(typeof v === 'object' && !Array.isArray(v) && !Object.keys(v).length)) o[k] = v; };

export function buildSheet(summary: any, game: any, extras: any = {}) {
  const comp = summary?.header?.competitions?.[0] ?? {};
  const side = (ha: string) => comp.competitors?.find((c: any) => c.homeAway === ha);
  const team = (ha: string) => {
    const c = side(ha), t: any = { abbr: c?.team?.abbreviation ?? game[ha === 'home' ? 'home' : 'away'], name: c?.team?.displayName };
    put(t, 'record', c?.record?.find((r: any) => r.type === 'total')?.summary);
    put(t, 'rank', c?.rank ?? c?.curatedRank?.current);
    const sq = extras.starters?.[t.abbr];
    put(t, 'streak', extras.streaks?.[t.abbr]);
    put(t, 'qb', sq?.qb); put(t, 'qb_replacing', sq?.replacing); put(t, 'qb_last_game', extras.lastQB?.[t.abbr]);
    return t;
  };
  const s: any = { league: game.league, kickoff: game.start_time, teams: { away: team('away'), home: team('home') } };
  // a headline is about this game when it names a team's nickname, its full place name, or its abbreviation
  const names = [s.teams.away, s.teams.home].flatMap((t: any) => { const w = String(t.name ?? '').split(' ').filter(Boolean); return [w.at(-1), w.slice(0, -1).join(' '), t.abbr]; }).filter((w) => w && w.length > 2);
  const about = (h: string) => names.some((n: string) => new RegExp(`\\b${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(h));

  const v = summary?.gameInfo?.venue;
  if (v) { const vn: any = { name: v.fullName }; put(vn, 'city', [v.address?.city, v.address?.state].filter(Boolean).join(', ')); if (comp.neutralSite) vn.neutral = true; s.venue = vn; }
  const w = isIndoor(v) ? 'indoor' : espnWeather(summary) ?? extras.weather;
  put(s, 'weather', w);
  if (game.spread_home !== null && game.spread_home !== undefined || game.total !== null && game.total !== undefined) s.line = { spread_home: game.spread_home ?? null, total: game.total ?? null };

  put(s, 'injuries', (summary?.injuries ?? []).flatMap((t: any) => (t.injuries ?? []).map((x: any) => {
    const o: any = { name: x.athlete?.displayName, team: t.team?.abbreviation, status: x.status };
    put(o, 'pos', x.athlete?.position?.abbreviation); put(o, 'injury', x.details?.type); put(o, 'updated', x.date ? String(x.date).slice(0, 10) : undefined);
    return o;
  })).filter((x: any) => x.name && x.status));
  // ESPN's summary shows at most 5 injuries a team, so long-term IR players fall off; fill from roster status
  const key = (t: any, n: any) => `${t}|${String(n ?? '').toLowerCase()}`;
  const inj: any[] = s.injuries ?? [];
  const seen = new Set(inj.map((x) => key(x.team, x.name)));
  for (const r of extras.status ?? []) {
    if (!r?.inj || ![s.teams.away.abbr, s.teams.home.abbr].includes(r.team) || seen.has(key(r.team, r.name))) continue;
    const o: any = { name: r.name, team: r.team, status: r.inj }; put(o, 'pos', r.pos); inj.push(o); seen.add(key(r.team, r.name));
  }
  put(s, 'injuries', inj);

  const l5: any = {};
  for (const t of summary?.lastFiveGames ?? []) {
    const ab = t.team?.abbreviation, ha = ab === s.teams.home.abbr ? 'home' : ab === s.teams.away.abbr ? 'away' : null;
    if (!ha) continue;
    // newest first (ESPN lists oldest first), score from this team's side: its points first
    put(l5, ha, [...(t.events ?? [])].sort((x: any, y: any) => String(y.gameDate).localeCompare(String(x.gameDate))).map((e: any) => {
      const home = String(e.homeTeamId) === String(t.team?.id), us = home ? e.homeTeamScore : e.awayTeamScore, them = home ? e.awayTeamScore : e.homeTeamScore;
      return { date: String(e.gameDate ?? '').slice(0, 10), opp: `${e.atVs ?? ''} ${e.opponent?.abbreviation ?? ''}`.trim(), result: e.gameResult, score: us !== undefined && them !== undefined ? `${us}-${them}` : e.score };
    }));
  }
  put(s, 'lastFive', l5);

  put(s, 'leaders', (summary?.leaders ?? []).flatMap((t: any) => (t.leaders ?? []).map((c: any) => {
    const x = c.leaders?.[0]; if (!x) return null;
    const o: any = { team: t.team?.abbreviation, cat: c.displayName, name: x.athlete?.displayName, pos: x.athlete?.position?.abbreviation, value: x.displayValue };
    // season totals say nothing about who's playing now: flag a leader who's hurt or had no stats last game
    const hurt = inj.find((i) => key(i.team, i.name) === key(o.team, o.name));
    if (hurt) o.status = hurt.status;
    const played = extras.played?.[o.team];
    if (played && /^(QB|RB|FB|WR|TE)$/.test(o.pos ?? '') && !played.includes(o.name)) o.played_last_game = false;
    return o;
  })).filter(Boolean));

  const st: any = {};
  if (game.state === 'pre') for (const t of summary?.boxscore?.teams ?? []) {
    const o: any = {}; for (const x of t.statistics ?? []) if (x.label && x.displayValue !== undefined) o[x.label] = x.displayValue;
    put(st, t.homeAway, o);
  }
  put(s, 'stats', st);

  const p = summary?.predictor;
  if (p?.homeTeam?.gameProjection && p?.awayTeam?.gameProjection) s.espnWinPct = { away: Number(p.awayTeam.gameProjection), home: Number(p.homeTeam.gameProjection) };

  // a headline can't say when something happened ("Why the Bills traded for DJ Moore" was a March trade), so each
  // carries its publish date and ESPN's one-line summary
  put(s, 'news', (summary?.news?.articles ?? []).filter((a: any) => a?.headline && about(a.headline)).slice(0, 5).map((a: any) => {
    const o: any = { headline: a.headline };
    put(o, 'published', a.published ? String(a.published).slice(0, 10) : undefined); put(o, 'summary', a.description || undefined);
    return o;
  }));

  const desk: any = {};
  const j = extras.juice;
  if (j && Number(j.num_bets) >= JUICE_PLAY) {
    const r: any = { market: { sp: 'spread', tot: 'total', ml: 'moneyline' }[j.market as string] ?? j.market, side: j.side === 'a' ? (j.market === 'tot' ? 'over' : s.teams.away.abbr) : (j.market === 'tot' ? 'under' : s.teams.home.abbr) };
    if (j.market === 'ml') put(r, 'odds', j.odds); else put(r, 'line', j.line);
    Object.assign(r, { money_pct: j.money, tickets_pct: j.tix, bets: j.num_bets }); if (j.rlm) r.moved = true;
    desk.juice = r;
  }
  put(desk, 'slant', extras.slant); put(desk, 'td', extras.td);
  put(s, 'desk', desk);
  put(s, 'standings', extras.standings);
  return s;
}
