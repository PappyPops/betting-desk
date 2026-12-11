// Prints a compact list of an ESPN scoreboard's games (the sandbox can't reach ESPN).
// node ci/scoreboard.mjs <league nfl|cfb> "<query string, e.g. seasontype=3&week=1&groups=80&limit=400>"
const [lg, q] = process.argv.slice(2);
const path = lg === 'cfb' ? 'college-football' : 'nfl';
const r = await fetch(`https://site.api.espn.com/apis/site/v2/sports/football/${path}/scoreboard?${q ?? ''}`, { headers: { 'User-Agent': 'BettingDesk/1.0 (personal research)', Accept: 'application/json' } });
const j = await r.json();
console.log('season', JSON.stringify(j.season), 'week', JSON.stringify(j.week), 'events', (j.events ?? []).length);
for (const e of j.events ?? []) {
  const c = e.competitions?.[0] ?? {}, t = (ha) => c.competitors?.find((x) => x.homeAway === ha);
  const rk = (x) => x?.curatedRank?.current < 99 ? `#${x.curatedRank.current} ` : '';
  console.log([e.id, e.date, `${rk(t('away'))}${t('away')?.team?.abbreviation} @ ${rk(t('home'))}${t('home')?.team?.abbreviation}`, e.season?.type, e.week?.number, c.notes?.[0]?.headline ?? ''].join(' | '));
}
