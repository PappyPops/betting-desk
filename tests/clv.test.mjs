import test from 'node:test';
import assert from 'node:assert/strict';
import { clvRec, clvLine } from '../js/clv.js';

test('clvRec: beat, same and worse per member; ungraded rows skipped', () => {
  const r = clvRec([{ member: 'Grok', clv: 1 }, { member: 'Grok', clv: -1 }, { member: 'Grok', clv: 0 }, { member: 'Grok', clv: 1 },
    { member: 'Final Card', clv: -1 }, { member: 'Muse', clv: null }]);
  assert.deepEqual(r.Grok, { beat: 2, same: 1, worse: 1 });
  assert.deepEqual(r['Final Card'], { beat: 0, same: 0, worse: 1 });
  assert.equal(r.Muse, undefined);
});
test('clvLine: beat-worse, share of moved lines beaten, same count', () => {
  assert.equal(clvLine({ beat: 17, same: 27, worse: 20 }), '17-20 · 46% · 27 same');
  assert.equal(clvLine({ beat: 3, same: 0, worse: 0 }), '3-0 · 100%');
  assert.equal(clvLine({ beat: 0, same: 4, worse: 0 }), '0-0 · 4 same');
  assert.equal(clvLine(undefined), '—');
});
