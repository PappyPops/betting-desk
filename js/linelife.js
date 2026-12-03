import { games, api, line, esc, logo, seg, onSeg, store, pct, fmtTime, fmtDay, howTo, wireHow, footNote, clearCache, sgn, unitsAt110, SB_URL, SB_KEY } from './core.js?v=202612031804';
import { flagNow, loadFlags, gradeFlags, TRIG, historyNote, SNAPS_FROM } from './moves.js?v=202612031804';
import { trackBtn } from './mybets.js?v=202612031804';
import { nflHist } from './hist.js?v=202612031804';

// Totals rules written up front (not mined from the data), then checked on two separate halves of history.
export const CUTS = [
  { id: 'wind', side: 'under', name: 'Wind 15+ mph', why: 'Wind shortens the passing game and kicking range.', test: (g) => g.wind !== null && g.wind >= 15 && g.roof !== 'dome' && g.roof !== 'closed' },
  { id: 'cold', side: 'under', name: 'Freezing, outdoors', why: 'Kickoff temperature at or below 32°F.', test: (g) => g.temp !== null && g.temp <= 32 && g.roof === 'outdoors' },
  { id: 'hi', side: 'under', name: 'Total 50 or higher', why: 'The market tends to shade big totals up for over bettors.', test: (g) => g.total_line >= 50 },
  { id: 'lo', side: 'over', name: 'Total 38 or lower', why: 'Low totals leave little room for an under.', test: (g) => g.total_line <= 38 },
  { id: 'divhi', side: 'under', name: 'Division game, total 46+', why: 'Teams that see each other twice a year know each other.', test: (g) => g.div_game === 1 && g.total_line >= 46 },
  { id: 'dome', side: 'over', name: 'Dome, total 44 or lower', why: 'Indoor games priced like outdoor ones.', test: (g) => (g.roof === 'dome' || g.roof === 'closed') && g.total_line <= 44 },
  { id: 'prime', side: 'under', name: 'Prime time', why: 'Night games draw public over money.', test: (g) => g.gametime && Number(g.gametime.slice(0, 2)) >= 20 },
  { id: 'thu', side: 'under', name: 'Thursday game', why: 'Short week, simpler game plans.', test: (g) => g.weekday === 'Thursday' },
];

export function grade(list, side) {
  let w = 0, l = 0, p = 0;
  for (const g of list) {
    if (g.pts === null || g.total_line === null) continue;
    const d = g.pts - g.total_line;
    if (d === 0) p++; else if ((d > 0) === (side === 'over')) w++; else l++;
  }
  return { w, l, p, pct: w + l ? w / (w + l) : null };
}
const recTxt = (r) => r.w + r.l ? `${r.w}–${r.l}${r.p ? '–' + r.p : ''}` : '—';

export async function render(el) {
  const st = { lg: store.get('ll:lg', 'nfl'), view: 'board', sort: store.get('ll:sort', 'time') };
  let rows = [], hist = null, flagRec = null, opened = new Map();

  async function load() {
    el.innerHTML = '<div class="loading">Pulling the book…</div>';
    const seasonStart = st.lg === 'nba' ? '2026-10-01' : '2026-08-01';
    rows = await games({ league: st.lg, from: seasonStart, ttl: 90_000 });
    // when each game's line first showed up: the first saved line change, or when the game was first seen if its line predates the line history
    try {
      const up = rows.filter((g) => g.state === 'pre').map((g) => g.id);
      const from = new Date(SNAPS_FROM).getTime() + 30 * 60e3;
      for (let i = 0; i < up.length; i += 150) for (const r of await api(`line_opened?select=game_id,opened&game_id=in.(${up.slice(i, i + 150).join(',')})`, { ttl: 300_000 })) opened.set(String(r.game_id), new Date(r.opened).getTime() > from ? r.opened : null);
    } catch (_) { /* sort falls back to first seen */ }
    if (st.lg === 'nfl' && !hist) hist = await nflHist();
    draw();
    // grade the move signal across all three leagues (doesn't hold up the page)
    if (!flagRec) {
      const recent = (await Promise.all(['nfl', 'cfb', 'nba'].map((lg) => games({ league: lg, from: '2026-11-16', ttl: 300_000 })))).flat();
      const fl = await loadFlags(recent); flagRec = gradeFlags(fl);
      // the one flag type with a proven history backing (NFL totals that fell 4+), tracked on its own
      flagRec.hist = gradeFlags(fl.filter((f) => f.g.league === 'nfl' && historyNote('nfl', f)?.tone === 'mint')).all;
      // Strong flags as saved the first time they were seen, graded at the frozen flag number
      try { const keys = new Set((await api('strong_flags?select=game_id,mk,side', { ttl: 60_000 })).map((r) => `${r.game_id}|${r.mk}|${r.side}`)); flagRec.strong = gradeFlags(fl.filter((f) => keys.has(`${f.g.id}|${f.mk}|${f.side}`))).all; } catch { /* table not readable: no row */ }
      draw();
    }
  }

  function draw() {
    const now = Date.now();
    const finals = rows.filter((g) => g.state === 'post' && g.close_total > 0 && g.home_score !== null);
    const vs = (key) => {
      let o = 0, u = 0, p = 0;
      for (const g of finals) { const t = g[key]; if (!(t > 0)) continue; const d = g.home_score + g.away_score - t; d > 0 ? o++ : d < 0 ? u++ : p++; }
      return { o, u, p };
    };
    const vClose = vs('close_total'), vOpen = vs('open_total');
    const avgMiss = finals.length ? finals.reduce((a, g) => a + (g.home_score + g.away_score - g.close_total), 0) / finals.length : null;
    const upcoming = rows.filter((g) => g.state === 'pre' && new Date(g.start_time).getTime() < now + 8 * 86400e3 && g.total !== null);
    const moved = upcoming.map((g) => ({ g, mv: g.open_total !== null ? Number(g.total) - Number(g.open_total) : 0 }));

    // cuts (NFL)
    let cutHtml = '', liveCuts = new Map();
    if (st.lg === 'nfl' && hist) {
      const done = hist.games.filter((g) => g.done && g.total_line !== null && g.game_type === 'REG');
      const A = done.filter((g) => g.season <= 2013), B = done.filter((g) => g.season >= 2014 && g.season <= 2025), C = done.filter((g) => g.season === 2026);
      const res = CUTS.map((c) => {
        const a = grade(A.filter(c.test), c.side), b = grade(B.filter(c.test), c.side), now26 = grade(C.filter(c.test), c.side);
        const holds = a.pct !== null && b.pct !== null && a.pct > 0.524 && b.pct > 0.524 && (a.w + a.l) >= 60 && (b.w + b.l) >= 60;
        return { ...c, a, b, now26, holds };
      });
      // which upcoming games each holding cut applies to
      for (const g of hist.games.filter((x) => x.season === 2026 && !x.done && x.espn)) {
        const live = rows.find((r) => r.id === String(g.espn));
        if (!live || live.state !== 'pre') continue;
        const gg = { ...g, total_line: live.total !== null ? Number(live.total) : g.total_line };
        if (gg.total_line === null) continue;
        const hits = res.filter((c) => c.holds && c.test(gg));
        if (hits.length) liveCuts.set(live.id, hits);
      }
      const yr = res.filter((c) => c.holds).reduce((a, c) => ({ w: a.w + c.now26.w, l: a.l + c.now26.l }), { w: 0, l: 0 });
      cutHtml = `
      <div class="sec"><h2>Cuts</h2><p class="sub">Rules written down first, then checked on two separate halves of NFL history (2002–2013 and 2014–2025). A cut only “holds” if it beat 52.4% (break-even at −110) in both halves. This season’s record is the real test. Held cuts are ${yr.w}–${yr.l} in 2026.</p>
      <div class="card" style="padding:4px 12px;overflow-x:auto"><table class="t">
        <tr><th>Cut</th><th>Play</th><th class="r">2002–13</th><th class="r">2014–25</th><th class="r">2026</th><th></th></tr>
        ${res.map((c) => `<tr><td><b>${esc(c.name)}</b><div class="dim" style="font-size:12px">${esc(c.why)}</div></td><td>${c.side === 'under' ? '<span class="chip clay">Under</span>' : '<span class="chip gold">Over</span>'}</td>
          <td class="r num">${recTxt(c.a)}<div class="dim" style="font-size:12px">${pct(c.a.pct, 1)}</div></td>
          <td class="r num">${recTxt(c.b)}<div class="dim" style="font-size:12px">${pct(c.b.pct, 1)}</div></td>
          <td class="r num">${recTxt(c.now26)}<div class="dim" style="font-size:12px">${pct(c.now26.pct, 1)}</div></td>
          <td class="r">${c.holds ? '<span class="chip mint">Holds</span>' : '<span class="chip off">Doesn’t hold</span>'}</td></tr>`).join('')}
      </table></div></div>`;
    }

    const openedAt = (g) => { const o = opened.get(String(g.id)); return new Date(o ?? g.first_seen ?? g.start_time).getTime(); };
    const trigT = TRIG[st.lg].tot;
    const boardScore = ({ g, mv }) => Math.abs(mv || 0) / trigT + (liveCuts.get(g.id) || []).length;
    const SORTS = { time: (a, b) => new Date(a.g.start_time) - new Date(b.g.start_time), signal: (a, b) => boardScore(b) - boardScore(a), move: (a, b) => Math.abs(b.mv || 0) - Math.abs(a.mv || 0), new: (a, b) => openedAt(b.g) - openedAt(a.g) };
    const board = moved.sort(SORTS[st.sort] || SORTS.time).map(({ g, mv }) => {
      const d = g.data, cuts = liveCuts.get(g.id) || [];
      const big = Math.abs(mv) >= (st.lg === 'nba' ? 3 : 2);
      return `<tr data-tl="${esc(g.id)}" title="Tap for the line's timeline" style="cursor:pointer;${cuts.length ? 'box-shadow:inset 3px 0 0 var(--gold)' : ''}">
        <td><div class="team">${logo(d.away)}<span>${esc(d.away.short)}</span></div><div class="team" style="margin-top:3px">${logo(d.home)}<span>${d.neutral ? 'vs' : '@'} ${esc(d.home.short)}</span></div></td>
        <td class="muted" style="font-size:13px">${esc(fmtDay(g.start_time))}<br>${esc(fmtTime(g.start_time))}${st.sort === 'new' ? `<div class="dim" style="font-size:11.5px">line up ${opened.get(String(g.id)) ? `${esc(fmtDay(opened.get(String(g.id))))} ${esc(fmtTime(opened.get(String(g.id))))}` : 'before Nov 17'}</div>` : ''}</td>
        <td class="r num disp" style="font-size:20px">${g.open_total ?? '—'}</td>
        <td class="r num disp" style="font-size:20px">${g.total ?? '—'}</td>
        <td class="r num ${big ? (mv > 0 ? 'gold' : 'clay') : 'dim'}">${mv ? sgn(mv) : '0'}</td>
        <td>${cuts.map((c) => `<span class="chip ${c.side === 'under' ? 'clay' : 'gold'}" title="${esc(c.why)}">${c.side === 'under' ? 'Under' : 'Over'} · ${esc(c.name)}</span>`).join(' ')}</td></tr>`;
    }).join('');

    const LGN = { nfl: 'NFL', cfb: 'College', nba: 'NBA' };
    const team = (g, side) => g.data?.[side]?.short ?? (side === 'home' ? g.home : g.away);
    const pick = (g, f, n) => f.mk === 'tot' ? `${f.side === 'over' ? 'Over' : 'Under'} ${n}` : `${team(g, f.side)} ${line(n)}`;
    const movers = rows.filter((g) => g.state === 'pre' && new Date(g.start_time).getTime() > now + 3600e3 && new Date(g.start_time).getTime() < now + 8 * 86400e3)
      .flatMap((g) => flagNow(g).map((f) => ({ g, f })));
    // signal strength: how far past the trigger it has moved, plus history backing it; flags history says not to chase go last
    // estimated chance the flagged side wins at the flagged number. A move by itself has no proven edge, so it starts at
    // 50%; NFL history and cuts that hold raise or lower it, each record shrunk toward break-even (150 games' worth).
    const shrink = (w, l) => (w + 0.524 * 150) / (w + l + 150);
    const chance = ({ g, f }) => {
      const h = historyNote(st.lg, f), why = [];
      let p = 0.5, conflict = false;
      if (h?.tone === 'mint') { p = Math.max(p, shrink(82, 57)); why.push('NFL history on 4+ point drops'); }
      if (h?.tone === 'clay') { p = shrink(63, 90); why.push('NFL history says big favorite moves fade'); }
      if (f.mk === 'tot') for (const c of liveCuts.get(g.id) || []) {
        if (c.side !== f.side) { conflict = true; why.push(`${c.name} cut leans ${c.side}`); continue; }
        const q = shrink(c.a.w + c.b.w, c.a.l + c.b.l); if (q > p) p = q; why.push(`${c.name} cut`);
      }
      // this tool's own graded flags for this league and market (frozen when they fired, Nov 16 on) count too
      const own = flagRec?.[`${st.lg}:${f.mk}`];
      if (own && own.w + own.l >= 30) { const q = shrink(own.w, own.l); if (q > p) { p = q; why.push(`these flags are ${own.w}–${own.l} so far`); } }
      if (conflict) p = Math.min(p, 0.5);
      return { p, why, strong: p >= 0.55 };
    };
    const flagScore = (m) => { const h = historyNote(st.lg, m.f); return chance(m).p * 100 + m.f.move / TRIG[st.lg][m.f.mk] / 10 - (h?.tone === 'clay' ? 100 : 0); }; // win chance first, size of the move breaks ties
    const MS = { time: (a, b) => new Date(a.g.start_time) - new Date(b.g.start_time) || flagScore(b) - flagScore(a), signal: (a, b) => flagScore(b) - flagScore(a), move: (a, b) => b.f.move - a.f.move, new: (a, b) => openedAt(b.g) - openedAt(a.g) };
    movers.sort(MS[st.sort] || MS.signal);
    // save each Strong flag the first time it's seen (the server freezes that first sighting and only accepts games that haven't started), so the Strong record can't be rewritten after the fact
    const sent = (window.__strongSent ||= new Set());
    for (const m of movers) {
      const c = chance(m); if (!c.strong) continue;
      const k = `${m.g.id}|${m.f.mk}|${m.f.side}`; if (sent.has(k)) continue; sent.add(k);
      fetch(`${SB_URL}/rest/v1/rpc/note_strong`, { method: 'POST', headers: { apikey: SB_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ p_game: String(m.g.id), p_mk: m.f.mk, p_side: m.f.side, p_num: m.f.num, p_p: +c.p.toFixed(3) }) }).catch(() => {});
    }
    const fr = (k) => flagRec?.[k];
    const recCell = (b) => b && b.n ? `${b.w}–${b.l}${b.p ? '–' + b.p : ''}<div class="dim" style="font-size:12px">${pct(b.w + b.l ? b.w / (b.w + b.l) : null, 1)}</div>` : '—';
    const clvCell = (b) => b && b.n ? `${b.beat} of ${b.n}<div class="dim" style="font-size:12px">${b.same} same · ${b.back} came back</div>` : '—';
    const movesHtml = `
    <div class="sec"><h2>Moving lines</h2><p class="sub">The opener is where books make mistakes, and the move shows which side they were wrong on. When a line has moved ${TRIG[st.lg].tot}+ on a total or ${TRIG[st.lg].sp}+ on a spread, the side it moved toward is flagged with the number to get and the point where it’s no longer worth chasing. A move by itself is about a coin flip at the new number, so “get it at” is price discipline, not a pick. <b class="gold">Gold</b> cards are the ones where NFL history or a cut that holds puts the estimated win chance at 55% or better (break-even at −110 is 52.4%).</p>
      ${movers.length ? `<div class="grid g3">${movers.map(({ g, f }) => { const ch = chance({ g, f }); return `<div class="card"${ch.strong ? ' style="border-color:var(--gold);box-shadow:inset 0 0 0 1px var(--gold);background:linear-gradient(180deg,#f0b4291a,transparent 60%)"' : ''}>
        <div class="row" style="justify-content:space-between;font-size:12.5px"><span>${esc(fmtDay(g.start_time))} · ${esc(fmtTime(g.start_time))}</span><span>${ch.strong ? '<span class="chip gold">Strong</span> ' : ''}<span class="chip">${f.mk === 'tot' ? 'Total' : 'Spread'}</span></span></div>
        <div class="dim" style="font-size:13px;margin-top:6px">${esc(team(g, 'away'))} @ ${esc(team(g, 'home'))}</div>
        <div class="disp" style="font-size:22px;margin:2px 0">${esc(pick(g, f, f.num))}</div>
        <div style="font-size:13px">Opened ${esc(pick(g, f, f.open))} · moved ${f.move} toward this side</div>
        ${(() => { const h = historyNote(st.lg, f); return h && h.tone === 'clay' ? `<div style="font-size:13px;margin-top:6px;padding-top:6px;border-top:1px solid var(--line2)" class="clay"><b>${esc(h.text)}</b></div>`
          : `<div style="font-size:13px;margin-top:6px;padding-top:6px;border-top:1px solid var(--line2)"><b class="mint">Get it at ${esc(pick(g, f, f.num))} or better.</b> <span class="clay">Pass past ${esc(pick(g, f, f.limit))}.</span>${h ? `<div class="mint" style="font-size:12.5px;margin-top:4px">${esc(h.text)}</div>` : ''}<div style="text-align:right;margin-top:6px"><button class="btn" data-tlb="${esc(g.id)}" style="padding:4px 10px;font-size:12px;margin-right:6px">Timeline</button>${trackBtn({ gid: String(g.id), market: f.mk, side: f.side, line: f.num, label: pick(g, f, f.num), game: `${team(g, 'away')} @ ${team(g, 'home')}`, start: g.start_time, tool: 'Line Life' })}</div></div>`; })()}
        <div class="dim" style="font-size:12px;margin-top:6px">Est. win chance <b class="${ch.strong ? 'gold' : ch.p < 0.5 ? 'clay' : ''}">${Math.round(ch.p * 100)}%</b> · ${ch.why.length ? esc(ch.why.join(' · ')) : 'the move alone (no proven edge, price only)'}</div></div>`; }).join('')}</div>` : '<div class="empty">No line has moved enough yet.</div>'}
      <div class="card" style="padding:4px 12px;overflow-x:auto;margin-top:12px"><table class="t"><tr><th>Does the flag work?</th><th class="r">Line kept moving past the flag</th><th class="r">Record at the flagged number</th></tr>
        ${[['all', 'All leagues'], ...['nfl', 'cfb', 'nba'].flatMap((lg) => [[`${lg}:tot`, `${LGN[lg]} totals`], [`${lg}:sp`, `${LGN[lg]} spreads`]]), ['strong', 'Strong badge (saved when first seen)'], ['hist', 'NFL totals that fell 4+ (history-backed)']].map(([k, lab]) => `<tr><td>${lab}</td><td class="r num">${flagRec ? clvCell(fr(k)) : '…'}</td><td class="r num">${flagRec ? recCell(fr(k)) : '…'}</td></tr>`).join('')}</table></div>
      <p class="stamp">NFL history notes: TeamRankings’ opening and closing lines since 2008, graded at the close. Each flag is frozen the first time it fires (every line change has been saved since Nov 16, 2026) and graded at that number. “Kept moving” means the closing line ended up worse than the flagged number, so taking the flag beat the close. Break-even is 52.4% at −110. These rules were written before any flag was graded.</p></div>`;

    el.innerHTML = `
    <div class="ph"><div><div class="kicker">Line tracker</div><h1>Line Life</h1><p>Open, close, and what actually scored. The opener posts when the book hangs it, the number becomes the close at kickoff, and the final is measured against both.</p></div>
      <button class="btn" data-act="refresh">↻ Refresh</button></div>
    ${howTo('How to read it', `<ol>
      <li><b>Moving lines</b> flags any total or spread that has moved far enough from the opener, with the number to get and where to stop chasing it. The table under it grades every flag.</li>
      <li><b>Season</b> shows how finals landed against the closing total and the opener. A market that’s right should split about 50/50.</li>
      <li><b>Sort</b> applies to both lists. Strongest signal ranks by estimated win chance (gold first), then by how far the line has moved, and puts moves history says not to chase last. Newest line shows when each line first appeared, so you can catch openers early.</li>
      <li><b>Board</b> lists every upcoming total with its open, the number now, and the move. Big moves are highlighted. Tap any game (or Timeline on a card) to see every change since the open, with fast jumps marked in gold. A gold edge means a cut that holds applies to that game.</li>
      <li><b>Cuts</b> (NFL) are simple rules checked on two separate halves of history. The old version mined patterns on past seasons and went 16–22 this year; these have to survive both halves before they light up.</li></ol>`, 'll')}
    <div class="row" style="margin-bottom:14px;gap:8px;flex-wrap:wrap">${seg('lg', [['nfl', 'NFL'], ['cfb', 'College'], ['nba', 'NBA']], st.lg)}<span class="row" style="gap:6px"><span class="dim" style="font-size:13px">Sort</span>${seg('sort', [['time', 'Start time'], ['signal', 'Strongest signal'], ['move', 'Biggest move'], ['new', 'Newest line']], st.sort)}</span></div>
    <div class="grid g4">
      <div class="card stat"><div class="k">Measured</div><div class="v num">${finals.length}</div><div class="s">finals with a closing total</div></div>
      <div class="card stat"><div class="k">Vs the close</div><div class="v num">${vClose.o}–${vClose.u}${vClose.p ? '–' + vClose.p : ''}</div><div class="s">over–under${vClose.p ? '–push' : ''}</div></div>
      <div class="card stat"><div class="k">Vs the open</div><div class="v num">${vOpen.o}–${vOpen.u}${vOpen.p ? '–' + vOpen.p : ''}</div><div class="s">over–under${vOpen.p ? '–push' : ''}</div></div>
      <div class="card stat"><div class="k">Avg miss</div><div class="v num">${avgMiss === null ? '—' : sgn(avgMiss)}</div><div class="s">final minus close, points</div></div>
    </div>
    ${movesHtml}
    <div class="sec"><h2>On the board</h2><p class="sub">${upcoming.length} totals posted in the next 8 days. Moves are measured from DraftKings’ opener.</p>
      <div class="card" style="padding:4px 12px;overflow-x:auto"><table class="t">
      <tr><th>Game</th><th>When</th><th class="r">Open</th><th class="r">Now</th><th class="r">Move</th><th>Cuts</th></tr>
      ${board || '<tr><td colspan="6" class="muted">No totals posted yet.</td></tr>'}</table></div></div>
    ${cutHtml}
    ${footNote(`Lines: DraftKings via ESPN, checked every 5 minutes. ${st.lg === 'nfl' ? 'History: nflverse closing totals, 2002–2025.' : ''} Not a promise.`)}`;

    onSeg(el, 'lg', (v) => { st.lg = v; store.set('ll:lg', v); opened = new Map(); load(); });
    onSeg(el, 'sort', (v) => { st.sort = v; store.set('ll:sort', v); draw(); });
    el.querySelector('[data-act=refresh]').onclick = () => { clearCache(); load(); };
    el.querySelectorAll('[data-tlb]').forEach((b) => b.onclick = () => timeline(b.dataset.tlb));
    el.querySelectorAll('[data-tl]').forEach((r) => r.onclick = (e) => { if (e.target.closest('button,a,input')) return; timeline(r.dataset.tl); });
    wireHow(el);
  }

  // ---- line timeline: every saved change since the open, split into fast jumps and slow drift ----
  const FAST = { nfl: { tot: 1, sp: 1 }, cfb: { tot: 1.5, sp: 1.5 }, nba: { tot: 1.5, sp: 1 } };
  function chart(pts, open, label, fmt) {
    if (pts.length < 2) return `<div class="dim" style="font-size:13px">${label}: no change saved yet.</div>`;
    const W = 560, H = 150, P = 28;
    const t0 = pts[0].t, t1 = pts[pts.length - 1].t, vs = pts.map((p) => p.v).concat(open ?? []), lo = Math.min(...vs) - 0.5, hi = Math.max(...vs) + 0.5;
    const x = (t) => P + (W - 2 * P) * (t1 === t0 ? 0 : (t - t0) / (t1 - t0)), y = (v) => H - P + 6 - (H - 2 * P) * ((v - lo) / (hi - lo || 1));
    let d = `M${x(pts[0].t).toFixed(1)},${y(pts[0].v).toFixed(1)}`;
    for (let i = 1; i < pts.length; i++) d += ` H${x(pts[i].t).toFixed(1)} V${y(pts[i].v).toFixed(1)}`; // step line: the number held until it changed
    const dots = pts.filter((p) => p.fast).map((p) => `<circle cx="${x(p.t).toFixed(1)}" cy="${y(p.v).toFixed(1)}" r="4.5" fill="var(--gold)"><title>${esc(fmtDay(new Date(p.t).toISOString()))} ${esc(fmtTime(new Date(p.t).toISOString()))}: ${fmt(p.v)}</title></circle>`).join('');
    const ticks = [lo + 0.5, (lo + hi) / 2, hi - 0.5].map((v) => `<text x="4" y="${y(v) + 4}" font-size="11" fill="var(--muted)">${fmt(Math.round(v * 2) / 2)}</text>`).join('');
    return `<div class="kicker" style="color:var(--muted);margin:10px 0 4px">${label}</div><svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto">${ticks}
      ${open !== null && open !== undefined ? `<line x1="${P}" x2="${W - P}" y1="${y(open)}" y2="${y(open)}" stroke="var(--line2)" stroke-dasharray="4 4"/><text x="${W - P}" y="${y(open) - 4}" font-size="11" fill="var(--muted)" text-anchor="end">open ${fmt(open)}</text>` : ''}
      <path d="${d}" fill="none" stroke="var(--fg)" stroke-width="2.2"/>${dots}
      <text x="${P}" y="${H - 4}" font-size="11" fill="var(--muted)">${esc(fmtDay(new Date(t0).toISOString()))}</text><text x="${W - P}" y="${H - 4}" font-size="11" fill="var(--muted)" text-anchor="end">${esc(fmtDay(new Date(t1).toISOString()))}</text></svg>`;
  }
  // fast = a move of the threshold or more inside 30 minutes; everything else is drift
  function split(pts, th) {
    let fast = 0, drift = 0; const jumps = [];
    for (let i = 1; i < pts.length; i++) {
      const dv = pts[i].v - pts[i - 1].v; if (!dv) continue;
      let j = i - 1; while (j > 0 && pts[i].t - pts[j - 1].t <= 30 * 60e3) j--;
      const win = pts[i].v - pts[j].v;
      // it must hold: back to the old number (or past it) within 6 hours means the book was testing, not reacting
      const before = pts[j].v, held = !pts.slice(i + 1).some((p) => p.t - pts[i].t <= 6 * 3600e3 && (win > 0 ? p.v <= before : p.v >= before));
      if (Math.abs(win) >= th && Math.sign(win) === Math.sign(dv) && held) { fast += dv; pts[i].fast = true; jumps.push({ t: pts[i].t, dv }); } else drift += dv;
    }
    return { fast, drift, jumps };
  }
  async function timeline(gid) {
    const g = rows.find((r) => String(r.id) === String(gid)); if (!g) return;
    const ov = document.createElement('div');
    ov.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.6);z-index:50;display:flex;align-items:flex-start;justify-content:center;overflow-y:auto;padding:24px 12px';
    ov.innerHTML = '<div class="card" style="max-width:640px;width:100%;margin:auto;padding:18px"><div class="loading">Loading every line change…</div></div>';
    el.appendChild(ov);
    const close = () => { ov.remove(); document.removeEventListener('keydown', esc_); }; const esc_ = (e) => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', esc_); ov.onclick = (e) => { if (e.target === ov) close(); };
    const snaps = await api(`line_snaps?select=ts,spread_home,total&game_id=eq.${encodeURIComponent(gid)}&order=ts.asc&limit=5000`, { ttl: 60_000 }).catch(() => []);
    const series = (k) => { const out = []; for (const s0 of snaps) { const v = s0[k]; if (v === null || v === undefined) continue; const n = Number(v), t = new Date(s0.ts).getTime(); if (!out.length || out[out.length - 1].v !== n) out.push({ t, v: n }); }
      // the feed sometimes flickers between two numbers: a change that comes straight back within an hour is noise
      for (let again = true; again;) { again = false; for (let i = 1; i < out.length - 1; i++) if (out[i + 1].v === out[i - 1].v && out[i + 1].t - out[i].t < 3600e3) { out.splice(i, 2); again = true; break; } }
      if (out.length && new Date(g.start_time).getTime() > Date.now()) out.push({ t: Date.now(), v: out[out.length - 1].v }); return out; };
    const tot = series('total'), sp = series('spread_home');
    const th = FAST[st.lg] ?? FAST.nfl, sT = split(tot, th.tot), sS = split(sp, th.sp);
    const d = g.data, hs = (v) => `${d.home.abbr} ${line(v)}`;
    const story = (s0, pts, lab, fmt, open) => { if (pts.length < 2) return ''; const net = pts[pts.length - 1].v - pts[0].v;
      const pre = open !== null && open !== undefined && Number(open) !== pts[0].v ? ` It had already moved ${fmt(Number(open))} → ${fmt(pts[0].v)} before every change was being saved.` : '';
      if (!net && !s0.jumps.length) return `<li><b>${lab}:</b> no real move since ${esc(fmtDay(new Date(pts[0].t).toISOString()))}.${pre}</li>`;
      return `<li><b>${lab}:</b> ${fmt(pts[0].v)} → ${fmt(pts[pts.length - 1].v)}.${pre} ${s0.jumps.length >= 2 && !s0.fast ? `The book went back and forth: ${s0.jumps.length} quick moves that cancelled out${s0.drift ? `, plus ${sgn(s0.drift)} of slow drift` : ''}.` : s0.jumps.length ? `${s0.jumps.length} fast jump${s0.jumps.length > 1 ? 's' : ''} (${s0.jumps.slice(0, 4).map((j) => `${esc(fmtDay(new Date(j.t).toISOString()))} ${esc(fmtTime(new Date(j.t).toISOString()))} ${sgn(j.dv)}`).join(', ')}${s0.jumps.length > 4 ? '…' : ''}) moved it ${sgn(s0.fast)}; slow drift moved it ${sgn(s0.drift)}.` : `All drift, no fast jumps (${sgn(net)}).`}</li>`; };
    ov.firstElementChild.innerHTML = `
      <div class="row" style="justify-content:space-between"><b class="disp" style="font-size:20px">${esc(d.away.short)} @ ${esc(d.home.short)}</b><button class="btn" data-x>Close</button></div>
      <div class="dim" style="font-size:12.5px">${esc(fmtDay(g.start_time))} ${esc(fmtTime(g.start_time))} · ${snaps.length} saved checks since ${snaps[0] ? esc(fmtDay(snaps[0].ts)) : '—'}</div>
      ${chart(tot, g.open_total !== null ? Number(g.open_total) : null, 'Total', (v) => String(v))}
      ${chart(sp, g.open_spread_home !== null ? Number(g.open_spread_home) : null, `Spread (${esc(d.home.abbr)})`, (v) => line(v))}
      <ul style="font-size:13.5px;padding-left:18px;margin:10px 0 0">${story(sT, tot, 'Total', (v) => String(v), g.open_total)}${story(sS, sp, 'Spread', hs, g.open_spread_home)}</ul>
      <p class="dim" style="font-size:12px;margin:8px 0 0"><b class="gold">Gold dots</b> are fast jumps that held for at least 6 hours (flickers and moves the book took back don’t count): ${th.tot}+ point${th.tot === 1 ? '' : 's'} on the total or ${th.sp}+ on the spread inside 30 minutes, the kind of move a big bet or real news makes. Slow drift is usually the book balancing ordinary action. That difference is a read on the market, not a proven edge: the Moving lines record above is the scorecard.</p>`;
    ov.querySelector('[data-x]').onclick = close;
  }
  await load();
}
