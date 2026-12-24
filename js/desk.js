import { games, api, esc, logo, line, sgn, odds, pct, fmtTime, fmtDay, footNote, lastSync, ago, clearCache, howTo, wireHow, store, SB_URL, SB_KEY } from './core.js?v=202612241720';
import { potdCandidate } from './potd.js?v=202612241720';
import { starText } from './stars.js?v=202612241720';
import { latestCard as newsCard } from './btl.js?v=202612241720';
import { bestBets, gradeFinal, whyLines } from './bets.js?v=202612241720';
import { trackBtn } from './mybets.js?v=202612241720';
import { NEWS } from './news.js?v=202612241720';

const LG = { nfl: 'NFL', cfb: 'College', nba: 'NBA' };
// what each star rating means (js/stars.js)
const STARS = { 1: 'a lean, the best read on a thin slate', 2: 'a solid lean', 3: 'a best bet on one tool', 4: 'a best bet two different tools agree on, or one very strong tool', 5: 'very strong, two different tools agree, nothing on the other side' };
const TAKE = { backs: ['Backs it', 'var(--mint)', 'mint'], caution: ['Caution', 'var(--clay)', 'clay'], mixed: ['Mixed', 'var(--gold)', 'gold'] };

export async function render(el, { toolById }) {
  el.innerHTML = '<div class="loading">Setting the desk…</div>';
  let liveCount = 0;
  async function draw() {
  const now = Date.now();
  const from = new Date(now - 5 * 3600e3).toISOString(), to = new Date(now + 3 * 86400e3).toISOString();
  const [nfl, cfb, nba, synced] = await Promise.all([
    games({ league: 'nfl', from, to }), games({ league: 'cfb', from, to }), games({ league: 'nba', from, to }), lastSync(),
  ]);
  const all = [...nfl, ...cfb, ...nba];
  const hid = new Set(store.get('desk:hide', []));
  const liveAll = all.filter((g) => g.state === 'in');
  const live = liveAll.filter((g) => !hid.has(g.id));
  const nHid = liveAll.length - live.length;
  const tools = [
    ['juice', 'Where the tickets are versus where the money is, with every read graded.'],
    ['capn', 'Public handicapper picks stacked by side, with each one’s record.'],
    ['whistle', 'NFL live player props at every quarter break, locked at the whistle and graded.'],
    ['slant', 'NFL player props before kickoff, ranked by expected value.'],
    ['paint', 'NBA totals projected before tip and at every quarter break, with the season graded.'],
    ['redzone', 'Anytime touchdown chances, checked against what actually happened.'],
    ['linelife', 'Open vs. now vs. final on every total, plus rules that held up on two halves of history.'],
    ['matrix', 'Situational spread angles, checked against luck, matched to this week.'],
    ['tease', 'Every side teased through 3 and 7, priced as a slip.'],
    ['eye', 'The schedule filtered to the channels you actually have.'],
  ];

  el.innerHTML = `
  <div class="ph"><div><div class="kicker">${esc(fmtDay(new Date().toISOString()))}</div><h1>Today</h1><p>Best bets from every tool, what’s on, and where to look next.</p></div>
    <div class="row"><span class="stamp">Synced ${esc(ago(synced))}</span><button class="btn" data-act="refresh">↻ Refresh</button></div></div>
  ${liveAll.length ? `<div class="sec"><h2 style="display:flex;justify-content:space-between;align-items:baseline">Live now${nHid ? `<button class="btn" data-act="unhide" style="padding:2px 10px;font-size:12px">${nHid} hidden · show all</button>` : ''}</h2><div class="grid g3">${live.map((g) => `<div class="card"><div class="row" style="justify-content:space-between"><span class="pill-live" style="font-size:12.5px">${esc(g.data.detail)}</span><span class="row" style="gap:6px">${(g.data.bcast || []).length ? `<span class="dim" style="font-size:12px" title="TV">${esc(g.data.bcast.slice(0, 2).join(' / '))}</span>` : ''}<span class="chip">${LG[g.league]}</span><button class="btn" data-hide="${esc(g.id)}" title="Hide this game" style="padding:0 7px;font-size:13px;line-height:20px">✕</button></span></div>
    <div class="row" style="justify-content:space-between;margin-top:8px">${`<span class="team">${logo(g.data.away)}<span>${esc(g.data.away.short)}</span></span>`}<b class="disp num" style="font-size:22px">${g.away_score ?? 0}</b></div>
    <div class="row" style="justify-content:space-between">${`<span class="team">${logo(g.data.home)}<span>${esc(g.data.home.short)}</span></span>`}<b class="disp num" style="font-size:22px">${g.home_score ?? 0}</b></div>
    ${(g.close_spread_home ?? g.spread_home) !== null ? `<div class="dim" style="font-size:12px;margin-top:6px">Closed ${esc(g.data.home.abbr)} ${line(Number(g.close_spread_home ?? g.spread_home))} · O/U ${g.close_total ?? g.total ?? '—'}</div>` : ''}</div>`).join('')}</div></div>` : ''}
  <div id="btlnews"></div>
  <div class="sec" id="bb"><h2>Best bets</h2><div class="loading" style="padding:20px 0">Checking every tool against every game…</div></div>
  ${newsHtml(showAll)}
  ${footNote('Lines, scores, and TV: DraftKings and ESPN via ESPN’s public scoreboard, checked every 5 minutes.')}`;
  el.querySelector('[data-act=refresh]').onclick = () => { clearCache(); draw(); };
  el.querySelectorAll('[data-hide]').forEach((b) => b.onclick = () => { store.set('desk:hide', [...new Set([...hid, b.dataset.hide])].slice(-200)); draw(); });
  el.querySelector('[data-act=unhide]')?.addEventListener('click', () => { store.set('desk:hide', []); draw(); });
  const wireNews = () => { const m = el.querySelector('[data-act=news]'); if (m) m.onclick = () => { showAll = !showAll; el.querySelector('#news').outerHTML = newsHtml(showAll); wireNews(); }; };
  wireNews();
  try { localStorage.setItem('bd:newsSeen', NEWS[0].date); } catch { /* private mode */ }
  liveCount = liveAll.length;
  // newest Before the Line alert, on its own so a best-bets failure can't hide it
  newsCard().then((h) => { const n = el.querySelector('#btlnews'); if (n && h) n.innerHTML = `<div class="sec">${h}</div>`; });
  fillBets(el.querySelector('#bb')).catch((e) => { el.querySelector('#bb').innerHTML = `<h2>Best bets</h2><div class="empty">Couldn’t build best bets right now (${esc(e.message)}). Try Refresh.</div>`; });
  }
  await draw();
  const t = setInterval(() => { if (liveCount) { clearCache(); draw(); } }, 90_000);
  return () => clearInterval(t);
}

// What's new, newest first; entries since your last visit get a New tag
let showAll = false;
const seenAt = (() => { try { return localStorage.getItem('bd:newsSeen') || ''; } catch { return ''; } })();
function newsHtml(all) {
  const list = all ? NEWS : NEWS.slice(0, 6);
  const day = (d) => new Date(d + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  return `<div class="sec" id="news"><h2>What’s new</h2><div class="card" style="padding:4px 14px">
    ${list.map((n) => `<div style="padding:10px 0;border-top:1px solid var(--line)"><div class="row" style="gap:8px;flex-wrap:wrap"><span class="dim num" style="font-size:12px;min-width:46px">${day(n.date)}</span>${n.date > seenAt && seenAt ? '<span class="chip gold">New</span>' : ''}<b>${n.tool ? `<a href="#${n.tool}" style="color:inherit">${esc(n.title)}</a>` : esc(n.title)}</b></div>
      <div class="muted" style="font-size:13.5px;margin-top:3px">${esc(n.text)}</div></div>`).join('')}
    ${NEWS.length > 6 ? `<div style="padding:8px 0;border-top:1px solid var(--line)"><button class="btn" data-act="news">${all ? 'Show fewer' : `Show all ${NEWS.length}`}</button></div>` : ''}</div></div>`;
}
const MKN = { sp: 'Spread', tot: 'Total', ml: 'Moneyline', teaser: 'Teaser leg' };
function betLabel(b, g) {
  const team = (s) => g.data?.[s]?.short ?? (s === 'home' ? g.home : g.away);
  if (b.market === 'tot') return `${b.side === 'over' ? 'Over' : 'Under'} ${b.line}`;
  if (b.market === 'ml') return `${team(b.side)} ${odds(Number(b.line))}`;
  return `${team(b.side)} ${line(Number(b.line))}${b.market === 'teaser' ? ' (6-pt teaser)' : ''}`;
}
async function fillBets(box) {
  const [{ bets, sources }, logged, potdRows] = await Promise.all([bestBets(), api('best_bets?select=*&order=start_time.desc&limit=2000', { ttl: 120_000 }), api('potd?select=*&order=day.desc&limit=400', { ttl: 120_000 }).catch(() => [])]);
  // today's Pick of the Day candidate (js/potd.js): never a game that was already a Pick of the Day
  const cand = potdCandidate(bets, Date.now(), new Set(potdRows.map((p) => String(p.espn_id))));
  // log the list so it can be graded (lines are re-read on the server; started games are frozen)
  fetch(`${SB_URL}/functions/v1/logbets`, { method: 'POST', headers: { 'content-type': 'application/json', apikey: SB_KEY },
    body: JSON.stringify({ complete: true, potd: cand ? { espn_id: cand.gid, market: cand.market, side: cand.side, why: whyLines(cand).join('\n') } : undefined, bets: bets.map((b) => ({ espn_id: b.gid, market: b.market, side: b.side, score: b.score.toFixed(4), tier: b.tier, stars: b.stars, sources: b.srcs.map((x) => x.short).join(', ') })) }) }).catch(() => {});
  // grade what's been logged
  const past = logged.filter((b) => new Date(b.start_time).getTime() < Date.now());
  const fin = new Map();
  const ids = [...new Set([...past.map((b) => b.espn_id), ...potdRows.map((p) => p.espn_id)])];
  for (let i = 0; i < ids.length; i += 150) for (const g of await api(`games?select=id,state,home_score,away_score,close_spread_home,close_total,close_ml_home,close_ml_away&id=in.(${ids.slice(i, i + 150).join(',')})`, { ttl: 300_000 })) fin.set(String(g.id), g);
  const recs = { best: { w: 0, l: 0, p: 0 }, lean: { w: 0, l: 0, p: 0 }, tease: { w: 0, l: 0, p: 0 } };
  for (const b of past) { const r = gradeFinal(b, fin.get(b.espn_id)); if (!r) continue; const k = b.market === 'teaser' ? 'tease' : b.tier; recs[k][r === 'W' ? 'w' : r === 'L' ? 'l' : 'p']++; }
  const rt = (x) => x.w + x.l ? `${x.w}–${x.l}${x.p ? '–' + x.p : ''}` : '—';
  const rp = (x) => x.w + x.l ? x.w / (x.w + x.l) : null;
  const LGN = { nfl: 'NFL', cfb: 'College', nba: 'NBA' };
  // closing line value: how much better (in points) the number we logged was than the closing number; moneylines compare implied probability
  const imp = (o) => o < 0 ? -o / (-o + 100) : 100 / (o + 100);
  const clvOf = (b, g) => {
    if (!g || b.market === 'teaser') return null; const L = Number(b.line);
    if (b.market === 'tot') { const c = g.close_total; if (!(c > 0)) return null; return { pts: b.side === 'over' ? Number(c) - L : L - Number(c), ml: false }; }
    if (b.market === 'sp') { const c = g.close_spread_home; if (c === null || c === undefined) return null; return { pts: b.side === 'home' ? L - Number(c) : L + Number(c), ml: false }; }
    const c = b.side === 'home' ? g.close_ml_home : g.close_ml_away; if (c === null || c === undefined || Math.abs(c) < 100) return null; return { pts: imp(Number(c)) - imp(L), ml: true };
  };
  const clv = { n: 0, beat: 0, same: 0, pts: 0, nPts: 0 };
  for (const b of past) { const c = clvOf(b, fin.get(b.espn_id)); if (!c || c.pts === 0 && false) continue; clv.n++; if (c.pts > 0) clv.beat++; else if (c.pts === 0) clv.same++; if (!c.ml) { clv.pts += c.pts; clv.nPts++; } }
  // Pick of the Day record, in units (spreads and totals at -110, moneylines at their price)
  const etDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date());
  const unitsOf = (b, r) => r === 'P' ? 0 : r === 'L' ? -1 : b.market === 'ml' ? (Number(b.line) > 0 ? Number(b.line) / 100 : 100 / -Number(b.line)) : 100 / 110;
  const pr = { w: 0, l: 0, p: 0, u: 0, clvN: 0, clvBeat: 0 };
  for (const p of potdRows) {
    const g = fin.get(p.espn_id); const r = gradeFinal(p, g); if (r) { pr[r === 'W' ? 'w' : r === 'L' ? 'l' : 'p']++; pr.u += unitsOf(p, r); }
    const c = clvOf(p, g); if (c) { pr.clvN++; if (c.pts > 0) pr.clvBeat++; }
  }
  const todayRow = potdRows.find((p) => p.day === etDay) ?? null;
  const potdBet = todayRow ?? (cand ? { espn_id: cand.gid, market: cand.market, side: cand.side, line: cand.line, sources: cand.srcs.map((x) => x.short).join(', '), stars: cand.stars, why: whyLines(cand).join('\n'), pending: true } : null);
  let potdG = null;
  if (potdBet) potdG = (todayRow ? (await api(`games?select=id,league,state,start_time,home,away,home_score,away_score,data&id=eq.${todayRow.espn_id}`, { ttl: 300_000 }))[0] : cand?.g) ?? null;
  const potdRes = todayRow ? gradeFinal(todayRow, potdG) : null;
  // log of every Pick of the Day: newest first, the last 7 show and the rest scroll inside the box
  const hg = new Map();
  { const hid = potdRows.map((p) => p.espn_id); for (let i = 0; i < hid.length; i += 150) for (const g of await api(`games?select=id,league,home,away,data&id=in.(${hid.slice(i, i + 150).join(',')})`, { ttl: 300_000 }).catch(() => [])) hg.set(String(g.id), g); }
  const logRows = potdRows.map((p) => {
    const g = hg.get(String(p.espn_id)), f = fin.get(String(p.espn_id)), r = gradeFinal(p, f), c = clvOf(p, f);
    return { p, g, r, u: r ? unitsOf(p, r) : null, c, label: g ? betLabel(p, g) : `${p.market} ${p.line}`, game: g ? `${esc(g.data?.away?.short ?? g.away)} @ ${esc(g.data?.home?.short ?? g.home)}` : '', lg: LGN[g?.league] ?? '' };
  });
  // how picks do when The Take backs them vs when it urges caution (only once a few are graded)
  const tk = { backs: { w: 0, l: 0 }, caution: { w: 0, l: 0 }, mixed: { w: 0, l: 0 } };
  for (const { p, r } of logRows) if (p.take_tone && (r === 'W' || r === 'L')) tk[p.take_tone][r === 'W' ? 'w' : 'l']++;
  const tkN = Object.values(tk).reduce((a, x) => a + x.w + x.l, 0);
  // how picks do at each star rating (stars began Dec 24, 2026)
  const sr = {}; for (const { p, r } of logRows) if (p.stars && (r === 'W' || r === 'L')) { const x = (sr[p.stars] ??= { w: 0, l: 0 }); x[r === 'W' ? 'w' : 'l']++; }
  const starRec = Object.keys(sr).length ? `<div class="stamp" style="margin:6px 0 0">By stars: ${Object.keys(sr).sort((a, b) => b - a).map((k) => `${k}★ ${sr[k].w}–${sr[k].l}`).join(' · ')}. Stars started Dec 24, 2026.</div>` : '';
  const takeRec = tkN >= 3 ? `<div class="stamp" style="margin:6px 0 0">The Take so far: backed ${tk.backs.w}–${tk.backs.l} · caution ${tk.caution.w}–${tk.caution.l} · mixed ${tk.mixed.w}–${tk.mixed.l}. ${tkN < 30 ? 'Too few to mean anything yet.' : ''}</div>` : '';
  const logHtml = logRows.length ? `<details style="margin-top:12px"><summary style="cursor:pointer;font-size:13px;color:var(--gold)">Pick log · ${logRows.length} pick${logRows.length === 1 ? '' : 's'} (newest first)</summary>
    <div style="max-height:${Math.min(logRows.length, 7) * 52 + 36}px;overflow-y:auto;margin-top:8px;border:1px solid var(--line2);border-radius:8px;padding:0 10px"><table class="t" style="width:100%"><tr style="position:sticky;top:0;background:var(--surface)"><th>Day</th><th>Pick</th><th class="r">Close</th><th>Result</th><th class="r">Units</th></tr>
    ${logRows.map(({ p, r, u, c, label, game, lg }) => `<tr><td class="num" style="white-space:nowrap">${esc(new Date(p.day + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' }))}</td><td><b>${esc(label)}</b>${p.stars ? ` <span class="gold" title="${p.stars} of 5 stars" style="font-size:11.5px;white-space:nowrap">${starText(p.stars)}</span>` : ''}<div class="dim" style="font-size:11.5px">${lg ? lg + ' · ' : ''}${game}</div></td>
      <td class="r num ${c ? (c.pts > 0 ? 'mint' : c.pts < 0 ? 'clay' : 'dim') : 'dim'}" title="Points better (+) or worse (−) than the closing line">${c ? (c.ml ? `${c.pts > 0 ? '+' : ''}${(c.pts * 100).toFixed(1)}%` : `${c.pts > 0 ? '+' : ''}${c.pts.toFixed(1)}`) : '—'}</td>
      <td>${r ? `<span class="chip ${r === 'W' ? 'mint' : r === 'L' ? 'clay' : ''}">${r === 'W' ? 'Won' : r === 'L' ? 'Lost' : 'Push'}</span>` : '<span class="dim">Pending</span>'}</td><td class="r num ${u > 0 ? 'mint' : u < 0 ? 'clay' : ''}">${u === null ? '—' : `${u > 0 ? '+' : ''}${u.toFixed(2)}`}</td></tr>`).join('')}</table></div>
    <div class="stamp" style="margin:6px 0 0">Each pick is frozen at the number it was first logged. “Close” is how many points better the closing line was than ours; positive is good.</div>${starRec}${takeRec}</details>` : '';
  const potdHtml = `<div class="card hl" style="margin-bottom:14px;border-width:2px">
      <div class="row" style="justify-content:space-between;font-size:12.5px"><span class="chip gold">Pick of the Day</span><span class="dim">${esc(fmtDay(new Date().toISOString()))}</span></div>
      ${potdBet && potdG ? `<div class="dim" style="font-size:13px;margin-top:8px">${LGN[potdG.league] ?? potdG.league} · ${esc(potdG.data?.away?.short ?? potdG.away)} @ ${esc(potdG.data?.home?.short ?? potdG.home)} · ${esc(fmtDay(potdG.start_time))} ${esc(fmtTime(potdG.start_time))}</div>
        ${potdBet.stars ? `<div class="gold" style="font-size:20px;letter-spacing:2px;margin-top:6px" title="${potdBet.stars} of 5 stars">${starText(potdBet.stars)} <span class="dim" style="font-size:12.5px;letter-spacing:0">${STARS[potdBet.stars]}</span></div>` : ''}
        <div class="disp" style="font-size:30px;margin:2px 0 4px">${esc(betLabel(potdBet, potdG))} ${potdRes ? `<span class="chip ${potdRes === 'W' ? 'mint' : potdRes === 'L' ? 'clay' : ''}">${potdRes === 'W' ? 'Won' : potdRes === 'L' ? 'Lost' : 'Push'}</span>` : ''}</div>
        <div style="font-size:13.5px;margin-top:8px"><b>Why:</b>${(potdBet.why ? potdBet.why.split('\n') : [potdBet.sources ?? '']).map((x) => `<div style="margin-top:3px">• ${esc(x)}</div>`).join('')}</div>
        ${potdBet.take ? `<div style="font-size:13.5px;margin-top:10px;padding:9px 11px;border-radius:10px;background:var(--surface2);border-left:3px solid ${TAKE[potdBet.take_tone]?.[1] ?? 'var(--line2)'}"><div class="row" style="gap:8px;align-items:center"><b>The Take</b><span class="chip ${TAKE[potdBet.take_tone]?.[2] ?? ''}">${esc(TAKE[potdBet.take_tone]?.[0] ?? '')}</span></div><div style="margin-top:5px;line-height:1.45">${esc(potdBet.take)}</div><div class="stamp" style="margin:5px 0 0">Researched and written before ${potdG.league === 'nba' || potdG.league === 'cbb' ? 'tip' : 'kickoff'} (${esc(fmtTime(potdBet.take_at))}). It explains the pick; it never changes it.</div></div>` : todayRow && !potdRes ? '<div class="dim" style="font-size:12.5px;margin-top:8px">The Take (a researched case for or against this pick) posts late morning.</div>' : ''}
        <div class="stamp" style="margin:6px 0 0">${todayRow ? `Frozen ${esc(fmtTime(todayRow.frozen_at))} at this number. One pick a day: the strongest bet on today’s slate, picked from 6 AM Central and rated 1 to 5 stars.` : 'Freezes the moment this page logs it. One pick a day.'}</div>`
      : `<div class="disp" style="font-size:22px;margin:8px 0 4px">No pick today</div><div class="dim" style="font-size:13px">No tool has a read on today’s slate yet. Picks are made from 6 AM Central on game day; a day with no reads gets no pick.</div>`}
      <div class="grid g4" style="margin-top:12px">
        <div class="stat"><div class="k">Record</div><div class="v num">${rt(pr)}</div><div class="s">${pct(rp(pr), 1)} · since Dec 3, 2026</div></div>
        <div class="stat"><div class="k">Units</div><div class="v num ${pr.u > 0 ? 'mint' : pr.u < 0 ? 'clay' : ''}">${pr.u >= 0 ? '+' : ''}${pr.u.toFixed(2)}</div><div class="s">1 unit per pick, −110 spreads/totals</div></div>
        <div class="stat"><div class="k">Beat the close</div><div class="v num">${pr.clvN ? pct(pr.clvBeat / pr.clvN, 0) : '—'}</div><div class="s">${pr.clvN} graded with a closing line</div></div>
        <div class="stat"><div class="k">Picks so far</div><div class="v num">${potdRows.length}</div><div class="s">${potdRows.length < 30 ? 'under 30 proves nothing yet' : 'sample is building'}</div></div></div>${logHtml}</div>`;
  const legs = bets.filter((b) => b.market === 'teaser');
  const straight = bets.filter((b) => b.market !== 'teaser').slice(0, 12);
  const card = (b) => { const g = b.g, est = b.be + b.score;
    return `<div class="card ${b.tier === 'best' ? 'hl' : ''}">
      <div class="row" style="justify-content:space-between;font-size:12.5px"><span><span class="chip">${LGN[g.league] ?? g.league}</span> ${esc(fmtDay(g.start_time))} · ${esc(fmtTime(g.start_time))}</span><span><span class="gold" title="${b.stars} of 5 stars" style="letter-spacing:1px">${starText(b.stars)}</span> ${b.tier === 'best' ? '<span class="chip gold">Best bet</span>' : '<span class="chip">Lean</span>'}</span></div>
      <div class="dim" style="font-size:13px;margin-top:6px">${esc(g.data?.away?.short ?? g.away)} @ ${esc(g.data?.home?.short ?? g.home)}</div>
      <div class="disp" style="font-size:24px;margin:2px 0 4px">${esc(betLabel(b, g))}</div>
      <div class="dim" style="font-size:12.5px">${MKN[b.market]} · estimated ${pct(est, 1)} to win, break-even ${pct(b.be, 1)}</div>
      <div style="margin-top:8px;font-size:12.5px">${b.srcs.map((x) => `<div>✓ <b>${esc(x.name)}</b>${x.count > 1 ? ` (${x.count} agree)` : ''} <span class="dim">· ${esc(x.note)}</span></div>`).join('')}
      ${b.against.map((x) => `<div class="clay">✗ ${esc(x.name)} takes the other side</div>`).join('')}</div>
      <div class="row" style="justify-content:space-between;margin-top:8px;font-size:12px"><span class="dim">${(() => { const p = b.market === 'teaser' ? est * est : est, k = (p * (100 / 110) - (1 - p)) / (100 / 110); return k > 0 ? `Stake: ${Math.min(3, k / 4 * 100).toFixed(1)}% of bankroll${b.market === 'teaser' ? ' per 2-leg slip' : ''} (quarter Kelly)` : ''; })()}</span>${trackBtn({ gid: b.gid, market: b.market, side: b.side, line: b.line, label: betLabel(b, g), game: `${g.data?.away?.short ?? g.away} @ ${g.data?.home?.short ?? g.home}`, start: g.start_time, tool: 'Best bets' })}</div></div>`; };
  box.innerHTML = `${potdHtml}<h2>Best bets</h2>
    <p class="sub">Every tool’s reads on the same games, weighted by how that tool has done on games it hadn’t seen yet. Sides, totals and moneylines across NFL, college and NBA, strongest first. Tools under break-even get no weight.</p>
    <div class="grid g3" style="margin-bottom:12px">
      <div class="card stat"><div class="k">Best bets record</div><div class="v num">${rt(recs.best)}</div><div class="s">${pct(rp(recs.best), 1)} · break-even 52.4%</div></div>
      <div class="card stat"><div class="k">Leans record</div><div class="v num">${rt(recs.lean)}</div><div class="s">${pct(rp(recs.lean), 1)}</div></div>
      <div class="card stat"><div class="k">Teaser legs</div><div class="v num">${rt(recs.tease)}</div><div class="s">${pct(rp(recs.tease), 1)} · leg break-even 72.4%</div></div>
      <div class="card stat"><div class="k">Beat the closing line</div><div class="v num">${clv.n ? pct(clv.beat / clv.n, 0) : '—'}</div><div class="s">${clv.n ? `beat ${clv.beat} · same ${clv.same} · worse ${clv.n - clv.beat - clv.same}<br>` : ''}${clv.nPts ? `avg ${clv.pts / clv.nPts >= 0 ? '+' : ''}${(clv.pts / clv.nPts).toFixed(2)} pts on spreads/totals` : ''}</div></div>
      <div class="card stat"><div class="k">On the board</div><div class="v num">${straight.filter((b) => b.tier === 'best').length} + ${straight.filter((b) => b.tier === 'lean').length}</div><div class="s">best bets + leans, next 8 days</div></div></div>
    <p class="stamp" style="margin-top:0">Logged at the line shown when the page is opened before kickoff and frozen at kickoff. Record started Nov 16, 2026.</p>
    ${straight.length ? `<div class="grid g3">${straight.map(card).join('')}</div>` : '<div class="empty">Nothing clears the bar right now. That happens; no bet is a fine bet.</div>'}
    ${legs.length ? `<div class="sec"><h2 style="font-size:20px">Teaser legs</h2><p class="sub">${legs.length >= 2 ? `Pair any two as a 6-point, 2-team teaser at −110 (each leg needs 72.4%).` : 'One qualifying leg so far; it needs a partner for a 2-team teaser.'}</p><div class="grid g3">${legs.map(card).join('')}</div></div>` : ''}
    ${(() => { if (store.get('how:bets', null) === null) store.set('how:bets', false); return ''; })()}${howTo('How the weights work', `<p>Each tool is scored on games it hadn’t seen: research systems on seasons after they were published, Matrix systems on games after they were found, Line Life rules on 2014–2025, The Juice and Cap’n Cash on their own graded reads. Each record is pulled toward break-even as if it had 150 more games at exactly break-even, so a hot 20-game start barely counts. A bet’s strength is its best tool in full, plus a quarter of each other tool that agrees, minus any tool on the other side. Cap’n Cash and its sharp side are the same handicappers, so they count once, and the sharp side can’t outweigh the plain 3+ stacks until it has 100 graded stacks. A tool whose bets have lost to the closing line more often than they beat it, on 20+ lines that moved, has its weight halved. 2.5+ points over break-even is a best bet; 1 to 2.5 is a lean.</p><p>Stars: ★ 1 to 1.5 points over break-even; ★★ 1.5 to 2.5; ★★★ a best bet on one tool; ★★★★ a best bet two different tools agree on, or 4+ points on one; ★★★★★ 4+ points, two different tools, nothing on the other side. The Pick of the Day is the most-starred bet on today’s slate (the stronger one if tied), and its record is kept by stars so you can see whether more stars really means more wins.</p>
      <table class="t" style="margin-top:8px"><tr><th>Tool</th><th class="r">Record it’s judged on</th><th class="r">Weight</th></tr>${sources.map((x) => `<tr><td>${esc(x.name)}</td><td class="r num">${x.w + x.l ? `${x.w}–${x.l}` : '—'}</td><td class="r num ${x.edge > 0 ? 'mint' : 'dim'}">${x.edge > 0 ? '+' + (x.edge * 100).toFixed(1) + ' pts' : 'none'}</td></tr>`).join('')}
      <tr><td>In the Paint pregame totals</td><td class="r num">see its page</td><td class="r num dim">none (under break-even)</td></tr><tr><td>Redzone touchdown model</td><td class="r num">—</td><td class="r num dim">no free prop prices to bet against</td></tr></table>`, 'bets')}`;
  wireHow(box);
}
