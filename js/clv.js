// Betting Council "beat the closing line": tallies rows from the council_clv view (clv +1 better number than the
// close, 0 same, -1 worse). Pure, so tests import it.
export function clvRec(rows) {
  const out = {};
  for (const r of rows ?? []) {
    if (r?.clv === null || r?.clv === undefined) continue;
    const t = (out[r.member] ??= { beat: 0, same: 0, worse: 0 });
    if (r.clv > 0) t.beat++; else if (r.clv < 0) t.worse++; else t.same++;
  }
  return out;
}

// "17-20 · 46% · 27 same": beat-worse, then the share of moved lines that were beaten.
export function clvLine(t) {
  if (!t) return '—';
  const moved = t.beat + t.worse;
  return `${t.beat}-${t.worse}${moved ? ` · ${Math.round(100 * t.beat / moved)}%` : ''}${t.same ? ` · ${t.same} same` : ''}`;
}
