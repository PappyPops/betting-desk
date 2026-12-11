import test from 'node:test';
import assert from 'node:assert/strict';
import { gradePick, pointsOff, standings, injuryDiff, pickLine, HOYT, LAYNE } from '../js/booth.js';

const fin = (away_score, home_score, extra = {}) => ({ id: 'g1', league: 'nfl', season: 2026, state: 'post', away: 'PIT', home: 'JAX', away_score, home_score, ...extra });
const pick = { winner: 'PIT', away: 20, home: 17 };

test('names', () => { assert.equal(HOYT, 'Lincoln Hoyt'); assert.equal(LAYNE, 'Coach Layne'); });

test('gradePick: right winner is W', () => assert.equal(gradePick(pick, fin(24, 10)), 'W'));
test('gradePick: wrong winner is L', () => assert.equal(gradePick(pick, fin(10, 24)), 'L'));
test('gradePick: tie is a push', () => assert.equal(gradePick(pick, fin(17, 17)), 'P'));
test('gradePick: unfinished game is null', () => assert.equal(gradePick(pick, { ...fin(0, 0), state: 'pre' }), null));
test('gradePick: missing pick or game is null', () => { assert.equal(gradePick(null, fin(1, 0)), null); assert.equal(gradePick(pick, undefined), null); });

test('pointsOff: sum of both teams', () => assert.equal(pointsOff(pick, fin(24, 10)), 11));
test('pointsOff: unfinished is null', () => assert.equal(pointsOff(pick, { ...fin(0, 0), state: 'in' }), null));

test('standings: counts by league, overall, and season filter', () => {
  const games = new Map([
    ['a', fin(24, 10, { id: 'a' })],                                  // PIT won
    ['b', fin(10, 24, { id: 'b' })],                                  // JAX won
    ['c', fin(30, 20, { id: 'c', league: 'cfb', away: 'UGA', home: 'BAMA' })], // UGA won
    ['d', fin(21, 7, { id: 'd', season: 2025 })],                     // other season
    ['e', { ...fin(0, 0, { id: 'e' }), state: 'pre' }],               // not played
  ]);
  const rows = [
    { game_id: 'a', league: 'nfl', picks: { hoyt: { winner: 'PIT', away: 24, home: 10 }, layne: { winner: 'JAX', away: 17, home: 20 } } },
    { game_id: 'b', league: 'nfl', picks: { hoyt: { winner: 'PIT', away: 20, home: 17 }, layne: { winner: 'JAX', away: 13, home: 21 } } },
    { game_id: 'c', league: 'cfb', picks: { hoyt: { winner: 'UGA', away: 28, home: 21 }, layne: { winner: 'UGA', away: 31, home: 17 } } },
    { game_id: 'd', league: 'nfl', picks: { hoyt: { winner: 'PIT', away: 21, home: 7 }, layne: { winner: 'PIT', away: 21, home: 7 } } },
    { game_id: 'e', league: 'nfl', picks: { hoyt: { winner: 'PIT', away: 1, home: 0 }, layne: { winner: 'PIT', away: 1, home: 0 } } },
  ];
  const s = standings(rows, games, 2026);
  assert.deepEqual({ w: s.nfl.hoyt.w, l: s.nfl.hoyt.l, p: s.nfl.hoyt.p }, { w: 1, l: 1, p: 0 });
  assert.deepEqual({ w: s.nfl.layne.w, l: s.nfl.layne.l }, { w: 1, l: 1 });
  assert.deepEqual({ w: s.cfb.hoyt.w, l: s.cfb.hoyt.l }, { w: 1, l: 0 });
  assert.deepEqual({ w: s.all.hoyt.w, l: s.all.hoyt.l, n: s.all.hoyt.n }, { w: 2, l: 1, n: 3 });
  assert.equal(s.nfl.hoyt.off, (0 + 17) / 2);   // a: 0 off, b: |20-10|+|17-24| = 17
  const any = standings(rows, games);           // no season: 2025 game counts too
  assert.equal(any.nfl.hoyt.w, 2);
});

test('injuryDiff: status change', () => assert.deepEqual(
  injuryDiff([{ name: 'T.J. Watt', team: 'PIT', status: 'Questionable' }], [{ name: 'T.J. Watt', team: 'PIT', status: 'Out' }]),
  [{ name: 'T.J. Watt', team: 'PIT', from: 'Questionable', to: 'Out' }]));
test('injuryDiff: identical lists', () => assert.deepEqual(
  injuryDiff([{ name: 'A', team: 'PIT', status: 'out' }], [{ name: 'A', team: 'PIT', status: 'Out (ankle)' }]), []));
test('injuryDiff: newly listed and cleared', () => assert.deepEqual(
  injuryDiff([{ name: 'B', team: 'JAX', status: 'Doubtful' }], [{ name: 'C', team: 'JAX', status: 'Out' }]),
  [{ name: 'C', team: 'JAX', from: null, to: 'Out' }, { name: 'B', team: 'JAX', from: 'Doubtful', to: null }]));
test('injuryDiff: missing lists', () => assert.deepEqual(injuryDiff(undefined, null), []));

test('gradePick: a postponed game (post, not completed, 0-0) is not graded', () => {
  assert.equal(gradePick(pick, fin(0, 0, { completed: false })), null);
  assert.equal(gradePick(pick, fin(0, 0, { data: { completed: false } })), null);
  assert.equal(pointsOff(pick, fin(0, 0, { completed: false })), null);
});
test('pickLine: winner first, scores from the winner\'s side', () => {
  assert.equal(pickLine({ winner: 'CIN', away: 17, home: 21 }, 'KC', 'CIN'), 'CIN 21–17');
  assert.equal(pickLine({ winner: 'KC', away: 23, home: 20 }, 'KC', 'CIN'), 'KC 23–20');
  assert.equal(pickLine(null, 'KC', 'CIN'), '—');
});
