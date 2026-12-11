# The Booth panel on Eye in the Sky, with Supabase and ESPN stubbed.
# Run: python3 -I tests/eye-booth.py   (exit code 0 = pass)
import json, re, sys, pathlib
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
sample = json.loads((ROOT / 'tests/fixtures/booth-sample.json').read_text())

def team(abbr, name):
    return {'abbr': abbr, 'short': name, 'name': name, 'logo': ''}

def game(gid, away, home, start, state='pre', aws=None, hs=None, week=15):
    d = {'away': {**team(*away), 'score': aws}, 'home': {**team(*home), 'score': hs}, 'bcast': ['CBS'], 'detail': ''}
    return {'id': gid, 'league': 'nfl', 'season': 2026, 'week': week, 'start_time': start, 'state': state, 'away': away[0], 'home': home[0],
            'away_score': aws, 'home_score': hs, 'data': d}

GAMES = [
    game('401873119', ('KC', 'Chiefs'), ('CIN', 'Bengals'), '2099-12-13T18:00:00Z'),
    game('401873112', ('DEN', 'Broncos'), ('NYJ', 'Jets'), '2099-12-13T18:00:00Z'),
    game('401870000', ('PIT', 'Steelers'), ('JAX', 'Jaguars'), '2026-12-07T18:00:00Z', 'post', 24, 10, week=14),
    game('401870001', ('BUF', 'Bills'), ('CLE', 'Browns'), '2026-12-07T21:00:00Z', 'post', 0, 0, week=14),
]
GAMES[-1]['data']['completed'] = False; GAMES[-1]['completed'] = False  # postponed
GAMES.append(game('401999001', ('TBD', 'TBD'), ('TBD', 'TBD'), '2100-01-10T18:00:00Z', week=19))  # Wild Card placeholder
SHEET_INJ = [{'name': 'Omarr Norman-Lott', 'team': 'KC', 'status': 'Questionable'}, {'name': 'L\'Jarius Sneed', 'team': 'KC', 'status': 'Injured Reserve'},
             {'name': 'Gone Guy', 'team': 'CIN', 'status': 'Injured Reserve'}]
BOOTH = [
    {'game_id': '401873119', 'league': 'nfl', 'start_time': '2099-12-13T18:00:00Z', 'written_at': '2099-12-13T15:31:00Z',
     'sheet': {'injuries': SHEET_INJ, 'teams': {'away': {'abbr': 'KC'}, 'home': {'abbr': 'CIN'}}}, 'segment': sample['segment'], 'picks': sample['picks']},
    {'game_id': '401870000', 'league': 'nfl', 'start_time': '2026-12-07T18:00:00Z', 'written_at': '2026-12-07T15:31:00Z',
     'sheet': {'teams': {}}, 'segment': {'headline': 'Steel city grit', 'matchup': {'title': 'A vs B', 'why': 'because'}, 'lines': [{'who': 'hoyt', 'text': 'Numbers.'}, {'who': 'layne', 'text': 'Grit.'}]},
     'picks': {'hoyt': {'winner': 'PIT', 'away': 24, 'home': 17}, 'layne': {'winner': 'JAX', 'away': 13, 'home': 20}}},
    {'game_id': '401870001', 'league': 'nfl', 'start_time': '2026-12-07T21:00:00Z', 'written_at': '2026-12-07T15:31:00Z',
     'sheet': {'teams': {}}, 'segment': {'headline': 'Lake effect', 'lines': []},
     'picks': {'hoyt': {'winner': 'BUF', 'away': 20, 'home': 10}, 'layne': {'winner': 'CLE', 'away': 10, 'home': 13}}},
]
def espn_summary():  # live injuries: Norman-Lott now Out; a new Questionable name (noise, not shown); Gone Guy dropped off the top-5 list (not shown)
    return {'injuries': [{'team': {'abbreviation': 'KC'}, 'injuries': [
        {'status': 'Out', 'athlete': {'displayName': 'Omarr Norman-Lott'}}, {'status': 'Injured Reserve', 'athlete': {'displayName': "L'Jarius Sneed"}},
        {'status': 'Questionable', 'athlete': {'displayName': 'New Questionable'}}]}]}

def run(espn_ok):
    errs = []
    def handle(route):
        u = route.request.url
        if 'site.api.espn.com' in u:
            return route.fulfill(status=200, content_type='application/json', body=json.dumps(espn_summary())) if espn_ok else route.fulfill(status=500, body='')
        if 'supabase.co' in u:
            if '/rest/v1/games' in u:
                ids = re.search(r'id=in\.\(([^)]*)\)', u)
                rows = [g for g in GAMES if not ids or g['id'] in ids.group(1).split(',')]
                if 'offset=' in u and 'offset=0' not in u: rows = []
                body = rows
            elif '/rest/v1/booth' in u:
                ids = re.search(r'game_id=in\.\(([^)]*)\)', u)
                body = [b for b in BOOTH if not ids or b['game_id'] in ids.group(1).split(',')]
                if 'offset=' in u and 'offset=0' not in u: body = []
            else:
                body = []
            return route.fulfill(status=200, content_type='application/json', body=json.dumps(body))
        m = re.match(r'https://x\.test/(.*?)(\?.*)?$', u)
        if not m: return route.abort()
        p = ROOT / (m.group(1) or 'index.html')
        if not p.exists(): return route.fulfill(status=404, body='')
        ct = {'.html': 'text/html', '.css': 'text/css', '.js': 'application/javascript'}.get(p.suffix, 'application/json')
        route.fulfill(status=200, content_type=ct, body=p.read_bytes())
    with sync_playwright() as pw:
        b = pw.chromium.launch(); pg = b.new_page(viewport={'width': 1200, 'height': 2200})
        pg.on('pageerror', lambda e: errs.append(str(e)))
        pg.route('**/*', handle)
        pg.add_init_script("localStorage.setItem('bd:eye:past','true');localStorage.setItem('bd:eye:lg','\"nfl\"')")
        pg.goto('https://x.test/index.html#eye', wait_until='domcontentloaded'); pg.wait_for_timeout(2000)
        out = {'errors': errs, 'page': pg.inner_text('body')}
        out['standings'] = pg.inner_text('[data-booth-standings]') if pg.query_selector('[data-booth-standings]') else ''
        pg.click('tr[data-gid="401873119"]'); pg.wait_for_timeout(1200)
        out['a'] = pg.inner_text('tr.booth[data-for="401873119"]') if pg.query_selector('tr.booth[data-for="401873119"]') else ''
        pg.click('tr[data-gid="401873112"]'); pg.wait_for_timeout(800)
        out['b'] = pg.inner_text('tr.booth[data-for="401873112"]') if pg.query_selector('tr.booth[data-for="401873112"]') else ''
        out['a_after'] = bool(pg.query_selector('tr.booth[data-for="401873119"]'))
        pg.click('tr[data-gid="401870000"]'); pg.wait_for_timeout(800)
        out['c'] = pg.inner_text('tr.booth[data-for="401870000"]') if pg.query_selector('tr.booth[data-for="401870000"]') else ''
        pg.click('tr[data-gid="401870001"]'); pg.wait_for_timeout(800)
        out['d'] = pg.inner_text('tr.booth[data-for="401870001"]') if pg.query_selector('tr.booth[data-for="401870001"]') else ''
        pg.set_viewport_size({'width': 390, 'height': 2200}); pg.click('tr[data-gid="401873119"]'); pg.wait_for_timeout(1500)
        out['a_reopen'] = pg.inner_text('tr.booth[data-for="401873119"]') if pg.query_selector('tr.booth[data-for="401873119"]') else ''
        pg.screenshot(path=str(ROOT / '.superpowers/eye-booth-mobile.png'), full_page=True)
        b.close()
    return out

fails = []
def check(cond, msg):
    if not cond: fails.append(msg)

o = run(True)
check(not o['errors'], f"page errors: {o['errors']}")
check('Lincoln Hoyt' in o['standings'] and 'Coach Layne' in o['standings'], 'standings card names both men')
check(re.search(r'Lincoln Hoyt\D*1\s*[–-]\s*0', o['standings']) and re.search(r'Coach Layne\D*0\s*[–-]\s*1', o['standings']), f"standings records: {o['standings']!r}")
check('Since taping' in o['a'] and 'Omarr Norman-Lott' in o['a'] and 'Out' in o['a'], f"since-taping strip: {o['a'][:300]!r}")
check('New Questionable' not in o['a'] and 'Gone Guy' not in o['a'], 'strip ignores new Questionable names and names that fell off the list')
check(sample['segment']['headline'] in o['a'] and 'Lincoln Hoyt' in o['a'] and 'Coach Layne' in o['a'], 'segment headline and both names')
check("Ja'Marr Chase vs the Chiefs' secondary" in o['a'], 'key matchup shown')
check(re.search(r'KC\s*23\s*[–-]\s*20', o['a'].replace('CIN', ' CIN')) or '23–20' in o['a'] or '23-20' in o['a'], 'Lincoln pick shown')
check(re.search(r"hasn['’]t taped this one yet", o['b']), f"no-segment message: {o['b']!r}")
check('Postponed' in o['d'] and '✓' not in o['d'] and '✗' not in o['d'] and 'push' not in o['d'], f"postponed game: {o['d']!r}")
check(not re.search(r'Lincoln Hoyt\D*1\s*[–-]\s*0\s*[–-]\s*1', o['standings']), f"postponed game must not count as a push: {o['standings']!r}")
check('CIN 21–17' in o['a'], 'Coach pick shown winner-first')
check('Wild Card' in o['page'] and 'Week 19' not in o['page'], 'playoff week named Wild Card, not Week 19')
check(not o['a_after'], 'opening another game closes the first panel')
check('✓' in o['c'] and '✗' in o['c'], f"graded picks on a final: {o['c']!r}")
check('Since taping' in o['a_reopen'], f"strip on reopen: {o['a_reopen'][:120]!r}")
o2 = run(False)
check(not o2['errors'], f"page errors with ESPN down: {o2['errors']}")
check('Since taping' not in o2['a'] and sample['segment']['headline'] in o2['a'], 'ESPN down: no strip, segment still shows')
print('FAIL\n- ' + '\n- '.join(fails) if fails else 'PASS')
sys.exit(1 if fails else 0)
