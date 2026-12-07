// Prints what Redzone (the page's own code) shows for chosen teams: who's out and how the backfield is ordered.
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const realFetch = globalThis.fetch;
globalThis.fetch = async (u, o) => { const s = String(u); if (!/^https?:/.test(s)) return new Response(await readFile(path.join(root, s)), { status: 200 }); return realFetch(u, o); };
const mem = new Map();
globalThis.localStorage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
globalThis.window = globalThis;
const { redzoneData } = await import('../js/redzone.js');
const D = await redzoneData();
for (const c of D.cards) {
  const ab = [c.g.data.away.abbr, c.g.data.home.abbr];
  if (!ab.some((a) => ['SEA', 'DAL'].includes(a))) continue;
  console.log(`== ${ab.join(' @ ')} (${c.g.state})  Out: ${c.outsList.map((o) => `${o.name}:${o.status}`).join(', ')}`);
  for (const x of c.all.filter((y) => ['RB', 'TE'].includes(y.L.g)).slice(0, 8)) console.log(`  ${x.name} ${x.pos} ${x.team} p=${(x.p * 100).toFixed(0)}% carries=${x.L.eC.toFixed(1)} targets=${x.L.eT.toFixed(1)} depth=${x.depth} ${x.depthNote ?? ''} ${x.status ?? ''}`);
  const names = new Set(c.all.map((y) => y.name));
  console.log('  listed:', ['Jake Ferguson', 'KaVontae Turpin', 'George Holani'].map((n) => `${n}=${names.has(n)}`).join(' '));
  console.log('  top4:', c.top.map((x) => `${x.name} ${(x.p * 100).toFixed(0)}%`).join(', '), '| next:', c.next.map((x) => `${x.name} ${(x.p * 100).toFixed(0)}%`).join(', '));
}
