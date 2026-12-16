import test from 'node:test';
import assert from 'node:assert/strict';
import { whyLines } from '../js/bets.js';

const juice = (kind, w, l) => ({ id: `juice-nba|tot|${kind}`, name: `The Juice: NBA totals (${kind} reads)`, short: 'The Juice', kind, w, l });
test('Juice why line names gold vs second reads and uses that kind’s own record', () => {
  assert.match(whyLines({ srcs: [juice('gold', 28, 16)] })[0], /gold read on The Juice; NBA totals gold reads are 28–16/);
  assert.match(whyLines({ srcs: [juice('second', 15, 11)] })[0], /second read on The Juice .* NBA totals second reads are 15–11/);
});
test('In the Paint line: no lean inside 5 points, otherwise says agree/disagree and its record', () => {
  const near = whyLines({ side: 'under', srcs: [], paint: { total: 228.96, line: 228.5, w: 47, l: 59 } }).at(-1);
  assert.match(near, /projects 229\.0, too close to 228\.5 to lean/);
  const far = whyLines({ side: 'under', srcs: [], paint: { total: 220, line: 228.5, w: 47, l: 59 } }).at(-1);
  assert.match(far, /lean to the under \(agrees\), but its pregame picks are 47–59/);
});
