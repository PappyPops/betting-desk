// Cooking from Scratch: every Louisiana scratch-off still for sale, read from the official prize tables.
// Return per $1, "heat" (are the good prizes lasting longer than the tickets?), real odds of a $500+ prize now,
// and what it costs on average to hit one. Not a tip to buy: every game returns less than it costs.
import { api, esc, pct, seg, onSeg, store, howTo, wireHow, footNote, clearCache } from './core.js?v=202612111451';

const money = (n) => n >= 1e6 ? `$${(n / 1e6).toFixed(n % 1e6 ? 1 : 0)}M` : n >= 1000 ? `$${Math.round(n).toLocaleString()}` : `$${n % 1 ? n.toFixed(2) : n}`;
const cents = (x) => `${Math.round(x * 100)}¢`;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const prizeVal = (p, price) => /ticket/i.test(p) ? price : Number(String(p).replace(/[^0-9.]/g, '')) || 0;
const med = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : null; };

export function analyze(g) {
  const price = Number(g.price);
  const tiers = (g.tiers || []).map((t) => ({ ...t, val: prizeVal(t.prize, price) })).filter((t) => t.val > 0).sort((a, b) => b.val - a.val);
  if (!tiers.length) return null;
  // printed tickets: each tier's count times its odds should land on the same print run; take the middle one
  const printed = med(tiers.filter((t) => t.odds > 0).map((t) => t.total * t.odds));
  // share sold: the small prizes (up to $100, including free tickets) get cashed almost as soon as they're scratched
  const small = tiers.filter((t) => t.val <= 100);
  const sold = small.reduce((a, t) => a + t.claimed, 0) / Math.max(1, small.reduce((a, t) => a + t.total, 0));
  const left = clamp(1 - sold, 0.005, 1), ticketsLeft = printed * left;
  const ev = tiers.reduce((a, t) => a + t.remaining * t.val, 0) / (ticketsLeft * price);
  const evLaunch = tiers.reduce((a, t) => a + t.total * t.val, 0) / (printed * price);
  const big = tiers.filter((t) => t.val >= 500).length ? tiers.filter((t) => t.val >= 500) : [tiers[0]];
  const bigRem = big.reduce((a, t) => a + t.remaining, 0), bigTot = big.reduce((a, t) => a + t.total, 0);
  const heat500 = bigTot ? (bigRem / bigTot) / left : 0;
  const top = tiers[0], topHeat = (top.remaining / top.total) / left;
  const odds500 = bigRem ? ticketsLeft / bigRem : Infinity;
  const ret = clamp((ev - 0.6) / 0.3, 0, 1), heat = clamp((heat500 - 0.6) / 1.2, 0, 1), topLeft = top.remaining / top.total;
  let score = 100 * (0.5 * ret + 0.3 * heat + 0.2 * topLeft);
  if (left < 0.2) score *= 0.6 + 2 * left; // one leftover jackpot on a nearly empty shelf is loud but hard to find
  // what the sub-$500 prizes hand back per ticket, so the cost of chasing a big one can be counted net of them
  const evSmall = tiers.filter((t) => t.val < 500).reduce((a, t) => a + t.remaining * t.val, 0) / ticketsLeft;
  // two independent reads of how much of the book has sold; when they disagree the tickets-left estimate is rough
  const grp = (lo, hi) => { const g = tiers.filter((t) => t.val > lo && t.val <= hi); const tot = g.reduce((a, t) => a + t.total, 0); return tot >= 60 ? g.reduce((a, t) => a + t.claimed, 0) / tot : null; };
  const sA = grp(0, 20), sB = grp(20, 100), rough = sA !== null && sB !== null && Math.abs(sA - sB) > 0.12;
  const tags = [];
  if (sold < 0.25) tags.push('FRESH');
  if (left < 0.15 && top.remaining > 0) tags.push('LONE JACKPOT');
  if (heat500 >= 1.15 && top.remaining > 0) tags.push('SIZZLING'); else if (heat500 < 0.85) tags.push('FADING'); else if (sold >= 0.25) tags.push('ON PACE');
  if (left < 0.25 && bigRem > 0) tags.push('LAST CALL');
  return { g, price, tiers, printed, sold, left, ticketsLeft, ev, evLaunch, big, bigRem, heat500, top, topHeat, topLeft, odds500, score: Math.round(score), tags,
    cost500: price * odds500, evSmall, net500: odds500 * Math.max(0, price - evSmall), rough, loss: price * (1 - ev), bigFloor: big[big.length - 1].val };
}

// chance of at least one $500+ prize when spending `budget` on this game
const hitChance = (a, budget) => 1 - Math.pow(1 - 1 / a.odds500, Math.floor(budget / a.price));

// chance of finishing ahead (winning back more than you spent) with `budget` on one game: a seeded simulation of the unclaimed prize pool
const simCache = new Map();
function sim(a, budget, trials = 3000) {
  const k = Math.floor(budget / a.price); if (k < 1) return null;
  const key = `${a.g.num}|${budget}|${a.ticketsLeft | 0}`; if (simCache.has(key)) return simCache.get(key);
  let seed = (a.g.num * 2654435761) >>> 0;
  const rnd = () => { seed = (seed + 0x6D2B79F5) >>> 0; let t = seed; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  let c = 0; const cum = a.tiers.map((t) => (c += t.remaining / a.ticketsLeft)); const norm = c > 1 ? c : 1;
  let ahead = 0;
  for (let i = 0; i < trials; i++) { let w = 0; for (let j = 0; j < k; j++) { const u = rnd() * norm; if (u >= c) continue; let x = 0; while (cum[x] < u) x++; w += a.tiers[x].val; } if (w > k * a.price) ahead++; }
  const out = { k, ahead: ahead / trials }; simCache.set(key, out); return out;
}

function blurb(a) {
  const t = a.top, shelf = `${t.remaining} of ${t.total} ${money(t.val)} prizes are still unclaimed`;
  const r = `About ${cents(a.ev)} comes back per $1, ${a.ev >= a.evLaunch - 0.005 ? 'versus' : 'under the'} ${cents(a.evLaunch)} ${a.ev >= a.evLaunch - 0.005 ? 'on launch day' : 'it launched with'}.`;
  if (a.tags.includes('LONE JACKPOT')) return `${shelf}, but only about ${pct(a.left, 0)} of the tickets are left, so it’s a lone jackpot on a thin shelf. Jackpot heat is ${a.topHeat.toFixed(2)}×. ${r}`;
  if (a.tags.includes('FRESH')) return `Clean slate. ${shelf} and about ${pct(a.left, 0)} of the book is still out, so the prize pool is close to what was printed. ${r}`;
  if (a.tags.includes('SIZZLING')) return `${shelf} while about ${pct(a.sold, 0)} of the book has sold. $500+ heat is ${a.heat500.toFixed(2)}×: the good prizes are lasting longer than the tickets. ${r}`;
  if (a.tags.includes('FADING')) return `${shelf}, but big prizes are leaving faster than the tickets ($500+ heat ${a.heat500.toFixed(2)}×). ${r}`;
  return `${shelf}. $500+ heat is ${a.heat500.toFixed(2)}×, right around the pace of the tickets. ${r}`;
}

function trend(a, snaps) {
  const s = snaps.filter((x) => x.num === a.g.num).sort((x, y) => x.day.localeCompare(y.day));
  if (s.length < 2) return null;
  const old = analyze({ ...a.g, tiers: s[0].tiers });
  return old ? { days: Math.round((new Date(s[s.length - 1].day) - new Date(s[0].day)) / 86400e3), ev: a.ev - old.ev, heat: a.heat500 - old.heat500, sold: a.sold - old.sold } : null;
}

// how fast the book is selling, from the daily snapshots
function pace(a, snaps) {
  const sn = snaps.filter((x) => x.num === a.g.num).sort((x, y) => x.day.localeCompare(y.day));
  if (sn.length < 2) return null;
  const old = analyze({ ...a.g, tiers: sn[0].tiers }); if (!old) return null;
  const days = Math.max(1, Math.round((new Date(sn[sn.length - 1].day) - new Date(sn[0].day)) / 86400e3));
  const perDay = (a.sold - old.sold) / days;
  return { days, perDay, out: perDay > 0.002 ? a.left / perDay : null, oddsThen: old.odds500 };
}

export async function render(el) {
  const st = { price: store.get('sc:price', 'all'), budget: store.get('sc:budget', 20), open: null };
  el.innerHTML = '<div class="loading">Reading the prize tables…</div>';
  let A = [], snaps = [], meta = {};
  async function load() {
    try {
      const games = await api('lotto_games?select=*&active=eq.true&order=price', { ttl: 600_000 });
      snaps = await api(`lotto_snaps?select=num,day,tiers&day=gte.${new Date(Date.now() - 15 * 86400e3).toISOString().slice(0, 10)}&order=day&limit=2000`, { ttl: 600_000 });
      // only games that still have an unclaimed $500+ prize are worth showing
      const all = games.map(analyze).filter(Boolean);
      A = all.filter((a) => a.tiers.some((t) => t.val >= 500 && t.remaining > 0));
      meta = { n: games.length, hidden: all.length - A.length, upd: games.map((g) => g.source_updated).filter(Boolean).sort().pop(), at: games.map((g) => g.updated_at).sort().pop() };
    } catch (e) { el.innerHTML = `<div class="err">Couldn’t read the board (${esc(e.message)}). Try Refresh.</div>`; return; }
    draw();
  }
  const chip = (t) => `<span class="chip ${t === 'SIZZLING' ? 'gold' : t === 'FADING' ? 'clay' : t === 'LAST CALL' ? 'clay' : t === 'FRESH' ? 'mint' : ''}" style="font-size:10.5px">${t}</span>`;
  function card(a, i, lead) {
    return `<div class="card" data-open="${a.g.num}" style="cursor:pointer">
      <div class="row" style="gap:10px">${a.g.img ? `<img src="${esc(a.g.img)}" alt="" width="64" height="37" loading="lazy" referrerpolicy="no-referrer" onerror="this.style.display='none'" style="border-radius:6px;object-fit:cover">` : ''}
        <div style="flex:1;min-width:0"><div class="dim" style="font-size:12px">${i !== null ? `#${i + 1} · ` : ''}$${a.price} · No. ${a.g.num}</div><div class="disp" style="font-size:19px;line-height:1.15">${esc(a.g.name)}</div></div></div>
      <div style="margin:6px 0">${a.tags.map(chip).join(' ')}</div>
      <div style="font-size:13px">${esc(blurb(a))}</div>
      <div class="grid g4" style="margin-top:10px;text-align:center;gap:6px">
        <div><div class="dim" style="font-size:10.5px">PER $1</div><b class="num">${cents(a.ev)}</b></div>
        <div><div class="dim" style="font-size:10.5px">$500+ HEAT</div><b class="num">${a.heat500.toFixed(2)}×</b></div>
        <div><div class="dim" style="font-size:10.5px">TOP LEFT</div><b class="num">${a.top.remaining}/${a.top.total}</b></div>
        <div><div class="dim" style="font-size:10.5px">${lead === 'odds' ? '$500+ NOW' : 'SCORE'}</div><b class="num">${lead === 'odds' ? (isFinite(a.odds500) ? `1 in ${Math.round(a.odds500).toLocaleString()}` : '—') : a.score}</b></div></div></div>`;
  }
  function detail(a) {
    const tr = trend(a, snaps);
    return `<div class="card hl" style="margin-top:12px" id="sc-detail">
      <div class="row" style="justify-content:space-between"><div><div class="dim" style="font-size:12px">$${a.price} · No. ${a.g.num}${a.g.launch ? ` · launched ${esc(a.g.launch)}` : ''}</div><div class="disp" style="font-size:24px">${esc(a.g.name)}</div></div><button class="btn" data-close>✕</button></div>
      <div class="grid g4" style="margin-top:10px">
        <div class="card stat"><div class="k">Back per $1</div><div class="v num">${cents(a.ev)}</div><div class="s">launch ${cents(a.evLaunch)} · you lose about ${money(a.loss)} a ticket on average</div></div>
        <div class="card stat"><div class="k">$500+ odds now</div><div class="v num" style="font-size:24px">${isFinite(a.odds500) ? `1 in ${Math.round(a.odds500).toLocaleString()}` : '—'}</div><div class="s">${a.bigRem.toLocaleString()} prizes of ${money(a.bigFloor)}+ left</div></div>
        <div class="card stat"><div class="k">Cost to hit one</div><div class="v num" style="font-size:24px">${isFinite(a.cost500) ? money(a.cost500) : '—'}</div><div class="s">average spend per ${money(a.bigFloor)}+ prize; about ${money(a.net500)} after the small prizes you win along the way</div></div>
        <div class="card stat"><div class="k">Book left</div><div class="v num">${pct(a.left, 0)}</div><div class="s">about ${Math.round(a.ticketsLeft).toLocaleString()} of ${Math.round(a.printed).toLocaleString()} tickets</div></div></div>
      <p style="font-size:13.5px;margin:10px 0">Spending <b>$${st.budget}</b> on this game ($${a.price} × ${Math.floor(st.budget / a.price)}): about a <b>${pct(hitChance(a, st.budget), 1)}</b> chance of at least one ${money(a.bigFloor)}+ prize.${tr && tr.days ? ` Over the last ${tr.days} days the return moved ${tr.ev >= 0 ? '+' : '−'}${Math.abs(Math.round(tr.ev * 100))}¢ and $500+ heat ${tr.heat >= 0 ? '+' : '−'}${Math.abs(tr.heat).toFixed(2)}.` : ''}</p>
      <div style="overflow-x:auto"><table class="t"><tr><th>Prize</th><th class="r">Printed</th><th class="r">Left</th><th class="r">Heat</th><th class="r">Odds printed</th><th class="r">Odds now</th></tr>
      ${a.tiers.map((t) => { const h = (t.remaining / t.total) / a.left; const now = t.remaining ? a.ticketsLeft / t.remaining : Infinity; return `<tr><td><b>${/ticket/i.test(t.prize) ? 'Free ticket' : money(t.val)}</b></td><td class="r num">${t.total.toLocaleString()}</td><td class="r num">${t.remaining.toLocaleString()}</td>
        <td class="r num ${h >= 1.15 ? 'mint' : h < 0.85 ? 'clay' : ''}">${h.toFixed(2)}×</td><td class="r num dim">1 in ${t.odds.toLocaleString()}</td><td class="r num">${isFinite(now) ? `1 in ${now >= 100 ? Math.round(now).toLocaleString() : now.toFixed(1)}` : 'gone'}</td></tr>`; }).join('')}</table></div>
      <p class="stamp">Heat above 1.00× (green) means that prize is lasting longer than the tickets; below 0.85× (red) it’s going faster. <a href="${esc(a.g.url)}" target="_blank" rel="noopener">Official prize table</a></p></div>`;
  }
  function draw() {
    const pool = A.filter((a) => st.price === 'all' || String(a.price) === st.price);
    const byScore = [...pool].sort((a, b) => b.score - a.score);
    const shot = [...pool].filter((a) => isFinite(a.odds500)).sort((a, b) => a.odds500 - b.odds500);
    const last = [...pool].filter((a) => a.tags.includes('LAST CALL')).sort((a, b) => b.heat500 - a.heat500);
    const sharp = [...pool].sort((a, b) => b.ev - a.ev)[0];
    const prices = [...new Set(A.map((a) => a.price))].sort((a, b) => a - b);
    const open = st.open ? A.find((a) => a.g.num === st.open) : null;
    const k = (a) => Math.floor(st.budget / a.price);
    const buys = pool.filter((a) => a.price <= st.budget && isFinite(a.odds500)).map((a) => ({ a, p: hitChance(a, st.budget) })).sort((x, y) => y.p - x.p).slice(0, 3).map((o) => ({ ...o, sim: sim(o.a, st.budget), pc: pace(o.a, snaps) }));
    const buyCard = ({ a, p, sim: sm, pc }, hero) => `<div class="card ${hero ? 'hl' : ''}" data-open="${a.g.num}" style="cursor:pointer;${hero ? 'border-color:var(--gold)' : ''}">
      <div class="row" style="gap:10px">${a.g.img ? `<img src="${esc(a.g.img)}" alt="" width="64" height="37" loading="lazy" referrerpolicy="no-referrer" onerror="this.style.display='none'" style="border-radius:6px;object-fit:cover">` : ''}
        <div style="flex:1;min-width:0"><div class="dim" style="font-size:12px">${hero ? 'BEST BUY · ' : ''}$${a.price} × ${k(a)} · No. ${a.g.num}</div><div class="disp" style="font-size:${hero ? 22 : 18}px;line-height:1.15">${esc(a.g.name)}</div></div>
        <div style="text-align:right"><div class="disp mint" style="font-size:${hero ? 26 : 20}px">${pct(p, p < 0.1 ? 1 : 0)}</div><div class="dim" style="font-size:11px">chance of ${money(a.bigFloor)}+</div></div></div>
      <div class="grid g3" style="margin-top:8px;text-align:center;gap:6px">
        <div><div class="dim" style="font-size:10.5px">FINISH AHEAD</div><b class="num">${sm ? pct(sm.ahead, sm.ahead < 0.1 ? 1 : 0) : '—'}</b></div>
        <div><div class="dim" style="font-size:10.5px">$500+ ODDS NOW</div><b class="num">1 in ${Math.round(a.odds500).toLocaleString()}</b></div>
        <div><div class="dim" style="font-size:10.5px">TOP LEFT</div><b class="num">${a.top.remaining}/${a.top.total}</b></div></div>
      <div class="dim" style="font-size:12px;margin-top:6px">${money(a.top.val)} top prize · about ${pct(a.left, 0)} of the book left${pc && pc.out ? ` · selling ${pct(pc.perDay, 1)} a day, gone in about ${Math.round(pc.out)} days` : ''}${a.rough ? ' · <span class="clay">tickets-left estimate is rough</span>' : ''}</div></div>`;
    const bestHtml = `<div class="sec"><h2>What to buy with $${st.budget}</h2><p class="sub">Every game with $500+ prizes still out, ranked by your chance of landing one with this budget on a single game. “Finish ahead” is the chance you win back more than you spent. Both come from the unclaimed prize counts.</p>
      ${buys.length ? `<div class="grid g3">${buys.map((b, i) => buyCard(b, i === 0)).join('')}</div>` : '<div class="card dim">Nothing at this price fits the budget.</div>'}</div>`;
    const movers = pool.map((a) => ({ a, pc: pace(a, snaps) })).filter((o) => o.pc && o.pc.oddsThen && isFinite(o.pc.oddsThen) && isFinite(o.a.odds500) && o.pc.oddsThen / o.a.odds500 >= 1.1).sort((x, y) => y.pc.oddsThen / y.a.odds500 - x.pc.oddsThen / x.a.odds500).slice(0, 3);
    const moversHtml = movers.length ? `<div class="sec"><h2>Getting better</h2><p class="sub">Games whose odds of a $500+ prize improved the most over the snapshots we have, meaning tickets sold while the big prizes stayed out.</p>
      <div class="grid g3">${movers.map(({ a, pc }) => `<div class="card" data-open="${a.g.num}" style="cursor:pointer"><div class="dim" style="font-size:12px">$${a.price} · No. ${a.g.num}</div><div class="disp" style="font-size:18px">${esc(a.g.name)}</div><div style="font-size:13px;margin-top:4px">$500+ odds went from <b>1 in ${Math.round(pc.oddsThen).toLocaleString()}</b> to <b>1 in ${Math.round(a.odds500).toLocaleString()}</b> in ${pc.days} day${pc.days > 1 ? 's' : ''}.</div></div>`).join('')}</div></div>` : '';
    el.innerHTML = `
    <div class="ph"><div><div class="kicker">Louisiana scratch-offs</div><h1>Cooking from Scratch</h1><p>Every scratch-off still for sale, read from the Louisiana Lottery’s own prize tables: what comes back per dollar, whether the big prizes are outlasting the tickets, and the real odds of a $500+ prize right now.</p></div>
      <button class="btn" data-act="refresh">↻ Refresh</button></div>
    <div class="row" style="gap:8px;flex-wrap:wrap;margin-bottom:12px">${seg('price', [['all', 'All'], ...prices.map((p) => [String(p), `$${p}`])], st.price)}
      <span class="row" style="gap:6px;font-size:13px"><span class="dim">Budget</span>${seg('budget', [[10, '$10'], [20, '$20'], [50, '$50'], [100, '$100']].map(([v, l]) => [String(v), l]), String(st.budget))}</span></div>
    ${open ? detail(open) : ''}
    ${bestHtml}
    ${moversHtml}
    ${last.length ? `<div class="sec"><h2>Last call</h2><p class="sub">Almost sold out (under a quarter of the tickets left) but still holding $500+ prizes. These are the ones to grab if a store still has them.</p><div class="grid g3">${last.slice(0, 6).map((a, i) => card(a, i)).join('')}</div></div>` : ''}
    <details style="margin-top:16px"><summary style="cursor:pointer;font-weight:700">All ${pool.length} games, by price</summary>
    ${(st.price === 'all' ? prices : [Number(st.price)]).map((p) => { const rack = byScore.filter((a) => a.price === p); return `<div class="sec"><h2>The $${p} rack</h2>
      <div class="card" style="padding:4px 12px;overflow-x:auto"><table class="t"><tr><th>Game</th><th class="r">Per $1</th><th class="r">$500+ heat</th><th class="r">Top left</th><th class="r">$500+ odds</th><th class="r">Score</th></tr>
      ${rack.map((a) => `<tr data-open="${a.g.num}" style="cursor:pointer"><td><b>${esc(a.g.name)}</b> <span class="dim" style="font-size:12px">No. ${a.g.num}</span><div>${a.tags.map(chip).join(' ')}</div></td><td class="r num">${cents(a.ev)}</td><td class="r num ${a.heat500 >= 1.15 ? 'mint' : a.heat500 < 0.85 ? 'clay' : ''}">${a.heat500.toFixed(2)}×</td><td class="r num">${a.top.remaining}/${a.top.total}</td><td class="r num">${isFinite(a.odds500) ? `1 in ${Math.round(a.odds500).toLocaleString()}` : '—'}</td><td class="r num"><b>${a.score}</b></td></tr>`).join('')}</table></div></div>`; }).join('')}
    </details>
    ${howTo('How the numbers are made', `<ol>
      <li><b>Tickets still out</b> are estimated from the small prizes (up to $100 and free tickets), because those get cashed almost as soon as they’re scratched. If 40% of them are claimed, about 40% of the book has sold. Prizes not yet cashed make this run a little high early on.</li>
      <li><b>Per $1</b> is the prize money still unclaimed divided by the tickets still out, compared with the return printed on launch day. Every game is under $1: on average, scratch-offs lose money.</li>
      <li><b>Heat</b> is how much of a prize tier is left divided by how much of the book is left. 1.00× is exactly on pace; above it, the good prizes are lasting longer than the tickets. $500 and up is the shelf that counts; a game that never pays $500 uses its top prize.</li>
      <li><b>Odds now</b> is tickets still out divided by prizes still unclaimed in that tier. <b>Cost to hit one</b> is those odds times the ticket price.</li>
      <li><b>Chance of a big prize</b> is the odds above, applied to every ticket you can buy with the budget. <b>Finish ahead</b> is a simulation of the unclaimed prize pool (3,000 runs): the share of runs where your winnings beat what you spent. <b>Net cost to hit one</b> subtracts the small prizes you win on the way.</li>
      <li><b>Rough estimate</b> means two independent reads of how much of the book has sold disagree by more than 12 points, so treat the odds as approximate. Sales pace and “getting better” come from our daily snapshots and fill in as they build up.</li>
      <li><b>Plate score</b> blends return (50%), $500+ heat (30%) and top prizes left (20%). A nearly sold-out book is marked down, because one leftover jackpot makes the numbers loud and the ticket hard to find.</li></ol>`, 'sc')}
    <p class="stamp">${meta.n} games read${meta.hidden ? `, ${meta.hidden} hidden because no $500+ prize is left` : ''}${meta.upd ? `; the lottery’s tables were last updated ${esc(meta.upd)}` : ''}. Checked every 6 hours. Trends fill in as daily snapshots build up.</p>
    ${footNote('Prize tables: louisianalottery.com. Not the Louisiana Lottery and not a tip to buy. Scratch-offs return less than they cost on average; a high score means the published prize file looks richer than the pace of sales, not that the next ticket wins.')}`;
    onSeg(el, 'price', (v) => { st.price = v; store.set('sc:price', v); draw(); });
    onSeg(el, 'budget', (v) => { st.budget = Number(v); store.set('sc:budget', st.budget); draw(); });
    el.querySelectorAll('[data-open]').forEach((n) => n.onclick = () => { st.open = Number(n.dataset.open); draw(); el.querySelector('#sc-detail')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); });
    el.querySelector('[data-close]')?.addEventListener('click', () => { st.open = null; draw(); });
    el.querySelector('[data-act=refresh]').onclick = () => { clearCache(); load(); };
    wireHow(el);
  }
  await load();
}
