// Before the Line: pure helpers for news alerts (rows of the news_alerts table, written by a trigger on nfl_status
// when a QB1, RB1, RB2, WR1, WR2 or TE1 is ruled out or comes back). A starter out should push his team's spread up
// (worse for them) and the total down; a return the other way. No imports, so Node tests and the page share it.

const num = (v) => (v === null || v === undefined || v === '' || Number.isNaN(Number(v)) ? null : Number(v));

// the team's own spread from a games row (spread_home is from the home team's side)
export function teamSpread(g, team) {
  const s = num(g?.spread_home); if (s === null) return null;
  return team === g.home ? s : -s;
}
const closeSpread = (g, team) => { const s = num(g?.close_spread_home); return s === null ? null : team === g.home ? s : -s; };

// how far the line has moved from where it stood when the news landed, positive = the way the news says it should
export function moveOf(a, spNow, totNow) {
  const d = a.change === 'out' ? 1 : -1;
  return { sp: spNow === null || num(a.spread_at) === null ? null : (spNow - num(a.spread_at)) * d + 0,
           tot: totNow === null || num(a.total_at) === null ? null : (totNow - num(a.total_at)) * -d + 0 };
}

// waiting / moved before kickoff (1+ point the expected way on the spread or total); called / missed / ungraded after,
// judged on the closing line (half a point counts). early: the line was already moving that way before the news reached us.
export function alertState(a, g) {
  const live = g && g.state === 'pre';
  const m = live ? moveOf(a, teamSpread(g, a.team), num(g.total)) : moveOf(a, closeSpread(g, a.team), num(g?.close_total) > 0 ? num(g.close_total) : null);
  const best = Math.max(m.sp ?? -Infinity, m.tot ?? -Infinity);
  const was = moveOf({ ...a, spread_at: a.spread_before, total_at: a.total_before }, num(a.spread_at), num(a.total_at));
  const early = Math.max(was.sp ?? -Infinity, was.tot ?? -Infinity) >= 1;
  if (live) return { state: best >= 1 ? 'moved' : 'waiting', move: m, early };
  if (m.sp === null && m.tot === null) return { state: 'ungraded', move: m, early };
  return { state: best >= 0.5 ? 'called' : 'missed', move: m, early };
}

// newest alert per player and game; an out and a back for the same player within 3 hours cancel (ESPN flicker)
export function collapse(rows) {
  const by = new Map();
  for (const a of [...(rows ?? [])].sort((x, y) => String(y.created_at).localeCompare(String(x.created_at)))) {
    const k = `${a.athlete_id}|${a.game_id}`;
    if (!by.has(k)) by.set(k, []);
    by.get(k).push(a);
  }
  const out = [];
  for (const list of by.values()) {
    const [n, p] = list;
    if (p && p.change !== n.change && Date.parse(n.created_at) - Date.parse(p.created_at) < 3 * 3600e3) continue;
    out.push(n);
  }
  return out.sort((x, y) => String(y.created_at).localeCompare(String(x.created_at)));
}

// how often the line moved the expected way by the close, over alerts whose games have started
export function record(alerts, gamesById) {
  const r = { called: 0, missed: 0 };
  for (const a of alerts ?? []) {
    const g = gamesById.get(String(a.game_id)); if (!g || g.state === 'pre') continue;
    const s = alertState(a, g).state; if (s === 'called') r.called++; else if (s === 'missed') r.missed++;
  }
  return r;
}
