# Pick of the Day card with The Take, Supabase stubbed. Run: python3 -I tests/today-take.py  (exit 0 = pass)
import json, re, sys, pathlib, datetime, zoneinfo
from playwright.sync_api import sync_playwright
ROOT = pathlib.Path(__file__).resolve().parent.parent
day = datetime.datetime.now(zoneinfo.ZoneInfo('America/New_York')).date().isoformat()
start = (datetime.datetime.now(datetime.timezone.utc) + datetime.timedelta(hours=5)).strftime('%Y-%m-%dT%H:%M:%SZ')
G = {'id': '401910118', 'league': 'nba', 'season': 2026, 'start_time': start, 'state': 'pre', 'away': 'LAC', 'home': 'CHA', 'away_score': None, 'home_score': None, 'total': 211.5,
     'data': {'away': {'abbr': 'LAC', 'short': 'Clippers'}, 'home': {'abbr': 'CHA', 'short': 'Hornets'}}}
TAKE = 'Both teams rank in the bottom five in pace, and the last three meetings finished 204, 198 and 209. Charlotte is on the second night of a back-to-back.'
def potd(take):
    r = {'day': day, 'espn_id': '401910118', 'league': 'nba', 'start_time': start, 'market': 'tot', 'side': 'under', 'line': '211.5', 'score': '0.0255', 'sources': 'The Juice',
         'frozen_at': start, 'why': 'Most of the money is on this side.\nOther tools: In the Paint projects 213.2, too close to 211.5 to lean either way (it needs 5+ points).'}
    if take: r.update(take=TAKE, take_tone='caution', take_at=start)
    return [r]
def run(take):
    errs = []
    def handle(route):
        u = route.request.url
        if 'supabase.co' in u:
            if '/rest/v1/potd' in u: body = potd(take)
            elif '/rest/v1/blobs' in u and 'nfl_hist' in u: body = [{'data': {'cols': ['season', 'week', 'game_type', 'home', 'away', 'home_score', 'away_score', 'spread_line', 'total_line', 'espn'], 'rows': [], 'at': start}, 'updated_at': start}]
            elif '/rest/v1/games' in u: body = [G] if ('401910118' in u or 'league=eq.nba' in u) and 'offset=' not in u.replace('offset=0', '') else []
            else: body = []
            return route.fulfill(status=200, content_type='application/json', body=json.dumps(body))
        m = re.match(r'https://x\.test/(.*?)(\?.*)?$', u)
        if not m: return route.abort()
        p = ROOT / (m.group(1) or 'index.html')
        if not p.exists(): return route.fulfill(status=404, body='')
        ct = {'.html': 'text/html', '.css': 'text/css', '.js': 'application/javascript'}.get(p.suffix, 'application/json')
        route.fulfill(status=200, content_type=ct, body=p.read_bytes())
    with sync_playwright() as pw:
        b = pw.chromium.launch(); pg = b.new_page(viewport={'width': 420, 'height': 1600})
        pg.on('pageerror', lambda e: errs.append(str(e)))
        pg.route('**/*', handle)
        pg.goto('https://x.test/index.html#desk', wait_until='domcontentloaded'); pg.wait_for_timeout(3500)
        txt = pg.inner_text('body')
        if take: pg.screenshot(path=str(ROOT / '.superpowers/today-take.png'), full_page=False)
        b.close()
    return errs, txt
ok = True
errs, txt = run(True)
for need in ['The Take', 'Caution', 'bottom five in pace', 'Other tools: In the Paint']:
    if need not in txt: print('missing', need); ok = False
errs2, txt2 = run(False)
if 'posts late morning' not in txt2: print('missing placeholder'); ok = False
if errs or errs2: print('errors', errs, errs2); ok = False
print('PASS' if ok else 'FAIL'); sys.exit(0 if ok else 1)
