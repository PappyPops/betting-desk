# Before the Line page and its Today card. Run: python3 -I tests/btl.py  (exit 0 = pass)
import json, re, sys, pathlib, datetime as dt
from playwright.sync_api import sync_playwright
ROOT = pathlib.Path(__file__).resolve().parent.parent
now = dt.datetime.now(dt.timezone.utc)
iso = lambda d: d.isoformat().replace('+00:00', 'Z')
GAMES = [
  {'id': '901', 'league': 'nfl', 'state': 'pre', 'start_time': iso(now + dt.timedelta(hours=20)), 'home': 'CHI', 'away': 'GB', 'spread_home': '-3.5', 'total': '48.5',
   'close_spread_home': None, 'close_total': None, 'home_score': None, 'away_score': None, 'data': {'home': {'short': 'Chicago'}, 'away': {'short': 'Green Bay'}}},
  {'id': '902', 'league': 'nfl', 'state': 'post', 'start_time': iso(now - dt.timedelta(days=3)), 'home': 'DET', 'away': 'TEN', 'spread_home': '-7.5', 'total': '51.5',
   'close_spread_home': '-7.5', 'close_total': '51.5', 'home_score': 30, 'away_score': 20, 'data': {'home': {'short': 'Detroit'}, 'away': {'short': 'Tennessee'}}},
]
ALERTS = [
  {'id': 2, 'created_at': iso(now - dt.timedelta(hours=2)), 'athlete_id': '1', 'team': 'CHI', 'name': 'Caleb Williams', 'role': 'QB1', 'change': 'out', 'status_from': 'Questionable', 'status_to': 'Out',
   'game_id': '901', 'home': 'CHI', 'away': 'GB', 'spread_at': -3.5, 'total_at': 48.5, 'spread_before': -3.5, 'total_before': 48.5},
  {'id': 1, 'created_at': iso(now - dt.timedelta(days=3, hours=4)), 'athlete_id': '2', 'team': 'DET', 'name': 'Jahmyr Gibbs', 'role': 'RB1', 'change': 'out', 'status_from': 'Questionable', 'status_to': 'Out',
   'game_id': '902', 'home': 'DET', 'away': 'TEN', 'spread_at': -9.5, 'total_at': 53.5, 'spread_before': -9.5, 'total_before': 53.5},
]

def handle(route):
    u = route.request.url
    if 'supabase.co' in u:
        if '/news_alerts' in u: return route.fulfill(status=200, content_type='application/json', body=json.dumps(ALERTS))
        if '/games' in u and 'id=in.' in u: return route.fulfill(status=200, content_type='application/json', body=json.dumps(GAMES))
        return route.fulfill(status=200, content_type='application/json', body='[]')
    m = re.match(r'https://x\.test/(.*?)(\?.*)?$', u)
    if not m: return route.abort()
    p = ROOT / (m.group(1) or 'index.html')
    if not p.exists(): return route.fulfill(status=404, body='')
    ct = {'.html': 'text/html', '.css': 'text/css', '.js': 'application/javascript'}.get(p.suffix, 'application/json')
    route.fulfill(status=200, content_type=ct, body=p.read_bytes())

def run(hash_):
    errs = []
    with sync_playwright() as pw:
        b = pw.chromium.launch(); pg = b.new_page(viewport={'width': 1200, 'height': 1800})
        pg.on('pageerror', lambda e: errs.append(str(e))); pg.route('**/*', handle)
        pg.goto('https://x.test/index.html#' + hash_, wait_until='domcontentloaded'); pg.wait_for_timeout(2500)
        t = pg.inner_text('main') if pg.query_selector('main') else pg.inner_text('body')
        side = pg.inner_text('.side') if pg.query_selector('.side') else ''
        b.close()
    return t, side, errs

fails = []
def check(c, m):
    if not c: fails.append(m)

t, side, e = run('btl')
low = t.lower()
check(not e, f'errors {e}')
check('Before the Line' in side and side.index('Line Life') < side.index('Before the Line'), 'listed under Market after Line Life')
check('caleb williams ruled out' in low, 'open alert headline')
check('line hasn’t moved yet' in low, 'waiting state shown')
check('chicago −3.5' in low, 'line at the news from the team side')
check('1 open' in low.replace('\n', ' ') or 'open alerts\n1' in low, 'open alert count')
check('jahmyr gibbs ruled out' in low and 'moved as expected' in low, 'graded alert: Detroit -9.5 closed -7.5, moved as expected')
check('1 of 1' in t, 'record 1 of 1')
t, side, e = run('desk')
check(not e, f'Today errors {e}')
check('caleb williams ruled out' in t.lower(), 'newest open alert on Today')
check('jahmyr gibbs' not in t.lower(), 'finished games stay off Today')
print('FAIL\n- ' + '\n- '.join(fails) if fails else 'PASS'); sys.exit(1 if fails else 0)
