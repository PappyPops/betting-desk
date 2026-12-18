// DK Edge Board: price DraftKings' derivative markets off their own full-game line, check parlays, boosts and alt totals,
// and log bets against the closing line. Everything runs in the browser; the log and settings stay on this device.
import { esc, seg, onSeg, store, howTo, wireHow, footNote } from './core.js?v=202612180107';
import { dec, fmtAm, parseAm, noVig, SPORT, fairGame, pOver, pCover, blend, evOf, kellyStake, flag, jointP, simTotals, boostHedge } from './edgemath.js?v=202612180107';

const $ = (v, d = 2) => (v < 0 ? '−' : '') + '$' + Math.abs(v).toFixed(d);
const P = (x, d = 1) => x == null || Number.isNaN(x) ? '—' : (x * 100).toFixed(d) + '%';
const num = (v) => { const n = Number(String(v ?? '').trim()); return String(v ?? '').trim() === '' || !Number.isFinite(n) ? null : n; };
const DEF_CFG = { bank: 200, kelly: 0.25, cap: 3, trust: 60, NFL: { h1Total: 0.50, h1Spread: 0.55 }, CFB: { h1Total: 0.51, h1Spread: 0.56 }, NBA: { h1Total: 0.505, h1Spread: 0.52 } };
const flagChip = (f) => `<span class="chip ${f === 'Bet' ? 'mint' : f === 'Lean' ? 'gold' : ''}">${f}</span>`;

export async function render(el) {
  const cfg = { ...DEF_CFG, ...store.get('edge:cfg', {}) };
  const G = { sport: 'NFL', spread: '', total: '', h1s: '', h1sf: '-110', h1sd: '-110', h1t: '', h1o: '-110', h1u: '-110', ttf: '', ttfo: '-110', ttfu: '-110', ttd: '', ttdo: '-110', ttdu: '-110', fgsf: '-110', fgsd: '-110', fgo: '-110', fgu: '-110', wind: '', precip: 'none', wxp: '', inj: '', injp: '', ...store.get('edge:game', {}) };
  const SG = { legs: [{ p: '', q: '' }, { p: '', q: '' }], rho: { '0-1': '0.3' }, dk: '', ...store.get('edge:sgp', {}) };
  const BO = { kind: 'odds', orig: '', boost: '', opp: '', pct: '30', free: '70', stake: '25', hedge: '', pay: 'cash', bval: '70', ...store.get('edge:boost', {}) };
  const LOG = store.get('edge:log', []);
  const ALT = { sport: 'CFB', spread: '', total: '', ou: '-110', uu: '-110', favFG: '0.22', dogFG: '0.26', dk: {}, ...store.get('edge:alt', {}) };
  const st = { tab: store.get('edge:tab', 'game') };
  let sim = null;

  const field = (scope, k, label, o = {}) => `<label class="fld" style="display:flex;flex-direction:column;gap:2px;font-size:12px;color:var(--muted)">${label}<input data-s="${scope}" data-k="${k}" value="${esc(o.v ?? '')}" inputmode="${o.mode || 'decimal'}" placeholder="${esc(o.ph || '')}" style="width:${o.w || 92}px"></label>`;
  const sel = (scope, k, label, opts, v) => `<label style="display:flex;flex-direction:column;gap:2px;font-size:12px;color:var(--muted)">${label}<select data-s="${scope}" data-k="${k}">${opts.map(([a, b]) => `<option value="${a}" ${a === v ? 'selected' : ''}>${b}</option>`).join('')}</select></label>`;
  const tabs = [['game', 'Game Edge'], ['alt', 'Alt Totals'], ['sgp', 'SGP Check'], ['boosts', 'Boosts'], ['log', 'Bet Log'], ['settings', 'Settings']];

  // ---------- Game Edge ----------
  function gameOut() {
    const sp = num(G.spread), T = num(G.total);
    if (sp == null || T == null || sp < 0) return '<div class="empty">Enter DraftKings’ full-game spread (the favorite’s number, like 7.5) and total to price the rest.</div>';
    const f = fairGame({ sport: G.sport, spread: sp, total: T, wind: num(G.wind) || 0, precip: G.precip, weatherPriced: num(G.wxp) || 0, injury: num(G.inj) || 0, injuryPriced: num(G.injp) || 0 }, cfg);
    const trust = cfg.trust / 100, rows = [];
    const add = (name, line, a, b, la, lb, pa, note) => { // a/b = price text for side A / side B, pa = model chance side A wins
      const da = parseAm(a), db = parseAm(b); if (line == null || da == null) return;
      const dk = db != null ? noVig(da, db) : null;
      for (const [lab, p, d, pr] of [[la, blend(pa, dk, trust), dec(da), da], ...(db != null ? [[lb, blend(1 - pa, dk == null ? null : 1 - dk, trust), dec(db), db]] : [])]) {
        const ev = evOf(p, d); rows.push({ name, lab, line, pr, p, ev, f: flag(ev), stake: kellyStake(p, d, cfg.bank, cfg.kelly, cfg.cap / 100), note });
      }
    };
    const fgNote = f.wx || f.inj ? `Adjusted: ${f.wx ? `weather −${f.wx.toFixed(1)}` : ''}${f.wx && f.inj ? ', ' : ''}${f.inj ? `injury −${f.inj.toFixed(1)} on the spread` : ''}` : '';
    add('Full-game spread', sp, G.fgsf, G.fgsd, `Favorite −${sp}`, `Underdog +${sp}`, pCover(f.S, sp, f.sp.sdMargin), fgNote);
    add('Full-game total', T, G.fgo, G.fgu, `Over ${T}`, `Under ${T}`, pOver(f.T, T, f.sp.sdTotal), fgNote);
    const h1s = num(G.h1s), h1t = num(G.h1t), ttf = num(G.ttf), ttd = num(G.ttd);
    if (h1s != null) add('1H spread', h1s, G.h1sf, G.h1sd, `Favorite −${h1s}`, `Underdog +${h1s}`, pCover(f.h1S, h1s, f.sdH1S), `Fair 1H spread ${f.h1S.toFixed(1)}`);
    if (h1t != null) add('1H total', h1t, G.h1o, G.h1u, `Over ${h1t}`, `Under ${h1t}`, pOver(f.h1T, h1t, f.sdH1T), `Fair 1H total ${f.h1T.toFixed(1)}`);
    if (ttf != null) add('Favorite team total', ttf, G.ttfo, G.ttfu, `Over ${ttf}`, `Under ${ttf}`, pOver(f.fav, ttf, f.sdTeam), `Fair ${f.fav.toFixed(1)}`);
    if (ttd != null) add('Underdog team total', ttd, G.ttdo, G.ttdu, `Over ${ttd}`, `Under ${ttd}`, pOver(f.dog, ttd, f.sdTeam), `Fair ${f.dog.toFixed(1)}`);
    return `<div class="dim" style="font-size:12.5px;margin-bottom:8px">Fair numbers after adjustments: total ${f.T.toFixed(1)}, favorite by ${f.S.toFixed(1)} → favorite ${f.fav.toFixed(1)}, underdog ${f.dog.toFixed(1)}. Win chance is ${cfg.trust}% this model and ${100 - cfg.trust}% DraftKings’ own no-vig price.</div>
      <div class="card" style="padding:4px 12px;overflow-x:auto"><table class="t"><tr><th>Market</th><th>Side</th><th class="r">Price</th><th class="r">Win chance</th><th class="r">EV</th><th class="r">Stake</th><th>Call</th></tr>
      ${rows.map((r) => `<tr><td>${esc(r.name)}${r.note ? `<div class="dim" style="font-size:11.5px">${esc(r.note)}</div>` : ''}</td><td>${esc(r.lab)}</td><td class="r num">${r.pr > 0 ? '+' + r.pr : '−' + Math.abs(r.pr)}</td><td class="r num">${P(r.p)}</td><td class="r num ${r.ev > 0 ? 'mint' : 'clay'}">${(r.ev * 100).toFixed(1)}%</td><td class="r num">${r.f === 'Pass' ? '—' : $(r.stake)}</td><td>${flagChip(r.f)}</td></tr>`).join('') || '<tr><td colspan="7" class="dim">Add a price to see a row.</td></tr>'}</table></div>
      <p class="stamp">Stake is ${cfg.kelly * 100}% Kelly capped at ${cfg.cap}% of a ${$(cfg.bank, 0)} bankroll. Bet = EV of 4% or more, Lean = 1.5% or more. Whole-number lines can push; this treats them as half points, so shade a little cautious.</p>`;
  }
  function gameView() {
    const g = (k, label, o) => field('g', k, label, { v: G[k], ...o });
    return `<div class="card"><div class="row" style="gap:10px;flex-wrap:wrap;align-items:flex-end">${sel('g', 'sport', 'Sport', [['NFL', 'NFL'], ['CFB', 'College football'], ['NBA', 'NBA']], G.sport)}${g('spread', 'FG spread (fav −)', { ph: '7.5' })}${g('total', 'FG total', { ph: '43.5' })}
      ${g('fgsf', 'Fav price')}${g('fgsd', 'Dog price')}${g('fgo', 'Over price')}${g('fgu', 'Under price')}</div>
      <div class="row" style="gap:10px;flex-wrap:wrap;align-items:flex-end;margin-top:10px">${g('h1s', '1H spread (fav −)')}${g('h1sf', 'Fav')}${g('h1sd', 'Dog')}${g('h1t', '1H total')}${g('h1o', 'Over')}${g('h1u', 'Under')}</div>
      <div class="row" style="gap:10px;flex-wrap:wrap;align-items:flex-end;margin-top:10px">${g('ttf', 'Fav team total')}${g('ttfo', 'Over')}${g('ttfu', 'Under')}${g('ttd', 'Dog team total')}${g('ttdo', 'Over')}${g('ttdu', 'Under')}</div>
      <div class="row" style="gap:10px;flex-wrap:wrap;align-items:flex-end;margin-top:10px">${g('wind', 'Wind mph')}${sel('g', 'precip', 'Precip', [['none', 'None'], ['rain', 'Rain'], ['snow', 'Snow']], G.precip)}${g('wxp', 'Weather pts DK already took off')}${g('inj', 'Late news worth (spread pts)')}${g('injp', 'DK already moved')}</div></div>
      <div id="out" style="margin-top:12px"></div>`;
  }

  // ---------- Alt Totals ----------
  function altOut() {
    if (!sim) return '<div class="empty">Enter the spread and total, then press Run simulation (200,000 games).</div>';
    const { pm, mean, sd, under } = sim.r, T = sim.total, ou = parseAm(ALT.ou), uu = parseAm(ALT.uu);
    const near = [...pm].filter(([k]) => Math.abs(k - T) <= 10).sort((a, b) => a[0] - b[0]);
    const common = new Set([...near].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([k]) => k));
    const dkUnder = ou != null && uu != null ? 1 - noVig(ou, uu) : null;
    const lines = []; for (let x = Math.floor(T) - 10; x <= Math.ceil(T) + 10; x++) lines.push(x + 0.5);
    const row = (L, side) => {
      const p = side === 'u' ? under(L) : 1 - under(L), key = `${side}${L}`, d = parseAm(ALT.dk[key]);
      const hl = side === 'u' ? common.has(Math.floor(L)) : common.has(Math.ceil(L)); // line sits half a point on the safe side of a common total
      const ev = d == null ? null : p * dec(d) - 1;
      return `<tr style="${hl ? 'background:var(--surface2)' : ''}"><td>${side === 'u' ? 'Under' : 'Over'} ${L}${hl ? ' <span class="chip gold">half-point past a common total</span>' : ''}</td><td class="r num">${P(p)}</td><td class="r num">${fmtAm(1 / p)}</td>
        <td class="r"><input data-s="a" data-k="${key}" value="${esc(ALT.dk[key] ?? '')}" inputmode="numeric" style="width:70px"></td><td class="r num ${ev == null ? 'dim' : ev > 0 ? 'mint' : 'clay'}">${ev == null ? '—' : (ev * 100).toFixed(1) + '%'}</td><td>${ev == null ? '' : `<span class="chip ${ev > 0 ? 'mint' : 'clay'}">${ev > 0 ? 'Value' : 'Overpriced'}</span>`}</td></tr>`;
    };
    return `<div class="grid g4" style="margin-bottom:10px"><div class="stat"><div class="k">Average total</div><div class="v num">${mean.toFixed(1)}</div><div class="s">DK line ${T}</div></div>
      <div class="stat"><div class="k">Std. deviation</div><div class="v num">${sd.toFixed(1)}</div><div class="s">points</div></div>
      <div class="stat"><div class="k">Model under ${T}</div><div class="v num">${P(under(T))}</div><div class="s">${dkUnder == null ? '' : `DK no-vig ${P(dkUnder)}`}</div></div>
      <div class="stat"><div class="k">Most likely finals</div><div class="v num" style="font-size:16px">${[...common].sort((a, b) => b - a).join(', ')}</div><div class="s">within ±10 of the line</div></div></div>
      <div class="card" style="padding:8px 12px;margin-bottom:10px"><div class="kicker" style="color:var(--muted);margin-bottom:4px">How often the game lands on each total (this game’s own lines, not the league chart)</div>
      <div style="display:flex;align-items:flex-end;gap:2px;height:70px">${near.map(([k, v]) => `<div title="${k}: ${P(v)}" style="flex:1;min-width:6px;height:${Math.max(3, v / 0.045 * 70)}px;background:${common.has(k) ? 'var(--gold)' : 'var(--line2)'}"></div>`).join('')}</div>
      <div style="display:flex;justify-content:space-between;font-size:11px" class="dim"><span>${near[0]?.[0]}</span><span>${near[near.length - 1]?.[0]}</span></div></div>
      <div class="card" style="padding:4px 12px;overflow-x:auto"><table class="t"><tr><th>Alternate line</th><th class="r">Hit %</th><th class="r">Fair price</th><th class="r">DK price</th><th class="r">EV</th><th></th></tr>${lines.map((L) => row(L, 'u')).join('')}${lines.map((L) => row(L, 'o')).join('')}</table></div>
      <p class="stamp">Rules of thumb: set the alternate half a point past a common total for this game, never just short of one. Skip lines that only buy uncommon totals. Add a point only when the price jump is near the hit chance gained (about 3 cents per 1%). The main line carries the smallest DK cut, so buying points adds safety, not edge.</p>`;
  }
  function altView() {
    const g = (k, label, o) => field('al', k, label, { v: ALT[k], ...o });
    return `<div class="card"><p class="muted" style="margin:0 0 8px">Simulates the game drive by drive from DK’s spread and total, then prices every alternate total. Check that the model’s under at the main line matches DK’s no-vig under before trusting the rest.</p>
      <div class="row" style="gap:10px;flex-wrap:wrap;align-items:flex-end">${g('spread', 'Spread (fav −)', { ph: '7.5' })}${g('total', 'Total', { ph: '43.5' })}${g('ou', 'Over price')}${g('uu', 'Under price')}${g('favFG', 'Fav FG share')}${g('dogFG', 'Dog FG share')}<button class="btn" data-act="sim">Run simulation</button></div></div><div id="out" style="margin-top:12px"></div>`;
  }

  // ---------- SGP ----------
  function sgpOut() {
    const legs = SG.legs.map((l) => { const d = parseAm(l.p), o = parseAm(l.q); return d == null ? null : { d: dec(d), p: o != null ? noVig(d, o) : 1 / dec(d) }; });
    if (legs.some((x) => !x) || legs.length < 2) return '<div class="empty">Enter a price for every leg. Adding the other side’s price removes DK’s cut from that leg.</div>';
    const n = legs.length, rho = Array.from({ length: n }, () => Array(n).fill(0));
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) rho[i][j] = Math.max(-0.95, Math.min(0.95, num(SG.rho[`${i}-${j}`]) ?? 0));
    const pj = jointP(legs.map((l) => l.p), rho, 80000);
    if (pj == null) return '<div class="err">Those correlations can’t all be true at once. Pull a couple of them back toward zero.</div>';
    const fair = 1 / pj, dk = parseAm(SG.dk), indep = legs.reduce((a, l) => a * l.p, 1);
    return `<div class="grid g4"><div class="stat"><div class="k">Fair SGP price</div><div class="v num">${fmtAm(fair)}</div><div class="s">${P(pj, 2)} to hit</div></div>
      <div class="stat"><div class="k">If legs were independent</div><div class="v num">${fmtAm(1 / indep)}</div><div class="s">${P(indep, 2)}</div></div>
      <div class="stat"><div class="k">DK’s price</div><div class="v num">${dk == null ? '—' : fmtAm(dec(dk))}</div><div class="s">${dk == null ? 'enter it above' : `${P(1 / dec(dk), 2)} implied`}</div></div>
      <div class="stat"><div class="k">EV</div><div class="v num ${dk == null ? '' : pj * dec(dk) - 1 > 0 ? 'mint' : 'clay'}">${dk == null ? '—' : ((pj * dec(dk) - 1) * 100).toFixed(1) + '%'}</div><div class="s">${dk == null ? '' : pj * dec(dk) - 1 > 0 ? 'DK is paying more than fair' : 'DK is paying less than fair'}</div></div></div>
      <p class="stamp">Correlation is your estimate: positive when one leg hitting makes the other likelier (+0.3 is common for a favorite and the over), negative when it hurts. Joint chance is simulated, so numbers wobble a little between edits. Remember parlays and SGPs are capped at 1 unit.</p>`;
  }
  function sgpView() {
    const n = SG.legs.length, pairs = []; for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) pairs.push([i, j]);
    return `<div class="card">${SG.legs.map((l, i) => `<div class="row" style="gap:10px;align-items:flex-end;margin-bottom:6px"><b style="min-width:52px">Leg ${i + 1}</b>${field('sl' + i, 'p', 'Price', { v: l.p })}${field('sl' + i, 'q', 'Other side (optional)', { v: l.q })}</div>`).join('')}
      <div class="row" style="gap:8px;margin:6px 0"><button class="btn" data-act="addleg" ${n >= 5 ? 'disabled' : ''}>+ Leg</button><button class="btn" data-act="rmleg" ${n <= 2 ? 'disabled' : ''}>− Leg</button></div>
      <div class="kicker" style="color:var(--muted);margin:8px 0 4px">Correlation between legs (−0.9 to 0.9)</div><div class="row" style="gap:10px;flex-wrap:wrap">${pairs.map(([i, j]) => field('sr', `${i}-${j}`, `${i + 1} & ${j + 1}`, { v: SG.rho[`${i}-${j}`] ?? '0', w: 64 })).join('')}${field('sd', 'dk', 'DK’s SGP price', { v: SG.dk })}</div></div><div id="out" style="margin-top:12px"></div>`;
  }

  // ---------- Boosts ----------
  function boostOut() {
    const o = parseAm(BO.orig), opp = parseAm(BO.opp), stake = num(BO.stake) || 0;
    if (o == null || opp == null) return '<div class="empty">Enter the normal price and the other side’s price so DK’s cut can be removed.</div>';
    const p = noVig(o, opp); let ev, txt;
    let bd = null;
    if (BO.kind === 'odds') { const b = parseAm(BO.boost); if (b == null) return '<div class="empty">Enter the boosted price.</div>'; bd = dec(b); ev = p * dec(b) - 1; txt = `Fair chance ${P(p)}. At the boosted price the bet returns ${(ev * 100).toFixed(1)}% per dollar, about ${$(ev * stake)} on ${$(stake, 0)}.`; }
    else if (BO.kind === 'profit') { const b = (num(BO.pct) || 0) / 100; bd = 1 + (dec(o) - 1) * (1 + b); ev = p * bd - 1; txt = `A ${(b * 100).toFixed(0)}% profit boost on a ${fmtAm(dec(o))} bet: ${(ev * 100).toFixed(1)}% per dollar, about ${$(ev * stake)} on ${$(stake, 0)}.`; }
    else { const c = (num(BO.free) || 0) / 100; ev = p * (dec(o) - 1) - (1 - p) * (1 - c); txt = `A no-sweat bet refunds a free bet when you lose, worth about ${(c * 100).toFixed(0)}% of its face. ${(ev * 100).toFixed(1)}% per dollar staked, about ${$(ev * stake)} on ${$(stake, 0)}.`; }
    return `<div class="grid g3"><div class="stat"><div class="k">EV</div><div class="v num ${ev > 0 ? 'mint' : 'clay'}">${(ev * 100).toFixed(1)}%</div><div class="s">${ev > 0 ? 'worth taking' : 'not worth it'}</div></div><div class="stat"><div class="k">Fair chance</div><div class="v num">${P(p)}</div><div class="s">vig removed</div></div><div class="stat"><div class="k">Expected profit</div><div class="v num ${ev > 0 ? 'mint' : 'clay'}">${$(ev * stake)}</div><div class="s">on ${$(stake, 0)}</div></div></div><p class="muted">${esc(txt)}</p>${bd ? hedgeOut(bd, dec(o), stake, ev) : ''}`;
  }
  // Hedge it: bet the other side too so the boost pays the same whichever team wins.
  function hedgeOut(bd, od, stake, ev) {
    const hp = parseAm(BO.hedge) ?? parseAm(BO.opp), bonus = BO.pay === 'bonus' ? (num(BO.bval) ?? 70) / 100 : null;
    const h = boostHedge({ boostDec: bd, stake, hedgeDec: dec(hp), origDec: od, bonus });
    if (!h) return '';
    const back = stake * h.effDec;
    const why = bonus !== null ? ` The extra winnings from the boost come as bonus bets, counted at ${(bonus * 100).toFixed(0)}% of face.` : '';
    const body = h.locked
      ? `Bet ${$(stake)} on the boosted side and ${$(h.hedgeStake)} on the other side at ${esc(fmtAm(dec(hp)))}. Whichever team wins, you get back ${$(back)} for ${$(h.total)} staked.${why}`
      : `No guaranteed win: at ${esc(fmtAm(dec(hp)))} the two prices still add up to more than 100%, so hedging all the way would lose ${$(-h.profit)}. Either take the boost by itself or look for a better price on the other side.${why}`;
    return `<div class="card" style="margin-top:12px"><div class="kicker" style="color:var(--gold)">Hedge it</div>
      <div class="grid g3" style="margin-top:6px"><div class="stat"><div class="k">Hedge bet</div><div class="v num">${$(h.hedgeStake)}</div><div class="s">on the other side at ${esc(fmtAm(dec(hp)))}</div></div>
      <div class="stat"><div class="k">${h.locked ? 'Locked profit' : 'Result if hedged'}</div><div class="v num ${h.locked ? 'mint' : 'clay'}">${$(h.profit)}</div><div class="s">${h.locked ? `${(h.roi * 100).toFixed(1)}% on ${$(h.total)}, either way` : 'not a lock'}</div></div>
      <div class="stat"><div class="k">Ride it instead</div><div class="v num ${ev > 0 ? 'mint' : 'clay'}">${$(ev * stake)}</div><div class="s">expected, but lose ${$(stake, 0)} if it misses</div></div></div>
      <p class="muted" style="margin:8px 0 0">${body} Hedging trades the boost’s expected value for certainty. Shop the other side at a second book for the best price, and check the boost pays cash.</p></div>`;
  }
  function boostView() {
    const b = (k, label, o) => field('b', k, label, { v: BO[k], ...o });
    return `<div class="card"><div class="row" style="gap:10px;flex-wrap:wrap;align-items:flex-end">${sel('b', 'kind', 'Type', [['odds', 'Odds boost'], ['profit', 'Profit boost'], ['nosweat', 'No-sweat bet']], BO.kind)}${b('orig', 'Normal price')}${b('opp', 'Other side’s price')}${BO.kind === 'odds' ? b('boost', 'Boosted price') : BO.kind === 'profit' ? b('pct', 'Boost %') : b('free', 'Free bet worth %')}${b('stake', 'Stake $')}</div>${BO.kind !== 'nosweat' ? `<div class="row" style="gap:10px;flex-wrap:wrap;align-items:flex-end;margin-top:10px"><span class="kicker" style="color:var(--muted);align-self:center">Hedge</span>${b('hedge', 'Other side to hedge', { ph: BO.opp || '+125' })}${sel('b', 'pay', 'Boost pays', [['cash', 'Cash'], ['bonus', 'Bonus bets']], BO.pay)}${BO.pay === 'bonus' ? b('bval', 'Bonus bets worth %') : ''}</div><div class="dim" style="font-size:12px;margin-top:4px">Leave the hedge price blank to use the other side’s price above, or enter a better one from another book.</div>` : ''}</div><div id="out" style="margin-top:12px"></div>`;
  }

  // ---------- Bet Log ----------
  const logCalc = (b) => { const d = parseAm(b.odds), c = parseAm(b.close), s = num(b.stake) || 0; const clv = d != null && c != null ? dec(d) / dec(c) - 1 : null; const prof = b.res === 'W' ? s * (dec(d) - 1) : b.res === 'L' ? -s : b.res === 'P' ? 0 : null; return { clv, prof, s }; };
  function logOut() {
    const rs = LOG.map((b) => ({ b, ...logCalc(b) })), c = rs.filter((x) => x.clv != null), done = rs.filter((x) => x.prof != null);
    const w = LOG.filter((b) => b.res === 'W').length, l = LOG.filter((b) => b.res === 'L').length, pu = LOG.filter((b) => b.res === 'P').length;
    const staked = done.reduce((a, x) => a + x.s, 0), prof = done.reduce((a, x) => a + x.prof, 0);
    let bank = cfg.bank; const pts = [bank]; for (const x of [...done].reverse()) { bank += x.prof; pts.push(bank); }
    const mn = Math.min(...pts), mx = Math.max(...pts), W = 220, H = 40;
    const path = pts.map((v, i) => `${i ? 'L' : 'M'}${(i / Math.max(1, pts.length - 1) * W).toFixed(1)},${(H - (v - mn) / Math.max(1e-9, mx - mn) * H).toFixed(1)}`).join('');
    return `<div class="grid g4" style="margin-bottom:10px"><div class="stat"><div class="k">Avg CLV</div><div class="v num ${c.length && c.reduce((a, x) => a + x.clv, 0) > 0 ? 'mint' : 'clay'}">${c.length ? ((c.reduce((a, x) => a + x.clv, 0) / c.length) * 100).toFixed(2) + '%' : '—'}</div><div class="s">${c.length} bets with a close</div></div>
      <div class="stat"><div class="k">Beat the close</div><div class="v num">${c.length ? P(c.filter((x) => x.clv > 0).length / c.length, 0) : '—'}</div><div class="s">${c.filter((x) => x.clv > 0).length} of ${c.length}</div></div>
      <div class="stat"><div class="k">Record · ROI</div><div class="v num">${w}–${l}${pu ? '–' + pu : ''}</div><div class="s">${staked ? `${prof >= 0 ? '+' : ''}${((prof / staked) * 100).toFixed(1)}% ROI · ${$(prof)}` : 'no graded bets'}</div></div>
      <div class="stat"><div class="k">Bankroll</div><div class="v num">${$(bank)}</div><div class="s"><svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" style="max-width:100%"><path d="${path}" fill="none" stroke="var(--mint)" stroke-width="2"/></svg></div></div></div>
      <div class="card" style="padding:4px 12px;overflow-x:auto"><table class="t"><tr><th>Bet</th><th class="r">Taken</th><th class="r">Close</th><th class="r">CLV</th><th class="r">Stake</th><th>Result</th><th></th></tr>
      ${rs.map(({ b, clv, prof }, i) => `<tr><td>${esc(b.desc)}<div class="dim" style="font-size:11.5px">${esc(b.date)}</div></td><td class="r num">${esc(b.odds)}</td><td class="r"><input data-s="lg${i}" data-k="close" value="${esc(b.close || '')}" style="width:64px" inputmode="numeric"></td><td class="r num ${clv == null ? 'dim' : clv > 0 ? 'mint' : 'clay'}">${clv == null ? '—' : (clv * 100).toFixed(1) + '%'}</td><td class="r num">${$(num(b.stake) || 0)}</td>
        <td><select data-s="lg${i}" data-k="res">${[['', 'Pending'], ['W', 'Won'], ['L', 'Lost'], ['P', 'Push']].map(([v, t]) => `<option value="${v}" ${b.res === v ? 'selected' : ''}>${t}</option>`).join('')}</select>${prof != null ? ` <span class="num ${prof > 0 ? 'mint' : prof < 0 ? 'clay' : ''}">${$(prof)}</span>` : ''}</td><td><button class="btn" data-del="${i}">✕</button></td></tr>`).join('') || '<tr><td colspan="7" class="dim">No bets yet. Add one above.</td></tr>'}</table></div>`;
  }
  function logView() {
    return `<div class="card"><div class="row" style="gap:10px;flex-wrap:wrap;align-items:flex-end"><label style="display:flex;flex-direction:column;gap:2px;font-size:12px;color:var(--muted)">Bet<input id="ndesc" placeholder="Texas/Georgia under 47.5" style="width:220px"></label>
      <label style="display:flex;flex-direction:column;gap:2px;font-size:12px;color:var(--muted)">Odds<input id="nodds" placeholder="-192" style="width:76px" inputmode="numeric"></label>
      <label style="display:flex;flex-direction:column;gap:2px;font-size:12px;color:var(--muted)">Stake $<input id="nstake" placeholder="5" style="width:70px" inputmode="decimal"></label><button class="btn" data-act="addbet">Add bet</button></div>
      <p class="dim" style="font-size:12px;margin:8px 0 0">Closing price is the one that matters. Fill it in just before the game starts. Beating the close is the best early sign a bettor has an edge.</p></div><div id="out" style="margin-top:12px"></div>`;
  }

  // ---------- Settings ----------
  function setView() {
    const c = (k, label, v, w) => field('c', k, label, { v, w });
    return `<div class="card"><div class="row" style="gap:12px;flex-wrap:wrap;align-items:flex-end">${c('bank', 'Starting bankroll $', cfg.bank)}${c('kelly', 'Kelly fraction (0.25 = quarter)', cfg.kelly, 140)}${c('cap', 'Max bet % of bankroll', cfg.cap)}${c('trust', 'Model trust % (rest is DK no-vig)', cfg.trust, 150)}</div>
      <div class="kicker" style="color:var(--muted);margin:14px 0 4px">First-half share of the full game (1H total / 1H spread)</div>
      <div class="row" style="gap:12px;flex-wrap:wrap">${['NFL', 'CFB', 'NBA'].map((s) => `${field('c' + s, 'h1Total', `${s} total`, { v: cfg[s].h1Total, w: 70 })}${field('c' + s, 'h1Spread', `${s} spread`, { v: cfg[s].h1Spread, w: 70 })}`).join('')}</div>
      <p class="dim" style="font-size:12px;margin:12px 0 0">Saved on this device only. Reset: clear the site’s data in your browser.</p></div>`;
  }

  // ---------- wiring ----------
  const OUT = { game: gameOut, alt: altOut, sgp: sgpOut, boosts: boostOut, log: logOut };
  function paintOut() { const o = el.querySelector('#out'); if (o && OUT[st.tab]) o.innerHTML = OUT[st.tab](); wireOut(); }
  function setVal(s, k, v) {
    if (s === 'g') { G[k] = v; store.set('edge:game', G); } else if (s === 'al') { ALT[k] = v; store.set('edge:alt', ALT); sim = null; } else if (s === 'a') { ALT.dk[k] = v; store.set('edge:alt', ALT); }
    else if (s === 'sr') { SG.rho[k] = v; store.set('edge:sgp', SG); } else if (s === 'sd') { SG[k] = v; store.set('edge:sgp', SG); } else if (s.startsWith('sl')) { SG.legs[+s.slice(2)][k] = v; store.set('edge:sgp', SG); }
    else if (s === 'b') { BO[k] = v; store.set('edge:boost', BO); } else if (s.startsWith('lg')) { LOG[+s.slice(2)][k] = v; store.set('edge:log', LOG); }
    else if (s === 'c') { const n = num(v); if (n != null) { cfg[k] = n; store.set('edge:cfg', cfg); } } else if (s.length === 4 && s[0] === 'c') { const n = num(v); if (n != null) { cfg[s.slice(1)][k] = n; store.set('edge:cfg', cfg); } }
  }
  function wireOut() { // inputs that live inside the output area (alt DK prices, log rows)
    el.querySelectorAll('#out [data-s]').forEach((i) => { i.onchange = () => { setVal(i.dataset.s, i.dataset.k, i.value); paintOut(); }; });
    el.querySelectorAll('[data-del]').forEach((b) => b.onclick = () => { LOG.splice(+b.dataset.del, 1); store.set('edge:log', LOG); paintOut(); });
  }
  function draw() {
    el.innerHTML = `<div class="ph"><div><div class="kicker">Betting Tools</div><h1>DK Edge Board</h1><p>Price DraftKings’ side markets off their own full-game line, check parlays and boosts, and score yourself on closing line value.</p></div></div>
      <div class="row" style="margin-bottom:12px">${seg('tab', tabs, st.tab)}</div>
      ${{ game: gameView, alt: altView, sgp: sgpView, boosts: boostView, log: logView, settings: setView }[st.tab]()}
      ${footNote('Built from your own DraftKings numbers; nothing is pulled from a sportsbook. A model edge is a reason to look, not a guarantee. Quarter Kelly is a ceiling, not a target.')}`;
    onSeg(el, 'tab', (v) => { st.tab = v; store.set('edge:tab', v); draw(); });
    el.querySelectorAll('[data-s]:not(#out [data-s])').forEach((i) => {
      const fn = () => { const prev = st.tab; setVal(i.dataset.s, i.dataset.k, i.value); if (i.tagName === 'SELECT' && prev !== 'settings' && (i.dataset.s === 'b' || i.dataset.s === 'g')) { draw(); return; } paintOut(); };
      i.oninput = fn; i.onchange = fn;
    });
    const act = (a, f) => { const b = el.querySelector(`[data-act=${a}]`); if (b) b.onclick = f; };
    act('addleg', () => { SG.legs.push({ p: '', q: '' }); store.set('edge:sgp', SG); draw(); });
    act('rmleg', () => { SG.legs.pop(); store.set('edge:sgp', SG); draw(); });
    act('addbet', () => { const d = el.querySelector('#ndesc').value.trim(), o = el.querySelector('#nodds').value, s = el.querySelector('#nstake').value; if (!d || parseAm(o) == null) return; LOG.unshift({ desc: d, odds: o, stake: s, close: '', res: '', date: new Date().toLocaleDateString('en-US') }); store.set('edge:log', LOG); draw(); });
    act('sim', () => { const spread = num(ALT.spread), total = num(ALT.total); if (spread == null || total == null) return; const b = el.querySelector('[data-act=sim]'); b.textContent = 'Running…'; setTimeout(() => { sim = { total, r: simTotals({ spread, total, favFG: num(ALT.favFG) ?? 0.22, dogFG: num(ALT.dogFG) ?? 0.26 }) }; b.textContent = 'Run simulation'; paintOut(); }, 20); });
    paintOut(); wireHow(el);
  }
  draw();
}
