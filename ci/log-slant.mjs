// Prices every NFL prop with the Slant model (same code as the page) and posts the ones that clear the bar to the nflpicks edge function, which freezes them.
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const realFetch = globalThis.fetch;
globalThis.fetch = async (u, o) => { const s = String(u); if (!/^https?:/.test(s)) return new Response(await readFile(path.join(root, s)), { status: 200 }); return realFetch(u, o); };
const mem = new Map();
globalThis.localStorage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
globalThis.window = globalThis;
const { SB_URL, SB_KEY } = await import('../js/core.js');
const { slantRows, MIN_EV, isPickable } = await import('../js/slant.js');
const rows = await slantRows();
// one pick per player per game: his rushing yards, attempts and combo props are the same bet, and counting them separately turns one bad game into four losses
const best = new Map();
for (const r of rows.filter((r) => r.upcoming && r.ev >= MIN_EV && isPickable(r))) { const k = `${r.p.game_id}|${r.p.athlete_id}`; if (!best.has(k) || r.ev > best.get(k).ev) best.set(k, r); }
const picks = [...best.values()].map((r) => ({ game_id: String(r.p.game_id), athlete_id: String(r.p.athlete_id), stat: r.p.stat, side: r.side, ev: r.ev, p_win: r.pS }));
const dropped = rows.filter((r) => r.upcoming && r.ev >= MIN_EV && !isPickable(r) && !r.status && r.pr?.model > 0 && r.line < 0.35 * r.pr.model);
console.log('dropped as collapsed lines:', dropped.map((r) => `${r.p.athlete_id}:${r.p.stat}:${r.line}vs${r.pr.model.toFixed(0)}`).join(', ') || 'none');
console.log('l10 sample:', rows.filter((r) => r.upcoming && r.pr?.form).slice(0, 3).map((r) => `${r.p.stat} line ${r.line} l10=${(r.pr.form.l10 ?? []).join('/')}`).join(' | '));
if (!rows.length) { console.error('no rows priced; not logging'); process.exit(1); }
const res = await realFetch(`${SB_URL}/functions/v1/nflpicks`, { method: 'POST', headers: { 'content-type': 'application/json', apikey: SB_KEY }, body: JSON.stringify({ picks: picks.slice(0, 400) }) });
console.log(res.status, await res.text(), `rows=${rows.length} qualifying=${picks.length}`);
if (!res.ok) process.exit(1);
