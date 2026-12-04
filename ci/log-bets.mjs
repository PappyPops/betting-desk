// Runs the same best-bet scoring the Today page uses, in Node, and posts the result to the logbets edge function.
// Scheduled by .github/workflows/log-bets.yml so records and closing-line value don't depend on anyone opening the page.
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const realFetch = globalThis.fetch;
// the Matrix reads its systems file with a relative URL; serve it from disk
globalThis.fetch = async (u, o) => {
  const s = String(u);
  if (!/^https?:/.test(s)) { const body = await readFile(path.join(root, s)); return new Response(body, { status: 200, headers: { 'content-type': 'application/json' } }); }
  return realFetch(u, o);
};
const mem = new Map();
globalThis.localStorage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
globalThis.window = globalThis;

const { SB_URL, SB_KEY } = await import('../js/core.js');
const { bestBets, whyLines } = await import('../js/bets.js');
const { bets, sources } = await bestBets();
const now = Date.now();
const cand = bets.filter((b) => b.tier === 'best' && b.market !== 'teaser' && new Date(b.g.start_time).getTime() - now < 30 * 3600e3 && new Date(b.g.start_time).getTime() > now).sort((a, b) => b.score - a.score)[0] ?? null;
const body = {
  complete: true,
  potd: cand ? { espn_id: cand.gid, market: cand.market, side: cand.side, why: whyLines(cand).join('\n') } : undefined,
  bets: bets.map((b) => ({ espn_id: b.gid, market: b.market, side: b.side, score: b.score.toFixed(4), tier: b.tier, sources: b.srcs.map((x) => x.short).join(', ') })),
};
// refuse to wipe the saved list if scoring returned nothing because a source failed to load
if (!sources.length) { console.error('no sources loaded; not logging'); process.exit(1); }
const r = await realFetch(`${SB_URL}/functions/v1/logbets`, { method: 'POST', headers: { 'content-type': 'application/json', apikey: SB_KEY }, body: JSON.stringify(body) });
console.log(r.status, await r.text(), `bets=${bets.length} best=${bets.filter((b) => b.tier === 'best').length}`, cand ? `potd=${cand.gid}|${cand.market}|${cand.side}` : 'potd=none');
if (!r.ok) process.exit(1);
