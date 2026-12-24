import test from 'node:test';
import assert from 'node:assert/strict';
import { starsOf, starText } from '../js/stars.js';

const S = (id, edge, fam) => ({ id, edge, ...(fam ? { fam } : {}) });
const bet = (score, srcs, against = []) => ({ score, srcs, against });

test('1 and 2 stars: leans, by strength', () => {
  assert.equal(starsOf(bet(0.012, [S('a', 0.012)])), 1);
  assert.equal(starsOf(bet(0.017, [S('capn-nfl', 0.017, 'capn-nfl'), S('capn-sharp-nfl', 0.017, 'capn-nfl')])), 2);
});
test('3 stars: clears the best-bet bar on one tool', () => {
  assert.equal(starsOf(bet(0.03, [S('juice', 0.03)])), 3);
});
test('4 stars: best-bet bar with two different tools agreeing, or a very strong single tool', () => {
  assert.equal(starsOf(bet(0.03, [S('juice', 0.024), S('capn-nfl', 0.017, 'capn-nfl')])), 4);
  assert.equal(starsOf(bet(0.045, [S('juice', 0.045)])), 4);
  // the same family twice is still one tool
  assert.equal(starsOf(bet(0.03, [S('capn-nfl', 0.03, 'capn-nfl'), S('capn-sharp-nfl', 0.02, 'capn-nfl')])), 3);
});
test('5 stars: very strong, two different tools, nothing on the other side', () => {
  assert.equal(starsOf(bet(0.045, [S('juice', 0.04), S('capn-nfl', 0.02, 'capn-nfl')])), 5);
  assert.equal(starsOf(bet(0.045, [S('juice', 0.04), S('capn-nfl', 0.02, 'capn-nfl')], [S('moves', 0.005)])), 4);
});
test('starText: filled and empty stars', () => {
  assert.equal(starText(3), '★★★☆☆');
  assert.equal(starText(null), '');
});
