# -*- coding: utf-8 -*-
"""Экспорт выбранной для приложения модели (blend_char) в браузер и PHP: python scripts/eval.py --export

Формат (assets/data/callguard-v3.js → window.NX_CALLGUARD_V3, bank-api/v1/lib/callguard-v3.json):
  cg   — архитектура CallGuard (хешированные n-граммы + смысловые признаки), веса int8, переобучена на train
  tac  — модель тактик: TF-IDF символьных n-грамм реплики (char_wb 2–5, sublinear tf, l2) → 8 логрегрессий
         (по приёму давления), веса int8 с масштабом на приём; верхний уровень — логрегрессия по 13 признакам префикса
  p(префикс) = (p_cg + p_tac) / 2, тревога при p ≥ thr
Здесь же — эталонная реализация на чистом Python (как в JS/PHP): по ней проверяется, что квантованные веса
дают те же решения, и пишутся эталоны для тестов паритета JS/PHP (tests/fixtures/callguard-v3-ref.json)."""
import base64, json, math, re
import numpy as np

TACTIC_LABELS = {'pretext': 'легенда «служба безопасности / полиция / родственник»', 'money': 'разговор о деньгах и переводе',
                 'code': 'просит код, PIN или данные карты', 'urgency': 'торопит', 'isolation': 'просит никому не говорить',
                 'remote': 'просит установить приложение или показать экран', 'fear': 'пугает последствиями', 'greed': 'обещает выигрыш или доход'}


def _q8(w):
    scale = float(np.abs(w).max()) / 127 or 1.0
    return np.clip(np.round(w / scale), -127, 127).astype(np.int8), scale


def build(blend, thr):
    import eval as E
    cg, tac = blend.parts
    qcg, scg = _q8(np.asarray(cg.w, dtype=np.float32))
    tm = E._train_model()
    vec = tac.lines.vec
    vocab = [None] * len(vec.vocabulary_)
    for g, i in vec.vocabulary_.items():
        vocab[i] = g
    heads = []
    for m in tac.lines.m:
        q, s = _q8(m.coef_[0].astype(np.float32))
        heads.append({'w': base64.b64encode(q.tobytes()).decode(), 'scale': s, 'b': round(float(m.intercept_[0]), 6)})
    return {
        'v': 3, 'thr': thr, 'note': 'blend_char: (CallGuard + тактики давления) / 2 · scripts/eval.py',
        'cg': {'dim': tm.DIM, 'concepts': tm.CONCEPTS, 'pairs': tm.PAIRS, 'bias': round(float(cg.b), 6), 'scale': scg,
               'w': base64.b64encode(qcg.tobytes()).decode()},
        'tac': {'tactics': E.TACTICS, 'labels': [TACTIC_LABELS[t] for t in E.TACTICS], 'ngram': [2, 5], 'vocab': vocab,
                'idf': [round(float(x), 5) for x in vec.idf_], 'heads': heads,
                'top': {'w': [round(float(x), 6) for x in tac.top.coef_[0]], 'b': round(float(tac.top.intercept_[0]), 6)}},
    }


# ---------------- эталонная реализация (совпадает с assets/js/callguard.js и bank-api/v1/lib/callguard.php) ----------------
class Ref:
    def __init__(self, M):
        import eval as E
        self.E = E
        self.M = M
        c = M['cg']
        self.cgw = np.frombuffer(base64.b64decode(c['w']), dtype=np.int8).astype(np.float64) * c['scale']
        self.rx = [(n, re.compile(r)) for n, r in c['concepts']]
        t = M['tac']
        self.vocab = {g: i for i, g in enumerate(t['vocab'])}
        self.idf = np.array(t['idf'])
        self.heads = [(np.frombuffer(base64.b64decode(h['w']), dtype=np.int8).astype(np.float64) * h['scale'], h['b']) for h in t['heads']]

    def p_cg(self, text):
        tm = self.E._train_model()
        c = tm.canon(text)
        idx, _ = tm.feats(text)
        z = (sum(self.cgw[i] for i in idx) / math.sqrt(len(idx))) if idx else 0.0
        on = {n for n, r in self.rx if r.search(c)}
        nc = len(self.rx)
        for k, (n, _) in enumerate(self.rx):
            if n in on:
                z += self.cgw[self.M['cg']['dim'] + k]
        for k, (a, b) in enumerate(self.M['cg']['pairs']):
            if a in on and b in on:
                z += self.cgw[self.M['cg']['dim'] + nc + k]
        z += self.M['cg']['bias']
        return 1 / (1 + math.exp(-z))

    def ngrams(self, line):
        lo, hi = self.M['tac']['ngram']
        out = []
        for w in self.E.canon(line).split():
            w = ' ' + w + ' '
            for n in range(lo, hi + 1):
                off = 0
                out.append(w[off:off + n])
                while off + n < len(w):
                    off += 1
                    out.append(w[off:off + n])
                if off == 0:
                    break
        return out

    def tactics(self, line):
        tf = {}
        for g in self.ngrams(line):
            i = self.vocab.get(g)
            if i is not None:
                tf[i] = tf.get(i, 0) + 1
        x = {i: (1 + math.log(n)) * self.idf[i] for i, n in tf.items()}
        norm = math.sqrt(sum(v * v for v in x.values())) or 1.0
        return np.array([1 / (1 + math.exp(-(b + sum(w[i] * v / norm for i, v in x.items())))) for w, b in self.heads])

    def scan(self, lines):
        """вероятность по каждому префиксу звонка"""
        import eval as E
        P = np.array([self.tactics(t) for t in lines])
        F = E.tactic_feats(P)
        top = self.M['tac']['top']
        out = []
        for k in range(len(lines)):
            pt = 1 / (1 + math.exp(-(top['b'] + float(np.dot(top['w'], F[k])))))
            out.append((self.p_cg(' . '.join(lines[:k + 1])) + pt) / 2)
        return out


def export(blend, thr, sets, js_path, php_path, ref_path):
    M = build(blend, thr)
    ref = Ref(M)
    agree = tot = 0
    maxdiff = 0.0
    for calls in sets.values():
        full = blend.score_calls(calls)
        for c, ps in zip(calls, full):
            q = ref.scan(c['lines'])
            maxdiff = max(maxdiff, max(abs(a - b) for a, b in zip(ps, q)))
            fa = next((k for k, p in enumerate(ps) if p >= thr), None)
            fb = next((k for k, p in enumerate(q) if p >= thr), None)
            agree += fa == fb
            tot += 1
    M['quantization'] = {'alert_agreement': round(agree / tot, 4), 'calls': tot, 'max_abs_diff': round(maxdiff, 4)}
    js_path.write_text('/* NEXUS CallGuard v3 — веса модели звонка (scripts/eval.py --export). Не редактировать вручную. */\n'
                       'window.NX_CALLGUARD_V3 = ' + json.dumps(M, ensure_ascii=False, separators=(',', ':')) + ';\n', encoding='utf-8')
    php_path.write_text(json.dumps(M, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    # эталоны для тестов паритета JS/PHP: несколько звонков из каждого набора
    cases = []
    for calls in sets.values():
        for c in calls[::25]:
            cases.append({'lines': c['lines'], 'p': [round(x, 6) for x in ref.scan(c['lines'])]})
    ref_path.parent.mkdir(parents=True, exist_ok=True)
    ref_path.write_text(json.dumps({'thr': thr, 'cases': cases}, ensure_ascii=False, indent=0), encoding='utf-8')
    print('экспорт: совпадение тревог после квантования %d/%d, макс. расхождение p %.4f, %d эталонов → %s' % (agree, tot, maxdiff, len(cases), ref_path))
    return M
