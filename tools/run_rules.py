# Прогоняет штатный JS-детектор в headless Edge и сохраняет пореплично оценки в tools/out/rules.json
import json, os, pathlib
from playwright.sync_api import sync_playwright
root = pathlib.Path(__file__).resolve().parent
(root / 'out').mkdir(exist_ok=True)
with sync_playwright() as p:
    b = p.chromium.launch(channel='msedge', headless=True)
    pg = b.new_page()
    errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.goto((root / 'rules-harness.html').as_uri())
    res = pg.evaluate('runRules()')
    b.close()
print('errors:', errs[:3])
json.dump(res, open(root / 'out' / 'rules.json', 'w', encoding='utf-8'), ensure_ascii=False)
print(len(res), 'calls scored')
