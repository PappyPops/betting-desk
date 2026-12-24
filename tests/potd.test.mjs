import test from 'node:test';
import assert from 'node:assert/strict';
import { potdCandidate } from '../js/potd.js';

const NOW = Date.parse('2026-12-10T15:00:00Z');
const bet = (gid, score, o = {}) => ({ gid, score, tier: 'best', market: 'sp', side: 'home', g: { start_time: '2026-12-11T01:15:00Z' }, ...o });

test('picks the strongest best-tier straight bet starting within 30 hours', () => {
  assert.equal(potdCandidate([bet('a', 1), bet('b', 3), bet('c', 2)], NOW, new Set()).gid, 'b');
});
test('skips a game that was already a Pick of the Day and takes the next best', () => {
  assert.equal(potdCandidate([bet('a', 1), bet('b', 3)], NOW, new Set(['b'])).gid, 'a');
});
test('no pick when the only qualifying game was already used', () => {
  assert.equal(potdCandidate([bet('b', 3)], NOW, new Set(['b'])), null);
});
test('teasers, started games and games over 30 hours out never qualify', () => {
  const bets = [bet('t', 9, { market: 'teaser' }), bet('s', 9, { g: { start_time: '2026-12-10T14:00:00Z' } }), bet('f', 9, { g: { start_time: '2026-12-12T00:00:00Z' } })];
  assert.equal(potdCandidate(bets, NOW, new Set()), null);
});
// Dec 24: a pick every day there's a read. A lean can be the Pick of the Day; its stars say how strong it is.
test('a lean is the Pick of the Day when nothing stronger is on today\'s slate', () => {
  assert.equal(potdCandidate([bet('l', 0.017, { tier: 'lean' })], NOW, new Set()).gid, 'l');
});
test('more stars beat a higher score: two different tools agreeing outranks one', () => {
  const one = bet('one', 0.035, { srcs: [{ id: 'juice', edge: 0.035 }] });
  const two = bet('two', 0.03, { srcs: [{ id: 'juice', edge: 0.024 }, { id: 'capn-nfl', fam: 'capn-nfl', edge: 0.017 }] });
  assert.equal(potdCandidate([one, two], NOW, new Set()).gid, 'two');
});
test('a tie goes to the bet backed by the larger record, not list order', () => {
  const small = bet('second', 0.0288, { srcs: [{ w: 15, l: 11 }] }), big = bet('gold', 0.0288, { srcs: [{ w: 28, l: 16 }] });
  assert.equal(potdCandidate([small, big], NOW, new Set()).gid, 'gold');
  assert.equal(potdCandidate([big, small], NOW, new Set()).gid, 'gold');
});

// Dec 24: picks locked 25+ hours early went 1-3 (they miss the morning's injury news). Only the game's own day counts,
// from 6 AM Central.
test('a game on tomorrow\'s date never qualifies today, even inside 30 hours', () => {
  assert.equal(potdCandidate([bet('n', 9, { g: { start_time: '2026-12-11T18:00:00Z' } })], NOW, new Set()), null);
});
test('on game day it qualifies from 6 AM Central, not before', () => {
  const b = [bet('n', 9, { g: { start_time: '2026-12-11T18:00:00Z' } })];
  assert.equal(potdCandidate(b, Date.parse('2026-12-11T11:30:00Z'), new Set()), null); // 5:30 AM CT
  assert.equal(potdCandidate(b, Date.parse('2026-12-11T12:00:00Z'), new Set()).gid, 'n'); // 6:00 AM CT
});
