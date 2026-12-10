import json, pathlib
from playwright.sync_api import sync_playwright
root = pathlib.Path(__file__).resolve().parent
html = root / 'out/arena.html'
html.write_text('<meta charset="utf-8">' + ''.join('<script src="../../%s"></script>' % s for s in ['assets/js/i18n.js', 'assets/js/core.js', 'assets/js/decoy-engine.js', 'assets/js/decoy-arena.js']), encoding='utf-8')
with sync_playwright() as p:
    b = p.chromium.launch(channel='msedge', headless=True); pg = b.new_page(); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e))); pg.goto(html.as_uri())
    r = pg.evaluate('NX.DecoyArena.run(500, 2026)'); b.close()
print('errors', errs[:2])
json.dump(r, open(root / 'out/arena.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
print({k: r[k] for k in ['n', 'extracted', 'rate', 'accs', 'multi', 'leaks', 'minutes', 'avgTurnsToAcc', 'stubbornN', 'stubbornOk', 'ms']})
print(r['byScheme'], r['byLang'])
for f in r['fails'][:2]:
    print(f['bot']); print('\n'.join(x['who'] + ': ' + x['text'] for x in f['log']))
