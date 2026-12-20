import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { covered, buildSheet, espnWeather, playedNames } from '../supabase/functions/boothsheet/sheet.ts';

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
  for (const n of s.news ?? []) assert.match(n.headline, /Texans|Commanders|Houston|Washington/);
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
  assert.deepEqual(buildSheet(x, g(), {}).news.map((n) => n.headline), ['Texans rally late', 'Jets name new starter', 'Inside the New York locker room']);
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

import { starters, lastGameQB } from '../supabase/functions/boothsheet/sheet.ts';
const depth = [
  { team: 'NO', name: 'Tyler Shough', depth_pos: 'QB', depth_rank: 1, inj: 'Out' },
  { team: 'NO', name: 'Spencer Rattler', depth_pos: 'QB', depth_rank: 2, inj: null },
  { team: 'NO', name: 'Zach Wilson', depth_pos: 'QB', depth_rank: 3, inj: null },
  { team: 'CAR', name: 'Bryce Young', depth_pos: 'QB', depth_rank: 1, inj: null },
  { team: 'CAR', name: 'Kenny Pickett', depth_pos: 'QB', depth_rank: 2, inj: 'Questionable' },
];
test('starters: the top healthy QB on the depth chart, noting who he replaces', () => {
  assert.deepEqual(starters(depth), { NO: { qb: 'Spencer Rattler', replacing: 'Tyler Shough (Out)' }, CAR: { qb: 'Bryce Young' } });
});
test('starters: Doubtful or IR at the top also passes to the next man; no rows, no entry', () => {
  assert.deepEqual(starters([{ team: 'X', name: 'A', depth_pos: 'QB', depth_rank: 1, inj: 'Injured Reserve' }, { team: 'X', name: 'B', depth_pos: 'QB', depth_rank: 2, inj: 'Doubtful' }, { team: 'X', name: 'C', depth_pos: 'QB', depth_rank: 3 }]).X.qb, 'C');
  assert.deepEqual(starters([]), {});
});
test('lastGameQB: that team\'s passing leader from its last game\'s box score', () => {
  assert.equal(lastGameQB(cfb, 'IU'), 'Josh Hoover 8/13, 115 YDS, 2 TD');
  assert.equal(lastGameQB(cfb, 'UCLA'), 'Ty Dieffenbach 23/44, 169 YDS, 1 TD, 1 INT');
  assert.equal(lastGameQB({}, 'IU'), undefined);
});
test('sheet: injuries carry the date ESPN last updated them', () => {
  const s = buildSheet(nfl, g(), {});
  assert.equal(s.injuries[0].updated, '2026-12-11');
});
test('sheet: starting QBs and last game QB lines land on each team', () => {
  const s = buildSheet(nfl, g({ away: 'HOU', home: 'WSH' }), { starters: { HOU: { qb: 'C.J. Stroud' }, WSH: { qb: 'Marcus Mariota', replacing: 'Jayden Daniels (Out)' } }, lastQB: { WSH: 'Marcus Mariota 20/31, 240 YDS, 2 TD' } });
  assert.equal(s.teams.home.qb, 'Marcus Mariota'); assert.equal(s.teams.home.qb_replacing, 'Jayden Daniels (Out)');
  assert.equal(s.teams.home.qb_last_game, 'Marcus Mariota 20/31, 240 YDS, 2 TD');
  assert.equal(s.teams.away.qb, 'C.J. Stroud'); assert.equal('qb_replacing' in s.teams.away, false);
});

import { streaks } from '../supabase/functions/boothsheet/sheet.ts';
const fg = (d, away, home, as, hs) => ({ start_time: `2026-${d}T18:00:00Z`, state: 'post', away, home, away_score: as, home_score: hs });
test('streaks: current streak and the run before it, from the full season', () => {
  const games = [
    fg('10-26', 'LV', 'LAR', 10, 27), fg('11-01', 'LAC', 'LAR', 9, 24), fg('11-08', 'LAR', 'WSH', 20, 13),
    fg('11-15', 'LAR', 'ARI', 34, 6), fg('11-26', 'GB', 'LAR', 13, 26), fg('12-04', 'KC', 'LAR', 17, 10),
    fg('10-19', 'LAR', 'SEA', 14, 21), // older loss ends the win run
    fg('12-04', 'KC', 'DEN', 1, 0),    // other teams ignored
  ];
  assert.deepEqual(streaks(games, 'LAR'), { now: 'lost 1', before: 'won 5' });
});
test('streaks: a single run, ties and unfinished games', () => {
  assert.deepEqual(streaks([fg('11-01', 'A', 'B', 20, 10), fg('11-08', 'C', 'A', 7, 14)], 'A'), { now: 'won 2' });
  assert.deepEqual(streaks([fg('11-01', 'A', 'B', 10, 10)], 'A'), { now: 'tied 1' });
  assert.deepEqual(streaks([{ ...fg('11-01', 'A', 'B', 0, 0), state: 'pre' }], 'A'), {});
});
test('streaks: the same game listed twice counts once', () => {
  const g1 = fg('11-01', 'A', 'B', 20, 10);
  assert.deepEqual(streaks([g1, { ...g1 }, fg('11-08', 'C', 'A', 14, 7)], 'A'), { now: 'lost 1', before: 'won 1' });
});

// Dec 14: the booth cited Puka Nacua (IR since Week 7) as a weapon. ESPN's summary lists only 5 injuries a team,
// so long-term IR players fall off; leaders are season totals and say nothing about who's playing.
const leadSummary = () => ({ ...nfl, leaders: [{ team: { abbreviation: 'HOU' }, leaders: [
  { displayName: 'Receiving Yards', leaders: [{ displayValue: '70 REC, 715 YDS', athlete: { displayName: 'Nico Collins', position: { abbreviation: 'WR' } } }] },
  { displayName: 'Rushing Yards', leaders: [{ displayValue: '150 CAR, 700 YDS', athlete: { displayName: 'Woody Marks', position: { abbreviation: 'RB' } } }] },
  { displayName: 'Tackles', leaders: [{ displayValue: '90', athlete: { displayName: 'Azeez Al-Shaair', position: { abbreviation: 'LB' } } }] },
] }] });
test('sheet: sidelined players missing from ESPN\'s short list are added from the roster status', () => {
  const s = buildSheet(nfl, g(), { status: [{ team: 'HOU', name: 'Nico Collins', pos: 'WR', inj: 'Injured Reserve' }, { team: 'HOU', name: 'Joe Healthy', pos: 'WR', inj: null }] });
  const c = s.injuries.find((x) => x.name === 'Nico Collins');
  assert.equal(c.status, 'Injured Reserve'); assert.equal(c.team, 'HOU');
  assert.equal(s.injuries.some((x) => x.name === 'Joe Healthy'), false);
});
test('sheet: a roster status already in ESPN\'s list is not duplicated', () => {
  const first = nfl.injuries.flatMap((t) => t.injuries.map((x) => ({ team: t.team.abbreviation, name: x.athlete.displayName })))[0];
  const s = buildSheet(nfl, g(), { status: [{ ...first, pos: 'WR', inj: 'Out' }] });
  assert.equal(s.injuries.filter((x) => x.name === first.name).length, 1);
});
test('sheet: a season leader who is sidelined is flagged on the leader line', () => {
  const s = buildSheet(leadSummary(), g(), { status: [{ team: 'HOU', name: 'Nico Collins', pos: 'WR', inj: 'Injured Reserve' }] });
  assert.equal(s.leaders.find((x) => x.name === 'Nico Collins').status, 'Injured Reserve');
  assert.equal(s.leaders.find((x) => x.name === 'Woody Marks').status, undefined);
});
test('sheet: an offensive leader with no stats in his team\'s last game is flagged', () => {
  const s = buildSheet(leadSummary(), g(), { played: { HOU: ['Woody Marks'] } });
  assert.equal(s.leaders.find((x) => x.name === 'Nico Collins').played_last_game, false);
  assert.equal(s.leaders.find((x) => x.name === 'Woody Marks').played_last_game, undefined);
  assert.equal(s.leaders.find((x) => x.name === 'Azeez Al-Shaair').played_last_game, undefined); // defense not judged
});
test('sheet: no last-game box score for a team, no played flag', () => {
  const s = buildSheet(leadSummary(), g(), { played: {} });
  assert.equal(s.leaders.find((x) => x.name === 'Nico Collins').played_last_game, undefined);
});
test('playedNames: everyone with a stat line for that team', () => {
  const box = { boxscore: { players: [
    { team: { abbreviation: 'LAR' }, statistics: [{ athletes: [{ athlete: { displayName: 'Blake Corum' } }] }, { athletes: [{ athlete: { displayName: 'Davis Allen' } }, { athlete: { displayName: 'Blake Corum' } }] }] },
    { team: { abbreviation: 'KC' }, statistics: [{ athletes: [{ athlete: { displayName: 'Travis Kelce' } }] }] },
  ] } };
  assert.deepEqual(playedNames(box, 'LAR').sort(), ['Blake Corum', 'Davis Allen']);
  assert.equal(playedNames(box, 'NYG'), undefined);
});

// Dec 19: "Why the Bills traded for DJ Moore ahead of..." was read as a fresh trade; Moore had been a Bill all season.
// A headline alone can't say when something happened, so each one carries its publish date and ESPN's summary line.
test('sheet: each headline carries its publish date and summary', () => {
  const x = structuredClone(nfl);
  x.news.articles = [{ headline: 'Why the Texans traded for a receiver', published: '2026-12-18T14:00:00Z', description: 'He arrived in March and leads the team in catches.' },
    { headline: 'Texans rally late' }];
  const n = buildSheet(x, g(), {}).news;
  assert.deepEqual(n[0], { headline: 'Why the Texans traded for a receiver', published: '2026-12-18', summary: 'He arrived in March and leads the team in catches.' });
  assert.deepEqual(n[1], { headline: 'Texans rally late' });
});
