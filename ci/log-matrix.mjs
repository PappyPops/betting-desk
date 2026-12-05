// Freezes Matrix plays from ideas that are Holding or Unproven (never Failed) before kickoff, so the forward record is honest.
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
const { matrixData } = await import('../js/matrix.js');
const M = await matrixData();
const picks = [];
for (const lg of ['NFL', 'NCAAF']) for (const { g, angleHits } of M.boards[lg]) for (const h of angleHits) {
  const ok = h.angles.filter((a) => a.status !== 'Failed'); if (!ok.length) continue;
  picks.push({ game_id: String(g.espn ?? g.id), kind: h.kind, side: h.side, league: lg, label: h.label, n_angles: ok.length, angles: ok.map((a) => `${a.status}: ${a.name}`).join(' | ') });
}
const r = await realFetch(`${SB_URL}/functions/v1/matrixpicks`, { method: 'POST', headers: { 'content-type': 'application/json', apikey: SB_KEY }, body: JSON.stringify({ picks }) });
console.log(r.status, await r.text(), `candidates=${picks.length}`, `angles=${M.angles.length}`, M.angles.reduce((o, a) => (o[a.status] = (o[a.status] || 0) + 1, o), {}));
if (!r.ok) process.exit(1);
