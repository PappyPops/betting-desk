// Redzone FIRST history: for every finished NFL game, who scored its first touchdown, and which of those was the
// first touchdown of the whole day (earliest kickoff window, earliest game clock). Only looks at games it hasn't
// saved yet, so a daily run is a handful of requests (see supabase/cron.sql).
import { createClient } from 'npm:@supabase/supabase-js@2';

const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const H = { 'User-Agent': 'BettingDesk/1.0 (personal research)', 'Accept': 'application/json' };
const etDay = (iso: string) => new Date(iso).toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
// "Nico Collins 42 Yd pass from C.J. Stroud (kick)" -> "Nico Collins"
const scorerOf = (t: string) => String(t || '').replace(/\s+\d+\s+(Yd|Yard|Yds)\b.*$/i, '').replace(/\s+(Fumble|Interception|Punt|Kickoff|Blocked).*$/i, '').trim();
const secs = (c: string) => { const [m, s] = String(c ?? '0:0').split(':'); return (Number(m) || 0) * 60 + (Number(s) || 0); };

Deno.serve(async () => {
  const { data: games } = await sb.from('games').select('id,start_time').eq('league', 'nfl').eq('state', 'post').order('start_time');
  const { data: done } = await sb.from('first_tds').select('game_id');
  const have = new Set((done ?? []).map((r: any) => r.game_id));
  const todo = (games ?? []).filter((g: any) => !have.has(String(g.id))).slice(0, 40);
  const rows: any[] = [];
  for (let i = 0; i < todo.length; i += 8) {
    await Promise.all(todo.slice(i, i + 8).map(async (g: any) => {
      try {
        const r = await fetch(`https://site.api.espn.com/apis/site/v2/sports/football/nfl/summary?event=${g.id}`, { headers: H, signal: AbortSignal.timeout(15000) });
        if (!r.ok) return;
        const j = await r.json();
        const tds = (j.scoringPlays ?? []).filter((p: any) => /touchdown/i.test(p.type?.text ?? '') || /\bTD\b/.test(p.text ?? ''));
        const f = tds[0];
        rows.push({ game_id: String(g.id), start_time: g.start_time, day: etDay(g.start_time), player: f ? scorerOf(f.text) : null, team: f?.team?.abbreviation ?? null,
          period: f?.period?.number ?? null, clock: f?.clock?.displayValue ?? null, elapsed: f ? ((f.period?.number ?? 1) - 1) * 900 + (900 - secs(f.clock?.displayValue)) : null, day_first: false });
      } catch { /* try again next run */ }
    }));
  }
  if (rows.length) await sb.from('first_tds').upsert(rows, { onConflict: 'game_id' });
  // first TD of each day: earliest kickoff window, then the least game time played
  const days = [...new Set(rows.map((r) => r.day))];
  for (const d of days) {
    const { data: all } = await sb.from('first_tds').select('*').eq('day', d);
    if (!all?.length) continue;
    const t0 = Math.min(...all.map((r: any) => Date.parse(r.start_time)));
    const early = all.filter((r: any) => Date.parse(r.start_time) - t0 < 20 * 60e3 && r.player && r.elapsed !== null);
    const win = early.sort((a: any, b: any) => a.elapsed - b.elapsed)[0];
    await sb.from('first_tds').update({ day_first: false }).eq('day', d);
    if (win) await sb.from('first_tds').update({ day_first: true }).eq('game_id', win.game_id);
  }
  return new Response(JSON.stringify({ processed: rows.length, remaining: Math.max(0, (games ?? []).filter((g: any) => !have.has(String(g.id))).length - rows.length) }), { headers: { 'content-type': 'application/json' } });
});
