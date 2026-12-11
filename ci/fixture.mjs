// Prints one ESPN game summary as JSON (used to save test fixtures; the sandbox can't reach ESPN).
// node ci/fixture.mjs <league nfl|cfb> <event id>
const [lg, id] = process.argv.slice(2);
const path = lg === 'cfb' ? 'college-football' : 'nfl';
const r = await fetch(`https://site.api.espn.com/apis/site/v2/sports/football/${path}/summary?event=${id}`, { headers: { 'User-Agent': 'BettingDesk/1.0 (personal research)', Accept: 'application/json' } });
const j = await r.json();
// drop the bulky parts the booth never reads
for (const k of ['plays', 'drives', 'scoringPlays', 'winprobability', 'videos', 'standings', 'broadcasts', 'ticketsInfo', 'meta']) delete j[k];
console.log('FIXTURE_START'); console.log(JSON.stringify(j)); console.log('FIXTURE_END');
