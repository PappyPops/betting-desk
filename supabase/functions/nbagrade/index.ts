// Grades frozen NBA Slant picks against ESPN's final box scores. A player who didn't play is a void (V), not a loss.
import { createClient } from 'npm:@supabase/supabase-js@2';

const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const H = { 'User-Agent': 'BettingDesk/1.0 (personal research)', 'Accept': 'application/json' };
const SUM = 'https://site.api.espn.com/apis/site/v2/sports/basketball/nba/summary?event=';
const j = async (u: string) => { const r = await fetch(u, { headers: H, signal: AbortSignal.timeout(15000) }); if (!r.ok) throw new Error(`${r.status} ${u}`); return r.json(); };
const val = (b: any, stat: string) => ({ pts: b.pts, reb: b.reb, ast: b.ast, tpm: b.tpm, pa: b.pts + b.ast, pr: b.pts + b.reb, ra: b.reb + b.ast, pra: b.pts + b.reb + b.ast } as Record<string, number>)[stat];

Deno.serve(async () => {
  const { data: open } = await sb.from('nba_picks').select('*').is('result', null);
  const out: any = { open: open?.length ?? 0, graded: 0, voids: 0, errors: [] as string[] };
  const ids = [...new Set((open ?? []).map((p: any) => p.game_id))];
  if (!ids.length) return new Response(JSON.stringify(out));
  const { data: gs } = await sb.from('games').select('id').in('id', ids).eq('state', 'post');
  for (const g of gs ?? []) {
    try {
      const sum = await j(SUM + g.id);
      const box = new Map<string, any>(); let seen = 0;
      for (const t of sum.boxscore?.players ?? []) {
        const st = t.statistics?.[0]; const names: string[] = st?.names ?? []; const ix = (n: string) => names.indexOf(n);
        for (const a of st?.athletes ?? []) {
          seen++; const s = a.stats ?? []; if (!s.length || a.didNotPlay) continue;
          const min = Number(s[ix('MIN')]); if (!(min > 0)) continue;
          box.set(String(a.athlete?.id), { pts: Number(s[ix('PTS')]), reb: Number(s[ix('REB')]), ast: Number(s[ix('AST')]), tpm: Number(String(s[ix('3PT')] ?? '').split('-')[0]) });
        }
      }
      if (!seen) continue; // no box score yet: try again next run
      for (const p of (open ?? []).filter((x: any) => x.game_id === g.id)) {
        const b = box.get(String(p.athlete_id));
        let result = 'V', actual: number | null = null;
        if (b) { actual = val(b, p.stat); result = actual === Number(p.line) ? 'P' : (actual > Number(p.line)) === (p.side === 'over') ? 'W' : 'L'; }
        const { error } = await sb.from('nba_picks').update({ result, actual, graded_at: new Date().toISOString() }).eq('game_id', p.game_id).eq('athlete_id', p.athlete_id).eq('stat', p.stat);
        if (error) out.errors.push(error.message); else { out.graded++; if (result === 'V') out.voids++; }
      }
    } catch (e) { out.errors.push(String(e).slice(0, 100)); }
  }
  return new Response(JSON.stringify(out), { headers: { 'content-type': 'application/json' } });
});
