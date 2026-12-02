// Slant, NBA side: DraftKings player props priced against each player's recent form (ESPN game log), ranked by expected value at −110.
import { api, apiAll, ncdf, esc, fmtTime, pct, seg, onSeg, store, footNote, clearCache, SB_URL, SB_KEY } from './core.js?v=202612022258';

const PAY = 100 / 110;
const MIN_EV = 0.06, GOLD = 0.15, MODEL_W = 0.25;
const LABEL = { pts: 'Points', reb: 'Rebounds', ast: 'Assists', tpm: '3-pointers', pa: 'Pts + Ast', pr: 'Pts + Reb', ra: 'Reb + Ast', pra: 'Pts + Reb + Ast' };
const GROUP = { pts: 'Points', reb: 'Rebounds', ast: 'Assists', tpm: 'Threes', pa: 'Combos', pr: 'Combos', ra: 'Combos', pra: 'Combos' };

async function rowsNow() {
  const b = await apiAll('nba_board?select=*&limit=1000', { ttl: 120_000 });
  const ids = [...new Set(b.map((r) => r.game_id))];
  const G = new Map();
  for (let i = 0; i < ids.length; i += 100) for (const g of await api(`games?select=id,start_time,state,home,away&id=in.(${ids.slice(i, i + 100).join(',')})`, { ttl: 120_000 })) G.set(String(g.id), g);
  const now = Date.now();
  return b.map((r) => {
    const g = G.get(String(r.game_id));
    // the book's line counts most: the model only gets 25% of the way from the line to its own projection
    const line = Number(r.line), sd = Number(r.sd), mean = line + MODEL_W * (Number(r.proj) - line);
    const pO = 1 - ncdf((line - mean) / sd);
    // a line far from his recent form usually means the book knows something (injury, minutes, role), so those are flagged, not picked
    const odd = Math.abs(Number(r.proj) - line) > 1.2 * sd;
    const side = pO >= 0.5 ? 'over' : 'under', pS = side === 'over' ? pO : 1 - pO;
    return { ...r, g, side, pS, odd, mean, ev: pS * PAY - (1 - pS), upcoming: !!g && g.state === 'pre' && new Date(g.start_time).getTime() > now };
  });
}

export async function renderNba(el) {
  const st = { ty: store.get('slb:ty', 'all'), gold: store.get('slb:gold', 'all') };
  el.innerHTML = '<div class="loading">Pricing NBA props…</div>';
  let rows = [];
  async function load(kick = true) {
    try { rows = await rowsNow(); } catch (e) { el.innerHTML = `<div class="err">Couldn’t load NBA props (${esc(e.message)}).</div>`; return; }
    draw();
    // the board refreshes itself: if it is more than 2 hours old, ask the server to rebuild it once, then reload
    const newest = rows.reduce((m, r) => Math.max(m, new Date(r.updated_at).getTime()), 0);
    if (kick && Date.now() - newest > 2 * 3600e3) {
      try { await fetch(`${SB_URL}/functions/v1/nbaprops`, { headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}` }, signal: AbortSignal.timeout(110_000) }); clearCache(); await load(false); } catch { /* keep what we have */ }
    }
  }
  function draw() {
    const keep = (r) => (st.ty === 'all' || GROUP[r.stat] === st.ty) && (st.gold !== 'gold' || r.ev >= GOLD);
    const up = rows.filter((r) => r.upcoming);
    const board = up.filter((r) => !r.odd && r.ev >= MIN_EV && keep(r)).sort((a, b) => b.ev - a.ev);
    const card = (r, i) => `<div class="card" style="${r.ev >= GOLD ? 'border-color:var(--gold)' : ''}">
      <div class="row" style="justify-content:space-between;font-size:12.5px"><span class="dim">${r.ev >= GOLD ? '<span class="chip gold" style="font-size:10px">GOLD CARD</span> ' : ''}${i + 1} · ${esc(r.g.away)} @ ${esc(r.g.home)} · ${esc(fmtTime(r.g.start_time))}</span><span class="dim">${esc(LABEL[r.stat])}</span></div>
      <div class="row" style="gap:10px;margin-top:6px"><div><div style="font-weight:700">${esc(r.name ?? 'Player ' + r.athlete_id)} <span class="dim" style="font-weight:400">${esc(r.team ?? '')}${r.opp ? ' vs ' + esc(r.opp) : ''}</span></div>
        <div class="disp" style="font-size:19px">${r.side === 'over' ? 'Over' : 'Under'} ${Number(r.line)} ${esc(LABEL[r.stat].toLowerCase())}</div></div>
        <div style="margin-left:auto;text-align:right"><div class="disp mint" style="font-size:22px">+${(r.ev * 100).toFixed(1)}%</div><div class="dim" style="font-size:11.5px">EV at −110</div></div></div>
      <div style="font-size:12.5px;margin-top:8px">Model projects <b>${Number(r.proj).toFixed(1)}</b>, weighted with the line to <b>${r.mean.toFixed(1)}</b> (last 10 avg ${Number(r.l10).toFixed(1)}, season ${Number(r.season).toFixed(1)}) · wins ${pct(r.pS, 0)} of the time by this model${r.line_open !== null && Number(r.line_open) !== Number(r.line) ? ` · line moved ${Number(r.line_open)} → ${Number(r.line)}` : ''}</div>
      <div class="dim" style="font-size:12.5px">Went over this line in ${r.hits10} of his last ${Math.min(10, r.n)}. Recent: ${(r.last ?? []).map((x) => Math.round(x * 10) / 10).join(' · ')}</div></div>`;
    const stamp = rows.length ? new Date(rows.reduce((m, r) => Math.max(m, new Date(r.updated_at).getTime()), 0)) : null;
    el.innerHTML = `
    <div class="ph"><div><div class="kicker">NBA player props</div><h1>Slant · NBA</h1><p>Points, rebounds, assists, threes and combos for tonight’s games, ranked by expected value. Untracked so far: unlike NFL there is no graded record yet, so treat this as a ranking, not a proven edge.</p></div>
      <button class="btn" data-act="refresh">↻ Refresh</button></div>
    <div class="card" style="font-size:13px"><b>How it works.</b> Projection = 60% last-10-game average + 40% season average. The model gets 25% of the say and DraftKings’ line 75%, since the book usually knows about injuries and minutes first. Spread comes from the player’s own game-to-game swings (with a floor per stat). EV assumes −110. A prop whose line is far from his recent form is left off the board: ${up.filter((r) => r.odd).length} today. <b>It does not know about injuries, minutes changes, back-to-backs or matchups,</b> so check the injury report before betting. A pick needs ${(MIN_EV * 100).toFixed(0)}%+ EV; gold is ${(GOLD * 100).toFixed(0)}%+.</div>
    <div class="row" style="margin:14px 0;gap:8px;flex-wrap:wrap">${seg('ty', [['all', 'All'], ['Points', 'Points'], ['Rebounds', 'Reb'], ['Assists', 'Ast'], ['Threes', '3PT'], ['Combos', 'Combos']], st.ty)} ${seg('gold', [['all', 'All picks'], ['gold', 'Gold only']], st.gold)}</div>
    <div class="sec"><h2>Best props</h2>${board.length ? `<div class="grid g2">${board.slice(0, 30).map(card).join('')}</div>${board.length > 30 ? `<p class="dim">+ ${board.length - 30} more above ${(MIN_EV * 100).toFixed(0)}% EV.</p>` : ''}` : `<div class="card dim">${rows.length ? 'No NBA props clear the bar right now.' : 'No NBA props posted yet. Lines usually appear the morning of the game.'}</div>`}</div>
    ${footNote(`Prop lines: DraftKings via ESPN’s public odds feed. Player stats: ESPN game logs. ${stamp ? 'Board built ' + esc(fmtTime(stamp.toISOString())) + '.' : ''}`)}`;
    onSeg(el, 'ty', (v) => { st.ty = v; store.set('slb:ty', v); draw(); });
    onSeg(el, 'gold', (v) => { st.gold = v; store.set('slb:gold', v); draw(); });
    el.querySelector('[data-act=refresh]').onclick = () => { clearCache(); load(true); };
  }
  await load();
}
