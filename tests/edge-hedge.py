# Boost hedge on the DK Edge Board Boosts tab. Run: python3 -I tests/edge-hedge.py  (exit 0 = pass)
import json, re, sys, pathlib
from playwright.sync_api import sync_playwright
ROOT = pathlib.Path(__file__).resolve().parent.parent

def handle(route):
    u = route.request.url
    if 'supabase.co' in u: return route.fulfill(status=200, content_type='application/json', body='[]')
    m = re.match(r'https://x\.test/(.*?)(\?.*)?$', u)
    if not m: return route.abort()
    p = ROOT / (m.group(1) or 'index.html')
    if not p.exists(): return route.fulfill(status=404, body='')
    ct = {'.html': 'text/html', '.css': 'text/css', '.js': 'application/javascript'}.get(p.suffix, 'application/json')
    route.fulfill(status=200, content_type=ct, body=p.read_bytes())

def run(boost):
    errs = []
    with sync_playwright() as pw:
        b = pw.chromium.launch(); pg = b.new_page(viewport={'width': 1200, 'height': 1600})
        pg.on('pageerror', lambda e: errs.append(str(e))); pg.route('**/*', handle)
        pg.add_init_script(f"localStorage.setItem('bd:edge:tab','\"boosts\"');localStorage.setItem('bd:edge:boost',{json.dumps(json.dumps(boost))})")
        pg.goto('https://x.test/index.html#edge', wait_until='domcontentloaded'); pg.wait_for_timeout(1500)
        t = pg.inner_text('main') if pg.query_selector('main') else pg.inner_text('body')
        b.close()
    return t, errs

fails = []
def check(c, m):
    if not c: fails.append(m)

# Cash odds boost: KC -150 boosted to +110, $50, other side +125
t, e = run({'kind': 'odds', 'orig': '-150', 'opp': '+130', 'boost': '+110', 'stake': '50', 'hedge': '+125'})
check(not e, f'errors {e}')
check('hedge it' in t.lower(), 'hedge section shown')
check('$46.67' in t, 'hedge stake $46.67')
check('$8.33' in t and 'locked profit' in t.lower(), 'locked profit $8.33')
# Blank hedge price falls back to the other side's price (+130): 50*2.1/2.3 = 45.65
t, e = run({'kind': 'odds', 'orig': '-150', 'opp': '+130', 'boost': '+110', 'stake': '50'})
check('$45.65' in t, 'blank hedge price uses the other side')
# No lock: boosted -120 vs +100
t, e = run({'kind': 'odds', 'orig': '-150', 'opp': '+100', 'boost': '-120', 'stake': '50', 'hedge': '+100'})
check('No guaranteed win' in t, 'says when there is no lock')
# Bonus bets: extra winnings worth 70%
t, e = run({'kind': 'odds', 'orig': '-150', 'opp': '+130', 'boost': '+120', 'stake': '50', 'hedge': '+130', 'pay': 'bonus', 'bval': '70'})
check('bonus bets' in t.lower(), 'bonus-bet mode explained')
check(not e, f'errors {e}')
print('FAIL\n- ' + '\n- '.join(fails) if fails else 'PASS'); sys.exit(1 if fails else 0)
