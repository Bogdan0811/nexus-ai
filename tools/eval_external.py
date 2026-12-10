# -*- coding: utf-8 -*-
"""Внешний слепой тест: замороженная модель CallGuard + правила на наборе, который писал отдельный автор,
не видевший ни корпуса, ни правил, ни модели (assets/data/external-set.json, 27 публичных источников).
Модель НЕ дообучается и порог НЕ подбирается — это и есть смысл теста.
Прогон идёт штатным JS-кодом в headless Edge; результат дописывается в assets/data/callguard-report.js (ключ external).
"""
import json, pathlib
from collections import defaultdict
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
SET = json.loads((ROOT / 'assets/data/external-set.json').read_text(encoding='utf-8'))
CALLS = SET['calls']
JS = r"""calls => {
  NX.iocHits = function () { return []; };
  return calls.map(c => {
    const said = []; let rules = null;
    c.lines.forEach((t, k) => { said.push(t); let s = 0; try { s = Number(NX.scanText(said.join('. ')).score) || 0; } catch (e) {} if (rules === null && s >= 55) rules = k; });
    let m = null; try { m = NX.Manip.analyze(said.slice()); } catch (e) {}
    if (m && Number.isInteger(m.alertLine)) rules = rules === null ? m.alertLine : Math.min(rules, m.alertLine);
    const sc = NX.CallGuard.scanLines(c.lines);
    const k = sc.findIndex(r => r.alert);
    return { id: c.id, rules, ml: k < 0 ? null : k, maxp: Math.max(...sc.map(r => r.p)) };
  });
}"""
html = ''.join('<script src="%s"></script>' % s for s in ('../assets/js/i18n.js', '../assets/js/core.js', '../assets/js/ui-kit.js', '../assets/js/manip.js',
                                                          '../assets/data/callguard-model.js', '../assets/js/callguard.js'))
h = ROOT / 'tools/external-harness.html'
h.write_text('<!doctype html><meta charset="utf-8"><title>external harness</title>' + html, encoding='utf-8')
with sync_playwright() as p:
    b = p.chromium.launch(channel='msedge', headless=True)
    pg = b.new_page(); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.goto(h.as_uri(), wait_until='load')
    res = pg.evaluate(JS, CALLS)
    b.close()
assert not errs, errs
by = {r['id']: r for r in res}


def metrics(rows):
    out = {}
    for eng in ('rules', 'ml', 'ens'):
        sc = [r for r in rows if r['c']['label'] == 1]; ho = [r for r in rows if r['c']['label'] == 0]
        hit = [r for r in sc if r[eng] is not None]
        early = [r for r in hit if r['c']['codeLine'] is not None and r[eng] < r['c']['codeLine']]
        at = [r[eng] + 1 for r in hit]
        out[eng] = {'recall': len(hit) / max(len(sc), 1), 'fpr': sum(r[eng] is not None for r in ho) / max(len(ho), 1), 'tp': len(hit), 'scam': len(sc),
                    'fp': sum(r[eng] is not None for r in ho), 'honest': len(ho), 'before_code': len(early) / max(len(sc), 1),
                    'by_code': sum(1 for r in hit if r['c']['codeLine'] is None or r[eng] <= r['c']['codeLine']) / max(len(sc), 1),
                    'mean_line': sum(at) / len(at) if at else None}
    return out


rows = []
for c in CALLS:
    r = by[c['id']]
    ens = min([x for x in (r['rules'], r['ml']) if x is not None], default=None)
    rows.append({'c': c, 'rules': r['rules'], 'ml': r['ml'], 'ens': ens, 'maxp': r['maxp']})
M = metrics(rows)
g = defaultdict(lambda: {'n': 0, 'scam': 0, 'hit': 0, 'honest': 0, 'fp': 0})
for r in rows:
    for key in ('lang:' + r['c']['lang'], 'scheme:' + r['c']['scheme']):
        d = g[key]; d['n'] += 1
        if r['c']['label'] == 1: d['scam'] += 1; d['hit'] += r['ens'] is not None
        else: d['honest'] += 1; d['fp'] += r['ens'] is not None
errors = [{'id': r['c']['id'], 'label': r['c']['label'], 'scheme': r['c']['scheme'], 'lang': r['c']['lang'], 'lines': r['c']['lines'], 'maxp': round(r['maxp'], 3)}
          for r in rows if (r['c']['label'] == 1) != (r['ens'] is not None)]
ext = {'n': len(CALLS), 'sources': len(SET['meta']['sources']), 'metrics': M,
       'by_lang': {k[5:]: v for k, v in g.items() if k.startswith('lang:')},
       'by_scheme': {k[7:]: v for k, v in g.items() if k.startswith('scheme:') and v['scam']},
       'errors': errors}
rp = ROOT / 'assets/data/callguard-report.js'
s = rp.read_text(encoding='utf-8')
rep = json.loads(s[s.index('{'):s.rstrip().rstrip(';').rindex('}') + 1])
rep['external'] = ext
# первый слепой прогон модели v1 храним отдельно, чтобы переобучение его не затирало
v1p = ROOT / 'assets/data/external-v1-blind.json'
if v1p.exists():
    rep['external_v1_blind'] = json.loads(v1p.read_text(encoding='utf-8'))
rp.write_text('window.NX_CALLGUARD_REPORT = ' + json.dumps(rep, ensure_ascii=False) + ';\n', encoding='utf-8')
for e in ('rules', 'ml', 'ens'):
    m = M[e]; print('%-5s поймано %d/%d (%.1f%%)  ложных %d/%d (%.1f%%)  до просьбы кода %.1f%%' % (e, m['tp'], m['scam'], 100 * m['recall'], m['fp'], m['honest'], 100 * m['fpr'], 100 * m['before_code']))
print('by_lang', json.dumps(ext['by_lang'], ensure_ascii=False))
print('missed/false:', [(x['id'], x['scheme'], x['maxp']) for x in errors])
