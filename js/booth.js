// The Booth: pure helpers for grading Lincoln Hoyt's and Coach Layne's picks, booth standings, and the
// "since taping" injury diff. No imports, so Node tests and the page share it.
export const HOYT = 'Lincoln Hoyt';
export const LAYNE = 'Coach Layne';
const MEN = ['hoyt', 'layne'];

// final and actually played: ESPN marks a postponed or cancelled game 'post' with 0-0 but not completed
const done = (g) => g && g.state === 'post' && g.completed !== false && g.data?.completed !== false
  && g.home_score !== null && g.home_score !== undefined && g.away_score !== null && g.away_score !== undefined;

// W when the picked winner won, L when not, P on a tie; null until the game is final.
export function gradePick(pick, game) {
  if (!pick || !done(game)) return null;
  if (game.away_score === game.home_score) return 'P';
  const won = game.away_score > game.home_score ? game.away : game.home;
  return pick.winner === won ? 'W' : 'L';
}

// Total points off across both teams' scores.
export function pointsOff(pick, game) {
  if (!pick || !done(game)) return null;
  return Math.abs(Number(pick.away) - game.away_score) + Math.abs(Number(pick.home) - game.home_score);
}

// "CIN 21–17": the picked winner first, with its own score first.
export function pickLine(pick, away, home) {
  if (!pick) return '—';
  const [w, l] = pick.winner === away ? [pick.away, pick.home] : [pick.home, pick.away];
  return `${pick.winner} ${w}–${l}`;
}

const blank = () => ({ w: 0, l: 0, p: 0, n: 0, off: null, _off: 0 });

// Records for each man by league and overall; season (games.season) limits it when given.
export function standings(rows, gamesById, season) {
  const out = Object.fromEntries(['all', 'nfl', 'cfb'].map((k) => [k, { hoyt: blank(), layne: blank() }]));
  for (const r of rows ?? []) {
    const g = gamesById.get(String(r.game_id));
    if (!done(g) || (season !== undefined && season !== null && g.season !== season)) continue;
    const lg = r.league ?? g.league;
    out[lg] ??= { hoyt: blank(), layne: blank() };
    for (const m of MEN) {
      const res = gradePick(r.picks?.[m], g); if (!res) continue;
      for (const s of [out[lg][m], out.all[m]]) {
        s[res === 'W' ? 'w' : res === 'L' ? 'l' : 'p']++; s.n++; s._off += pointsOff(r.picks[m], g);
      }
    }
  }
  for (const lg of Object.values(out)) for (const m of MEN) { const s = lg[m]; s.off = s.n ? s._off / s.n : null; delete s._off; }
  return out;
}

const word = (s) => String(s ?? '').trim().split(/[\s(]/)[0].toLowerCase();
const key = (x) => `${x.team}|${String(x.name).toLowerCase()}`;

// What changed on the injury report since the sheet was built: new names, status changes, names cleared.
export function injuryDiff(sheetInj, liveInj) {
  const was = new Map((sheetInj ?? []).map((x) => [key(x), x]));
  const now = new Map((liveInj ?? []).map((x) => [key(x), x]));
  const out = [];
  for (const [k, x] of now) {
    const old = was.get(k);
    if (!old) out.push({ name: x.name, team: x.team, from: null, to: x.status });
    else if (word(old.status) !== word(x.status)) out.push({ name: x.name, team: x.team, from: old.status, to: x.status });
  }
  for (const [k, x] of was) if (!now.has(k)) out.push({ name: x.name, team: x.team, from: x.status, to: null });
  return out;
}
