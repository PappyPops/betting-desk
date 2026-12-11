import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { covered, buildSheet, espnWeather } from '../supabase/functions/boothsheet/sheet.ts';

const nfl = JSON.parse(readFileSync(new URL('./fixtures/espn-nfl-summary.json', import.meta.url)));
const cfb = JSON.parse(readFileSync(new URL('./fixtures/espn-cfb-summary.json', import.meta.url)));
const NOW = Date.parse('2026-12-13T14:30:00Z');
const g = (o = {}) => ({ id: '401873113', league: 'nfl', state: 'pre', start_time: '2026-12-13T18:00:00Z', away: 'HOU', home: 'WSH', spread_home: 3, total: 44.5, season: 2026, data: { home: {}, away: {} }, ...o });

test('covered: NFL game 3.5h out', () => assert.equal(covered(g(), NOW), true));
test('covered: NFL game 30h out is not', () => assert.equal(covered(g({ start_time: '2026-12-14T20:30:00Z' }), NOW), false));
test('covered: game already started is not', () => assert.equal(covered(g({ state: 'in' }), NOW), false));
test('covered: kickoff in the past is not', () => assert.equal(covered(g({ start_time: '2026-12-13T14:00:00Z' }), NOW), false));
test('covered: unranked college game is not', () => assert.equal(covered(g({ league: 'cfb' }), NOW), false));
test('covered: ranked college game is', () => assert.equal(covered(g({ league: 'cfb', data: { home: { rank: 9 }, away: {} } }), NOW), true));

test('sheet: teams match the summary', () => {
  const s = buildSheet(nfl, g(), {});
  assert.equal(s.teams.away.abbr, 'HOU'); assert.equal(s.teams.home.abbr, 'WSH');
  assert.equal(s.teams.home.record, '5-6-1');
});
test('sheet: every injury from the summary, with name and status', () => {
  const n = nfl.injuries.reduce((a, t) => a + t.injuries.length, 0);
  const s = buildSheet(nfl, g(), {});
  assert.equal(s.injuries.length, n);
  for (const x of s.injuries) { assert.ok(x.name); assert.ok(x.status); assert.ok(['HOU', 'WSH'].includes(x.team)); }
});
test('sheet: last five, leaders, season stats, line', () => {
  const s = buildSheet(nfl, g(), {});
  assert.equal(s.lastFive.home.length, 5);
  assert.match(s.lastFive.home[0].result, /^[WLT]$/);
  assert.ok(s.leaders.some((x) => x.name === 'Jayden Daniels'));
  assert.equal(s.stats.away['Points Per Game'], '24.6');
  assert.deepEqual(s.line, { spread_home: 3, total: 44.5 });
  assert.deepEqual(s.espnWinPct, { away: 63.1, home: 36.6 });
});
test('sheet: ESPN weather is used when present', () => assert.deepEqual(espnWeather(nfl), { temp_f: 54, gust_mph: 13, precip_pct: 0 }));
test('sheet: missing sections are omitted, not null', () => {
  const bare = structuredClone(nfl); delete bare.injuries; delete bare.lastFiveGames; delete bare.leaders; delete bare.predictor; delete bare.boxscore;
  const s = buildSheet(bare, g(), {});
  for (const k of ['injuries', 'lastFive', 'leaders', 'espnWinPct', 'stats']) assert.equal(k in s, false, k);
});
test('sheet: no weather key when none was found', () => {
  const bare = structuredClone(nfl); delete bare.gameInfo.weather;
  assert.equal('weather' in buildSheet(bare, g(), {}), false);
  assert.equal(buildSheet(bare, g(), { weather: 'indoor' }).weather, 'indoor');
});
test('sheet: Juice read only at 2,500+ bets', () => {
  const read = { market: 'tot', side: 'a', line: 44.5, money: 80, tix: 55 };
  assert.equal(buildSheet(nfl, g(), { juice: { ...read, num_bets: 1800 } }).desk?.juice, undefined);
  assert.equal(buildSheet(nfl, g(), { juice: { ...read, num_bets: 3000 } }).desk.juice.money_pct, 80);
});
test('sheet: news keeps only headlines about these teams', () => {
  const s = buildSheet(nfl, g(), {});
  for (const h of s.news ?? []) assert.match(h, /Texans|Commanders|Houston|Washington/);
});
test('sheet: college ranks and neutral site', () => {
  const s = buildSheet(cfb, g({ league: 'cfb', id: '401869534', away: 'UCLA', home: 'IU' }), {});
  assert.equal(s.teams.home.rank, 11); assert.equal(s.teams.away.rank, 14);
  assert.equal(s.venue.neutral, true);
});
test('covered: a wider window can be asked for (dry runs)', () => assert.equal(covered(g({ start_time: '2026-12-14T20:30:00Z' }), NOW, 72), true));
test('sheet: last-five scores read from that team\'s side (team first)', () => {
  const s = buildSheet(nfl, g(), {});
  for (const t of ['home', 'away']) for (const e of s.lastFive[t]) {
    const [a, b] = e.score.split('-').map(Number);
    if (e.result === 'W') assert.ok(a > b, JSON.stringify(e)); if (e.result === 'L') assert.ok(a < b, JSON.stringify(e));
  }
});
test('sheet: a headline about another team that shares a word is dropped', () => {
  const x = structuredClone(nfl);
  x.header.competitions[0].competitors.find((c) => c.homeAway === 'home').team.displayName = 'New York Jets';
  x.news.articles = [{ headline: "New guy on the scene: Who is Steelers' Max Hurleman?" }, { headline: 'Texans rally late' }, { headline: 'Jets name new starter' }, { headline: 'Inside the New York locker room' }];
  assert.deepEqual(buildSheet(x, g(), {}).news, ['Texans rally late', 'Jets name new starter', 'Inside the New York locker room']);
});
test('sheet: Juice moneyline read carries its odds and line-move flag', () => {
  const s = buildSheet(nfl, g(), { juice: { market: 'ml', side: 'h', line: 0, odds: 145, money: 40, tix: 20, rlm: true, num_bets: 9000 } });
  assert.equal(s.desk.juice.odds, 145); assert.equal(s.desk.juice.moved, true); assert.equal(s.desk.juice.side, 'WSH');
  assert.equal('line' in s.desk.juice, false);
});
test('sheet: last five is newest first, each with its date', () => {
  const s = buildSheet(nfl, g(), {});
  const d = s.lastFive.home.map((e) => e.date);
  assert.equal(d[0], '2026-12-06'); assert.equal(d.at(-1), '2026-11-08');
});
