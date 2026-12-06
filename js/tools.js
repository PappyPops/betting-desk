// Betting Tools: small calculators that need no data feed. First up: the parlay round robin calculator.
// Math is exact: every parlay in the round robin is a bet, and every win/lose pattern of the legs (2^n of them)
// is enumerated, so "what does it pay if exactly these legs hit" is a real number, not an estimate.
import { esc, seg, onSeg, store, howTo, wireHow, footNote } from './core.js?v=202612061831';
import { decOf, amOf } from './rr.js?v=202612061831';

const MAXN = 10;
const money = (v) => (v < 0 ? '−' : '') + '$' + Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const signed = (v) => (v >= 0.005 ? '+' : v <= -0.005 ? '−' : '') + '$' + Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const pop = (m) => { let c = 0; while (m) { c += m & 1; m >>= 1; } return c; };
const choose = (n, k) => { let r = 1; for (let i = 1; i <= k; i++) r = r * (n - k + i) / i; return Math.round(r); };

function combos(n, k) {
  const out = [];
  const rec = (start, left, mask) => { if (!left) { out.push(mask); return; } for (let i = start; i <= n - left; i++) rec(i + 1, left - 1, mask | (1 << i)); };
  rec(0, k, 0); return out;
}

// Odds text in the chosen format -> decimal odds, or null when it isn't a usable price yet.
function parseOdds(s, fmt) {
  const t = String(s ?? '').trim(); if (!t) return null;
  if (fmt === 'decimal') { const v = Number(t); return Number.isFinite(v) && v > 1 ? v : null; }
  const v = Number(t.replace(/[^0-9+\-.]/g, '')); return Number.isFinite(v) && Math.abs(v) >= 100 ? decOf(v) : null;
}
const showOdds = (dec, fmt) => fmt === 'decimal' ? String(+dec.toFixed(3)) : (() => { const a = amOf(dec); return a > 0 ? `+${a}` : String(a); })();

// decs: decimal odds per leg (a pushed leg is 1.0). sizes: parlay sizes in the round robin. per: dollars per bet.
// Returns every win/lose pattern: which legs hit, how many tickets cash, what comes back and the profit.
function evaluate(decs, sizes, per) {
  const n = decs.length;
  const bets = sizes.flatMap((k) => k >= 1 && k <= n ? combos(n, k) : []);
  const prods = bets.map((b) => { let x = 1; for (let i = 0; i < n; i++) if (b & (1 << i)) x *= decs[i]; return x * per; });
  const cost = bets.length * per, rows = [];
  for (let w = 0; w < 1 << n; w++) {
    let pay = 0, cash = 0;
    for (let j = 0; j < bets.length; j++) if ((bets[j] & w) === bets[j]) { pay += prods[j]; cash++; }
    rows.push({ mask: w, hits: pop(w), cash, pay, profit: pay - cost });
  }
  return { n, nb: bets.length, cost, rows };
}

// fewest winners that can possibly profit (best case) and fewest that always profit (every pattern with that many)
function breakeven(res) {
  const by = Array.from({ length: res.n + 1 }, () => []);
  for (const r of res.rows) by[r.hits].push(r.profit);
  let can = null, always = null;
  for (let k = 0; k <= res.n; k++) if (by[k].some((p) => p > 0.004)) { can = k; break; }
  for (let k = res.n; k >= 0; k--) { if (by[k].length && by[k].every((p) => p > 0.004)) always = k; else break; }
  return { can, always };
}

const sizesFor = (size, smaller) => smaller === 'yes' ? Array.from({ length: Math.max(0, size - 1) }, (_, i) => i + 2) : [size];
const DEFAULT = { fmt: 'american', n: 4, size: 2, smaller: 'no', stakeType: 'bet', amount: 10, hf: 'all', all: false,
  legs: [{ o: 'W', a: '-110', t: '' }, { o: 'W', a: '+120', t: '' }, { o: 'W', a: '-130', t: '' }, { o: 'W', a: '+150', t: '' }] };

export async function render(el) {
  const S = { ...DEFAULT, ...store.get('bt:rr', {}) };
  if (!Array.isArray(S.legs) || !S.legs.length) S.legs = DEFAULT.legs.map((l) => ({ ...l }));
  const save = () => store.set('bt:rr', { ...S, all: false });
  const fit = () => {
    S.n = Math.max(2, Math.min(MAXN, Math.round(S.n) || 2));
    while (S.legs.length < S.n) S.legs.push({ o: 'W', a: '', t: '' });
    S.legs.length = S.n;
    S.size = Math.max(2, Math.min(S.n, Math.round(S.size) || 2));
  };

  function draw() {
    fit();
    const { n, fmt } = S;
    const decsRaw = S.legs.map((l) => parseOdds(l.a, fmt));
    const ready = decsRaw.every((d) => d !== null);
    const sizes = sizesFor(S.size, S.smaller);
    const nb = sizes.reduce((a, k) => a + choose(n, k), 0);
    const amount = Number(S.amount) > 0 ? Number(S.amount) : 0;
    const per = S.stakeType === 'total' ? amount / nb : amount;
    const stakeNote = S.stakeType === 'total' ? `${money(per)} on each of ${nb} bets` : `${nb} bets of ${money(per)}`;

    const head = `<div class="ph"><div><div class="kicker">Calculators</div><h1>Betting Tools</h1><p>Free calculators that work with your book’s prices. Nothing is sent anywhere; your entries stay in this browser.</p></div></div>
      <div class="row" style="margin:6px 0 14px"><span class="chip gold">Parlay Round Robin</span></div>`;

    const how = howTo('How a round robin works', `<ol>
      <li>You pick several legs (games or players) and a parlay size. The calculator builds <b>every parlay of that size</b> from your legs: 4 legs by 2s is 6 two-leg parlays.</li>
      <li>Because each leg sits in several parlays, you can miss a leg or two and still cash some tickets. That’s the trade: a smaller top payout than one big parlay, but it survives a miss.</li>
      <li><b>Include smaller parlays</b> adds every size from 2 up to your parlay size (by 3s with smaller on = all 2-leg and all 3-leg parlays).</li>
      <li>The <b>Outcome</b> column lets you test results: set what happened (or what you’re hoping for) and the summary shows what you’d collect. A push counts as a leg at even money, so its parlays shrink instead of losing.</li>
      <li>The tables below show <b>every possible result</b>: how many tickets cash and what you’d profit, for each number of winning legs and for each exact combination of winners.</li></ol>`, 'bt-rr');

    // thumb-friendly entry: a sign toggle plus +100 / +10 / +1 (American) or +1 / +.1 / +.01 (decimal), and clear
    const quick = (l, i) => {
      const b = (op, label, extra = '') => `<button class="btn" data-q="${i}|${op}" ${extra} style="padding:3px 9px;font-size:13px;min-width:38px">${label}</button>`;
      const sg = l.sg === 1 ? 1 : -1;
      return `<span class="row" style="gap:5px;flex-wrap:nowrap">${fmt === 'american' ? b('sign', sg > 0 ? '+' : '−', 'title="Plus or minus"') + b('100', '100') + b('10', '10') + b('1', '1') : b('1', '+1') + b('.1', '+.1') + b('.01', '+.01')}${b('clear', '✕', 'title="Clear"')}</span>`;
    };

    const settings = `<div class="card"><div class="grid g2" style="gap:10px 16px;align-items:end">
      <label class="dim" style="font-size:13px">Odds format<br><select data-k="fmt"><option value="american" ${fmt === 'american' ? 'selected' : ''}>American (−110)</option><option value="decimal" ${fmt === 'decimal' ? 'selected' : ''}>Decimal (1.91)</option></select></label>
      <label class="dim" style="font-size:13px">Number of legs<br><select data-k="n">${Array.from({ length: MAXN - 1 }, (_, i) => i + 2).map((v) => `<option ${v === n ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
      <label class="dim" style="font-size:13px">Parlay size<br><select data-k="size">${Array.from({ length: n - 1 }, (_, i) => i + 2).map((v) => `<option value="${v}" ${v === S.size ? 'selected' : ''}>${v}-leg parlays</option>`).join('')}</select></label>
      <label class="dim" style="font-size:13px">Include smaller parlays?<br><select data-k="smaller"><option value="no" ${S.smaller === 'no' ? 'selected' : ''}>No</option><option value="yes" ${S.smaller === 'yes' ? 'selected' : ''}>Yes (2 up to ${S.size})</option></select></label>
      <label class="dim" style="font-size:13px">Stake type<br><select data-k="stakeType"><option value="bet" ${S.stakeType === 'bet' ? 'selected' : ''}>Stake per bet</option><option value="total" ${S.stakeType === 'total' ? 'selected' : ''}>Total stake (split evenly)</option></select></label>
      <label class="dim" style="font-size:13px">Amount ($)<br><input data-k="amount" class="num" inputmode="decimal" value="${esc(S.amount)}" style="width:110px"></label></div></div>`;

    const legsCard = `<div class="card" style="margin-top:12px"><div style="overflow-x:auto"><table class="t"><tr><th>#</th><th>Pick (optional)</th><th>Outcome</th><th>Tap to enter odds</th><th class="r">Odds</th></tr>
      ${S.legs.map((l, i) => `<tr><td class="num">${i + 1}</td>
        <td><input data-leg="${i}" data-f="t" value="${esc(l.t)}" placeholder="e.g. Chiefs −3" style="width:100%;min-width:130px"></td>
        <td><select data-leg="${i}" data-f="o"><option value="W" ${l.o === 'W' ? 'selected' : ''}>Winner</option><option value="L" ${l.o === 'L' ? 'selected' : ''}>Loser</option><option value="P" ${l.o === 'P' ? 'selected' : ''}>Push</option></select></td>
        <td>${quick(l, i)}</td>
        <td class="r"><input data-leg="${i}" data-f="a" class="num" inputmode="decimal" value="${esc(l.a)}" placeholder="${fmt === 'decimal' ? '1.91' : '−110'}" style="width:92px;text-align:right;${l.a && decsRaw[i] === null ? 'border-color:var(--clay)' : ''}"></td></tr>`).join('')}</table></div>
      <div class="row" style="margin-top:8px;justify-content:space-between;flex-wrap:wrap;gap:8px"><span class="dim" style="font-size:12.5px">${ready ? '' : 'Enter a price for every leg to see results. '}${fmt === 'american' ? 'American odds are +100 or higher, or −100 or lower.' : 'Decimal odds are above 1.00.'}</span><button class="btn" data-act="reset" style="padding:3px 10px;font-size:12px">Reset</button></div></div>`;

    if (!ready || !amount) return head + how + settings + legsCard + `<div class="empty" style="margin-top:12px">${!ready ? 'Add odds for each leg to see what the round robin pays.' : 'Enter a stake amount.'}</div>` + footNote('Information only. Check your book’s round robin rules; payouts here assume every price is exact and every leg is independent.');

    const full = evaluate(decsRaw, sizes, per);
    // the outcomes you've set on the legs: winners hit, losers miss, pushes ride at 1.0
    const decOut = decsRaw.map((d, i) => S.legs[i].o === 'P' ? 1 : d);
    const outMask = S.legs.reduce((m, l, i) => l.o === 'L' ? m : m | (1 << i), 0);
    const mine = evaluate(decOut, sizes, per).rows[outMask];
    const allWin = full.rows[(1 << n) - 1];
    const anySet = S.legs.some((l) => l.o !== 'W');

    const sum = `<div class="sec"><h2>Summary</h2><div class="grid g3">
      <div class="card stat"><div class="k">Total outlay</div><div class="v num" style="font-size:22px">${money(full.cost)}</div><div class="s">${stakeNote}</div></div>
      <div class="card stat"><div class="k">${anySet ? 'With your outcomes' : 'If every leg wins'}</div><div class="v num ${(anySet ? mine.profit : allWin.profit) >= 0 ? 'mint' : 'clay'}" style="font-size:22px">${signed(anySet ? mine.profit : allWin.profit)}</div><div class="s">${money(anySet ? mine.pay : allWin.pay)} back · ${anySet ? mine.cash : allWin.cash} of ${full.nb} tickets cash</div></div>
      <div class="card stat"><div class="k">Best case (every leg wins)</div><div class="v num mint" style="font-size:22px">${signed(allWin.profit)}</div><div class="s">${money(allWin.pay)} back</div></div></div></div>`;

    // by number of winners
    const byHits = Array.from({ length: n + 1 }, (_, k) => full.rows.filter((r) => r.hits === k));
    const rng = (a, b, f) => a === b ? f(a) : `${f(a)} to ${f(b)}`;
    const hitsTable = `<div class="sec"><h2>What each result pays</h2><p class="sub">By how many of your ${n} legs win. Which legs win changes the payout, so where it varies you see the range.</p>
      <div class="card" style="padding:4px 12px;overflow-x:auto"><table class="t"><tr><th>Legs that win</th><th class="r">Patterns</th><th class="r">Tickets cash</th><th class="r">Profit</th><th class="r">Average</th></tr>
      ${byHits.map((rs, k) => ({ rs, k })).reverse().map(({ rs, k }) => { const pr = rs.map((r) => r.profit), mn = Math.min(...pr), mx = Math.max(...pr), av = pr.reduce((a, b) => a + b, 0) / pr.length, cs = rs.map((r) => r.cash);
        const cl = (v) => v > 0.004 ? 'mint' : v < -0.004 ? 'clay' : '';
        return `<tr><td>${k === n ? `All ${n}` : k === 0 ? 'None' : k}</td><td class="r num dim">${rs.length}</td><td class="r num">${rng(Math.min(...cs), Math.max(...cs), (v) => v)} of ${full.nb}</td>
          <td class="r num ${cl(mx)}">${mn === mx ? signed(mx) : `${signed(mn)} to ${signed(mx)}`}</td><td class="r num ${cl(av)}">${signed(av)}</td></tr>`; }).join('')}</table></div></div>`;

    // every ticket structure
    const structs = [];
    for (let k = 2; k <= n; k++) structs.push({ lab: `${k}-leg parlays only`, size: k, sm: 'no' });
    for (let k = 3; k <= n; k++) structs.push({ lab: `2 through ${k}-leg parlays`, size: k, sm: 'yes' });
    const cmp = structs.map((s) => { const sz = sizesFor(s.size, s.sm), c = sz.reduce((a, k) => a + choose(n, k), 0), p = S.stakeType === 'total' ? amount / c : amount, r = evaluate(decsRaw, sz, p); return { ...s, c, r, be: breakeven(r), top: r.rows[(1 << n) - 1], cur: s.size === S.size && s.sm === S.smaller }; });
    const cmpTable = `<div class="sec"><h2>Every way to bet these ${n} legs</h2><p class="sub">${S.stakeType === 'total' ? `Same ${money(amount)} total spread across each setup.` : `Each setup at ${money(per)} per bet, so bigger setups cost more.`} “Can profit with” is the fewest winning legs that could possibly turn a profit (if the right ones hit); “Always profits with” is the fewest where every pattern of that many winners makes money.</p>
      <div class="card" style="padding:4px 12px;overflow-x:auto"><table class="t"><tr><th>Setup</th><th class="r">Bets</th><th class="r">Outlay</th><th class="r">All legs win</th><th class="r">Can profit with</th><th class="r">Always profits with</th></tr>
      ${cmp.map((c) => `<tr class="click" data-pick="${c.size}|${c.sm}" style="${c.cur ? 'background:#f0b42914' : ''}"><td>${esc(c.lab)}</td><td class="r num">${c.c}</td><td class="r num">${money(c.r.cost)}</td><td class="r num mint">${signed(c.top.profit)}</td>
        <td class="r num">${c.be.can === null ? '—' : c.be.can === n ? `all ${n}` : `${c.be.can}+`}</td><td class="r num">${c.be.always === null ? '—' : c.be.always === n ? `all ${n}` : `${c.be.always}+`}</td></tr>`).join('')}</table></div>
      <p class="dim" style="font-size:12px;margin:6px 0 0">Tap a row to load that setup above.</p></div>`;

    // every combination of winners
    const filt = S.hf === 'all' ? full.rows : full.rows.filter((r) => String(r.hits) === String(S.hf));
    const sorted = [...filt].sort((a, b) => b.profit - a.profit || b.hits - a.hits);
    const LIM = 48, shown = S.all ? sorted : sorted.slice(0, LIM);
    const lab = (i) => `<span class="chip" title="${esc(S.legs[i].t || `Leg ${i + 1}`)} (${esc(showOdds(decsRaw[i], fmt))})" style="padding:1px 7px">${i + 1}${S.legs[i].t ? ` ${esc(S.legs[i].t.slice(0, 14))}` : ''}</span>`;
    const comboTable = `<div class="sec"><h2>Every combination of winners</h2><p class="sub">Each row is one way the legs could land, with the legs listed being the ones that win and the rest losing. Best profit first.</p>
      <div class="row" style="margin-bottom:8px;flex-wrap:wrap;gap:8px">${seg('hf', [['all', 'All'], ...Array.from({ length: n + 1 }, (_, k) => [String(n - k), n - k === n ? `All ${n}` : n - k === 0 ? 'None' : `${n - k} win`])], String(S.hf))}</div>
      <div class="card" style="padding:4px 12px;overflow-x:auto"><table class="t"><tr><th>Winning legs</th><th class="r">Tickets cash</th><th class="r">Pays</th><th class="r">Profit</th></tr>
      ${shown.map((r) => `<tr style="${anySet && r.mask === outMask ? 'background:#f0b42914' : ''}"><td><span class="chips">${r.hits ? Array.from({ length: n }, (_, i) => r.mask & (1 << i) ? lab(i) : '').join('') : '<span class="dim">none</span>'}</span></td>
        <td class="r num">${r.cash} of ${full.nb}</td><td class="r num">${money(r.pay)}</td><td class="r num ${r.profit > 0.004 ? 'mint' : r.profit < -0.004 ? 'clay' : ''}">${signed(r.profit)}</td></tr>`).join('')}</table></div>
      ${sorted.length > LIM ? `<div style="margin-top:8px"><button class="btn" data-act="more" style="padding:3px 12px;font-size:12.5px">${S.all ? 'Show fewer' : `Show all ${sorted.length}`}</button></div>` : ''}</div>`;

    return head + how + settings + legsCard + sum + hitsTable + cmpTable + comboTable +
      footNote('Information only. Check your book’s round robin rules (some cap legs or treat pushes differently); payouts here assume every price is exact. Legs from the same game are often correlated and many books won’t let you combine them.');
  }

  const box = document.createElement('div'); el.innerHTML = ''; el.appendChild(box);
  function paint() { box.innerHTML = draw(); wireHow(box); onSeg(box, 'hf', (v) => { S.hf = v; S.all = false; save(); paint(); }); }
  const onChange = (e) => {
    const t = e.target, k = t.dataset.k, li = t.dataset.leg;
    if (k) {
      if (k === 'fmt' && t.value !== S.fmt) { // keep the prices, show them in the new format
        S.legs.forEach((l) => { const d = parseOdds(l.a, S.fmt); if (d !== null) l.a = showOdds(d, t.value); });
      }
      S[k] = (k === 'n' || k === 'size') ? Number(t.value) : k === 'amount' ? t.value.replace(/[^0-9.]/g, '') : t.value;
      if (k === 'n' || k === 'size' || k === 'smaller') S.hf = 'all';
    } else if (li !== undefined) { S.legs[+li][t.dataset.f] = t.value; }
    else return;
    save(); paint();
  };
  const onClick = (e) => {
    const qb = e.target.closest('[data-q]');
    if (qb) {
      const [i, op] = qb.dataset.q.split('|'), l = S.legs[+i];
      if (S.fmt === 'american') {
        const v = Number(String(l.a).replace(/[^0-9+\-.]/g, '')) || 0;
        let sg = l.sg === 1 ? 1 : -1, mag = Math.abs(v);
        if (v) sg = v > 0 ? 1 : -1;
        if (op === 'sign') sg = -sg; else if (op === 'clear') mag = 0; else mag = Math.min(9999, mag + Number(op));
        l.sg = sg; l.a = mag ? (sg > 0 ? '+' : '-') + mag : '';
      } else {
        const v = Number(l.a) || 0;
        l.a = op === 'clear' ? '' : String(+(v + Number(op)).toFixed(2));
      }
      save(); paint(); return;
    }
    const b = e.target.closest('[data-act]'), r = e.target.closest('[data-pick]');
    if (b?.dataset.act === 'reset') { Object.assign(S, JSON.parse(JSON.stringify(DEFAULT))); save(); paint(); }
    else if (b?.dataset.act === 'more') { S.all = !S.all; paint(); }
    else if (r) { const [sz, sm] = r.dataset.pick.split('|'); S.size = Number(sz); S.smaller = sm; S.hf = 'all'; save(); paint(); window.scrollTo({ top: 0, behavior: 'smooth' }); }
  };
  el.addEventListener('change', onChange); el.addEventListener('click', onClick);
  paint();
  return () => { el.removeEventListener('change', onChange); el.removeEventListener('click', onClick); };
}
