import test from 'node:test';
import assert from 'node:assert/strict';
import { teamSpread, moveOf, alertState, collapse, record } from '../js/beforeline.js';

const A = (o = {}) => ({ id: 1, athlete_id: '9', team: 'DET', name: 'Jahmyr Gibbs', role: 'RB1', change: 'out', game_id: 'g1', home: 'DET', away: 'TEN',
  spread_at: -9.5, total_at: 53.5, created_at: '2026-12-13T14:30:00Z', ...o });
const G = (o = {}) => ({ id: 'g1', state: 'pre', home: 'DET', away: 'TEN', spread_home: '-9.5', total: '53.5', close_spread_home: null, close_total: null, ...o });

test('teamSpread: the team\'s own side of the home spread', () => {
  assert.equal(teamSpread(G(), 'DET'), -9.5);
  assert.equal(teamSpread(G(), 'TEN'), 9.5);
  assert.equal(teamSpread(G({ spread_home: null }), 'DET'), null);
});
test('moveOf: a starter out should push his team\'s spread up and the total down; positive = the expected way', () => {
  assert.deepEqual(moveOf(A(), -7.5, 51), { sp: 2, tot: 2.5 });
  assert.deepEqual(moveOf(A({ change: 'back' }), -11, 55), { sp: 1.5, tot: 1.5 });
  assert.deepEqual(moveOf(A(), -10.5, 53.5), { sp: -1, tot: 0 });
});
test('alertState before kickoff: waiting until the line moves 1+ point the expected way', () => {
  assert.equal(alertState(A(), G()).state, 'waiting');
  assert.equal(alertState(A(), G({ spread_home: '-9' })).state, 'waiting');
  assert.equal(alertState(A(), G({ spread_home: '-8.5' })).state, 'moved');
  assert.equal(alertState(A(), G({ total: '52.5' })).state, 'moved');
});
test('alertState after kickoff: graded on the close, half a point the expected way counts', () => {
  assert.equal(alertState(A(), G({ state: 'post', close_spread_home: '-9', close_total: '53.5' })).state, 'called');
  assert.equal(alertState(A(), G({ state: 'in', close_spread_home: '-9.5', close_total: '54' })).state, 'missed');
  assert.equal(alertState(A(), G({ state: 'post', close_spread_home: null, close_total: null })).state, 'ungraded');
});
test('alertState: a line that moved the expected way before the news reached the desk is noted', () => {
  assert.equal(alertState(A({ spread_before: -11.5, total_before: 54.5 }), G()).early, true);
  assert.equal(alertState(A({ spread_before: -9.5, total_before: 53.5 }), G()).early, false);
});
test('collapse: newest alert per player and game; an out and back within 3 hours cancel (feed flicker)', () => {
  const rows = [A({ id: 3, change: 'back', created_at: '2026-12-13T16:00:00Z' }), A({ id: 2, created_at: '2026-12-13T14:30:00Z' }),
    A({ id: 5, athlete_id: '7', name: 'X', change: 'out', created_at: '2026-12-13T20:00:00Z' }), A({ id: 4, athlete_id: '7', name: 'X', change: 'back', created_at: '2026-12-12T10:00:00Z' })];
  assert.deepEqual(collapse(rows).map((a) => a.id), [5]);
  assert.deepEqual(collapse([A({ id: 3, change: 'back', created_at: '2026-12-13T20:00:00Z' }), A({ id: 2 })]).map((a) => a.id), [3]);
});
test('record: called vs missed over graded alerts', () => {
  const games = new Map([['g1', G({ state: 'post', close_spread_home: '-7.5', close_total: '51.5' })], ['g2', G({ id: 'g2', state: 'post', close_spread_home: '-9.5', close_total: '53.5' })]]);
  assert.deepEqual(record([A(), A({ id: 2, athlete_id: '8', game_id: 'g2' }), A({ id: 3, athlete_id: '6', game_id: 'g3' })], games), { called: 1, missed: 1 });
});
