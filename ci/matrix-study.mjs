// Does the number of Matrix systems agreeing on a game predict the result? Uses only games played after the systems were found.
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const realFetch = globalThis.fetch;
globalThis.fetch = async (u, o) => { const s = String(u); if (!/^https?:/.test(s)) return new Response(await readFile(path.join(root, s)), { status: 200 }); return realFetch(u, o); };
const mem = new Map();
globalThis.localStorage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
globalThis.window = globalThis;
const { matrixData } = await import('../js/matrix.js');
const M = await matrixData();
const BUCKETS = [[1, 1], [2, 3], [4, 6], [7, 12], [13, 25], [26, 999]];
const bk = (n) => BUCKETS.find(([a, b]) => n >= a && n <= b);
const lab = ([a, b]) => b === 999 ? `${a}+` : a === b ? `${a}` : `${a}-${b}`;
function study(league, only) {
  const games = new Map(); // game id -> Map(side key -> {n, gr, kind})
  for (const s of M.systems.filter((x) => x.league === league && (!only || only(s = x)))) {
    for (const { g, m, gr } of s.since.games) {
      const key = `${m.kind}|${m.side}`; let G = games.get(g.id); if (!G) games.set(g.id, G = new Map());
      let e = G.get(key); if (!e) G.set(key, e = { n: 0, gr, kind: m.kind }); e.n++;
    }
  }
  const out = new Map(); for (const b of BUCKETS) out.set(lab(b), { w: 0, l: 0, p: 0 });
  const edge = { 'systems all agree (no opposing system)': { w: 0, l: 0, p: 0 }, 'systems split (some on the other side)': { w: 0, l: 0, p: 0 } };
  let gamesN = 0;
  for (const G of games.values()) {
    const entries = [...G.values()].sort((a, b) => b.n - a.n); const top = entries[0];
    const opposed = entries.filter((e) => e !== top && e.kind === top.kind).length > 0 && entries.some((e) => e !== top && e.n > 0 && e.kind === top.kind);
    const r = out.get(lab(bk(top.n))); const k = top.gr === 'win' ? 'w' : top.gr === 'loss' ? 'l' : 'p'; r[k]++;
    edge[opposed ? 'systems split (some on the other side)' : 'systems all agree (no opposing system)'][k]++; gamesN++;
  }
  return { gamesN, out, edge };
}
const fmt = (r) => `${r.w}-${r.l}${r.p ? '-' + r.p : ''} ${r.w + r.l ? (100 * r.w / (r.w + r.l)).toFixed(1) + '%' : '—'}`;
for (const [name, only] of [['ALL SYSTEMS', null], ['BADGED (qualified) ONLY', (s) => s.qualified]]) {
  for (const lg of ['NFL', 'NCAAF']) {
    const { gamesN, out, edge } = study(lg, only);
    console.log(`\n== ${name} · ${lg} · ${gamesN} games with at least one system, top pick by system count ==`);
    for (const [k, r] of out) console.log(`  ${k.padEnd(6)} systems on the top pick: ${fmt(r)}`);
    for (const [k, r] of Object.entries(edge)) console.log(`  ${k}: ${fmt(r)}`);
  }
}
const tot = { w: 0, l: 0, p: 0 }; for (const s of M.systems) { tot.w += s.since.w; tot.l += s.since.l; tot.p += s.since.p; }
console.log('\nEvery system hit counted separately:', fmt(tot), '| systems', M.systems.length, '| badged', M.systems.filter((s) => s.qualified).length);
