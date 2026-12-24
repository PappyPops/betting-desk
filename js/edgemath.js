// Math for the DK Edge Board: pricing off DraftKings' own lines, correlated parlays, boosts, and a drive-by-drive totals simulation.
import { ncdf } from './core.js?v=202612241720';
export const dec = (am) => am > 0 ? 1 + am / 100 : 1 + 100 / -am;
export const am = (d) => d >= 2 ? Math.round((d - 1) * 100) : Math.round(-100 / (d - 1));
export const fmtAm = (d) => { if (!(d > 1)) return '—'; const a = am(d); return a > 0 ? `+${a}` : `−${Math.abs(a)}`; };
export const parseAm = (s) => { const v = Number(String(s ?? '').replace(/[^0-9+\-.]/g, '').replace('−', '-')); return Number.isFinite(v) && Math.abs(v) >= 100 ? v : null; };
// two prices (with vig) -> chance of the first side with the vig removed
export const noVig = (a, b) => { const x = 1 / dec(a), y = 1 / dec(b); return x / (x + y); };
export const SPORT = {
  NFL: { h1Total: 0.50, h1Spread: 0.55, sdMargin: 13.5, sdTotal: 10.5 },
  CFB: { h1Total: 0.51, h1Spread: 0.56, sdMargin: 16, sdTotal: 14.5 },
  NBA: { h1Total: 0.505, h1Spread: 0.52, sdMargin: 12, sdTotal: 18 },
};
const sf = (x) => 1 - ncdf(x);

// Fair numbers from DK's full-game lines, shifted only by the part of weather / injury news DK hasn't priced yet.
export function fairGame({ sport, spread, total, wind = 0, precip = 'none', weatherPriced = 0, injury = 0, injuryPriced = 0 }, cfg) {
  const sp = { ...SPORT[sport], ...(cfg?.[sport] || {}) };
  const modelWx = 0.15 * Math.max(0, wind - 10) + (precip === 'rain' ? 1 : precip === 'snow' ? 2 : 0);
  const wx = Math.max(0, modelWx - weatherPriced), inj = Math.max(0, injury - injuryPriced);
  const T = total - wx, S = spread - inj;           // spread = favorite's number (positive); injury news on the favorite shrinks it
  const fav = (T + S) / 2, dog = (T - S) / 2;
  return { sp, wx, inj, T, S, fav, dog, h1T: T * sp.h1Total, h1S: S * sp.h1Spread, sdTeam: sp.sdTotal * 0.72, sdH1T: sp.sdTotal * 0.72, sdH1S: sp.sdMargin * 0.72 };
}
// P(the first side wins) for a market. kind: spread (fav covers line), over (total over line)
export const pOver = (mu, line, sd) => sf((line - mu) / sd);
export const pCover = (mu, line, sd) => sf((line - mu) / sd);
// Win chance = trust% model + (100-trust)% DK's own no-vig price
export const blend = (pModel, pDk, trust) => pDk == null ? pModel : trust * pModel + (1 - trust) * pDk;
export const evOf = (p, d) => p * d - 1;
export const kellyStake = (p, d, bank, frac, cap) => { const f = (p * d - 1) / (d - 1); return f > 0 ? Math.min(cap, frac * f) * bank : 0; };
export const flag = (ev) => ev >= 0.04 ? 'Bet' : ev >= 0.015 ? 'Lean' : 'Pass';

// ---- correlated parlay: Gaussian copula, Monte Carlo ----
function chol(R) { const n = R.length, L = Array.from({ length: n }, () => Array(n).fill(0)); for (let i = 0; i < n; i++) for (let j = 0; j <= i; j++) { let s = R[i][j]; for (let k = 0; k < j; k++) s -= L[i][k] * L[j][k]; if (i === j) { if (s <= 1e-9) return null; L[i][i] = Math.sqrt(s); } else L[i][j] = s / L[j][j]; } return L; }
const invN = (p) => { // Acklam-style rational approximation
  const a = [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716, 2.506628277459239], b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572];
  const c = [-0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783], d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416];
  const q = p < 0.02425 ? Math.sqrt(-2 * Math.log(p)) : p > 1 - 0.02425 ? Math.sqrt(-2 * Math.log(1 - p)) : 0;
  if (p < 0.02425) return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  if (p > 1 - 0.02425) return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  const r = (p - 0.5) * (p - 0.5), s = p - 0.5; return (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * s / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
};
// ps: each leg's win chance; rho[i][j]: correlation between legs. Returns joint probability or null if the correlations are impossible together.
export function jointP(ps, rho, N = 80000, rnd = Math.random) {
  const n = ps.length, R = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => i === j ? 1 : (rho[Math.min(i, j)]?.[Math.max(i, j)] ?? 0)));
  const L = chol(R); if (!L) return null;
  const th = ps.map((p) => invN(1 - p)); let hit = 0;
  for (let s = 0; s < N; s++) {
    const z = []; for (let i = 0; i < n; i++) { const u = 1 - rnd(), v = rnd(); z.push(Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v)); }
    let ok = true; for (let i = 0; i < n && ok; i++) { let x = 0; for (let k = 0; k <= i; k++) x += L[i][k] * z[k]; if (x <= th[i]) ok = false; }
    if (ok) hit++;
  }
  return hit / N;
}

// ---- alt totals: drive-by-drive simulation ----
// Possessions 10–14 per team, shared. Per drive: TD = (E/12)(1-fg)/6.95, FG = (E/12)fg/3. TD worth 7 (93%), 6 (4%), 8 (3%). 2% safety per team.
export function simTotals({ spread, total, favFG = 0.22, dogFG = 0.26, N = 200000, rnd = Math.random }) {
  const eF = (total + spread) / 2, eD = (total - spread) / 2, counts = new Map(); let sum = 0, sum2 = 0;
  const tdF = (eF / 12) * (1 - favFG) / 6.95, fgF = (eF / 12) * favFG / 3, tdD = (eD / 12) * (1 - dogFG) / 6.95, fgD = (eD / 12) * dogFG / 3;
  const td = () => { const r = rnd(); return r < 0.93 ? 7 : r < 0.97 ? 6 : 8; };
  for (let s = 0; s < N; s++) {
    const poss = 10 + Math.floor(rnd() * 5); let t = 0;
    for (let i = 0; i < poss; i++) { let r = rnd(); if (r < tdF) t += td(); else if (r < tdF + fgF) t += 3; r = rnd(); if (r < tdD) t += td(); else if (r < tdD + fgD) t += 3; }
    if (rnd() < 0.02) t += 2; if (rnd() < 0.02) t += 2;
    counts.set(t, (counts.get(t) || 0) + 1); sum += t; sum2 += t * t;
  }
  const mean = sum / N, sd = Math.sqrt(sum2 / N - mean * mean);
  const pm = new Map([...counts].map(([k, v]) => [k, v / N]));
  const under = (line) => { let p = 0; for (const [k, v] of pm) if (k < line) p += v; return p; };
  return { pm, mean, sd, under, over: (line) => 1 - under(line) };
}

// Boost hedge: bet the boosted side, then size a bet on the other side so you get the same back whichever wins.
// With a bonus-bet boost, only the extra winnings above the normal price come as site credit, valued at `bonus`.
export function boostHedge({ boostDec, stake, hedgeDec, origDec = null, bonus = null }) {
  if (!(boostDec > 1) || !(hedgeDec > 1) || !(stake > 0)) return null;
  const effDec = bonus !== null && origDec > 1 ? origDec + (boostDec - origDec) * bonus : boostDec;
  const hedgeStake = stake * effDec / hedgeDec, total = stake + hedgeStake, profit = stake * effDec - total;
  return { effDec, hedgeStake, total, profit, roi: profit / total, locked: profit > 0 };
}
