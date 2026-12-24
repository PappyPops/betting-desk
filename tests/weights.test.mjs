import test from 'node:test';
import assert from 'node:assert/strict';
import { combineScore, sharpEdge, clvAdjust, edgeOf } from '../js/bets.js';

// Dec 24: Cap'n Cash and its sharp side are the same handicappers, so they count once (the stronger of the two)
test('combineScore: one family counts once, at its strongest', () => {
  const capn = { id: 'capn-nfl', fam: 'capn-nfl', edge: 0.017 }, sharp = { id: 'capn-sharp-nfl', fam: 'capn-nfl', edge: 0.03 };
  assert.equal(combineScore([capn, sharp], []), 0.03);
});
test('combineScore: separate tools still add a quarter each', () => {
  const capn = { id: 'capn-nfl', fam: 'capn-nfl', edge: 0.017 }, juice = { id: 'juice-x', edge: 0.02 };
  assert.ok(Math.abs(combineScore([capn, juice], []) - (0.02 + 0.25 * 0.017)) < 1e-12);
});
test('combineScore: opposing sources subtract, one family once', () => {
  const a = { id: 'a', edge: 0.03 }, o1 = { id: 'capn-nfl', fam: 'capn-nfl', edge: 0.01 }, o2 = { id: 'capn-sharp-nfl', fam: 'capn-nfl', edge: 0.008 };
  assert.ok(Math.abs(combineScore([a], [o1, o2]) - 0.02) < 1e-12);
});
test('sharpEdge: capped at the plain 3+ stack weight until 100 graded stacks', () => {
  assert.equal(sharpEdge(26, 7, 0.017), 0.017);
  assert.equal(sharpEdge(60, 40, 0.017), edgeOf(60, 40));
  assert.equal(sharpEdge(3, 7, 0.017), edgeOf(3, 7)); // a losing record is never raised
});
test('clvAdjust: weight halved once 20+ moved lines show more worse than beat', () => {
  const s = { id: 'x', short: 'X', edge: 0.04 };
  assert.equal(clvAdjust(s, { beat: 8, same: 5, worse: 12 }).edge, 0.02);
  assert.equal(clvAdjust(s, { beat: 3, same: 14, worse: 6 }).edge, 0.04); // only 9 moved: too few to judge
  assert.equal(clvAdjust(s, { beat: 25, same: 44, worse: 20 }).edge, 0.04);
  assert.equal(clvAdjust(s, undefined).edge, 0.04);
});
