import { api, apiAll, JUICE_MIN, esc, seg, onSeg, store, pct, odds, line, fmtTime, fmtDay, howTo, wireHow, footNote, clearCache, ago, decOdds } from './core.js?v=202612091512';

const LGS = [['nfl', 'NFL'], ['cfb', 'College'], ['nba', 'NBA']];
const MK = { sp: 'Spread', tot: 'Total', ml: 'Moneyline' };
const BE = 110 / 210; // break-even at -110

function img(src, size = 22) { return src ? `<img class="logo" style="width:${size}px;height:${size}px" src="${esc(src)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : ''; }
function sideName(d, market, s) {
  if (market === 'tot') return s === 'a' ? 'Over' : 'Under';
  return (s === 'a' ? d.away : d.home)?.nick ?? '';
}
function lineTxt(market, v, s) {
  if (v === null || v === undefined) return '—';
  if (market === 'tot') return String(v);
  if (market === 'ml') return odds(v);
  return line(v);
}

// Grade a locked read against the final score.
function grade(b, g) {
  if (!g || g.state !== 'post' || g.home_score === null) return null;
  const hs = g.home_score, as = g.away_score;
  let r;
  if (b.market === 'tot') { const d = hs + as - Number(b.line); r = d === 0 ? 'P' : (d > 0) === (b.side === 'a') ? 'W' : 'L'; }
  else if (b.market === 'sp') { const m = (b.side === 'a' ? as - hs : hs - as) + Number(b.line); r = m === 0 ? 'P' : m > 0 ? 'W' : 'L'; }
  else { const won = b.side === 'a' ? as > hs : hs > as; r = hs === as ? 'P' : won ? 'W' : 'L'; }
  return r;
}
function units(r, o) { if (r === 'W') return o ? decOdds(o) - 1 : 100 / 110; if (r === 'L') return -1; return 0; }

// Start of the current betting week: the most recent Thursday at midnight, local time (a Monday night game belongs to the week before).
function weekStart(now = new Date()) {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  d.setDate(d.getDate() - ((d.getDay() - 4 + 7) % 7));
  return d;
}

export async function render(el) {
  const st = { lg: store.get('juice:lg', 'nfl'), show: store.get('juice:show', 'pre'), sort: store.get('juice:sort', 'time'), cat: 'all', open: new Set(store.get('juice:open', [])) };
  let rows = [], allRows = [], TOPS = [], bets = [], finals = new Map(), at = null, counts = {};

  async function load(quiet = false) {
    if (!quiet) el.innerHTML = '<div class="loading">Reading the splits…</div>';
    // Upcoming/Live look back 2 days; Final shows this betting week (Thursday through Wednesday) and clears when a new week starts.
    const since = new Date(Math.min(Date.now() - 2 * 86400e3, weekStart().getTime())).toISOString();
    const [latest, allBets, meta] = await Promise.all([
      api(`splits_latest?select=*&start_time=gte.${encodeURIComponent(since)}&order=start_time.asc`, { ttl: 60_000 }),
      // every locked read from every week, paged so the record never drops old weeks
      apiAll('juice_bets?select=*&locked=eq.true&order=start_time.desc', { ttl: 120_000 }),
      api('blobs?key=eq.action:splits&select=data', { ttl: 60_000 }),
    ]);
    at = meta[0]?.data?.at ? new Date(meta[0].data.at) : null;
    counts = Object.fromEntries(LGS.map(([k]) => [k, latest.filter((r) => r.league === k && r.status === 'scheduled').length]));
    allRows = latest;
    rows = latest.filter((r) => r.league === st.lg);
    bets = allBets;
    const ids = [...new Set(bets.map((b) => b.espn_id).filter(Boolean))];
    finals = new Map();
    for (let i = 0; i < ids.length; i += 150) {
      const part = await api(`games?select=id,state,home_score,away_score&id=in.(${ids.slice(i, i + 150).join(',')})`, { ttl: 300_000 });
      for (const g of part) finals.set(g.id, g);
    }
    draw();
  }

  function record(list) {
    let w = 0, l = 0, p = 0, u = 0;
    for (const b of list) { const r = grade(b, finals.get(b.espn_id)); if (!r) continue; if (r === 'W') w++; else if (r === 'L') l++; else p++; u += units(r, b.market === 'ml' ? b.odds : -110); }
    return { w, l, p, u, pct: w + l ? w / (w + l) : null };
  }

  // How a kind of read has actually done, graded: league + market (falls back to the whole league until there are 20 graded reads).
  const wilson = (w, n) => { if (!n) return [null, null]; const z = 1.96, p = w / n, d = 1 + z * z / n, c = (p + z * z / (2 * n)) / d, m = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / d; return [c - m, c + m]; };
  const TIER = { elite: ['ELITE TRACK RECORD', 'var(--mint)'], plus: ['PROFITABLE SO FAR', 'var(--gold)'], build: ['BUILDING A RECORD', 'var(--muted)'], cold: ['COLD, HISTORY IS LOSING', 'var(--clay)'] };
  // sub-kinds: spread/moneyline dog vs favorite (a spread of 0 counts with the favorites), total over vs under
  const subOf = (b) => b.market === 'tot' ? (b.side === 'a' ? 'over' : 'under') : b.market === 'sp' ? (Number(b.line) > 0 ? 'dog' : 'fav') : (Number(b.odds) > 0 ? 'dog' : 'fav');
  const SUBS = { sp: [['dog', 'Underdog (getting points)'], ['fav', 'Favorite (giving points)']], tot: [['over', 'Over'], ['under', 'Under']], ml: [['dog', 'Underdog'], ['fav', 'Favorite']] };
  function tierFor(lg, market, sub) {
    // each kind of read is judged on its own graded record only (market = null means every read in the league)
    const base = record(TOPS.filter((b) => b.league === lg && (!market || b.market === market) && (!sub || subOf(b) === sub))), n = base.w + base.l, p = base.pct;
    let t = 'build';
    if (n >= 30 && p >= 0.58 && base.u > 0) t = 'elite'; else if (n >= 20 && p >= BE) t = 'plus'; else if (n >= 20 && p < 0.476) t = 'cold';
    return { t, rec: base, n, scope: `${LGS.find((x) => x[0] === lg)?.[1] ?? lg} ${market ? MK[market].toLowerCase() + ' ' : ''}reads` };
  }
  function tierLine(lg, top) {
    const x = tierFor(lg, top.market), [lab] = TIER[x.t];
    return `<div style="font-size:12.5px;margin-top:6px;padding-top:6px;border-top:1px solid rgba(0,0,0,.2)"><b>${lab}</b> · ${esc(x.scope)}: ${x.rec.w}–${x.rec.l}${x.rec.p ? '–' + x.rec.p : ''}${x.n ? ` (${pct(x.rec.pct, 0)}, ${x.rec.u >= 0 ? '+' : ''}${x.rec.u.toFixed(1)}u)` : ''}</div>`;
  }

  function card(r) {
    const d = r.data, mk = d.mk ?? {}, sig = d.sig ?? [];
    const nb = r.num_bets ?? 0, thin = nb < JUICE_MIN.read, early = !thin && nb < JUICE_MIN.play;
    const top = thin ? null : sig[0];
    const juiciest = ['sp', 'tot', 'ml'].map((k) => [k, Math.max(Math.abs((mk[k]?.a?.m ?? 0) - (mk[k]?.a?.t ?? 0)), 0)]).sort((a, b) => b[1] - a[1])[0]?.[0];
    const live = r.status === 'inprogress', fin = r.status === 'complete';
    const when = live ? `<span class="pill-live">${esc(d.display || 'Live')}</span>` : fin ? '<span class="dim">Final</span>' : `${esc(fmtDay(r.start_time))} · ${esc(fmtTime(r.start_time))}`;
    const box = (k) => {
      const m = mk[k]; if (!m?.a) return '';
      const hot = k === juiciest;
      const sideRow = (s) => { const x = m[s]; if (!x) return ''; const gap = (x.m ?? 0) - (x.t ?? 0);
        return `<div style="margin-top:6px"><div class="row" style="justify-content:space-between;font-size:13px"><span>${esc(sideName(d, k, s))} <b class="num">${lineTxt(k, k === 'ml' ? x.o : x.v, s)}</b></span><span class="num"><span class="muted">${x.t ?? '—'}%</span> · <span class="mint">${x.m ?? '—'}%</span></span></div>
        <div class="bar" style="height:4px;margin-top:3px;position:relative"><i style="width:${x.t ?? 0}%;background:var(--muted)"></i></div><div class="bar" style="height:4px;margin-top:2px"><i style="width:${x.m ?? 0}%;background:var(--mint)"></i></div>
        ${Math.abs(gap) >= 15 ? `<div style="font-size:11.5px" class="${gap > 0 ? 'gold' : 'dim'}">${gap > 0 ? '+' : ''}${gap} money vs tickets</div>` : ''}</div>`; };
      const o = m.oa, open = k === 'ml' ? (m.oa?.o != null ? `${odds(m.oa.o)} / ${odds(m.oh?.o)}` : null) : k === 'tot' ? m.oa?.v : m.oh?.v != null ? `${d.home?.abbr} ${line(m.oh.v)}` : null;
      return `<div class="card" style="padding:10px 12px;background:var(--surface2);${hot ? 'border-color:var(--gold)' : ''}">
        <div class="row" style="justify-content:space-between"><b style="font-size:12px;letter-spacing:.12em;text-transform:uppercase;${hot ? 'color:var(--gold)' : ''}">${MK[k]}</b>${open !== null && open !== undefined ? `<span class="dim" style="font-size:11.5px">Open ${esc(String(open))}</span>` : ''}</div>
        ${sideRow('a')}${sideRow('h')}</div>`;
    };
    const flips = (d.flipLog ?? []).slice(-3).map((f) => { const [k, w] = f.f.split(':'); return `<span class="chip clay">${MK[k]} ${w} flipped</span>`; }).join(' ');
    const score = (live || fin) && d.score ? `<span class="disp num" style="font-size:20px">${d.score.a ?? ''}–${d.score.h ?? ''}</span>` : '';
    return `<div class="card">
      <div class="row" style="justify-content:space-between;font-size:13px"><span>${when}</span><span class="dim">${r.num_bets ? `${(r.num_bets / 1000).toFixed(1)}k bets` : ''}</span></div>
      <div class="row" style="justify-content:space-between;margin:8px 0"><div><div class="team">${img(d.away?.logo)}<span><b>${esc(d.away?.nick ?? '')}</b></span></div><div class="team" style="margin-top:4px">${img(d.home?.logo)}<span><b>${esc(d.home?.nick ?? '')}</b></span></div></div>${score}</div>
      ${flips ? `<div class="chips" style="margin-bottom:8px">${flips}</div>` : ''}
      <div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:8px">${box('sp')}${box('tot')}${box('ml')}</div>
      <div class="dim" style="font-size:11.5px;margin-top:6px"><span class="muted">■</span> tickets &nbsp; <span class="mint">■</span> money</div>
      ${top ? `<div style="margin-top:10px;background:var(--gold);color:var(--gold-ink);border-radius:12px;padding:12px 14px">
        <div class="row" style="justify-content:space-between"><b style="font-size:11.5px;letter-spacing:.14em">THE READ</b><span style="font-size:12.5px"><b>${top.conf}</b> conf · <b>${pct(top.chance)}</b> market chance</span></div>
        <div class="disp" style="font-size:24px;font-weight:700">${esc(sideName(d, top.market, top.side))} ${lineTxt(top.market, top.market === 'ml' ? top.odds : top.line, top.side)}${top.market !== 'ml' && top.odds ? ` <span style="font-size:16px">(${odds(top.odds)})</span>` : ''}</div>
        <div style="font-size:13.5px">${top.money}% of the money on ${esc(sideName(d, top.market, top.side))} with ${top.tix}% of the tickets${top.rlm ? ', and the line moved toward it against a lopsided public' : ''}.</div>
        ${early ? `<div style="font-size:12.5px;margin-top:6px;padding:6px 8px;border-radius:8px;background:rgba(0,0,0,.18)"><b>EARLY READ, NOT A PLAY YET.</b> Only ${nb.toLocaleString()} bets so far. This kind of read earned its record on games with ${JUICE_MIN.play.toLocaleString()}+ bets, and a split this early can flip before the start.</div>` : tierLine(r.league, top)}</div>`
      : thin && sig.length ? `<div class="dim" style="font-size:13px;margin-top:10px">No read yet: only ${nb.toLocaleString()} bets so far, too few to trust the split. A read shows at ${JUICE_MIN.read.toLocaleString()} bets and counts as a play at ${JUICE_MIN.play.toLocaleString()}. Most betting comes in the last day before the game.</div>`
      : `<div class="dim" style="font-size:13px;margin-top:10px">No read. Tickets and money agree.</div>`}
    </div>`;
  }

  function draw() {
    const wk = weekStart();
    let list = rows.filter((r) => st.show === 'pre' ? r.status === 'scheduled' : st.show === 'live' ? r.status === 'inprogress' : r.status === 'complete' && new Date(r.start_time) >= wk);
    if (st.cat === 'read') list = list.filter((r) => (r.data.sig ?? []).length && (r.num_bets ?? 0) >= JUICE_MIN.read);
    if (st.cat === 'rlm') list = list.filter((r) => (r.data.sig ?? []).some((s) => s.rlm));
    if (st.cat === 'lop') list = list.filter((r) => ['sp', 'tot'].some((k) => Math.max(r.data.mk?.[k]?.a?.t ?? 0, r.data.mk?.[k]?.h?.t ?? 0) >= 70));
    if (st.cat === 'flip') list = list.filter((r) => (r.data.flipLog ?? []).length);
    if (st.sort === 'bets') list.sort((a, b) => (b.num_bets ?? 0) - (a.num_bets ?? 0));
    if (st.sort === 'juice') list.sort((a, b) => ((b.data.sig ?? [])[0]?.conf ?? 0) - ((a.data.sig ?? [])[0]?.conf ?? 0));

    const tops = bets.filter((b) => b.is_top);
    TOPS = tops;
    const all = record(tops), byMk = Object.fromEntries(['sp', 'tot', 'ml'].map((k) => [k, record(tops.filter((b) => b.market === k))]));
    const strong = record(tops.filter((b) => b.gap >= 25)), rlm = record(tops.filter((b) => b.rlm));
    const lgRec = record(tops.filter((b) => b.league === st.lg));
    const recTxt = (r) => r.w + r.l ? `${r.w}–${r.l}${r.p ? '–' + r.p : ''}` : '—';
    const ready = (r) => r.status === 'scheduled' && (r.data.sig ?? []).length && (r.num_bets ?? 0) >= JUICE_MIN.play;
    const waiting = allRows.filter((r) => r.status === 'scheduled' && (r.data.sig ?? []).length && (r.num_bets ?? 0) < JUICE_MIN.play).length;
    const loud = rows.filter(ready).map((r) => ({ r, s: r.data.sig[0] })).sort((a, b) => b.s.conf - a.s.conf).slice(0, 6);


    // plays: upcoming reads, any sport, whose kind of read has a winning graded record; elite first
    const plays = allRows.filter(ready).map((r) => ({ r, s: r.data.sig[0], x: tierFor(r.league, r.data.sig[0].market) })).filter((o) => o.x.t === 'elite' || o.x.t === 'plus').sort((a, b) => (b.x.t === 'elite') - (a.x.t === 'elite') || b.s.conf - a.s.conf);
    const avoid = allRows.filter((r) => ready(r) && tierFor(r.league, r.data.sig[0].market).t === 'cold').length;
    const trRow = (lg, mk, sub, label) => { const list = tops.filter((b) => b.league === lg && (!mk || b.market === mk) && (!sub || subOf(b) === sub)), x = record(list), n = x.w + x.l; if (!n && sub) return ''; if (!n) return ''; const [lo, hi] = wilson(x.w, n), t = tierFor(lg, mk, sub).t, key = `${lg}|${mk}`;
      const open = st.open.has(key), name = sub ? `<span style="padding-left:20px" class="dim">${label}</span>` : `${mk ? `<span data-tr="${key}" style="cursor:pointer" title="Show dog/fav or over/under">${open ? '▾' : '▸'} ` : ''}${LGS.find((q) => q[0] === lg)[1]}${mk ? ' · ' + MK[mk].toLowerCase() : ' · all reads'}${mk ? '</span>' : ''}`;
      return `<tr${sub ? ' style="background:var(--surface2)"' : ''}><td>${name}</td><td class="r num">${x.w}–${x.l}${x.p ? '–' + x.p : ''}</td><td class="r num">${pct(x.pct, 1)}</td><td class="r num dim">${pct(lo, 0)}–${pct(hi, 0)}</td><td class="r num">${x.u >= 0 ? '+' : ''}${x.u.toFixed(1)}u</td><td class="r" style="color:${TIER[t][1]}">${n >= 20 ? TIER[t][0].split(',')[0].split(' ')[0] : 'Early'}</td></tr>`; };
    const mkRows = (lg, mk) => trRow(lg, mk) + (st.open.has(`${lg}|${mk}`) ? SUBS[mk].map(([k, lab]) => trRow(lg, mk, k, lab)).join('') : '');
    const trackRows = LGS.map(([lg]) => trRow(lg, null) + ['sp', 'tot', 'ml'].map((mk) => mkRows(lg, mk)).join('')).join('');
    const playsHtml = `<div class="sec" style="margin-top:6px"><h2>Plays: reads with a winning record</h2>
      ${plays.length ? `<div class="grid g3">${plays.map(({ r, s, x }) => `<div class="card hl" style="border-color:${TIER[x.t][1]}"><div class="dim" style="font-size:12px">${esc(r.data.away?.abbr)} @ ${esc(r.data.home?.abbr)} · ${esc(LGS.find((q) => q[0] === r.league)?.[1] ?? '')} · ${esc(fmtDay(r.start_time))} ${esc(fmtTime(r.start_time))}</div>
        <div class="row" style="justify-content:space-between;margin-top:4px"><b class="disp" style="font-size:20px">${esc(sideName(r.data, s.market, s.side))} ${lineTxt(s.market, s.market === 'ml' ? s.odds : s.line, s.side)}</b><span class="chip gold">${s.conf}</span></div>
        <div class="muted" style="font-size:12.5px">${MK[s.market]} · ${s.money}% money / ${s.tix}% tickets${s.rlm ? ' · moved' : ''}</div>
        <div style="font-size:12px;margin-top:6px;color:${TIER[x.t][1]}"><b>${TIER[x.t][0]}</b> · ${esc(x.scope)} ${x.rec.w}–${x.rec.l} (${pct(x.rec.pct, 0)})</div></div>`).join('')}</div>` : '<div class="card dim">No upcoming read belongs to a kind of read with a winning record right now.</div>'}
      <p class="stamp">${waiting ? `${waiting} more upcoming read${waiting > 1 ? 's are' : ' is'} left out because the game has fewer than ${JUICE_MIN.play.toLocaleString()} bets so far; they show up here once the betting fills in. ` : ''}${avoid ? `${avoid} upcoming read${avoid > 1 ? 's are' : ' is'} in a kind of read that has been losing (marked COLD on its card). ` : ''}Each kind of read is judged on its own record. Elite = 58%+ over 30+ graded reads and profitable. Profitable = above ${pct(BE, 1)} over 20+. Cold = below 47.6% over 20+. Everything else is still building. The range column is the 95% margin: a record over a small sample can look better than it is, so the low end of that range is the honest number.</p>
      <div class="card" style="padding:4px 12px;margin-top:8px"><table class="t"><tr><th>Kind of read (graded gold reads; tap ▸ to split)</th><th class="r">Record</th><th class="r">Win %</th><th class="r">95% range</th><th class="r">Units</th><th class="r">Status</th></tr>${trackRows}</table></div></div>`;

    el.innerHTML = `
    <div class="ph"><div><div class="kicker">Tickets vs. money</div><h1>The Juice</h1><p>Where the tickets are. Where the money is. When they split by 15 points or more, or the line moves against a lopsided public, that side is the read.</p></div>
      <div class="row"><span class="stamp">Splits ${esc(ago(at))}</span><button class="btn" data-act="refresh">↻ Refresh</button></div></div>
    ${howTo('How to read it', `<ol>
      <li><b>Tickets</b> (gray) is the share of bets, <b>money</b> (green) is the share of dollars. Bigger bettors move the money number.</li>
      <li>A <b>read</b> is the side with money at least 15 points above its tickets, or a line that moved toward a side while 65%+ of tickets were on the other one. The gold box is the strongest read in the game; the gold-edged box is the market with the widest split.</li>
      <li><b>Conf</b> is how wide the split is. <b>Market chance</b> is the book’s own no-vig probability, not a model. Moneylines only count between −200 and +250, because favorite money is inflated by bet size.</li>
      <li><b>Bet count matters.</b> Under ${JUICE_MIN.read.toLocaleString()} bets there is no read. From ${JUICE_MIN.read.toLocaleString()} to ${JUICE_MIN.play.toLocaleString()} the read is marked early and kept out of Plays and Today’s best bets, because the record was earned on games with ${JUICE_MIN.play.toLocaleString()}+ bets.</li>
      <li>The record below grades every gold read at its last pregame number. At −110 you need ${pct(BE, 1)} to break even.</li></ol>`, 'juice')}
    <div class="grid g4" style="margin-bottom:14px">
      <div class="card stat"><div class="k">Gold reads, all sports</div><div class="v num">${recTxt(all)}</div><div class="s">${pct(all.pct, 1)} · ${all.u >= 0 ? '+' : ''}${all.u.toFixed(1)}u · break-even ${pct(BE, 1)}</div></div>
      <div class="card stat"><div class="k">${LGS.find((x) => x[0] === st.lg)[1]} only</div><div class="v num">${recTxt(lgRec)}</div><div class="s">${pct(lgRec.pct, 1)} · ${lgRec.u >= 0 ? '+' : ''}${lgRec.u.toFixed(1)}u</div></div>
      <div class="card stat"><div class="k">Split 25+ points</div><div class="v num">${recTxt(strong)}</div><div class="s">${pct(strong.pct, 1)} · the loudest reads</div></div>
      <div class="card stat"><div class="k">Line moved against public</div><div class="v num">${recTxt(rlm)}</div><div class="s">${pct(rlm.pct, 1)}</div></div>
    </div>
    <p class="stamp">By market: spread ${recTxt(byMk.sp)} · total ${recTxt(byMk.tot)} · moneyline ${recTxt(byMk.ml)}. Tracking started Nov 16, 2026, so the sample is small; give it a few weeks before trusting any of it.</p>
    <div class="row" style="margin:14px 0 10px">${seg('lg', LGS.map(([k, l]) => [k, `${l} ${counts[k] ?? ''}`]), st.lg)}</div>
    ${playsHtml}
    ${loud.length ? `<div class="sec" style="margin-top:6px"><h2>Loudest reads</h2><div class="grid g3">${loud.map(({ r, s }) => `<div class="card hl"><div class="dim" style="font-size:12px">${esc(r.data.away?.abbr)} @ ${esc(r.data.home?.abbr)} · ${esc(fmtDay(r.start_time))} ${esc(fmtTime(r.start_time))}</div>
      <div class="row" style="justify-content:space-between;margin-top:4px"><b class="disp" style="font-size:20px">${esc(sideName(r.data, s.market, s.side))} ${lineTxt(s.market, s.market === 'ml' ? s.odds : s.line, s.side)}</b><span class="chip gold">${s.conf}</span></div>
      <div class="muted" style="font-size:12.5px">${MK[s.market]} · ${s.money}% money / ${s.tix}% tickets${s.rlm ? ' · moved' : ''}</div></div>`).join('')}</div></div>` : ''}
    <div class="row" style="margin:18px 0 10px">
      ${seg('show', [['pre', 'Upcoming'], ['live', 'Live'], ['fin', 'Final']], st.show)}
      ${seg('cat', [['all', 'All'], ['read', 'Has a read'], ['lop', 'Lopsided'], ['rlm', 'Moved'], ['flip', 'Flipped']], st.cat)}
      ${seg('sort', [['time', 'By time'], ['bets', 'Most bets'], ['juice', 'Most juice']], st.sort)}
    </div>
    ${st.show === 'fin' ? `<p class="stamp">This week's finished games (since ${esc(fmtDay(wk.toISOString()))}). They clear out when the new week starts Thursday. The record at the top counts every graded read from every week since Nov 16.</p>` : ''}
    <div class="grid g2">${list.map(card).join('') || '<div class="empty">Nothing here right now.</div>'}</div>
    ${footNote('Ticket and money percentages: Action Network’s public consensus board (DraftKings, FanDuel, BetMGM, Caesars, BetRivers and others), checked every 10 minutes. Openers: Action Network’s opening line. Juice keeps every reading and flags when the public side flips.')}`;

    onSeg(el, 'lg', (v) => { st.lg = v; store.set('juice:lg', v); load(); });
    onSeg(el, 'show', (v) => { st.show = v; store.set('juice:show', v); draw(); });
    onSeg(el, 'sort', (v) => { st.sort = v; store.set('juice:sort', v); draw(); });
    onSeg(el, 'cat', (v) => { st.cat = v; draw(); });
    el.querySelectorAll('[data-tr]').forEach((x) => { x.onclick = () => { const k = x.dataset.tr; st.open.has(k) ? st.open.delete(k) : st.open.add(k); store.set('juice:open', [...st.open]); draw(); }; });
    el.querySelector('[data-act=refresh]').onclick = () => { clearCache(); load(); };
    wireHow(el);
  }
  await load();
  const t = setInterval(() => { clearCache(); load(true); }, 5 * 60_000);
  return () => clearInterval(t);
}
