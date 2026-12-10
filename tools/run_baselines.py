# -*- coding: utf-8 -*-
"""Прогоняет ШТАТНЫЙ JS-код приложения (правила NX.scanText + NX.Manip и модель CallGuard v2) по всем звонкам
корпуса и внешнего слепого набора, сохраняет tools/out/baseline_scores.json (id внешнего набора — с префиксом «ext:»):
  {id: {rules: первая реплика тревоги правил | null, ml: первая реплика тревоги CallGuard | null, maxp: макс. вероятность CallGuard}}
Нужны Microsoft Edge и playwright. scripts/eval.py читает этот файл, чтобы сравнивать новые модели со штатными
и строить ансамбль «модель + правила» теми же правилами, что работают в приложении."""
import json, pathlib, re
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
src = (ROOT / 'tools/eval_external.py').read_text(encoding='utf-8')
JS = src.split('JS = r"""')[1].split('"""')[0]
s = (ROOT / 'assets/data/call-corpus.js').read_text(encoding='utf-8')
corpus = json.loads(s[s.index('{', s.index('NX_CALLS2')):s.rstrip().rstrip(';').rindex('}') + 1])['calls']
ext = json.loads((ROOT / 'assets/data/external-set.json').read_text(encoding='utf-8'))['calls']
calls = [{'id': c['id'], 'lines': c['lines']} for c in corpus] + [{'id': 'ext:' + c['id'], 'lines': c['lines']} for c in ext]

html = ''.join('<script src="%s"></script>' % p for p in ('../assets/js/i18n.js', '../assets/js/core.js', '../assets/js/ui-kit.js', '../assets/js/manip.js',
                                                          '../assets/data/callguard-model.js', '../assets/js/callguard.js'))
h = ROOT / 'tools/external-harness.html'
h.write_text('<!doctype html><meta charset="utf-8"><title>external harness</title>' + html, encoding='utf-8')
with sync_playwright() as p:
    b = p.chromium.launch(channel='msedge', headless=True)
    pg = b.new_page(); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.goto(h.as_uri(), wait_until='load')
    res = pg.evaluate(JS, calls)
    b.close()
assert not errs, errs
out = {r['id']: {'rules': r['rules'], 'ml': r['ml'], 'maxp': round(r['maxp'], 6)} for r in res}
assert len(out) == len(calls), 'duplicate call ids'
(ROOT / 'tools/out').mkdir(exist_ok=True)
(ROOT / 'tools/out/baseline_scores.json').write_text(json.dumps(out, ensure_ascii=False, sort_keys=True), encoding='utf-8')
print(len(out), 'calls scored')
