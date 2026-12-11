import test from 'node:test';
import assert from 'node:assert/strict';
import { scheduleQueries, seasonWeek, staleIds } from '../supabase/functions/sync/plan.ts';

test('schedule: NFL regular weeks 1-18 plus playoff weeks 1-5', () => {
  const q = scheduleQueries('nfl');
  assert.equal(q.length, 23);
  assert.ok(q.includes('?week=1&seasontype=2') && q.includes('?week=18&seasontype=2'));
  assert.ok(q.includes('?week=1&seasontype=3') && q.includes('?week=5&seasontype=3'));
});
test('schedule: college regular weeks 1-16 plus every bowl and playoff game, FBS only', () => {
  const q = scheduleQueries('cfb');
  assert.ok(q.includes('?week=16&seasontype=2&groups=80&limit=400'));
  assert.ok(q.includes('?week=1&seasontype=3&groups=80&limit=400'));
  assert.ok(q.includes('?week=999&seasontype=3&groups=80&limit=400'));
  assert.ok(q.every((x) => x.includes('groups=80')));
});
test('seasonWeek: playoff weeks follow the regular season', () => {
  assert.equal(seasonWeek('nfl', 3, 1), 19);   // Wild Card
  assert.equal(seasonWeek('nfl', 3, 4), 22);   // Super Bowl (ESPN postseason week 4)
  assert.equal(seasonWeek('cfb', 3, 1), 17);   // bowls and playoff
  assert.equal(seasonWeek('nfl', 2, 14), 14);
  assert.equal(seasonWeek('nba', 3, 2), 2);    // other leagues untouched
  assert.equal(seasonWeek('nfl', 3, null), null);
});
test('staleIds: only unplayed TBD placeholders ESPN no longer lists', () => {
  const rows = [
    { id: 'a', state: 'pre', home: 'TBD', away: 'TBD' },   // dropped placeholder -> stale
    { id: 'b', state: 'pre', home: 'TBD', away: 'TBD' },   // still listed -> keep
    { id: 'c', state: 'pre', home: 'ARMY', away: 'NAVY' }, // real teams -> keep even if missing
    { id: 'd', state: 'post', home: 'TBD', away: 'X' },    // played -> keep
    { id: 'e', state: 'pre', home: 'UTAH', away: 'TBD' },  // one TBD, dropped -> stale
  ];
  assert.deepEqual(staleIds(rows, new Set(['b'])), ['a', 'e']);
});
test('staleIds: nothing pulled means nothing removed', () => assert.deepEqual(staleIds([{ id: 'a', state: 'pre', home: 'TBD', away: 'TBD' }], new Set()), []));
