import { byStrength } from './bets.js?v=202612241548';
// Pick of the Day rule, shared by the Today page and the scheduled logger: the strongest best-tier straight bet
// starting later today (Central), picked from 6 AM, on a game that has never been a Pick of the Day before (one pick per game).
// Only on the game's own day (Central), from 6 AM: picks locked the night before went 1-3, missing the morning's injury news.
const CT = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' });
const ct = (ms) => { const p = Object.fromEntries(CT.formatToParts(new Date(ms)).map((x) => [x.type, x.value])); return { day: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour) }; };
export function potdCandidate(bets, now, usedGameIds) {
  const n = ct(now);
  return bets.filter((b) => {
    const t = new Date(b.g.start_time).getTime();
    return b.tier === 'best' && b.market !== 'teaser' && t > now && t - now < 30 * 3600e3 && !usedGameIds.has(String(b.gid))
      && n.hour >= 6 && ct(t).day === n.day;
  }).sort(byStrength)[0] ?? null;
}
