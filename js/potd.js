import { byStrength } from './bets.js?v=202612180107';
// Pick of the Day rule, shared by the Today page and the scheduled logger: the strongest best-tier straight bet
// starting in the next 30 hours, on a game that has never been a Pick of the Day before (one pick per game).
export function potdCandidate(bets, now, usedGameIds) {
  return bets.filter((b) => {
    const t = new Date(b.g.start_time).getTime();
    return b.tier === 'best' && b.market !== 'teaser' && t > now && t - now < 30 * 3600e3 && !usedGameIds.has(String(b.gid));
  }).sort(byStrength)[0] ?? null;
}
