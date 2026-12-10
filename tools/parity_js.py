import json, pathlib
from playwright.sync_api import sync_playwright
root = pathlib.Path(__file__).resolve().parent
ref = json.load(open(root / 'out/ref.json', encoding='utf-8'))
html = root / 'out/parity.html'
html.write_text('<meta charset="utf-8"><script src="../../assets/data/callguard-model.js"></script><script src="../../assets/js/callguard.js"></script>', encoding='utf-8')
with sync_playwright() as p:
    b = p.chromium.launch(channel='msedge', headless=True); pg = b.new_page(); pg.goto(html.as_uri())
    got = pg.evaluate('(xs)=>xs.map(t=>NX.CallGuard.score(t).p)', [r['text'] for r in ref]); b.close()
d = max(abs(a - r['p']) for a, r in zip(got, ref))
print('max |js - py| =', d, 'sample', [round(x, 4) for x in got[:5]])
