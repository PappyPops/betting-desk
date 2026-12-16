// In the Paint's pregame NBA totals model, shared by the In the Paint page and Today's "Other tools" line.
export const PAINT_PRE_EDGE = 5; // points of edge over the DraftKings total before a pregame projection counts as a lock

// Team ratings from games played before `t`, weighted toward recent games.
export function ratings(finals, t) {
  const R = new Map(); let sum = 0, n = 0, hadv = 0;
  for (const g of finals) {
    if (new Date(g.start_time).getTime() >= t) break;
    const hs = g.home_score, as = g.away_score;
    sum += hs + as; n += 2; hadv += hs - as;
    for (const [tm, pf, pa] of [[g.home, hs, as], [g.away, as, hs]]) {
      const r = R.get(tm) ?? { pf: 0, pa: 0, w: 0, gp: 0 };
      r.pf = r.pf * 0.93 + pf; r.pa = r.pa * 0.93 + pa; r.w = r.w * 0.93 + 1; r.gp++;
      R.set(tm, r);
    }
  }
  return { R, avg: n ? sum / n : 112, hadv: n ? hadv / (n / 2) : 2 };
}
export function project(rt, home, away) {
  const h = rt.R.get(home), a = rt.R.get(away);
  if (!h || !a || h.gp < 4 || a.gp < 4) return null;
  // shrink each team toward league average while samples are small
  const sh = (r, v) => (v / r.w) * (r.gp / (r.gp + 6)) + rt.avg * (6 / (r.gp + 6));
  const hOff = sh(h, h.pf), hDef = sh(h, h.pa), aOff = sh(a, a.pf), aDef = sh(a, a.pa);
  const hp = hOff + aDef - rt.avg + rt.hadv / 2, ap = aOff + hDef - rt.avg - rt.hadv / 2;
  return { hp, ap, total: hp + ap, margin: hp - ap };
}

// The pregame book: every final this season, rated only on games before it, graded against the closing total.
export function paintBook(finals) {
  let w = 0, l = 0;
  for (const g of finals) {
    const ln = g.close_total > 0 ? Number(g.close_total) : null; if (ln === null) continue;
    const pr = project(ratings(finals, new Date(g.start_time).getTime()), g.home, g.away); if (!pr) continue;
    const e = pr.total - ln; if (Math.abs(e) < PAINT_PRE_EDGE) continue;
    const d = g.home_score + g.away_score - ln; if (d === 0) continue;
    if ((d > 0) === (e > 0)) w++; else l++;
  }
  return { w, l };
}
