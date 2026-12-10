# -*- coding: utf-8 -*-
"""NEXUS CallGuard — инкрементальная модель звонка (логистическая регрессия на хешированных n-граммах).

Учится на split=fit корпуса assets/data/call-corpus.js, порог выбирается кросс-валидацией на fit,
проверка — на test (те же схемы) и holdout (другой стиль + 3 новые схемы). Пишет:
  assets/data/callguard-model.js  — веса для браузера (NX.CallGuard)
  bank-api/v1/data-model/callguard.json — те же веса для PHP API
  assets/data/callguard-report.js — метрики для страницы результатов
Признаки воспроизводятся в JS/PHP байт-в-байт: canon() + FNV-1a 32 бит.
"""
import json, re, math, pathlib, time
import numpy as np

ROOT = pathlib.Path(__file__).resolve().parent.parent
src = (ROOT / 'assets/data/call-corpus.js').read_text(encoding='utf-8')
DATA = json.loads(src[src.index('{', src.index('NX_CALLS2')):src.rstrip().rstrip(';').rindex('}') + 1])
CALLS = DATA['calls']
RULES = {r['id']: r for r in json.load(open(ROOT / 'tools/out/rules.json', encoding='utf-8'))}

DIM = 1 << 14
LAT = {'а': 'a', 'б': 'b', 'в': 'v', 'г': 'g', 'д': 'd', 'е': 'e', 'ё': 'e', 'ж': 'zh', 'з': 'z', 'и': 'i', 'й': 'y', 'к': 'k', 'л': 'l', 'м': 'm',
       'н': 'n', 'о': 'o', 'п': 'p', 'р': 'r', 'с': 's', 'т': 't', 'у': 'u', 'ф': 'f', 'х': 'h', 'ц': 'ts', 'ч': 'ch', 'ш': 'sh', 'щ': 'sch',
       'ъ': '', 'ы': 'y', 'ь': '', 'э': 'e', 'ю': 'yu', 'я': 'ya',
       'ә': 'a', 'ғ': 'g', 'қ': 'k', 'ң': 'n', 'ө': 'o', 'ұ': 'u', 'ү': 'u', 'һ': 'h', 'і': 'i'}


def canon(s):
    """нижний регистр -> латиница (кириллица, казахские буквы и транслит сходятся) -> только [a-z0-9 ]"""
    s = s.lower()
    s = ''.join(LAT.get(ch, ch) for ch in s)
    s = re.sub(r'[^a-z0-9]+', ' ', s)
    s = re.sub(r'\d', '0', s)
    return s.strip()


def fnv(s):
    h = 0x811c9dc5
    for ch in s:
        h ^= ord(ch)
        h = (h * 0x01000193) & 0xffffffff
    return h


# Смысловые признаки (по канонической латинице — работают для кириллицы, казахского и транслита одинаково)
CONCEPTS = [
    ('auth', r'sluzhb\w* (bezopas|zasch|podderzh|monitor)|otdel\w* (bezopas|finans|zasch|po bor)|sledovat|politsi|prokurat|knb|kapitan|mayor|polkovnik|leytenant|nalogov|tson|natsbank|kauipsizdik|tergeush|departament'),
    ('code', r'kod|sms|smc|parol|pin|tsifr|cvv|nomer kart|nomer kartochk|kartochk\w* polnost|kupiya|ekranda|sandar'),
    ('xfer', r'perev[eo]d|perekin|skin|kin na|otprav|vnes|predoplat|zadat|oplat|audar|rekvizit|snim|snyat|sheshi|peredat|peredayt|kuryer|kurer'),
    ('safe', r'bezopasn\w* (schet|yacheyk)|rezervn|zaschischenn\w* schet|kontroln\w* schet|spetsialn\w* schet|vremenn\w* schet|yacheyk|dubliru|kauipsiz shot|arnayy shot|proverk\w* kupyur'),
    ('secret', r'nikomu ne|ne govori|ni slova|tayn|razglash|ne rasskaz|ne zvonit|ne obraschaytes|v bank ne|ne hodite|eshkimge|aytpa'),
    ('urgent', r'srochn|pryam s|bystr|minut|pok[a] ne pozdno|segodnya|v techenie chasa|shugyl|zhyldam|tez|kazir|nemedlen|vremeni (net|malo)'),
    ('threat', r'arest|ugolovn|posad|soobschnik|soukhast|vzlom|virus|zablokir|annulir|spish|spisat|grozit|otvetstvenn|podozrev'),
    ('remote', r'skacha|ustanov|demonstrats|razreshen|ornat|programm\w* udalen|terminal|ssylk'),
    ('greed', r'dohod|zarabot|vyigr|priz|kompensats|bonus|protsent|bez riska|garantir|tabys|utys'),
    ('handover', r'foto kart|peredayte (ee|kartu)|oformite na sebya|novuyu kartu|kartu s pin|prinimat perevod|perekidyvaete|perekid'),
    ('second', r'vtoroy telefon|u soseda|ekinshi telefon|sami sozdayte|sami zaydite|zaydite v prilozhenie sami'),
    # v2: звонящий САМ просит продиктовать код или данные карты (с отрицанием «не называйте» не срабатывает)
    ('ask', r'(?<!ne )\b(skazhite|nazovite|prodiktuyte|prodiktuy|soobschite|vvedite|naberite|podtverdite kodom)\b( \w+){0,4} (kod|tsifr|nomer kart|dann\w* kart|cvv|parol|kombinats)|\b(kod\w*|tsifr\w*|kartanyn nomer\w*|karta nomer\w*)( \w+){0,3} (aytynyz|aytynyzshy|aytyp|engiziniz|prodiktuyte|prodiktuy|nazovite|skazhite|soobschite)'),
    ('fee', r'komissi|oplat\w* (nalog|strahov|oformlen)|snachala pereved|rasimdeu komissi|aldymen'),
]
CONCEPT_RE = [(n, re.compile(r)) for n, r in CONCEPTS]
PAIRS = [('auth', 'code'), ('auth', 'xfer'), ('auth', 'secret'), ('xfer', 'safe'), ('xfer', 'urgent'), ('code', 'urgent'), ('secret', 'xfer'),
         ('threat', 'xfer'), ('threat', 'code'), ('greed', 'xfer'), ('greed', 'code'), ('remote', 'code'), ('remote', 'urgent'), ('handover', 'code'), ('second', 'xfer'), ('ask', 'auth'), ('ask', 'urgent'), ('fee', 'greed'), ('fee', 'xfer')]
NC = len(CONCEPTS) + len(PAIRS)


def concepts(c):
    on = {n for n, r in CONCEPT_RE if r.search(c)}
    v = [1 if n in on else 0 for n, _ in CONCEPTS] + [1 if a in on and b in on else 0 for a, b in PAIRS]
    return v


def feats(text):
    c = canon(text)
    toks = c.split()
    out = set()
    for w in toks:
        out.add('w:' + w)
        p = ' ' + w + ' '
        for n in (3, 4):
            for i in range(len(p) - n + 1):
                out.add('c' + p[i:i + n])
    for a, b in zip(toks, toks[1:]):
        out.add('b:' + a + ' ' + b)
    return (sorted(set(fnv(f) % DIM for f in out)), concepts(c))


def vec(f):
    idx, cv = f
    v = np.zeros(DIM + NC, dtype=np.float32)
    if idx:
        v[idx] = 1.0 / math.sqrt(len(idx))
    v[DIM:] = cv
    return v


def score(w, b, f):
    idx, cv = f
    z = (sum(w[i] for i in idx) / math.sqrt(len(idx)) if idx else 0) + float(np.dot(w[DIM:], cv)) + b
    return 1 / (1 + math.exp(-z))


def prefixes(call):
    out, said = [], []
    for t in call['lines']:
        said.append(t)
        out.append(feats(' . '.join(said)))
    return out


def train_lr(X, y, w_pos, epochs=400, lr=0.5, l2=3e-3, l2c=1e-5):
    n, d = X.shape
    w = np.zeros(d, dtype=np.float32); b = 0.0
    sw = np.where(y == 1, w_pos, 1.0).astype(np.float32)
    # лексические n-граммы регуляризуем сильнее смысловых признаков: модель должна опираться на смысл, а не на заученные фразы
    reg = np.full(d, l2, dtype=np.float32); reg[DIM:] = l2c
    mw, vw, mb, vb = np.zeros_like(w), np.zeros_like(w), 0.0, 0.0
    for t in range(1, epochs + 1):
        z = X @ w + b
        p = 1 / (1 + np.exp(-z))
        g = (p - y) * sw / sw.sum()
        gw = X.T @ g + reg * w; gb = g.sum()
        mw = .9 * mw + .1 * gw; vw = .999 * vw + .001 * gw * gw
        mb = .9 * mb + .1 * gb; vb = .999 * vb + .001 * gb * gb
        w -= lr * 0.02 * (mw / (1 - .9 ** t)) / (np.sqrt(vw / (1 - .999 ** t)) + 1e-8)
        b -= lr * 0.02 * (mb / (1 - .9 ** t)) / (math.sqrt(vb / (1 - .999 ** t)) + 1e-8)
    return w, b


def build(calls):
    X, y, owner = [], [], []
    for ci, c in enumerate(calls):
        st = c.get('stages') or []
        for k, f in enumerate(prefixes(c)):
            # мошеннический звонок до первой манипуляции (только приветствие) — не учим как «мошенничество»
            if c['label'] == 1 and all(x == 'hello' for x in st[:k + 1]):
                continue
            X.append(vec(f)); y.append(c['label']); owner.append(ci)
    return np.array(X), np.array(y, dtype=np.float32), np.array(owner)


def call_scores(w, b, calls):
    res = []
    for c in calls:
        ps = [float(score(w, b, f)) for f in prefixes(c)]
        res.append(ps)
    return res


def main():
    """обучение на fit, отчёт и экспорт весов; функции выше импортирует scripts/eval.py"""
    fit = [c for c in CALLS if c['split'] == 'fit']
    test = [c for c in CALLS if c['split'] == 'test']
    hold = [c for c in CALLS if c['split'] == 'holdout']
    t0 = time.time()

    # --- порог: leave-one-scheme-out CV на fit (каждый фолд прячет одну схему атаки и один тип честного звонка,
    #     так CV имитирует «новую схему», а не повтор знакомых фраз) ---
    SK = sorted({c['kind'] for c in fit if c['label'] == 1}); HK = sorted({c['kind'] for c in fit if c['label'] == 0})
    oof = [None] * len(fit)
    for k, sk in enumerate(SK):
        hk = HK[k % len(HK)]
        va_i = [i for i, c in enumerate(fit) if c['kind'] in (sk, hk)]
        tr = [c for c in fit if c['kind'] not in (sk, hk)]
        X, y, _ = build(tr)
        pos = y.sum(); w_pos = (len(y) - pos) / max(pos, 1)
        w, b = train_lr(X, y, w_pos)
        for i, ps in zip(va_i, call_scores(w, b, [fit[i] for i in va_i])):
            oof[i] = ps if oof[i] is None else [max(a, b2) for a, b2 in zip(oof[i], ps)]
    for i, c in enumerate(fit):  # честные типы, не попавшие в валидацию, тоже оцениваем вне обучения
        if oof[i] is None:
            X, y, _ = build([x for x in fit if x['kind'] != c['kind']]); w, b = train_lr(X, y, (len(y) - y.sum()) / max(y.sum(), 1))
            for j, c2 in enumerate(fit):
                if c2['kind'] == c['kind'] and oof[j] is None:
                    oof[j] = call_scores(w, b, [c2])[0]

    def first_at(ps, thr):
        for k, p in enumerate(ps):
            if p >= thr:
                return k
        return None


    def pick_thr(calls, scores, max_fpr=0.03):
        best = 0.99
        for thr in np.arange(0.99, 0.05, -0.01):
            fp = sum(1 for c, ps in zip(calls, scores) if c['label'] == 0 and first_at(ps, thr) is not None)
            neg = sum(1 for c in calls if c['label'] == 0)
            if fp / neg <= max_fpr:
                best = float(thr)
        return round(best, 2)


    THR = pick_thr(fit, oof)
    X, y, _ = build(fit)
    pos = y.sum(); w_pos = (len(y) - pos) / max(pos, 1)
    W, B = train_lr(X, y, w_pos)
    print('train %.1fs, prefixes %d, threshold %.2f' % (time.time() - t0, len(y), THR))


    def rules_at(c, rthr=55):
        r = RULES[c['id']]
        a = next((k for k, s in enumerate(r['core']) if s >= rthr), None)
        m = r['manipAlert']
        xs = [x for x in (a, m) if x is not None]
        return min(xs) if xs else None


    def evaluate(calls, scores):
        rows = []
        for c, ps in zip(calls, scores):
            ml = first_at(ps, THR)
            ru = rules_at(c)
            ens = min([x for x in (ml, ru) if x is not None], default=None)
            rows.append({'c': c, 'ml': ml, 'rules': ru, 'ens': ens, 'maxp': max(ps)})
        out = {}
        for eng in ('rules', 'ml', 'ens'):
            sc = [r for r in rows if r['c']['label'] == 1]
            ho = [r for r in rows if r['c']['label'] == 0]
            tp = sum(1 for r in sc if r[eng] is not None)
            fp = sum(1 for r in ho if r[eng] is not None)
            early = [r for r in sc if r[eng] is not None and r['c']['codeLine'] is not None and r[eng] < r['c']['codeLine']]
            coded = [r for r in sc if r['c']['codeLine'] is not None]
            at = [r[eng] + 1 for r in sc if r[eng] is not None]
            out[eng] = {'recall': tp / max(len(sc), 1), 'fpr': fp / max(len(ho), 1), 'tp': tp, 'scam': len(sc), 'fp': fp, 'honest': len(ho),
                        'before_code': len(early) / max(len(coded), 1), 'mean_line': (sum(at) / len(at)) if at else None}
        return out, rows


    def breakdown(rows, key):
        g = {}
        for r in rows:
            k = r['c'][key] if key != 'kind' else r['c']['kind']
            d = g.setdefault(k, {'n': 0, 'scam': 0, 'hit_ens': 0, 'hit_rules': 0, 'hit_ml': 0, 'honest': 0, 'fp_ens': 0})
            d['n'] += 1
            if r['c']['label'] == 1:
                d['scam'] += 1; d['hit_ens'] += r['ens'] is not None; d['hit_rules'] += r['rules'] is not None; d['hit_ml'] += r['ml'] is not None
            else:
                d['honest'] += 1; d['fp_ens'] += r['ens'] is not None
        return g


    report = {'threshold': THR, 'dim': DIM, 'corpus': DATA['meta'], 'splits': {}}
    examples = {}
    for name, calls in (('test', test), ('holdout', hold)):
        sc = call_scores(W, B, calls)
        m, rows = evaluate(calls, sc)
        report['splits'][name] = {'metrics': m, 'by_lang': breakdown(rows, 'lang'), 'by_kind': breakdown(rows, 'kind'), 'n': len(calls)}
        # ошибки ансамбля — показываем честно
        errs = [r for r in rows if (r['c']['label'] == 1) != (r['ens'] is not None)]
        examples[name] = [{'id': r['c']['id'], 'label': r['c']['label'], 'kind': r['c']['kind'], 'lang': r['c']['lang'], 'lines': r['c']['lines'], 'maxp': round(r['maxp'], 3)} for r in errs[:12]]
        print(name, json.dumps(m, ensure_ascii=False))
    report['errors'] = examples

    # --- экспорт весов: int8 с масштабом ---
    scale = float(np.abs(W).max()) / 127
    q = np.clip(np.round(W / scale), -127, 127).astype(np.int8)
    import base64
    model = {'v': 2, 'dim': DIM, 'concepts': CONCEPTS, 'pairs': PAIRS, 'bias': round(float(B), 5), 'scale': scale, 'thr': THR, 'w': base64.b64encode(q.tobytes()).decode()}
    # проверяем, что квантованная модель даёт те же решения
    Wq = q.astype(np.float32) * scale
    agree = 0; tot = 0
    for c in test + hold:
        a = [first_at(ps, THR) for ps in call_scores(W, B, [c])]
        bq = [first_at(ps, THR) for ps in call_scores(Wq, B, [c])]
        agree += a == bq; tot += 1
    print('int8 agreement %d/%d' % (agree, tot))
    report['int8_agreement'] = agree / tot
    (ROOT / 'assets/data/callguard-model.js').write_text('/* NEXUS CallGuard — веса модели звонка (tools/train_model.py). int8, FNV-1a хеши n-грамм. */\nwindow.NX_CALLGUARD_MODEL = ' + json.dumps(model) + ';\n', encoding='utf-8')
    (ROOT / 'bank-api/v1/lib').mkdir(parents=True, exist_ok=True)
    (ROOT / 'bank-api/v1/lib/callguard-model.json').write_text(json.dumps(model), encoding='utf-8')
    (ROOT / 'assets/data/callguard-report.js').write_text('window.NX_CALLGUARD_REPORT = ' + json.dumps(report, ensure_ascii=False) + ';\n', encoding='utf-8')
    # эталонные значения для проверки JS/PHP-портов
    ref = [{'text': ' . '.join(c['lines'][:3]), 'p': call_scores(Wq, B, [{'lines': [' . '.join(c['lines'][:3])]}])[0][0]} for c in (test + hold)[:20]]
    json.dump(ref, open(ROOT / 'tools/out/ref.json', 'w', encoding='utf-8'), ensure_ascii=False)


if __name__ == '__main__':
    main()
