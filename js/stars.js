// Confidence stars for a bet (and the Pick of the Day), from its strength (score: points over break-even after
// shrinking each tool's record) and how many different tools back it. Cap'n Cash and its sharp side are one tool
// (same fam). No imports, so Node tests and the page share it.
//   1 ★  lean, 1 to 1.5 points over break-even
//   2 ★  lean, 1.5 to 2.5
//   3 ★  best bet: 2.5+ on one tool
//   4 ★  best bet with two different tools agreeing, or 4+ on one tool
//   5 ★  4+ with two different tools agreeing and nothing on the other side
export function starsOf(b) {
  const s = b.score, tools = new Set((b.srcs ?? []).map((x) => x.fam ?? x.id)).size, opposed = (b.against ?? []).length > 0;
  if (s >= 0.04 && tools >= 2 && !opposed) return 5;
  if (s >= 0.04 || (s >= 0.025 && tools >= 2)) return 4;
  if (s >= 0.025) return 3;
  if (s >= 0.015) return 2;
  return 1;
}
export const starText = (n) => (n ? '★'.repeat(n) + '☆'.repeat(5 - n) : '');
