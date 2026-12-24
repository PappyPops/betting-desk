import { byStrength } from './bets.js?v=202612241720';
import { starsOf } from './stars.js?v=202612241720';
// Pick of the Day rule, shared by the Today page and the scheduled logger: the strongest best-tier straight bet
// or lean starting later today (Central), picked from 6 AM, on a game that has never been a Pick of the Day before (one pick per game).
// Only on the game's own day (Central), from 6 AM: picks locked the night before went 1-3, missing the morning's injury news.
const CT = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' });
const ct = (ms) => { const p = Object.fromEntries(CT.formatToParts(new Date(ms)).map((x) => [x.type, x.value])); return { day: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour) }; };
// Any best bet or lean qualifies (a pick every day there's a read); more stars first, then strength.
export function potdCandidate(bets, now, usedGameIds) {
  const n = ct(now), st = (b) => b.stars ?? starsOf(b);
  return bets.filter((b) => {
    const t = new Date(b.g.start_time).getTime();
    return (b.tier === 'best' || b.tier === 'lean') && b.market !== 'teaser' && t > now && t - now < 30 * 3600e3 && !usedGameIds.has(String(b.gid))
      && n.hour >= 6 && ct(t).day === n.day;
  }).sort((a, b) => st(b) - st(a) || byStrength(a, b))[0] ?? null;
}
