// Before the Line: when a line-moving NFL player (QB1, RB1, RB2, WR1, WR2, TE1) is ruled out or comes back, show
// his team's line at that moment against the line now, so you can see whether the books have caught up. Alerts come
// from the news_alerts table (a trigger on the hourly nfl_status refresh, late-news overrides included) and are
// graded after kickoff on whether the closing line moved the way the news said it should.
import { api, esc, line, fmtTime, fmtDay, ago, howTo, wireHow, footNote } from './core.js?v=202612241720';
import { teamSpread, alertState, collapse, record } from './beforeline.js?v=202612241720';

const ROLE = { QB1: 'starting QB', RB1: 'lead back', RB2: 'No. 2 back', WR1: 'top receiver', WR2: 'No. 2 receiver', TE1: 'starting tight end' };

async function load() {
  const alerts = collapse(await api('news_alerts?select=*&order=created_at.desc&limit=500', { ttl: 60_000 }).catch(() => []));
  const ids = [...new Set(alerts.map((a) => a.game_id).filter(Boolean))];
  const games = new Map();
  for (let i = 0; i < ids.length; i += 150)
    for (const g of await api(`games?select=id,league,state,start_time,home,away,spread_home,total,close_spread_home,close_total,home_score,away_score,data&id=in.(${ids.slice(i, i + 150).join(',')})`, { ttl: 60_000 }).catch(() => []))
      games.set(String(g.id), g);
  return { alerts, games };
}

const teamName = (g, t) => (t === g?.home ? g?.data?.home?.short : t === g?.away ? g?.data?.away?.short : null) ?? t;
const headline = (a) => `${esc(a.name)} ${a.change === 'out' ? `ruled ${esc(String(a.status_to ?? 'out').toLowerCase())}` : 'back in'}`;
const expectTxt = (a, g) => a.change === 'out'
  ? `${esc(teamName(g, a.team))}’s spread should get worse and the total should drop.`
  : `${esc(teamName(g, a.team))}’s spread should get better and the total should rise.`;
const spTxt = (team, s) => (s === null || s === undefined ? '—' : `${esc(team)} ${line(Number(s))}`);

// one alert as a card; compact for the Today page
function card(a, g, compact = false) {
  const st = alertState(a, g), t = teamName(g, a.team);
  const chip = st.state === 'waiting' ? '<span class="chip gold">Line hasn’t moved yet</span>' : '<span class="chip">Line has moved</span>';
  const now = `${spTxt(t, teamSpread(g, a.team))}, total ${g.total ?? '—'}`;
  return `<div class="card ${st.state === 'waiting' ? 'hl' : ''}"${compact ? ' style="margin-bottom:14px"' : ''}>
    <div class="row" style="justify-content:space-between;font-size:12.5px"><span><span class="chip">Before the Line</span> ${esc(ago(new Date(a.created_at)))}</span>${chip}</div>
    <div class="disp" style="font-size:${compact ? 22 : 24}px;margin:6px 0 2px">${headline(a)}</div>
    <div class="dim" style="font-size:13px">${esc(t)} ${ROLE[a.role] ?? a.role} · ${esc(teamName(g, g.away))} @ ${esc(teamName(g, g.home))} · ${esc(fmtDay(g.start_time))} ${esc(fmtTime(g.start_time))}</div>
    <div style="font-size:13.5px;margin-top:8px">When the news landed: <b>${spTxt(t, a.spread_at)}</b>, total <b>${a.total_at ?? '—'}</b>. Now: <b>${now}</b>.</div>
    <div class="dim" style="font-size:12.5px;margin-top:4px">${expectTxt(a, g)}${st.early ? ' The line was already moving that way before the news reached the desk.' : ''}</div>
    ${compact ? '<div style="margin-top:8px;font-size:12.5px"><a href="#btl">All alerts on Before the Line →</a></div>' : ''}
  </div>`;
}

// the newest alert for a game that hasn't started, for the top of Today ('' when there is none)
export async function latestCard() {
  try {
    const { alerts, games } = await load();
    const a = alerts.find((x) => games.get(String(x.game_id))?.state === 'pre');
    return a ? card(a, games.get(String(a.game_id)), true) : '';
  } catch { return ''; }
}

export async function render(el) {
  el.innerHTML = '<div class="loading">Checking the wire…</div>';
  const { alerts, games } = await load();
  const live = alerts.filter((a) => games.get(String(a.game_id))?.state === 'pre');
  const done = alerts.filter((a) => { const g = games.get(String(a.game_id)); return g && g.state !== 'pre'; });
  const rec = record(done, games), n = rec.called + rec.missed;
  el.innerHTML = `<h2>Before the Line</h2>
    <p class="sub">When an NFL team’s starting QB, lead backs, top two receivers or starting tight end is ruled out or comes back, this shows the line at that moment next to the line now. If the news is in and the line hasn’t moved, the books may not have caught up yet.</p>
    <div class="grid g3" style="margin-bottom:12px">
      <div class="card stat"><div class="k">Open alerts</div><div class="v num">${live.length}</div><div class="s">games that haven’t started</div></div>
      <div class="card stat"><div class="k">Line moved the expected way</div><div class="v num">${n ? `${rec.called} of ${n}` : '—'}</div><div class="s">${n ? 'by the closing line, after kickoff' : 'graded once alerted games are played'}</div></div>
      <div class="card stat"><div class="k">Watching</div><div class="v num">NFL</div><div class="s">status checked every hour</div></div>
    </div>
    ${live.length ? `<div class="grid g3">${live.map((a) => card(a, games.get(String(a.game_id)))).join('')}</div>` : '<div class="empty">No open alerts. When a starter is ruled out or comes back, he’ll show up here within the hour.</div>'}
    ${done.length ? `<div class="sec"><h2 style="font-size:20px">Graded</h2><table class="t"><tr><th>When</th><th>News</th><th>Game</th><th class="r">At the news</th><th class="r">Close</th><th>Line</th></tr>
      ${done.map((a) => { const g = games.get(String(a.game_id)), st = alertState(a, g), t = teamName(g, a.team), cs = g.close_spread_home === null ? null : (a.team === g.home ? Number(g.close_spread_home) : -Number(g.close_spread_home));
        return `<tr><td class="num" style="white-space:nowrap">${esc(fmtDay(a.created_at))}</td><td><b>${headline(a)}</b> <span class="dim">${esc(t)} ${a.role}</span></td><td>${esc(teamName(g, g.away))} @ ${esc(teamName(g, g.home))}</td>
          <td class="r num">${spTxt(t, a.spread_at)} · ${a.total_at ?? '—'}</td><td class="r num">${spTxt(t, cs)} · ${g.close_total > 0 ? g.close_total : '—'}</td>
          <td>${st.state === 'called' ? '<span class="chip mint">Moved as expected</span>' : st.state === 'missed' ? '<span class="chip clay">Didn’t move</span>' : '<span class="dim">No close</span>'}</td></tr>`; }).join('')}</table></div>` : ''}
    ${howTo('How it works', `<p>Every hour the desk reads every NFL roster and injury report (your late-news overrides win over ESPN). When a player’s status crosses between available and out (Out, Doubtful, injured reserve, suspended), and he’s his team’s starting QB, one of its top two running backs, one of its top two receivers by targets, or its starting tight end, an alert is saved with his team’s next game and the line at that moment. A Questionable tag alone doesn’t count.</p>
      <p>A starter out should make his team’s spread worse and the total lower; a return the other way. “Line hasn’t moved yet” means less than a point either way since the news. After kickoff each alert is graded on the closing line: half a point the expected way on the spread or total counts. That record says whether this is worth trusting; until it has a few weeks of games, treat it as a heads-up, not a bet.</p>
      <p>Limits: hourly checks miss news the books react to within minutes, and NFL only for now (there’s no free injury feed for college or the NBA here).</p>`, 'btl')}
    ${footNote('Alerts start Dec 24, 2026.')}`;
  wireHow(el);
}
