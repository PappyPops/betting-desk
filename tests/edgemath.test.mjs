import test from 'node:test';
import assert from 'node:assert/strict';
import { boostHedge, dec } from '../js/edgemath.js';

const near = (a, b) => assert.ok(Math.abs(a - b) < 0.01, `${a} vs ${b}`);

test('cash boost: +110 boosted, $50 max, hedge at +125 locks the same profit either way', () => {
  const h = boostHedge({ boostDec: dec(110), stake: 50, hedgeDec: dec(125) });
  near(h.hedgeStake, 46.67); near(h.total, 96.67); near(h.profit, 8.33);
  assert.equal(h.locked, true);
});
test('no lock when the two prices still add up past 100%', () => {
  const h = boostHedge({ boostDec: dec(-120), stake: 50, hedgeDec: dec(100) });
  assert.equal(h.locked, false); assert.ok(h.profit < 0);
});
test('bonus-bet boost: only the extra winnings are site credit, valued at the given share', () => {
  // normal -150 (1.667), boosted +120 (2.2), extra 0.533 per $1 paid as bonus bets worth 70%
  const h = boostHedge({ boostDec: dec(120), stake: 50, hedgeDec: dec(130), origDec: dec(-150), bonus: 0.7 });
  near(h.effDec, 1.6667 + 0.5333 * 0.7);
  near(h.hedgeStake, 50 * h.effDec / dec(130));
  near(h.profit, 50 * h.effDec - 50 - h.hedgeStake);
});
test('bad input returns null', () => {
  assert.equal(boostHedge({ boostDec: NaN, stake: 50, hedgeDec: 2 }), null);
  assert.equal(boostHedge({ boostDec: 2.1, stake: 0, hedgeDec: 2 }), null);
});
