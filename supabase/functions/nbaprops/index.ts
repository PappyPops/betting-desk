// NBA player props for Slant: DraftKings lines via ESPN's public odds feed, priced against each player's recent ESPN game log.
// Runs on demand (the Slant page calls it when the board is stale); skips itself if it ran in the last 90 minutes unless ?force=1.
import { createClient } from 'npm:@supabase/supabase-js@2';

const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const H = { 'User-Agent': 'BettingDesk/1.0 (personal research)', 'Accept': 'application/json' };
const CORE = 'https://sports.core.api.espn.com/v2/sports/basketball/leagues/nba';
const WEB = 'https://site.web.api.espn.com/apis/common/v3/sports/basketball/nba/athletes';
const TYPES: Record<string, string> = { '1': 'pts', '2': 'ast', '3': 'reb', '4': 'tpm', '87': 'pa', '88': 'pr', '89': 'ra', '90': 'pra' };
const FLOOR: Record<string, number> = { pts: 4, ast: 1.3, reb: 1.8, tpm: 1, pa: 4.5, pr: 5, ra: 2.5, pra: 6 };
const j = async (u: string) => { const r = await fetch(u, { headers: H, signal: AbortSignal.timeout(15000) }); if (!r.ok) throw new Error(`${r.status} ${u}`); return r.json(); };
const mean = (a: number[]) => a.reduce((s, x) => s + x, 0) / a.length;
const sdev = (a: number[]) => { const m = mean(a); return Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / Math.max(1, a.length - 1)); };
function ncdf(x: number) { const t = 1 / (1 + 0.2316419 * Math.abs(x)); const d = 0.3989423 * Math.exp(-x * x / 2); const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274)))); return x > 0 ? 1 - p : p; }

// one player's game log -> per-game values for each stat, newest first
async function log(id: string) {
  const d = await j(`${WEB}/${id}/gamelog`);
  const ix: Record<string, number> = {}; (d.names ?? []).forEach((n: string, i: number) => { ix[n] = i; });
  const season = (d.seasonTypes ?? []).find((s: any) => /regular/i.test(s.displayName ?? ''));
  const rows: { t: number; v: Record<string, number> }[] = [];
  for (const c of season?.categories ?? []) for (const e of c.events ?? []) {
    const s = e.stats ?? []; const min = Number(s[ix.minutes]); if (!(min > 0)) continue;
    const pts = Number(s[ix.points]), reb = Number(s[ix.totalRebounds]), ast = Number(s[ix.assists]);
    const tpm = Number(String(s[ix['threePointFieldGoalsMade-threePointFieldGoalsAttempted']] ?? '').split('-')[0]);
    if (![pts, reb, ast, tpm].every(Number.isFinite)) continue;
    rows.push({ t: new Date(d.events?.[e.eventId]?.gameDate ?? 0).getTime(), v: { pts, reb, ast, tpm, pa: pts + ast, pr: pts + reb, ra: reb + ast, pra: pts + reb + ast } });
  }
  return rows.sort((a, b) => b.t - a.t);
}

Deno.serve(async (req) => {
  const force = new URL(req.url).searchParams.get('force');
  const now = new Date();
  if (!force) { const { data } = await sb.from('nba_board').select('updated_at').order('updated_at', { ascending: false }).limit(1); if (data?.[0] && now.getTime() - new Date(data[0].updated_at).getTime() < 90 * 60_000) return new Response(JSON.stringify({ skipped: 'fresh' })); }
  const { data: gs } = await sb.from('games').select('id,home,away,start_time').eq('league', 'nba').eq('state', 'pre').gte('start_time', now.toISOString()).lt('start_time', new Date(now.getTime() + 36 * 3600e3).toISOString());
  const out: any = { games: gs?.length ?? 0, rows: 0, errors: [] as string[] };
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
          seen.set(`${aid}|${stat}`, { game_id: String(g.id), athlete_id: aid, stat, line: cur, line_open: Number.isFinite(op) ? op : cur, home: g.home, away: g.away });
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
        info.set(id, { lg, name: a?.athlete?.displayName ?? null, team: a?.athlete?.team?.abbreviation ?? null });
      } catch (e) { out.errors.push(`log ${id}: ${String(e).slice(0, 60)}`); }
    }));
  }
  const rows: any[] = [];
  for (const L of lines) {
    const p = info.get(L.athlete_id); if (!p || p.lg.length < 5) continue;
    const vals = p.lg.map((g: any) => g.v[L.stat]);
    const l10 = vals.slice(0, 10), l10m = mean(l10), seasonm = mean(vals);
    const proj = 0.6 * l10m + 0.4 * seasonm;
    const sd = Math.max(FLOOR[L.stat], sdev(vals.slice(0, 15)));
    const pO = 1 - ncdf((L.line - proj) / sd);
    const team = p.team; const opp = team === L.home ? L.away : team === L.away ? L.home : null;
    rows.push({ game_id: L.game_id, athlete_id: L.athlete_id, stat: L.stat, name: p.name, team, opp, line: L.line, line_open: L.line_open, n: vals.length, l10: +l10m.toFixed(2), season: +seasonm.toFixed(2), sd: +sd.toFixed(2), proj: +proj.toFixed(2), p_over: +pO.toFixed(4), hits10: l10.filter((v: number) => v > L.line).length, last: l10.slice(0, 6), updated_at: now.toISOString() });
  }
  for (let i = 0; i < rows.length; i += 200) { const { error } = await sb.from('nba_board').upsert(rows.slice(i, i + 200)); if (error) out.errors.push(error.message); }
  await sb.from('nba_board').delete().lt('updated_at', new Date(now.getTime() - 3 * 86400e3).toISOString());
  out.rows = rows.length;
  return new Response(JSON.stringify(out), { headers: { 'content-type': 'application/json' } });
});
