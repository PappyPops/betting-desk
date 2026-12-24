// Best bets: every tool's current reads on the same games, weighted by how each tool has actually done on games
// it hadn't seen yet. A source with no record, or a record under break-even, gets no weight.
import { api, apiAll, games, JUICE_MIN } from './core.js?v=202612241720';
import { matrixData } from './matrix.js?v=202612241720';
import { RESEARCH, BREAK_EVEN } from './research.js?v=202612241720';
import { CUTS, grade as cutGrade } from './linelife.js?v=202612241720';
import { flagNow, loadFlags, gradeFlags, historyNote } from './moves.js?v=202612241720';
import { ratings, project, paintBook, PAINT_PRE_EDGE } from './paintmodel.js?v=202612241720';
import { starsOf } from './stars.js?v=202612241720';

const BE = 110 / 210;
const K = 150; // shrink each record toward break-even as if it had 150 more games at exactly break-even
const median = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : null; };
const MKT = (t) => /^spread/.test(t) ? 'sp' : /^ml/.test(t) ? 'ml' : ['over', 'under'].includes(t) ? 'tot' : null;

// edge = estimated win rate minus break-even, after shrinking toward break-even for sample size
export function edgeOf(w, l, be = BE) { const n = w + l; if (!n) return 0; return (w / n - be) * n / (n + K); }
const roiEdge = (u, n) => n ? (u / n) * n / (n + K) / 2 : 0;
// Sources from the same well count once: Cap'n Cash's sharp stacks are its own 3+ stacks narrowed to winning
// handicappers, so both share a family and a bet takes only the stronger. The strongest family counts in full,
// each other agreeing family a quarter; opposing families subtract, each once.
export function combineScore(srcs, against) {
  const best = (list) => { const m = new Map(); for (const s of list) { const f = s.fam ?? s.id; if (!m.has(f) || s.edge > m.get(f)) m.set(f, s.edge); } return [...m.values()].sort((a, b) => b - a); };
  const es = best(srcs), op = best(against);
  return (es[0] ?? 0) + 0.25 * es.slice(1).reduce((a, x) => a + x, 0) - op.reduce((a, x) => a + x, 0);
}
// The sharp side can't outweigh the plain 3+ stacks until it has 100 graded stacks of its own (26-7 on 33 was most of
// the NFL Picks of the Day, and those picks beat the closing line 3 times and lost to it 6).
export const SHARP_MIN = 100;
export function sharpEdge(w, l, baseEdge) { const e = edgeOf(w, l); return w + l >= SHARP_MIN ? e : Math.min(e, baseEdge ?? 0); }
// A source whose logged bets have lost to the closing line more often than they beat it, on 20+ lines that moved,
// is running on luck: its weight is halved. c = { beat, same, worse } from the source_clv view.
export const CLV_MIN = 20;
export function clvAdjust(src, c) {
  if (!c) return src;
  const out = { ...src, clv: c };
  if (c.beat + c.worse >= CLV_MIN && c.beat < c.worse) { out.edge = src.edge / 2; out.clvCut = true; }
  return out;
} // a moneyline's return, roughly halved into win-rate terms

function gradeFinal(b, g) {
  if (!g || g.state !== 'post' || g.home_score === null) return null;
  const hs = g.home_score, as = g.away_score, ln = Number(b.line);
  if (b.market === 'tot') { const d = hs + as - ln; return d === 0 ? 'P' : (d > 0) === (b.side === 'over') ? 'W' : 'L'; }
  if (b.market === 'ml') return hs === as ? 'P' : (b.side === 'home') === (hs > as) ? 'W' : 'L';
  const m = (b.side === 'home' ? hs - as : as - hs) + ln; return m === 0 ? 'P' : m > 0 ? 'W' : 'L'; // sp and teaser legs
}
// A bet's reasons in plain English, one line per tool that backs it
export function whyLines(b) {
  const rec = (x) => `${x.w}–${x.l}`;
  const lines = b.srcs.map((x) => {
    if (x.id.startsWith('juice-')) { const [, lg] = x.name.match(/^The Juice: (.+?) \(/) ?? [, '']; return x.kind === 'gold'
      ? `Most of the money is on this side while most of the public tickets are on the other. It is this game’s gold read on The Juice; ${lg} gold reads are ${rec(x)} so far.`
      : `Most of the money is on this side while most of the public tickets are on the other. It is a second read on The Juice (the game’s gold read is a different bet); ${lg} second reads are ${rec(x)} so far.`; }
    if (x.id.startsWith('capn-sharp')) return `${x.count ?? 3}+ handicappers who have been winning in this sport are on this side (stacks like it are ${rec(x)}).`;
    if (x.id.startsWith('capn-')) return `${x.count ?? 3} handicappers are on this side (stacks like it are ${rec(x)}).`;
    if (x.id.startsWith('matrix-')) return `It fits situational ideas that are still holding up on new games.`;
    if (x.id.startsWith('cut-')) return `${x.name.replace('Line Life: ', '')}: a rule that held up in both halves of history (${rec(x)} over 2014–2025).`;
    if (x.id === 'moves') return `The line has moved toward this side, a kind of move that is ${rec(x)} so far.`;
    return `${x.name} (${x.note}).`;
  });
  if (b.against?.length) lines.push(`Against it: ${b.against.map((x) => x.short).join(', ')} take the other side.`);
  if (b.paint) { const p = b.paint, rp = `its pregame picks are ${p.w}–${p.l} this season`, pt = p.total.toFixed(1);
    lines.push(Math.abs(p.total - p.line) < PAINT_PRE_EDGE ? `Other tools: In the Paint projects ${pt}, too close to ${p.line} to lean either way (it needs ${PAINT_PRE_EDGE}+ points).`
      : `Other tools: In the Paint projects ${pt}, a lean to the ${p.total > p.line ? 'over' : 'under'} (${(p.total > p.line) === (b.side === 'over') ? 'agrees' : 'disagrees'}), but ${rp}, so it doesn’t count toward the score.`); }
  return lines;
}
export { gradeFinal };
// when scores tie, the bet whose backing has the larger record wins (gold reads before second reads); then the earlier game
const backing = (b) => Math.max(...b.srcs.map((s) => s.w + s.l));
export const byStrength = (a, b) => b.score - a.score || backing(b) - backing(a) || new Date(a.g.start_time) - new Date(b.g.start_time) || String(a.gid).localeCompare(String(b.gid));

export async function bestBets() {
  const now = Date.now();
  const from = new Date(now - 3600e3).toISOString(), to = new Date(now + 8 * 86400e3).toISOString(); // a full NFL week ahead
  const [mx, nfl, cfb, nba, juiceOpen, juiceDone, picks, clvRows] = await Promise.all([
    matrixData(),
    games({ league: 'nfl', from, to }), games({ league: 'cfb', from, to }), games({ league: 'nba', from, to }),
    api(`juice_bets?select=*&locked=eq.false&start_time=gte.${encodeURIComponent(new Date(now).toISOString())}`, { ttl: 60_000 }),
    apiAll('juice_bets?select=*&locked=eq.true&order=start_time.desc', { ttl: 300_000 }),
    apiAll(`expert_picks?select=*&starts_at=gte.${encodeURIComponent(new Date(now - 45 * 86400e3).toISOString())}&order=starts_at.asc,id.asc`, { ttl: 300_000 }),
    api('source_clv?select=*', { ttl: 600_000 }).catch(() => []),
  ]);
  const clvBy = new Map((clvRows ?? []).map((r) => [r.short, r]));
  const G = new Map([...nfl, ...cfb, ...nba].map((g) => [String(g.id), g]));
  const pre = (id) => { const g = G.get(String(id)); return g && g.state === 'pre' && new Date(g.start_time).getTime() > now ? g : null; };
  const sources = []; // each: { id, name, short, w, l, edge, note, kind }
  const reads = [];   // each: { gid, market, side, src }
  const add = (src, gid, market, side) => { if (src.edge > 0 && pre(gid)) reads.push({ gid: String(gid), market, side, src }); };

  // 1. Research systems, judged only on seasons after they were published
  for (const r of RESEARCH.filter((x) => x.league === 'NFL' && x.after)) {
    const a = r.after;
    const edge = r.kind === 'moneyline' ? roiEdge(a.u, a.n) : edgeOf(a.w, a.l, BREAK_EVEN[r.kind]);
    const src = { id: r.id, name: r.name, short: r.cite.split(',')[0], w: a.w, l: a.l, edge, kind: r.kind, note: `since published ${a.w}–${a.l}` };
    sources.push(src);
    for (const g of mx.upcoming.NFL) { const m = r.pick(g); if (m) add(src, g.espn, m.kind === 'teaser' ? 'teaser' : m.kind === 'total' ? 'tot' : m.kind === 'moneyline' ? 'ml' : 'sp', m.side); }
  }
  // 2. Matrix: only independent ideas that are holding up on new games, judged on the frozen forward record (not system counts)
  {
    const f = mx.fwd, src = { id: 'matrix-fwd', name: 'Matrix validated ideas', short: 'Matrix', w: f.w, l: f.l, edge: edgeOf(f.w, f.l), note: `frozen plays ${f.w}–${f.l}` };
    sources.push(src);
    for (const lg of ['NFL', 'NCAAF']) for (const { g, angleHits } of mx.boards[lg]) for (const h of angleHits) {
      const n = h.angles.filter((a) => a.status === 'Holding').length; if (!n) continue;
      add({ ...src, count: n }, g.espn ?? g.id, h.kind === 'moneyline' ? 'ml' : h.kind === 'total' ? 'tot' : 'sp', h.side);
    }
  }
  // 3. Line Life totals rules that held on both halves of history; weighted on 2014–2025
  {
    const done = mx.hist.games.filter((g) => g.done && g.total_line !== null && g.game_type === 'REG');
    const A = done.filter((g) => g.season <= 2013), B = done.filter((g) => g.season >= 2014 && g.season <= 2025);
    for (const c of CUTS) {
      const a = cutGrade(A.filter(c.test), c.side), b = cutGrade(B.filter(c.test), c.side);
      if (!(a.pct > 0.524 && b.pct > 0.524 && a.w + a.l >= 60 && b.w + b.l >= 60)) continue;
      const src = { id: `cut-${c.id}`, name: `Line Life: ${c.name}`, short: 'Line Life', w: b.w, l: b.l, edge: edgeOf(b.w, b.l), note: `2014–2025 ${b.w}–${b.l}` };
      sources.push(src);
      for (const h of mx.hist.games.filter((x) => x.season === 2026 && !x.done && x.espn)) {
        const live = pre(h.espn); if (!live || live.total === null) continue;
        if (c.test({ ...h, total_line: Number(live.total) })) add(src, h.espn, 'tot', c.side);
      }
    }
  }
  // 4. The Juice: money against tickets, judged on every read it has locked so far
  {
    const rec = new Map(); // judged per sport and market: a winning kind shouldn't lend its record to a losing one
    const bump = (k, r) => { const x = rec.get(k) ?? { w: 0, l: 0 }; if (r === 'W') x.w++; else if (r === 'L') x.l++; rec.set(k, x); };
    const ids = [...new Set(juiceDone.map((b) => b.espn_id).filter(Boolean))];
    const fin = new Map();
    for (let i = 0; i < ids.length; i += 150) for (const g of await api(`games?select=id,state,home_score,away_score&id=in.(${ids.slice(i, i + 150).join(',')})`, { ttl: 600_000 })) fin.set(String(g.id), g);
    const side = (b) => b.market === 'tot' ? (b.side === 'a' ? 'over' : 'under') : b.side === 'a' ? 'away' : 'home';
    for (const b of juiceDone) { if (b.market === 'ml') continue; const r = gradeFinal({ market: b.market, side: side(b), line: b.line }, fin.get(String(b.espn_id))); bump(`${b.league}|${b.market}|${b.is_top ? 'gold' : 'second'}`, r); }
    const GN = { nfl: 'NFL', cfb: 'college', nba: 'NBA' }, MN = { sp: 'sides', tot: 'totals' };
    const srcs = new Map();
    // a game's gold read (its strongest) and its second reads are different kinds, each judged on its own record (as on The Juice page)
    for (const [k, { w, l }] of rec) { const [lg, mk, kind] = k.split('|'); const src = { id: `juice-${k}`, name: `The Juice: ${GN[lg] ?? lg} ${MN[mk] ?? mk} (${kind} reads)`, short: 'The Juice', kind, w, l, edge: edgeOf(w, l), note: `${GN[lg] ?? lg} ${MN[mk] ?? mk} ${kind} reads ${w}–${l}` }; srcs.set(k, src); sources.push(src); }
    // only reads on games with enough bets to trust the split (see JUICE_MIN)
    const vol = new Map();
    const aids = [...new Set(juiceOpen.map((b) => b.action_id))];
    for (let i = 0; i < aids.length; i += 150) for (const s of await api(`splits_latest?select=action_id,num_bets&action_id=in.(${aids.slice(i, i + 150).join(',')})`, { ttl: 60_000 })) vol.set(String(s.action_id), s.num_bets ?? 0);
    for (const b of juiceOpen) if (b.market !== 'ml' && (vol.get(String(b.action_id)) ?? 0) >= JUICE_MIN.play) { const src = srcs.get(`${b.league}|${b.market}|${b.is_top ? 'gold' : 'second'}`); if (src) add(src, b.espn_id, b.market, side(b)); }
  }
  // 5. Cap'n Cash: three or more handicappers on the same side, judged on settled stacks
  {
    const full = picks.filter((k) => k.espn_id && k.source !== 'espn' && !/\((1H|2H|1Q|2Q|3Q|4Q|1P|2P|3P)\)/i.test(k.play || ''));
    const stacks = (list) => { const m = new Map(); for (const k of list) { const mk = MKT(k.type); if (!mk || !k.side) continue; const key = `${k.espn_id}|${mk}|${k.side}`; if (!m.has(key)) m.set(key, { gid: k.espn_id, mk, side: k.side, league: k.league, picks: [] }); const s = m.get(key); if (!s.picks.some((x) => x.expert_id === k.expert_id)) s.picks.push(k); } return [...m.values()].filter((s) => s.picks.length >= 3); };
    const rec = new Map();
    for (const s of stacks(full.filter((k) => k.status === 'settled'))) { const mv = median(s.picks.map((x) => Number(x.value))); const p = s.picks.find((x) => Number(x.value) === mv) ?? s.picks[0]; const x = rec.get(s.league) ?? { w: 0, l: 0 }; if (p.result === 'win') x.w++; else if (p.result === 'loss') x.l++; rec.set(s.league, x); }
    const GN = { nfl: 'NFL', cfb: 'college', nba: 'NBA', cbb: 'college hoops' }, srcs = new Map();
    for (const [lg, { w, l }] of rec) { const src = { id: `capn-${lg}`, fam: `capn-${lg}`, name: `Cap’n Cash ${GN[lg] ?? lg}: 3+ handicappers agree`, short: 'Cap’n Cash', w, l, edge: edgeOf(w, l), note: `${GN[lg] ?? lg} settled stacks ${w}–${l}` }; srcs.set(lg, src); sources.push(src); }
    for (const s of stacks(full.filter((k) => k.status !== 'settled'))) if (s.mk !== 'ml') { const src = srcs.get(s.league); if (src) add({ ...src, count: s.picks.length }, s.gid, s.mk, s.side); }
    // Sharp stacks: the same idea, but only when the handicappers on the side have each been winning in THIS sport.
    // Each handicapper's skill is their record in the league (pulled toward break-even). When grading an old stack, that pick is left out of its own handicapper's record so a result can't vouch for itself.
    const cap = new Map();
    for (const k of full) { if (k.status !== 'settled' || !['win', 'loss'].includes(k.result)) continue; const key = `${k.expert_id}|${k.league}`; const x = cap.get(key) ?? { w: 0, l: 0 }; if (k.result === 'win') x.w++; else x.l++; cap.set(key, x); }
    const skill = (p, own) => { const x = cap.get(`${p.expert_id}|${p.league}`) ?? { w: 0, l: 0 }; const w = x.w - (own && p.result === 'win' ? 1 : 0), l = x.l - (own && p.result === 'loss' ? 1 : 0); return (w + 0.524 * 25) / (w + l + 25); };
    const SHARP = 0.535, sharpRec = new Map();
    for (const s of stacks(full.filter((k) => k.status === 'settled'))) {
      if (s.picks.reduce((a, p) => a + skill(p, true), 0) / s.picks.length < SHARP) continue;
      const mv = median(s.picks.map((x) => Number(x.value))); const p = s.picks.find((x) => Number(x.value) === mv) ?? s.picks[0];
      const x = sharpRec.get(s.league) ?? { w: 0, l: 0 }; if (p.result === 'win') x.w++; else if (p.result === 'loss') x.l++; sharpRec.set(s.league, x);
    }
    const sharpSrc = new Map();
    for (const [lg, { w, l }] of sharpRec) { const src = { id: `capn-sharp-${lg}`, fam: `capn-${lg}`, name: `Cap’n Cash ${GN[lg] ?? lg}: handicappers who are winning in this sport agree`, short: 'Cap’n Cash (sharp)', w, l, edge: sharpEdge(w, l, srcs.get(lg)?.edge), capped: w + l < SHARP_MIN && edgeOf(w, l) > (srcs.get(lg)?.edge ?? 0), note: `${GN[lg] ?? lg} sharp stacks ${w}–${l}` }; sharpSrc.set(lg, src); sources.push(src); }
    for (const s of stacks(full.filter((k) => k.status !== 'settled'))) if (s.mk !== 'ml') { const src = sharpSrc.get(s.league); if (src && s.picks.reduce((a, p) => a + skill(p, false), 0) / s.picks.length >= SHARP) add({ ...src, count: s.picks.length }, s.gid, s.mk, s.side); }
  }

  // 6. Line Life move flags, judged on every frozen flag since line history started
  {
    const recent = (await Promise.all(['nfl', 'cfb', 'nba'].map((lg) => games({ league: lg, from: '2026-11-16', ttl: 300_000 })))).flat();
    const r = gradeFlags(await loadFlags(recent)).all ?? { w: 0, l: 0 };
    const src = { id: 'moves', name: 'Line Life: line moved toward this side', short: 'Line Life', w: r.w, l: r.l, edge: edgeOf(r.w, r.l), note: `flags so far ${r.w}–${r.l}` };
    sources.push(src);
    for (const g of G.values()) if (pre(g.id)) for (const f of flagNow(g)) if (historyNote(g.league, f)?.tone !== 'clay') add(src, g.id, f.mk, f.side);
  }

  // combine: the strongest source counts in full, each extra agreeing source a quarter, opposing sources subtract
  const opp = { home: 'away', away: 'home', over: 'under', under: 'over' };
  const byKey = new Map();
  for (const r of reads) { const k = `${r.gid}|${r.market}|${r.side}`; if (!byKey.has(k)) byKey.set(k, { gid: r.gid, market: r.market, side: r.side, srcs: [] }); const b = byKey.get(k); if (!b.srcs.some((s) => s.id === r.src.id)) b.srcs.push(clvAdjust(r.src, clvBy.get(r.src.short))); }
  const out = [];
  for (const b of byKey.values()) {
    const g = pre(b.gid); if (!g) continue;
    const against = byKey.get(`${b.gid}|${b.market === 'teaser' ? 'sp' : b.market}|${opp[b.side]}`)?.srcs ?? [];
    const score = combineScore(b.srcs, against);
    if (score < 0.01) continue;
    const ln = b.market === 'tot' ? Number(g.total) : b.market === 'ml' ? (b.side === 'home' ? g.ml_home : g.ml_away) : g.spread_home === null ? null : (b.side === 'home' ? Number(g.spread_home) : -Number(g.spread_home)) + (b.market === 'teaser' ? 6 : 0);
    if (ln === null || ln === undefined || Number.isNaN(ln)) continue;
    const nb = { ...b, g, line: ln, score, against, be: b.market === 'teaser' ? BREAK_EVEN.teaser : BE, tier: score >= 0.025 ? 'best' : 'lean' };
    nb.stars = starsOf(nb);
    out.push(nb);
  }
  out.sort(byStrength);
  // In the Paint's pregame projection beside every NBA total, so Today can say what it thinks (it has no winning record, so no weight)
  if (out.some((b) => b.g.league === 'nba' && b.market === 'tot')) {
    const finals = (await games({ league: 'nba', from: '2026-10-01', ttl: 300_000 })).filter((g) => g.state === 'post' && g.home_score !== null).sort((a, b) => new Date(a.start_time) - new Date(b.start_time));
    const rt = ratings(finals, now), book = paintBook(finals);
    for (const b of out) if (b.g.league === 'nba' && b.market === 'tot') { const pr = project(rt, b.g.home, b.g.away); if (pr) b.paint = { total: pr.total, line: b.line, ...book }; }
  }
  // the weights table shows each source as it was actually used: CLV cut and sharp cap noted
  const shown = sources.map((x) => { const y = clvAdjust(x, clvBy.get(x.short));
    const extra = [y.capped ? `capped at the 3+ stack weight until ${SHARP_MIN} graded` : '', y.clvCut ? `lost to the closing line ${y.clv.worse}–${y.clv.beat}, weight halved` : ''].filter(Boolean).join('; ');
    return extra ? { ...y, note: `${y.note} · ${extra}` } : y; });
  return { bets: out, sources: shown.sort((a, b) => b.edge - a.edge) };
}
