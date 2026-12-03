// NBA player props for Slant: DraftKings lines via ESPN's public odds feed, priced against each player's recent ESPN game log.
// Checks before a prop can be a pick: injury report, blowout risk (big spread), minutes trend, line far from form; back-to-back and
// teammates out are shown as context. Picks are frozen into nba_picks the first time they qualify, and graded later by nbagrade.
// Runs on a schedule and on demand (the Slant page calls it when the board is stale); skips if it ran in the last 90 minutes unless ?force=1.
import { createClient } from 'npm:@supabase/supabase-js@2';

const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const H = { 'User-Agent': 'BettingDesk/1.0 (personal research)', 'Accept': 'application/json' };
const CORE = 'https://sports.core.api.espn.com/v2/sports/basketball/leagues/nba';
const WEB = 'https://site.web.api.espn.com/apis/common/v3/sports/basketball/nba/athletes';
const INJ = 'https://site.api.espn.com/apis/site/v2/sports/basketball/nba/injuries';
const TYPES: Record<string, string> = { '1': 'pts', '2': 'ast', '3': 'reb', '4': 'tpm', '87': 'pa', '88': 'pr', '89': 'ra', '90': 'pra' };
const FLOOR: Record<string, number> = { pts: 4, ast: 1.3, reb: 1.8, tpm: 1, pa: 4.5, pr: 5, ra: 2.5, pra: 6 };
const MODEL_W = 0.25, MIN_EV = 0.06, PAY = 100 / 110;
const j = async (u: string) => { const r = await fetch(u, { headers: H, signal: AbortSignal.timeout(15000) }); if (!r.ok) throw new Error(`${r.status} ${u}`); return r.json(); };
const mean = (a: number[]) => a.reduce((s, x) => s + x, 0) / a.length;
const sdev = (a: number[]) => { const m = mean(a); return Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / Math.max(1, a.length - 1)); };
function ncdf(x: number) { const t = 1 / (1 + 0.2316419 * Math.abs(x)); const d = 0.3989423 * Math.exp(-x * x / 2); const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274)))); return x > 0 ? 1 - p : p; }

// one player's game log -> per-game values (and minutes) for each stat, newest first
async function log(id: string) {
  const d = await j(`${WEB}/${id}/gamelog`);
  const ix: Record<string, number> = {}; (d.names ?? []).forEach((n: string, i: number) => { ix[n] = i; });
  const season = (d.seasonTypes ?? []).find((s: any) => /regular/i.test(s.displayName ?? ''));
  const rows: { t: number; min: number; v: Record<string, number> }[] = [];
  for (const c of season?.categories ?? []) for (const e of c.events ?? []) {
    const s = e.stats ?? []; const min = Number(s[ix.minutes]); if (!(min > 0)) continue;
    const pts = Number(s[ix.points]), reb = Number(s[ix.totalRebounds]), ast = Number(s[ix.assists]);
    const tpm = Number(String(s[ix['threePointFieldGoalsMade-threePointFieldGoalsAttempted']] ?? '').split('-')[0]);
    if (![pts, reb, ast, tpm].every(Number.isFinite)) continue;
    rows.push({ t: new Date(d.events?.[e.eventId]?.gameDate ?? 0).getTime(), min, v: { pts, reb, ast, tpm, pa: pts + ast, pr: pts + reb, ra: reb + ast, pra: pts + reb + ast } });
  }
  return rows.sort((a, b) => b.t - a.t);
}

Deno.serve(async (req) => {
  const force = new URL(req.url).searchParams.get('force');
  const now = new Date();
  if (!force) { const { data } = await sb.from('nba_board').select('updated_at').order('updated_at', { ascending: false }).limit(1); if (data?.[0] && now.getTime() - new Date(data[0].updated_at).getTime() < 90 * 60_000) return new Response(JSON.stringify({ skipped: 'fresh' })); }
  const { data: gs } = await sb.from('games').select('id,home,away,start_time,spread_home').eq('league', 'nba').eq('state', 'pre').gte('start_time', now.toISOString()).lt('start_time', new Date(now.getTime() + 36 * 3600e3).toISOString());
  const out: any = { games: gs?.length ?? 0, rows: 0, picks: 0, skippedOut: 0, errors: [] as string[] };

  // injury report: player id -> status, and who is out for each team (by team name)
  const injured = new Map<string, string>(); const teamOut = new Map<string, string[]>();
  try {
    const inj = await j(INJ);
    for (const t of inj.injuries ?? []) for (const x of t.injuries ?? []) {
      const id = String(x.athlete?.id ?? (x.athlete?.links ?? []).map((l: any) => String(l.href ?? '').match(/\/id\/(\d+)/)?.[1]).find(Boolean) ?? '');
      const st = String(x.status ?? '');
      if (id) injured.set(id, st);
      if (/^out/i.test(st)) { const a = teamOut.get(t.displayName) ?? []; a.push(x.athlete?.displayName ?? id); teamOut.set(t.displayName, a); }
    }
  } catch (e) { out.errors.push('injuries ' + String(e).slice(0, 80)); }

  // teams that played in the last day and a half, for the back-to-back flag
  const { data: recent } = await sb.from('games').select('home,away,start_time').eq('league', 'nba').eq('state', 'post').gte('start_time', new Date(now.getTime() - 40 * 3600e3).toISOString());

  const lines: any[] = []; const ath = new Set<string>();
  for (const g of gs ?? []) {
    try {
      const seen = new Map<string, any>();
      for (let page = 1; page <= 6; page++) {
        const d = await j(`${CORE}/events/${g.id}/competitions/${g.id}/odds/100/propBets?lang=en&region=us&limit=1000&page=${page}`);
        for (const x of d.items ?? []) {
          const stat = TYPES[String(x.type?.id)]; if (!stat) continue;
          const aid = String(x.athlete?.$ref ?? '').match(/athletes\/(\d+)/)?.[1]; if (!aid) continue;
          const cur = Number(x.current?.target?.value), op = Number(x.open?.target?.value); if (!Number.isFinite(cur)) continue;
          seen.set(`${aid}|${stat}`, { game_id: String(g.id), athlete_id: aid, stat, line: cur, line_open: Number.isFinite(op) ? op : cur, home: g.home, away: g.away, start: g.start_time, spread: g.spread_home });
          ath.add(aid);
        }
        if (page >= (d.pageCount ?? 1)) break;
      }
      lines.push(...seen.values());
    } catch (e) { out.errors.push(String(e).slice(0, 100)); }
  }
  // names, teams and game logs, ten players at a time
  const info = new Map<string, any>(); const ids = [...ath];
  for (let i = 0; i < ids.length; i += 10) {
    await Promise.all(ids.slice(i, i + 10).map(async (id) => {
      try {
        const [lg, a] = await Promise.all([log(id), j(`${WEB}/${id}`).catch(() => null)]);
        info.set(id, { lg, name: a?.athlete?.displayName ?? null, team: a?.athlete?.team?.abbreviation ?? null, teamName: a?.athlete?.team?.displayName ?? null });
      } catch (e) { out.errors.push(`log ${id}: ${String(e).slice(0, 60)}`); }
    }));
  }
  const rows: any[] = [], picks: any[] = [];
  for (const L of lines) {
    const p = info.get(L.athlete_id); if (!p || p.lg.length < 5) continue;
    const status = injured.get(L.athlete_id) ?? null;
    if (status && /^(out|doubtful)/i.test(status)) { out.skippedOut++; continue; } // not expected to play: no prop to price
    const flags: string[] = [];
    if (status) flags.push(`Injury report: ${status}`);
    const vals = p.lg.map((g: any) => g.v[L.stat]);
    const l10 = vals.slice(0, 10), l10m = mean(l10), seasonm = mean(vals);
    let proj = 0.6 * l10m + 0.4 * seasonm;
    const sd = Math.max(FLOOR[L.stat], sdev(vals.slice(0, 15)));
    const team = p.team; const opp = team === L.home ? L.away : team === L.away ? L.home : null;
    // blowout risk: in a lopsided game the starters on both sides sit late, so counting stats run short
    const sp = Number.isFinite(Number(L.spread)) ? Math.abs(Number(L.spread)) : null;
    const cut = sp !== null && sp > 8 ? Math.min(0.10, 0.02 * (sp - 8)) : 0;
    if (cut > 0) { proj *= 1 - cut; flags.push(`Blowout risk (spread ${sp})`); }
    // minutes trend: last 5 against the season
    const mins = p.lg.map((g: any) => g.min), m5 = mean(mins.slice(0, 5)), mS = mean(mins);
    const minDown = p.lg.length >= 8 && m5 < 0.85 * mS;
    if (minDown) flags.push(`Minutes down (${m5.toFixed(0)} last 5 vs ${mS.toFixed(0)} season)`);
    // back-to-back
    const st0 = new Date(L.start).getTime();
    if (team && (recent ?? []).some((r: any) => (r.home === team || r.away === team) && new Date(r.start_time).getTime() > st0 - 30 * 3600e3 && new Date(r.start_time).getTime() < st0 - 4 * 3600e3)) flags.push('Back-to-back');
    const tOut = (teamOut.get(p.teamName) ?? []).filter((n) => n !== p.name).slice(0, 3);
    if (tOut.length) flags.push(`Teammates out: ${tOut.join(', ')}`);
    // the book's line counts most: the model gets 25% of the way from the line to its own projection
    const mu = L.line + MODEL_W * (proj - L.line);
    const pO = 1 - ncdf((L.line - mu) / sd);
    const side = pO >= 0.5 ? 'over' : 'under', pS = side === 'over' ? pO : 1 - pO, ev = pS * PAY - (1 - pS);
    const odd = Math.abs(proj - L.line) > 1.2 * sd;
    if (odd) flags.push('Line far from his form');
    // a teammate being out usually raises his role, which the model can't see, so unders are never picked in that spot
    const pick = !odd && !status && ev >= MIN_EV && !(side === 'over' && (minDown || (sp !== null && sp >= 13))) && !(side === 'under' && tOut.length);
    const row = { game_id: L.game_id, athlete_id: L.athlete_id, stat: L.stat, name: p.name, team, opp, line: L.line, line_open: L.line_open, n: vals.length, l10: +l10m.toFixed(2), season: +seasonm.toFixed(2), sd: +sd.toFixed(2), proj: +proj.toFixed(2), p_over: +pO.toFixed(4), side, p_win: +pS.toFixed(4), ev: +ev.toFixed(4), flags, pick, spread: sp, hits10: l10.filter((v: number) => v > L.line).length, last: l10.slice(0, 6), updated_at: now.toISOString() };
    rows.push(row);
    if (pick) picks.push({ game_id: row.game_id, athlete_id: row.athlete_id, stat: row.stat, name: row.name, team, opp, side, line: row.line, p_win: row.p_win, ev: row.ev, proj: row.proj, flags });
  }
  for (let i = 0; i < rows.length; i += 200) { const { error } = await sb.from('nba_board').upsert(rows.slice(i, i + 200)); if (error) out.errors.push(error.message); }
  // freeze each pick the first time it qualifies; later runs never overwrite it, so the record is what you could have bet
  for (let i = 0; i < picks.length; i += 200) { const { error } = await sb.from('nba_picks').upsert(picks.slice(i, i + 200), { onConflict: 'game_id,athlete_id,stat', ignoreDuplicates: true }); if (error) out.errors.push('picks ' + error.message); }
  await sb.from('nba_board').delete().lt('updated_at', new Date(now.getTime() - 3 * 86400e3).toISOString());
  out.rows = rows.length; out.picks = picks.length;
  return new Response(JSON.stringify(out), { headers: { 'content-type': 'application/json' } });
});
