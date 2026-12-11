// Slant, NBA side: DraftKings player props priced against each player's recent form (ESPN game log), ranked by expected value at −110.
// The server (nbaprops) does the pricing and the checks; every pick is frozen the first time it qualifies and graded after the game (nbagrade).
import { api, apiAll, esc, fmtTime, pct, seg, onSeg, store, footNote, clearCache, SB_URL, SB_KEY } from './core.js?v=202612111217';

const PAY = 100 / 110;
const MIN_EV = 0.06, GOLD = 0.15;
const LABEL = { pts: 'Points', reb: 'Rebounds', ast: 'Assists', tpm: '3-pointers', pa: 'Pts + Ast', pr: 'Pts + Reb', ra: 'Reb + Ast', pra: 'Pts + Reb + Ast' };
const GROUP = { pts: 'Points', reb: 'Rebounds', ast: 'Assists', tpm: 'Threes', pa: 'Combos', pr: 'Combos', ra: 'Combos', pra: 'Combos' };
const fn = (name) => fetch(`${SB_URL}/functions/v1/${name}`, { headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}` }, signal: AbortSignal.timeout(110_000) });

async function load() {
  const [b, picks] = await Promise.all([apiAll('nba_board?select=*&limit=1000', { ttl: 120_000 }), apiAll('nba_picks?select=*&order=frozen_at.desc&limit=3000', { ttl: 120_000 })]);
  const ids = [...new Set([...b.map((r) => r.game_id), ...picks.map((r) => r.game_id)])];
  const G = new Map();
  for (let i = 0; i < ids.length; i += 100) for (const g of await api(`games?select=id,start_time,state,home,away&id=in.(${ids.slice(i, i + 100).join(',')})`, { ttl: 120_000 })) G.set(String(g.id), g);
  const now = Date.now();
  const board = b.map((r) => ({ ...r, ev: Number(r.ev), pS: Number(r.p_win), g: G.get(String(r.game_id)), flags: r.flags ?? [] })).map((r) => ({ ...r, upcoming: !!r.g && r.g.state === 'pre' && new Date(r.g.start_time).getTime() > now }));
  return { board, picks: picks.map((p) => ({ ...p, g: G.get(String(p.game_id)) })) };
}

const tally = (list) => list.reduce((a, p) => { if (p.result === 'W') { a.w++; a.u += PAY; } else if (p.result === 'L') { a.l++; a.u -= 1; } else if (p.result === 'P') a.p++; else if (p.result === 'V') a.v++; return a; }, { w: 0, l: 0, p: 0, v: 0, u: 0 });
const rt = (x) => `${x.w}–${x.l}${x.p ? '–' + x.p : ''}`;
const rate = (x) => x.w + x.l ? x.w / (x.w + x.l) : null;

export async function renderNba(el) {
  const st = { ty: store.get('slb:ty', 'all'), gold: store.get('slb:gold', 'all') };
  el.innerHTML = '<div class="loading">Pricing NBA props…</div>';
  let D = { board: [], picks: [] };
  async function reload(kick = true) {
    try { D = await load(); } catch (e) { el.innerHTML = `<div class="err">Couldn’t load NBA props (${esc(e.message)}).</div>`; return; }
    draw();
    if (!kick) return;
    // the page keeps the board and the record fresh: rebuild if it is over 2 hours old, grade if finished games have open picks
    const newest = D.board.reduce((m, r) => Math.max(m, new Date(r.updated_at).getTime()), 0);
    const owed = D.picks.some((p) => !p.result && p.g && (p.g.state === 'post' || new Date(p.g.start_time).getTime() < Date.now() - 3.5 * 3600e3));
    const jobs = [];
    if (Date.now() - newest > 2 * 3600e3) jobs.push(fn('nbaprops'));
    if (owed) jobs.push(fn('nbagrade'));
    if (jobs.length) { try { await Promise.all(jobs); clearCache(); await reload(false); } catch { /* keep what we have */ } }
  }
  function draw() {
    const keep = (r) => (st.ty === 'all' || GROUP[r.stat] === st.ty) && (st.gold !== 'gold' || r.ev >= GOLD);
    const up = D.board.filter((r) => r.upcoming);
    const board = up.filter((r) => r.pick && keep(r)).sort((a, b) => b.ev - a.ev);
    const skipped = up.filter((r) => !r.pick && r.ev >= MIN_EV);
    const why = (r) => r.flags.find((f) => /^(Injury|Line far|Minutes down)/.test(f)) ?? (r.flags.find((f) => /^Blowout/.test(f)) ? 'Blowout risk' : /^Teammates/.test(r.flags.join()) && r.side === 'under' ? 'Teammate out (role may grow)' : 'Below the bar after checks');
    const reasons = skipped.reduce((m, r) => { const k = why(r).replace(/ \(.*\)$/, ''); m[k] = (m[k] ?? 0) + 1; return m; }, {});
    const graded = D.picks.filter((p) => p.result && p.result !== 'V');
    const all = tally(D.picks), ov = tally(D.picks.filter((p) => p.side === 'over')), un = tally(D.picks.filter((p) => p.side === 'under')), gold = tally(D.picks.filter((p) => Number(p.ev) >= GOLD));
    const open = D.picks.filter((p) => !p.result).length;
    const rows = (key, labels) => labels.map(([k, lab]) => { const t = tally(D.picks.filter((p) => key(p) === k)); return t.w + t.l ? `<tr><td>${lab}</td><td class="r num">${rt(t)}</td><td class="r num">${pct(rate(t), 0)}</td><td class="r num">${t.u >= 0 ? '+' : ''}${t.u.toFixed(1)}u</td></tr>` : ''; }).join('');
    const chip = (f) => `<span class="chip ${/^(Injury|Blowout|Minutes|Line far)/.test(f) ? 'clay' : ''}" style="font-size:10.5px">${esc(f)}</span>`;
    const card = (r, i) => `<div class="card" style="${r.ev >= GOLD ? 'border-color:var(--gold)' : ''}">
      <div class="row" style="justify-content:space-between;font-size:12.5px"><span class="dim">${r.ev >= GOLD ? '<span class="chip gold" style="font-size:10px">GOLD CARD</span> ' : ''}${i + 1} · ${esc(r.g.away)} @ ${esc(r.g.home)} · ${esc(fmtTime(r.g.start_time))}</span><span class="dim">${esc(LABEL[r.stat])}</span></div>
      <div class="row" style="gap:10px;margin-top:6px"><div><div style="font-weight:700">${esc(r.name ?? 'Player ' + r.athlete_id)} <span class="dim" style="font-weight:400">${esc(r.team ?? '')}${r.opp ? ' vs ' + esc(r.opp) : ''}</span></div>
        <div class="disp" style="font-size:19px">${r.side === 'over' ? 'Over' : 'Under'} ${Number(r.line)} ${esc(LABEL[r.stat].toLowerCase())}</div></div>
        <div style="margin-left:auto;text-align:right"><div class="disp mint" style="font-size:22px">+${(r.ev * 100).toFixed(1)}%</div><div class="dim" style="font-size:11.5px">EV at −110</div></div></div>
      ${r.flags.length ? `<div class="chips" style="margin-top:6px">${r.flags.map(chip).join(' ')}</div>` : ''}
      <div style="font-size:12.5px;margin-top:8px">Model projects <b>${Number(r.proj).toFixed(1)}</b> (last 10 avg ${Number(r.l10).toFixed(1)}, season ${Number(r.season).toFixed(1)}) · wins ${pct(r.pS, 0)} of the time by this model${r.line_open !== null && Number(r.line_open) !== Number(r.line) ? ` · line moved ${Number(r.line_open)} → ${Number(r.line)}` : ''}</div>
      <div class="dim" style="font-size:12.5px">Went over this line in ${r.hits10} of his last ${Math.min(10, r.n)}. Recent: ${(r.last ?? []).map((x) => Math.round(x * 10) / 10).join(' · ')}</div></div>`;
    const stamp = D.board.length ? new Date(D.board.reduce((m, r) => Math.max(m, new Date(r.updated_at).getTime()), 0)) : null;
    const recent = D.picks.filter((p) => p.result).slice(0, 12);
    el.innerHTML = `
    <div class="ph"><div><div class="kicker">NBA player props</div><h1>Slant · NBA</h1><p>Points, rebounds, assists, threes and combos for tonight’s games, ranked by expected value. Every pick is frozen the first time it qualifies and graded after the game, so the record below is what you could actually have bet.</p></div>
      <button class="btn" data-act="refresh">↻ Refresh</button></div>
    <div class="grid g4">
      <div class="card stat"><div class="k">Record</div><div class="v num">${all.w + all.l ? rt(all) : '—'}</div><div class="s">${pct(rate(all), 1)} · break-even 52.4%${all.v ? ` · ${all.v} void (didn’t play)` : ''}</div></div>
      <div class="card stat"><div class="k">Units at −110</div><div class="v num ${all.u >= 0 ? 'mint' : 'clay'}">${all.w + all.l ? (all.u >= 0 ? '+' : '') + all.u.toFixed(1) + 'u' : '—'}</div><div class="s">1u flat on every pick</div></div>
      <div class="card stat"><div class="k">Overs / Unders</div><div class="v num" style="font-size:20px">${rt(ov)} / ${rt(un)}</div><div class="s">${open} pick${open === 1 ? '' : 's'} not graded yet</div></div>
      <div class="card stat"><div class="k">Gold cards (EV ${(GOLD * 100).toFixed(0)}%+)</div><div class="v num">${gold.w + gold.l ? rt(gold) : '—'}</div><div class="s">${pct(rate(gold), 1)}</div></div>
    </div>
    ${graded.length < 30 ? `<p class="stamp">${graded.length} graded so far. Under 30 means nothing is proven yet; this record started ${D.picks.length ? esc(new Date(D.picks[D.picks.length - 1].frozen_at).toLocaleDateString()) : 'today'}.</p>` : ''}
    ${howTo()}
    <div class="row" style="margin:14px 0;gap:8px;flex-wrap:wrap">${seg('ty', [['all', 'All'], ['Points', 'Points'], ['Rebounds', 'Reb'], ['Assists', 'Ast'], ['Threes', '3PT'], ['Combos', 'Combos']], st.ty)} ${seg('gold', [['all', 'All picks'], ['gold', 'Gold only']], st.gold)}</div>
    <div class="sec"><h2>Best props</h2>${board.length ? `<div class="grid g2">${board.slice(0, 30).map(card).join('')}</div>${board.length > 30 ? `<p class="dim">+ ${board.length - 30} more above ${(MIN_EV * 100).toFixed(0)}% EV.</p>` : ''}` : `<div class="card dim">${D.board.length ? 'No NBA props clear the bar and the checks right now.' : 'No NBA props posted yet. Lines usually appear the morning of the game.'}</div>`}
      ${skipped.length ? `<details style="margin-top:10px"><summary class="dim" style="cursor:pointer">${skipped.length} more looked good on paper but were skipped</summary><p class="stamp">${Object.entries(reasons).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${n} · ${esc(k)}`).join(' &nbsp;|&nbsp; ')}</p></details>` : ''}</div>
    ${all.w + all.l ? `<div class="sec"><h2>Record</h2><div class="grid g3">
      <div class="card" style="padding:4px 12px"><table class="t"><tr><th>Type</th><th class="r">Record</th><th class="r">Hit</th><th class="r">Units</th></tr>${rows((p) => GROUP[p.stat], ['Points', 'Rebounds', 'Assists', 'Threes', 'Combos'].map((x) => [x, x]))}</table></div>
      <div class="card" style="padding:4px 12px"><table class="t"><tr><th>Expected value</th><th class="r">Record</th><th class="r">Hit</th><th class="r">Units</th></tr>${rows((p) => Number(p.ev) >= GOLD ? 'g' : Number(p.ev) >= 0.10 ? 'm' : 'b', [['g', '15%+ (gold)'], ['m', '10–15%'], ['b', '6–10%']])}</table></div>
      <div class="card" style="padding:4px 12px"><table class="t"><tr><th>Flag on the pick</th><th class="r">Record</th><th class="r">Hit</th><th class="r">Units</th></tr>${rows((p) => (p.flags ?? []).some((f) => /^Blowout/.test(f)) ? 'b' : (p.flags ?? []).some((f) => /^Back-to-back/.test(f)) ? 'r' : (p.flags ?? []).some((f) => /^Teammates/.test(f)) ? 't' : 'n', [['n', 'No flags'], ['t', 'Teammates out'], ['r', 'Back-to-back'], ['b', 'Blowout risk']])}</table></div></div>
      <div class="card" style="padding:4px 12px;margin-top:10px"><table class="t"><tr><th>Latest results</th><th class="r">Line</th><th class="r">Actual</th><th class="r"></th></tr>${recent.map((p) => `<tr><td>${esc(p.name ?? '')} · ${p.side === 'over' ? 'Over' : 'Under'} ${esc((LABEL[p.stat] ?? p.stat).toLowerCase())}</td><td class="r num">${Number(p.line)}</td><td class="r num">${p.actual ?? '—'}</td><td class="r"><b class="${p.result === 'W' ? 'mint' : p.result === 'L' ? 'clay' : 'dim'}">${p.result === 'V' ? 'void' : p.result}</b></td></tr>`).join('')}</table></div></div>` : ''}
    ${footNote(`Prop lines: DraftKings via ESPN’s public odds feed. Player stats, injuries and box scores: ESPN. ${stamp ? 'Board built ' + esc(fmtTime(stamp.toISOString())) + '.' : ''}`)}`;
    onSeg(el, 'ty', (v) => { st.ty = v; store.set('slb:ty', v); draw(); });
    onSeg(el, 'gold', (v) => { st.gold = v; store.set('slb:gold', v); draw(); });
    el.querySelector('[data-act=refresh]').onclick = () => { clearCache(); reload(true); };
  }
  await reload();
}

function howTo() {
  return `<details class="card" style="font-size:13px;margin:10px 0"><summary style="cursor:pointer"><b>How it works</b></summary>
    <ol style="margin:8px 0 0 18px"><li><b>Projection:</b> 60% last-10-game average, 40% season average. Spread comes from the player’s own game-to-game swings, with a floor per stat.</li>
    <li><b>The line counts most.</b> The model gets 25% of the way from DraftKings’ line to its own number, because the book usually knows about news first.</li>
    <li><b>Checks before anything can be a pick:</b> a player on the injury report (any status) is out; a prop whose line is far from his recent form is skipped (usually an injury or role change); overs are skipped when his minutes are down 15%+ over the last five games or the spread is 13+; unders are skipped when a teammate is out, since his role usually grows.</li>
    <li><b>Blowout risk:</b> with a spread over 8 the projection is cut 2% per point (max 10%), because starters on both sides sit late. <b>Back-to-back</b> and <b>teammates out</b> are shown on the card as context.</li>
    <li><b>Grading:</b> a pick is frozen at the line it first qualified on and graded on ESPN’s final box score. A player who doesn’t play is a void, not a loss. The blowout and minutes rules are assumptions, not proven; the Record tables show whether flagged picks really do worse.</li>
    <li>EV assumes −110 on both sides; check your book’s actual price.</li></ol></details>`;
}
