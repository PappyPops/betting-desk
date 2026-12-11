// What the schedule sync asks ESPN for, and how postseason weeks are numbered. Pure, so Node tests import it.

const REG_WEEKS: Record<string, number> = { nfl: 18, cfb: 16 };
const CFB = '&groups=80&limit=400'; // FBS only

// Every regular-season week plus the postseason. College lists all bowls and playoff games under postseason
// "week 1"; week 999 is ESPN's playoff-only list (quarterfinals on, shown with TBD teams until they're set).
export function scheduleQueries(lg: string): string[] {
  const grp = lg === 'cfb' ? CFB : '';
  const q: string[] = [];
  for (let w = 1; w <= (REG_WEEKS[lg] ?? 0); w++) q.push(`?week=${w}&seasontype=2${grp}`);
  if (lg === 'nfl') for (let w = 1; w <= 5; w++) q.push(`?week=${w}&seasontype=3`);
  if (lg === 'cfb') q.push(`?week=1&seasontype=3${grp}`, `?week=999&seasontype=3${grp}`);
  return q;
}

// ESPN numbers postseason weeks from 1 again; store them after the regular season so they never collide with
// week 1 (NFL 19 Wild Card, 20 Divisional, 21 Conference, 22 Super Bowl, as in nflverse; college bowls and playoff = 17).
export function seasonWeek(lg: string, stype: number | null, week: number | null): number | null {
  if (week === null || week === undefined) return null;
  if (stype !== 3 || !(lg in REG_WEEKS)) return week;
  return lg === 'cfb' ? REG_WEEKS.cfb + 1 : REG_WEEKS[lg] + week;
}

// Placeholder games ("TBD at TBD") that ESPN replaced with the real game and no longer lists. Only unplayed rows
// with a TBD team are ever removed, and only when the pull actually returned games.
export function staleIds(rows: { id: string; state: string; home: string; away: string }[], pulled: Set<string>): string[] {
  if (!pulled.size) return [];
  return rows.filter((r) => r.state === 'pre' && (r.home === 'TBD' || r.away === 'TBD') && !pulled.has(String(r.id))).map((r) => String(r.id));
}
