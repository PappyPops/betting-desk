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
const picks = rows.filter((r) => r.upcoming && r.ev >= MIN_EV && isPickable(r)).map((r) => ({ game_id: String(r.p.game_id), athlete_id: String(r.p.athlete_id), stat: r.p.stat, side: r.side, ev: r.ev, p_win: r.pS }));
if (!rows.length) { console.error('no rows priced; not logging'); process.exit(1); }
const res = await realFetch(`${SB_URL}/functions/v1/nflpicks`, { method: 'POST', headers: { 'content-type': 'application/json', apikey: SB_KEY }, body: JSON.stringify({ picks: picks.slice(0, 400) }) });
console.log(res.status, await res.text(), `rows=${rows.length} qualifying=${picks.length}`);
if (!res.ok) process.exit(1);
