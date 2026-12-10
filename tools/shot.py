import sys
from playwright.sync_api import sync_playwright
url, out, w = sys.argv[1], sys.argv[2], int(sys.argv[3]) if len(sys.argv) > 3 else 1280
with sync_playwright() as p:
    b = p.chromium.launch(channel='msedge', headless=True); pg = b.new_page(viewport={'width': w, 'height': 900}); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('console', lambda m: m.type == 'error' and errs.append(m.text))
    pg.set_default_timeout(15000); pg.goto(url, wait_until='domcontentloaded'); pg.wait_for_timeout(1500)
    pg.screenshot(path=out, full_page=True); print('errors', errs[:4]); b.close()
