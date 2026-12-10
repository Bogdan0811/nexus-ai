# -*- coding: utf-8 -*-
"""NEXUS · оценка детекторов мошеннического звонка. Все цифры в README и reports/ берутся отсюда.

    python scripts/eval.py            # обучить, оценить, записать reports/ml-eval.json и reports/ml-eval.md
    python scripts/eval.py --export   # то же + веса модели приложения (assets/data/callguard-v3.js, bank-api/v1/lib/callguard-v3.json)

Данные
  assets/data/call-corpus.js     — 1017 синтетических звонков RU/KZ/транслит/смесь (сплиты fit/test/holdout)
  assets/data/external-set.json  — 120 звонков слепого набора (отдельный автор, 27 публичных источников), в обучении НЕ участвует
Разбиение
  В исходном корпусе test повторяет шаблоны fit. Здесь test собирается заново из fit+test по ГРУППАМ:
  группа = шаблон мошеннической схемы или тип честного звонка; группы train и test не пересекаются.
  holdout (другой стиль и 3 новые схемы) и слепой набор — только для проверки. Порог подбирается
  групповой кросс-валидацией на train (ложных тревог ≤ 3% звонков), без взгляда на test/holdout/слепой набор.
Модели
  tfidf_lr    — TF-IDF символьных n-грамм (2–5, после транслитерации) + логистическая регрессия
  e5_lr       — эмбеддинги multilingual-e5-small (ONNX) по репликам, среднее+максимум → логистическая регрессия
  callguard_v2— модель, которая сейчас в приложении (её числа на test завышены: она училась на тех же шаблонах)
  rules       — правила приложения (NX.scanText + NX.Manip), источник объяснения «почему»
  *+rules     — ансамбль: тревога, если сработала модель ИЛИ правила (так решает приложение)
Звонок оценивается по нарастающим префиксам (реплика за репликой); оценка звонка — максимум по префиксам.
Метрики уровня звонка: precision, recall, F1, ROC-AUC, доля ложных тревог (FPR), «до просьбы кода»."""
import argparse, json, math, pathlib, re, subprocess, sys
import numpy as np
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import roc_auc_score
from sklearn.model_selection import GroupKFold
from scipy.sparse import csr_matrix, hstack

ROOT = pathlib.Path(__file__).resolve().parent.parent
SEED = 2026
MAX_FPR = 0.03

LAT = {'а': 'a', 'б': 'b', 'в': 'v', 'г': 'g', 'д': 'd', 'е': 'e', 'ё': 'e', 'ж': 'zh', 'з': 'z', 'и': 'i', 'й': 'y', 'к': 'k', 'л': 'l', 'м': 'm',
       'н': 'n', 'о': 'o', 'п': 'p', 'р': 'r', 'с': 's', 'т': 't', 'у': 'u', 'ф': 'f', 'х': 'h', 'ц': 'ts', 'ч': 'ch', 'ш': 'sh', 'щ': 'sch',
       'ъ': '', 'ы': 'y', 'ь': '', 'э': 'e', 'ю': 'yu', 'я': 'ya',
       'ә': 'a', 'ғ': 'g', 'қ': 'k', 'ң': 'n', 'ө': 'o', 'ұ': 'u', 'ү': 'u', 'һ': 'h', 'і': 'i'}


def canon(s):
    """как canon() в tools/train_model.py и assets/js/callguard.js: кириллица, казахский и транслит сходятся"""
    s = ''.join(LAT.get(ch, ch) for ch in s.lower())
    s = re.sub(r'[^a-z0-9]+', ' ', s)
    return re.sub(r'\d', '0', s).strip()


def load():
    s = (ROOT / 'assets/data/call-corpus.js').read_text(encoding='utf-8')
    corpus = json.loads(s[s.index('{', s.index('NX_CALLS2')):s.rstrip().rstrip(';').rindex('}') + 1])['calls']
    ext = json.loads((ROOT / 'assets/data/external-set.json').read_text(encoding='utf-8'))['calls']
    for c in ext:
        c['id'] = 'ext:' + c['id']
        c['group'] = 'ext:' + c['scheme']
    for c in corpus:
        c['group'] = (c['template'] or c['kind']) if c['label'] == 1 else 'h:' + c['kind']
    return corpus, ext


def split(corpus):
    """test = ~25% групп (отдельно мошеннических и честных) из fit+test; группы не пересекаются с train"""
    pool = [c for c in corpus if c['split'] in ('fit', 'test')]
    rng = np.random.RandomState(SEED)
    test_groups = set()
    for lab in (1, 0):
        gs = sorted({c['group'] for c in pool if c['label'] == lab})
        k = max(2, round(len(gs) * 0.25))
        test_groups |= set(rng.choice(gs, k, replace=False))
    train = [c for c in pool if c['group'] not in test_groups]
    test = [c for c in pool if c['group'] in test_groups]
    hold = [c for c in corpus if c['split'] == 'holdout']
    return train, test, hold, sorted(test_groups)


def prefixes(lines):
    return ['\n'.join(lines[:k + 1]) for k in range(len(lines))]


def train_rows(calls):
    """префиксы для обучения; у мошеннического звонка пропускаем префиксы до первой манипуляции (одно приветствие)"""
    X, y, g = [], [], []
    for c in calls:
        st = c.get('stages') or []
        for k, p in enumerate(prefixes(c['lines'])):
            if c['label'] == 1 and st and all(x == 'hello' for x in st[:k + 1]):
                continue
            X.append(p); y.append(c['label']); g.append(c['group'])
    return X, np.array(y), np.array(g)


# ---------------- модели ----------------
class PrefixModel:
    """модель над текстом префикса: fit(texts, y) / predict(texts)"""

    def fit_calls(self, calls):
        X, y, _ = train_rows(calls)
        return self.fit(X, y)

    def score_calls(self, calls):
        return call_scores(self, calls)


class TfidfLR(PrefixModel):
    name = 'tfidf_lr'

    def __init__(self, C=4.0, max_features=30000):
        self.vec = TfidfVectorizer(analyzer='char_wb', ngram_range=(2, 5), min_df=2, sublinear_tf=True, max_features=max_features, preprocessor=canon)
        self.lr = LogisticRegression(C=C, class_weight='balanced', max_iter=3000)

    def fit(self, texts, y):
        self.lr.fit(self.vec.fit_transform(texts), y)
        return self

    def predict(self, texts):
        return self.lr.predict_proba(self.vec.transform(texts))[:, 1]


class EncoderLR(PrefixModel):
    name = 'e5_lr'

    def __init__(self, C=1.0):
        self.idx, self.E = embeddings()
        self.lr = LogisticRegression(C=C, class_weight='balanced', max_iter=3000)

    def feats(self, texts):
        out = []
        for t in texts:
            v = self.E[[self.idx[x] for x in t.split('\n')]]  # реплики префикса
            out.append(np.concatenate([v.mean(0), v.max(0)]))
        return np.array(out)

    def fit(self, texts, y):
        self.lr.fit(self.feats(texts), y)
        return self

    def predict(self, texts):
        return self.lr.predict_proba(self.feats(texts))[:, 1]


_EMB = {}


def embeddings():
    """кэш эмбеддингов реплик multilingual-e5-small (tools/embed_lines.py, тот же ONNX, что можно грузить в браузер)"""
    if not _EMB:
        path = ROOT / 'tools/out/emb_e5.npz'
        if not path.exists():
            subprocess.run([sys.executable, str(ROOT / 'tools/embed_lines.py'), 'e5'], check=True)
        z = np.load(path, allow_pickle=True)
        _EMB['idx'] = {t: i for i, t in enumerate(z['lines'])}
        _EMB['E'] = z['E']
    return _EMB['idx'], _EMB['E']


# Модель тактик давления: сначала по КАЖДОЙ реплике — какие приёмы в ней есть (разметка stages корпуса:
# легенда, деньги, код, срочность, изоляция, удалённый доступ, страх, выгода), затем звонок оценивается по набору
# приёмов, накопленных к этой реплике. Учится признакам приёмов, а не шаблонам схем — поэтому лучше переносится
# на незнакомые схемы, и сама даёт объяснение «почему».
TACTICS = ['pretext', 'money', 'code', 'urgency', 'isolation', 'remote', 'fear', 'greed']
TACTIC_MAP = {'install': 'remote', 'app': 'remote', 'transfer_cb': 'money'}


class LineTactics:
    def __init__(self, encoder=True, C=2.0):
        self.encoder = encoder
        self.C = C
        self.vec = TfidfVectorizer(analyzer='char_wb', ngram_range=(2, 5), min_df=2, sublinear_tf=True, max_features=20000, preprocessor=canon)

    def X(self, lines, fit=False):
        parts = [self.vec.fit_transform(lines) if fit else self.vec.transform(lines)]
        if self.encoder:
            idx, E = embeddings()
            parts.append(csr_matrix(E[[idx[t] for t in lines]] * 2.0))
        return hstack(parts).tocsr()

    def fit(self, lines, Y):
        X = self.X(lines, True)
        self.m = [LogisticRegression(C=self.C, class_weight='balanced', max_iter=3000).fit(X, Y[:, j]) if Y[:, j].any() else None for j in range(Y.shape[1])]
        return self

    def predict(self, lines):
        X = self.X(lines)
        return np.column_stack([m.predict_proba(X)[:, 1] if m else np.zeros(X.shape[0]) for m in self.m])


def tactic_rows(calls):
    L, Y, G = [], [], []
    for c in calls:
        for t, st in zip(c['lines'], c['stages']):
            st = TACTIC_MAP.get(st, st)
            L.append(t); Y.append([int(st == k) for k in TACTICS]); G.append(c['group'])
    return L, np.array(Y), np.array(G)


def tactic_feats(P):
    """P: вероятности приёмов по репликам → признаки каждого префикса (максимум по приёмам и их сочетания)"""
    out, run = [], np.zeros(P.shape[1])
    for k in range(P.shape[0]):
        run = np.maximum(run, P[k])
        s = np.sort(run)[::-1]
        out.append(np.concatenate([run, [s[0], s[:2].sum(), s[:3].sum(), (run > .5).sum(), (run > .8).sum()]]))
    return np.array(out)


class TacticModel:
    def __init__(self, encoder=True):
        self.encoder = encoder

    def fit_calls(self, calls, inner=4):
        L, Y, G = tactic_rows(calls)
        # верхний уровень учится на вероятностях приёмов ВНЕ выборки (внутренняя групповая CV), иначе он привыкнет к переобученным
        P = np.zeros(Y.shape)
        for tr, va in GroupKFold(n_splits=inner).split(L, groups=G):
            P[va] = LineTactics(self.encoder).fit([L[i] for i in tr], Y[tr]).predict([L[i] for i in va])
        X, y, i = [], [], 0
        for c in calls:
            F = tactic_feats(P[i:i + len(c['lines'])]); i += len(c['lines'])
            for k in range(len(F)):
                if c['label'] == 1 and all(x == 'hello' for x in c['stages'][:k + 1]):
                    continue
                X.append(F[k]); y.append(c['label'])
        self.top = LogisticRegression(C=1.0, class_weight='balanced', max_iter=3000).fit(np.array(X), y)
        self.lines = LineTactics(self.encoder).fit(L, Y)
        return self

    def score_calls(self, calls):
        return [list(self.top.predict_proba(tactic_feats(self.lines.predict(c['lines'])))[:, 1].astype(float)) for c in calls]


class CallGuardArch:
    """архитектура штатной модели (tools/train_model.py: хешированные n-граммы + смысловые признаки),
    переобученная на train этого разбиения — честное сравнение без утечки шаблонов"""

    def fit_calls(self, calls):
        tm = _train_model()
        X, y, _ = tm.build(calls)
        self.w, self.b = tm.train_lr(X, y, (len(y) - y.sum()) / max(y.sum(), 1))
        return self

    def score_calls(self, calls):
        return _train_model().call_scores(self.w, self.b, calls)


class Blend:
    """среднее вероятностей CallGuardArch и модели тактик по каждому префиксу"""

    def __init__(self, encoder=True):
        self.parts = [CallGuardArch(), TacticModel(encoder=encoder)]

    def fit_calls(self, calls):
        for m in self.parts:
            m.fit_calls(calls)
        return self

    def score_calls(self, calls):
        a, b = (m.score_calls(calls) for m in self.parts)
        return [[(x + y) / 2 for x, y in zip(pa, pb)] for pa, pb in zip(a, b)]


def _train_model():
    sys.path.insert(0, str(ROOT / 'tools'))
    import train_model
    return train_model


def call_scores(model, calls):
    flat, own = [], []
    for i, c in enumerate(calls):
        ps = prefixes(c['lines'])
        flat += ps; own += [i] * len(ps)
    p = model.predict(flat)
    out = [[] for _ in calls]
    for i, v in zip(own, p):
        out[i].append(float(v))
    return out


def first_at(ps, thr):
    return next((k for k, p in enumerate(ps) if p >= thr), None)


def pick_threshold(calls, scores):
    """наименьший порог, при котором на OOF-оценках честных звонков ложных тревог ≤ MAX_FPR"""
    neg = [max(ps) for c, ps in zip(calls, scores) if c['label'] == 0]
    for thr in np.arange(0.05, 0.995, 0.005):
        if sum(m >= thr for m in neg) / len(neg) <= MAX_FPR:
            return round(float(thr), 3)
    return 0.99


def oof_scores(make, calls, folds=5):
    oof = [None] * len(calls)
    groups = np.array([c['group'] for c in calls])
    for tr, va in GroupKFold(n_splits=folds).split(calls, groups=groups):
        m = make().fit_calls([calls[i] for i in tr])
        for i, ps in zip(va, m.score_calls([calls[i] for i in va])):
            oof[i] = ps
    return oof


# ---------------- метрики ----------------
def wilson(k, n, z=1.96):
    if n == 0:
        return [None, None]
    p = k / n
    d = 1 + z * z / n
    c = (p + z * z / (2 * n)) / d
    h = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / d
    return [round(max(0.0, c - h), 3), round(min(1.0, c + h), 3)]


def metrics(calls, alert, maxp=None):
    """alert[i] — индекс реплики первой тревоги или None; maxp — непрерывная оценка звонка для ROC-AUC"""
    y = np.array([c['label'] for c in calls])
    hit = np.array([a is not None for a in alert])
    tp = int((hit & (y == 1)).sum()); fp = int((hit & (y == 0)).sum())
    pos = int((y == 1).sum()); neg = int((y == 0).sum())
    prec = tp / (tp + fp) if tp + fp else 0.0
    rec = tp / pos if pos else 0.0
    coded = [i for i, c in enumerate(calls) if c['label'] == 1 and c.get('codeLine') is not None]
    early = [i for i in coded if alert[i] is not None and alert[i] < calls[i]['codeLine']]
    at = [alert[i] + 1 for i in range(len(calls)) if calls[i]['label'] == 1 and alert[i] is not None]
    out = {'n': len(calls), 'scam': pos, 'honest': neg, 'tp': tp, 'fp': fp,
           'precision': round(prec, 3), 'recall': round(rec, 3), 'f1': round(2 * prec * rec / (prec + rec), 3) if prec + rec else 0.0,
           'fpr': round(fp / neg, 3) if neg else None, 'recall_ci95': wilson(tp, pos), 'fpr_ci95': wilson(fp, neg),
           'before_code': round(len(early) / len(coded), 3) if coded else None, 'mean_alert_line': round(sum(at) / len(at), 2) if at else None}
    if maxp is not None and 0 < pos < len(calls):
        out['roc_auc'] = round(float(roc_auc_score(y, maxp)), 3)
    return out


def evaluate(sets, scores_by_model, thr_by_model, base):
    rep = {}
    for sname, calls in sets.items():
        r = {}
        rules = [base[c['id']]['rules'] for c in calls]
        r['rules'] = metrics(calls, rules)
        cg = [base[c['id']]['ml'] for c in calls]
        r['callguard_v2'] = metrics(calls, cg, [base[c['id']]['maxp'] for c in calls])
        r['callguard_v2+rules'] = metrics(calls, [min([x for x in (a, b) if x is not None], default=None) for a, b in zip(cg, rules)])
        for mname, sc in scores_by_model.items():
            al = [first_at(ps, thr_by_model[mname]) for ps in sc[sname]]
            r[mname] = metrics(calls, al, [max(ps) for ps in sc[sname]])
            r[mname + '+rules'] = metrics(calls, [min([x for x in (a, b) if x is not None], default=None) for a, b in zip(al, rules)])
        rep[sname] = r
    return rep


def md_table(rep):
    cols = ['rules', 'callguard_v2', 'callguard_v2+rules', 'callguard_arch', 'callguard_arch+rules', 'tfidf_lr', 'tfidf_lr+rules', 'e5_lr', 'e5_lr+rules',
            'tactic_char', 'tactic_char+rules', 'tactic_e5', 'tactic_e5+rules', 'blend', 'blend+rules', 'blend_char', 'blend_char+rules']
    names = {'test': 'test (шаблоны не из train)', 'holdout': 'holdout (новый стиль и схемы)', 'external': 'слепой набор (120 звонков)'}
    lines = []
    for s, r in rep.items():
        lines.append('\n### ' + names.get(s, s) + '\n')
        lines.append('| модель | precision | recall [95% ДИ] | F1 | ROC-AUC | ложные тревоги [95% ДИ] | до просьбы кода |')
        lines.append('|---|---|---|---|---|---|---|')
        for c in cols:
            m = r.get(c)
            if not m:
                continue
            ci = m['recall_ci95']; fci = m['fpr_ci95']
            lines.append('| %s | %.2f | %.2f [%.2f–%.2f] | %.2f | %s | %.2f [%.2f–%.2f] | %s |' % (
                c, m['precision'], m['recall'], ci[0], ci[1], m['f1'], ('%.3f' % m['roc_auc']) if 'roc_auc' in m else '—',
                m['fpr'], fci[0], fci[1], ('%.2f' % m['before_code']) if m['before_code'] is not None else '—'))
    return '\n'.join(lines)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--export', action='store_true', help='сохранить веса tfidf_lr для браузера')
    args = ap.parse_args()
    corpus, ext = load()
    train, test, hold, test_groups = split(corpus)
    base_path = ROOT / 'tools/out/baseline_scores.json'
    if not base_path.exists():
        sys.exit('Нет tools/out/baseline_scores.json — запустите python tools/run_baselines.py (нужен Edge)')
    base = json.loads(base_path.read_text(encoding='utf-8'))
    sets = {'test': test, 'holdout': hold, 'external': ext}
    print('train %d звонков (%d групп) · test %d (%d групп: %s) · holdout %d · слепой %d' % (
        len(train), len({c['group'] for c in train}), len(test), len(test_groups), ', '.join(test_groups), len(hold), len(ext)))

    makers = {'tfidf_lr': TfidfLR, 'e5_lr': EncoderLR, 'callguard_arch': CallGuardArch,
              'tactic_char': lambda: TacticModel(encoder=False), 'tactic_e5': TacticModel, 'blend': Blend,
              'blend_char': lambda: Blend(encoder=False)}
    NEEDS_ENCODER = {'e5_lr', 'tactic_e5', 'blend'}  # 118 МБ ONNX — для телефона в браузере слишком тяжело
    scores, thr, final, cvm = {}, {}, {}, {}
    ytr = np.array([c['label'] for c in train])
    for name, make in makers.items():
        oof = oof_scores(make, train)
        thr[name] = pick_threshold(train, oof)
        mx = np.array([max(p) for p in oof])
        cvm[name] = {'roc_auc': round(float(roc_auc_score(ytr, mx)), 3), 'recall': round(float((mx[ytr == 1] >= thr[name]).mean()), 3),
                     'fpr': round(float((mx[ytr == 0] >= thr[name]).mean()), 3)}
        final[name] = make().fit_calls(train)
        scores[name] = {s: final[name].score_calls(calls) for s, calls in sets.items()}
        print('%-14s CV на train: ROC-AUC %.3f, recall %.3f при ложных %.3f, порог %.3f' % (name, cvm[name]['roc_auc'], cvm[name]['recall'], cvm[name]['fpr'], thr[name]))
    # выбор модели — ТОЛЬКО по групповой CV на train (recall при ложных ≤ 3%), до взгляда на test/holdout/слепой набор
    rank = lambda k: (cvm[k]['recall'], cvm[k]['roc_auc'])
    selected = max(cvm, key=rank)
    selected_browser = max((k for k in cvm if k not in NEEDS_ENCODER), key=rank)
    print('выбрана по CV:', selected, '· для браузера (без энкодера):', selected_browser)

    rep = evaluate(sets, scores, thr, base)
    out = {'seed': SEED, 'max_fpr_cv': MAX_FPR, 'thresholds': thr, 'cv_train': cvm, 'selected': selected, 'selected_browser': selected_browser,
           'split': {'train': len(train), 'test': len(test), 'holdout': len(hold), 'external': len(ext), 'test_groups': test_groups,
                     'train_groups': sorted({c['group'] for c in train})},
           'results': rep}
    (ROOT / 'reports').mkdir(exist_ok=True)
    (ROOT / 'reports/ml-eval.json').write_text(json.dumps(out, ensure_ascii=False, indent=1), encoding='utf-8')
    table = md_table(rep)
    (ROOT / 'reports/ml-eval.md').write_text('# NEXUS · оценка детекторов звонка\n\nСгенерировано `python scripts/eval.py`; не редактировать вручную.\n'
                                            'Выбрана по групповой CV на train: **%s**; в приложении (без 118-МБ энкодера): **%s**. Пороги: %s.\n\n'
                                            '| модель | CV ROC-AUC | CV recall | CV ложные |\n|---|---|---|---|\n%s\n%s\n' % (
                                                selected, selected_browser, json.dumps(thr),
                                                '\n'.join('| %s | %.3f | %.3f | %.3f |' % (k, v['roc_auc'], v['recall'], v['fpr']) for k, v in cvm.items()), table), encoding='utf-8')
    print(table)
    if args.export:
        from export_model import export
        name = selected_browser
        assert name == 'blend_char', 'экспорт написан для blend_char, а CV выбрала ' + name
        q = export(final[name], thr[name], sets, ROOT / 'assets/data/callguard-v3.js', ROOT / 'bank-api/v1/lib/callguard-v3.json',
                   ROOT / 'tests/fixtures/callguard-v3-ref.json')
        out['export'] = {'model': name, 'quantization': q['quantization']}
        (ROOT / 'reports/ml-eval.json').write_text(json.dumps(out, ensure_ascii=False, indent=1), encoding='utf-8')
    from ml_eval_js import main as write_page_data
    write_page_data()  # assets/data/ml-eval.js для results.html — те же числа, что в отчёте


if __name__ == '__main__':
    sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
    main()
