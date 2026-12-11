import { api, apiAll, games, fmtTime, fmtDay, dayKey, esc, logo, seg, onSeg, store, tzPref, TZS, howTo, wireHow, footNote, clearCache } from './core.js?v=202612111217';
import { HOYT, LAYNE, gradePick, standings, injuryDiff, pickLine } from './booth.js?v=202612111217';

const NET_ORDER = ['CBS', 'Fox', 'NBC', 'ABC', 'ESPN', 'ESPN2', 'ESPNU', 'ESPN+', 'Prime Video', 'Netflix', 'NFL Net', 'Peacock', 'Disney+', 'FS1', 'CBSSN', 'BTN', 'SEC Network', 'SECN+', 'ACC Network', 'ACCNX', 'CW', 'TNT', 'USA Net'];

function gcal(g) {
  const s = new Date(g.start_time), e = new Date(s.getTime() + 3.5 * 3600e3);
  const f = (d) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const d = g.data;
  const text = `${d.away.short || d.away.abbr} at ${d.home.short || d.home.abbr}`;
  const det = `On ${(d.bcast || []).join(', ') || 'TBD'}`;
  return `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent(text)}&dates=${f(s)}/${f(e)}&details=${encodeURIComponent(det)}&location=${encodeURIComponent(d.venue || '')}`;
}

// Postseason weeks are stored after the regular season (sync/plan.ts): NFL 19-23, college 17.
const NFL_POST = { 19: 'Wild Card', 20: 'Divisional Round', 21: 'Conference Championships', 22: 'Super Bowl', 23: 'Super Bowl' };
function weekName(lg, wk) {
  if (lg === 'nfl' && NFL_POST[wk]) return NFL_POST[wk];
  if (lg === 'cfb' && wk >= 17) return 'Bowls & Playoff';
  return `Week ${wk}`;
}

export async function render(el) {
  const st = {
    lg: store.get('eye:lg', 'nfl'),
    tz: tzPref(),
    team: store.get('eye:team', ''),
    off: new Set(store.get('eye:off', [])),
    past: store.get('eye:past', false),
    open: null, // game id whose booth panel is open
  };
  let all = [], booth = new Map(), stand = null;
  const MAN = { hoyt: HOYT, layne: LAYNE };

  async function load() {
    el.innerHTML = '<div class="loading">Pulling the schedule…</div>';
    const rows = await games({ league: st.lg, ttl: 120_000 });
    all = st.lg === 'cfb' ? rows.filter((g) => g.data?.home?.rank || g.data?.away?.rank) : rows;
    await loadBooth();
    draw();
  }

  // The Booth: every segment (without its fact sheet), and standings graded against final scores
  async function loadBooth() {
    try {
      const rows = await apiAll('booth?select=game_id,league,start_time,written_at,segment,picks&order=start_time.asc', { ttl: 300_000 });
      booth = new Map(rows.map((r) => [String(r.game_id), r]));
      const ids = [...booth.keys()], fin = new Map();
      for (let i = 0; i < ids.length; i += 150) for (const g of await api(`games?select=id,league,season,state,away,home,away_score,home_score,completed:data->completed&id=in.(${ids.slice(i, i + 150).join(',')})`, { ttl: 300_000 })) fin.set(String(g.id), g);
      const season = Math.max(...[...fin.values()].map((g) => g.season ?? 0));
      stand = rows.length ? { s: standings(rows, fin, season), season, fin } : null;
    } catch { booth = new Map(); stand = null; }
  }
  const rec = (x) => `${x.w}–${x.l}${x.p ? '–' + x.p : ''}`;
  function standingsHtml() {
    if (!stand) return '';
    const { s, season } = stand, man = (m) => `<tr><td><b>${MAN[m]}</b></td><td class="r num disp" style="font-size:18px">${rec(s.all[m])}</td><td class="r num">${rec(s.nfl[m])}</td><td class="r num">${rec(s.cfb[m])}</td><td class="r num dim">${s.all[m].off === null ? '—' : s.all[m].off.toFixed(1)}</td></tr>`;
    return `<div class="sec" data-booth-standings><h2>The Booth standings</h2><p class="sub">${season} season · picks graded on the winner · points off = how far the score pick missed, both teams combined</p>
      <div class="card" style="padding:4px 12px"><table class="t"><tr><th></th><th class="r">Overall</th><th class="r">NFL</th><th class="r">College</th><th class="r">Avg pts off</th></tr>${man('hoyt')}${man('layne')}</table></div></div>`;
  }
  function boothHtml(g) {
    const b = booth.get(String(g.id));
    if (!b) return `<div class="dim" style="padding:10px 4px">${g.state === 'pre' ? 'The booth hasn\u2019t taped this one yet. Segments are written the morning of the game.' : 'No booth segment for this game.'}</div>`;
    const sg = b.segment ?? {}, fin = stand?.fin.get(String(g.id)) ?? g;
    const mark = (m) => { const r = gradePick(b.picks?.[m], fin); return r === 'W' ? ' <span class="mint">✓</span>' : r === 'L' ? ' <span class="clay">✗</span>' : r === 'P' ? ' <span class="dim">push</span>' : ''; };
    const final = g.state !== 'post' ? '' : g.data?.completed === false ? '<div class="dim" style="font-size:13px">Postponed. These picks don’t count.</div>'
      : `<div class="dim" style="font-size:13px">Final: ${esc(g.away)} ${g.data.away.score ?? ''} – ${esc(g.home)} ${g.data.home.score ?? ''}</div>`;
    return `<div style="padding:8px 4px 14px">
      <div data-strip></div>
      <div class="kicker" style="color:var(--gold)">The Booth</div>
      <div class="disp" style="font-size:20px;margin:2px 0 8px">${esc(sg.headline ?? '')}</div>
      ${sg.matchup ? `<div class="card" style="background:var(--surface2);padding:10px 12px;margin-bottom:10px"><div class="kicker" style="color:var(--muted)">Key matchup</div><b>${esc(sg.matchup.title ?? '')}</b><div style="font-size:13.5px;margin-top:4px">${esc(sg.matchup.why ?? '')}</div></div>` : ''}
      ${(sg.lines ?? []).map((l) => `<p style="margin:0 0 8px;line-height:1.45"><b style="color:${l.who === 'hoyt' ? 'var(--mint)' : 'var(--gold)'}">${MAN[l.who] ?? esc(l.who)}:</b> ${esc(l.text)}</p>`).join('')}
      <div class="row" style="gap:18px;margin-top:10px;font-size:14px"><span><b>${HOYT}</b>: ${esc(pickLine(b.picks?.hoyt, g.away, g.home))}${mark('hoyt')}</span><span><b>${LAYNE}</b>: ${esc(pickLine(b.picks?.layne, g.away, g.home))}${mark('layne')}</span></div>
      ${final}<div class="dim" style="font-size:11.5px;margin-top:6px">Taped ${esc(fmtDay(b.written_at, { tz: st.tz }))} ${esc(fmtTime(b.written_at, { tz: st.tz }))} from that morning's facts. Picks lock at kickoff.</div></div>`;
  }
  // "Since taping": compare the live ESPN injury report with the one the booth was written from. ESPN lists only a
  // few names per team, so a name dropping off isn't news; a new name counts only when Out, Doubtful or on IR.
  async function sinceTaping(g, el2) {
    try {
      const [row] = await api(`booth?select=inj:sheet->injuries&game_id=eq.${g.id}`, { ttl: 600_000 });
      const lg = g.league === 'cfb' ? 'college-football' : 'nfl';
      const r = await fetch(`https://site.api.espn.com/apis/site/v2/sports/football/${lg}/summary?event=${g.id}`);
      if (!r.ok) return;
      const j = await r.json();
      const live = (j.injuries ?? []).flatMap((t) => (t.injuries ?? []).map((x) => ({ name: x.athlete?.displayName, team: t.team?.abbreviation, status: x.status })));
      const ch = injuryDiff(row?.inj ?? [], live).filter((x) => x.to && (x.from || /^(out|doubtful|injured)/i.test(x.to)));
      if (ch.length && el2.isConnected) el2.innerHTML = `<div class="card" style="border-color:var(--clay);padding:8px 12px;margin-bottom:10px;font-size:13.5px"><b class="clay">Since taping:</b> ${ch.map((x) => `${esc(x.name)} (${esc(x.team)}) ${x.from ? `${esc(x.from)} → ` : 'now '}${esc(x.to)}`).join(' · ')}</div>`;
    } catch { /* no strip */ }
  }

  function nets(g) { return (g.data.bcast && g.data.bcast.length) ? g.data.bcast : ['TBD']; }
  function visible(g) {
    if (st.team && g.home !== st.team && g.away !== st.team) return false;
    return nets(g).some((n) => !st.off.has(n));
  }

  function draw() {
    const now = Date.now();
    const netCount = {};
    for (const g of all) for (const n of nets(g)) netCount[n] = (netCount[n] || 0) + 1;
    const netList = Object.keys(netCount).sort((a, b) => {
      const ia = NET_ORDER.indexOf(a), ib = NET_ORDER.indexOf(b);
      if (a === 'TBD') return 1; if (b === 'TBD') return -1;
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || netCount[b] - netCount[a];
    });
    const teams = [...new Map(all.flatMap((g) => [[g.home, g.data.home], [g.away, g.data.away]])).entries()]
      .sort((a, b) => (a[1].name || '').localeCompare(b[1].name || ''));
    const shown = all.filter(visible);
    const live = shown.filter((g) => g.state === 'in');
    const next = shown.find((g) => g.state === 'pre' && new Date(g.start_time).getTime() > now);

    // group by week
    const weeks = new Map();
    for (const g of shown) {
      const k = g.week ?? 0;
      if (!weeks.has(k)) weeks.set(k, []);
      weeks.get(k).push(g);
    }
    let dropped = 0;
    const weekHtml = [...weeks.entries()].sort((a, b) => a[0] - b[0]).map(([wk, list]) => {
      const done = list.every((g) => g.state === 'post');
      if (done && !st.past) { dropped++; return ''; }
      const first = list[0].start_time, last = list[list.length - 1].start_time;
      let lastDay = '';
      const rows = list.map((g) => {
        const d = g.data;
        const dk = dayKey(g.start_time, st.tz);
        const dayRow = dk !== lastDay ? `<tr><td colspan="4" style="padding-top:14px;border-bottom:1px solid var(--line2)"><span class="kicker" style="color:var(--muted)">${esc(fmtDay(g.start_time, { tz: st.tz }))}</span></td></tr>` : '';
        lastDay = dk;
        const fin = g.state === 'post';
        const aw = fin && d.away.score > d.home.score, hw = fin && d.home.score > d.away.score;
        const when = g.state === 'in' ? `<span class="pill-live">${esc(d.detail)}</span>`
          : fin ? `<span class="dim">Final</span>` : d.tbd ? `<span class="dim">Window TBD</span>` : `<span class="num">${esc(fmtTime(g.start_time, { tz: st.tz }))}</span>`;
        const score = (g.state !== 'pre') ? `<span class="num disp" style="font-size:18px">${d.away.score ?? ''}–${d.home.score ?? ''}</span>` : '';
        const mine = nets(g).filter((n) => !st.off.has(n));
        const open = st.open === String(g.id);
        return dayRow + `<tr data-gid="${esc(String(g.id))}" style="cursor:pointer" title="Tap for The Booth">
          <td style="width:120px">${when}</td>
          <td><div class="team" style="${aw ? 'font-weight:600' : fin ? 'opacity:.6' : ''}">${logo(d.away)}<span>${d.away.rank ? `<span class="dim">${d.away.rank}</span> ` : ''}${esc(d.away.short)}</span></div>
              <div class="team" style="margin-top:4px;${hw ? 'font-weight:600' : fin ? 'opacity:.6' : ''}">${logo(d.home)}<span>${d.neutral ? 'vs' : '@'} ${d.home.rank ? `<span class="dim">${d.home.rank}</span> ` : ''}${esc(d.home.short)}</span></div>
              ${d.note ? `<div class="dim" style="font-size:12px;margin-top:3px">${esc(d.note)}</div>` : ''}</td>
          <td>${score}</td>
          <td class="r"><div class="chips" style="justify-content:flex-end">${nets(g).map((n) => `<span class="chip ${mine.includes(n) ? '' : 'off'}">${esc(n)}</span>`).join('')}</div>
              ${g.state === 'pre' && !d.tbd ? `<a href="${gcal(g)}" target="_blank" rel="noopener" style="font-size:12px">+ Calendar</a>` : ''}
              <div style="font-size:12px;margin-top:2px" class="${booth.has(String(g.id)) ? 'gold' : 'dim'}">${open ? '▾' : '▸'} The Booth</div></td></tr>${open ? `<tr class="booth" data-for="${esc(String(g.id))}"><td colspan="4">${boothHtml(g)}</td></tr>` : ''}`;
      }).join('');
      return `<div class="sec"><h2>${esc(weekName(st.lg, wk))}</h2><p class="sub">${esc(fmtDay(first, { tz: st.tz }))} – ${esc(fmtDay(last, { tz: st.tz }))} · ${list.length} game${list.length === 1 ? '' : 's'} on your services</p>
        <div class="card" style="padding:4px 12px"><table class="t">${rows}</table></div></div>`;
    }).join('');

    el.innerHTML = `
    <div class="ph"><div><div class="kicker">Watch guide</div><h1>Eye in the Sky</h1><p>Where the ball is, and which screen it’s on. Turn off the channels you don’t have and the schedule shrinks to what you can actually watch.</p></div>
      <button class="btn" data-act="refresh">↻ Refresh</button></div>
    <div class="row" style="margin-bottom:12px">
      ${seg('lg', [['nfl', 'NFL'], ['cfb', 'College Top 25']], st.lg)}
      ${seg('tz', Object.keys(TZS).map((k) => [k, k === 'Local' ? 'My time' : k]), st.tz)}
      <select data-act="team" aria-label="Team"><option value="">All teams</option>${teams.map(([abbr, t]) => `<option value="${esc(abbr)}" ${abbr === st.team ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}</select>
      <label class="row" style="gap:6px;font-size:13.5px"><input type="checkbox" data-act="past" ${st.past ? 'checked' : ''}> Show finished weeks</label>
    </div>
    <div class="card" style="margin-bottom:6px"><div class="kicker" style="color:var(--muted);margin-bottom:8px">My channels <span class="dim" style="letter-spacing:0;text-transform:none">· tap to turn off the ones you don’t get</span></div>
      <div class="chips">${netList.map((n) => `<button class="chip ${st.off.has(n) ? 'off' : 'on'}" data-net="${esc(n)}">${esc(n)}</button>`).join('')}</div></div>
    <p class="stamp">${shown.length} games on your services${dropped ? ` · ${dropped} finished week${dropped === 1 ? '' : 's'} hidden` : ''}</p>
    ${live.length ? `<div class="sec"><h2>On now</h2><div class="grid g3">${live.map((g) => `<div class="card"><div class="pill-live" style="font-size:13px">${esc(g.data.detail)} · ${esc(nets(g).join(', '))}</div>
      <div class="row" style="justify-content:space-between;margin-top:8px"><span class="team">${logo(g.data.away)}<span>${esc(g.data.away.short)}</span></span><b class="disp num" style="font-size:22px">${g.data.away.score ?? 0}</b></div>
      <div class="row" style="justify-content:space-between"><span class="team">${logo(g.data.home)}<span>${esc(g.data.home.short)}</span></span><b class="disp num" style="font-size:22px">${g.data.home.score ?? 0}</b></div></div>`).join('')}</div></div>` : ''}
    ${next ? `<div class="sec"><h2>Next on your services</h2><div class="card hl"><div class="row" style="justify-content:space-between">
      <div><div class="disp" style="font-size:26px">${esc(next.data.away.name)} ${next.data.neutral ? 'vs' : 'at'} ${esc(next.data.home.name)}</div>
      <div class="muted">${esc(fmtDay(next.start_time, { tz: st.tz }))} · ${next.data.tbd ? 'Window TBD' : esc(fmtTime(next.start_time, { tz: st.tz })) + ' ' + st.tz} · ${esc(nets(next).join(', '))}${next.data.city ? ' · ' + esc(next.data.city) : ''}</div></div>
      ${!next.data.tbd ? `<a class="btn" href="${gcal(next)}" target="_blank" rel="noopener">+ Calendar</a>` : ''}</div></div></div>` : ''}
    ${standingsHtml()}
    ${weekHtml || '<div class="empty sec">Nothing left on the channels you picked.</div>'}
    ${footNote('Schedule and channels from ESPN, refreshed every morning and every 5 minutes on game days. Kickoffs and flex games move. Independent guide, not affiliated with the NFL, NCAA, or any network.')}`;

    onSeg(el, 'lg', (v) => { st.lg = v; store.set('eye:lg', v); st.team = ''; store.set('eye:team', ''); load(); });
    onSeg(el, 'tz', (v) => { st.tz = v; store.set('tz', v); draw(); });
    el.querySelector('[data-act=team]').onchange = (e) => { st.team = e.target.value; store.set('eye:team', st.team); draw(); };
    el.querySelector('[data-act=past]').onchange = (e) => { st.past = e.target.checked; store.set('eye:past', st.past); draw(); };
    el.querySelector('[data-act=refresh]').onclick = () => { clearCache(); load(); };
    el.querySelectorAll('[data-net]').forEach((b) => b.onclick = () => {
      const n = b.dataset.net; st.off.has(n) ? st.off.delete(n) : st.off.add(n); store.set('eye:off', [...st.off]); draw();
    });
    el.querySelectorAll('tr[data-gid]').forEach((tr) => tr.onclick = (e) => {
      if (e.target.closest('a')) return;
      st.open = st.open === tr.dataset.gid ? null : tr.dataset.gid; draw();
    });
    if (st.open) {
      const g = all.find((x) => String(x.id) === st.open), box = el.querySelector(`tr.booth[data-for="${st.open}"] [data-strip]`);
      if (g && box && g.state === 'pre' && booth.has(st.open)) sinceTaping(g, box);
    }
    wireHow(el);
  }

  await load();
  const t = setInterval(() => { if (all.some((g) => g.state === 'in')) { clearCache(); load(); } }, 120_000);
  return () => clearInterval(t);
}
