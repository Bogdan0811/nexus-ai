"""Быстрые проверки оценки и экспорта модели звонка (без энкодера e5): pytest tests/py"""
import json
import math

import numpy as np
import pytest
from sklearn.feature_extraction.text import TfidfVectorizer

import eval as E
import export_model as X
from conftest import ROOT


@pytest.fixture(scope='module')
def data():
    corpus, ext = E.load()
    return corpus, ext, E.split(corpus)


def test_split_groups_do_not_leak(data):
    corpus, ext, (train, test, hold, groups) = data
    assert {c['group'] for c in train}.isdisjoint({c['group'] for c in test})
    assert {c['group'] for c in test} == set(groups)
    assert {c['label'] for c in test} == {0, 1}  # в test есть и мошеннические, и честные группы


def test_split_is_deterministic(data):
    corpus, _, (train, test, _, _) = data
    train2, test2, _, _ = E.split(corpus)
    assert [c['id'] for c in train] == [c['id'] for c in train2]
    assert [c['id'] for c in test] == [c['id'] for c in test2]


def test_blind_set_is_never_in_training(data):
    _, ext, (train, test, hold, _) = data
    ids = {c['id'] for c in train + test + hold}
    assert ext and all(c['id'].startswith('ext:') and c['id'] not in ids for c in ext)


def test_wilson_interval():
    assert E.wilson(0, 0) == [None, None]
    lo, hi = E.wilson(0, 50)
    assert lo == 0.0 and 0 < hi < 0.1
    lo, hi = E.wilson(50, 50)
    assert hi == 1.0 and 0.9 < lo < 1
    lo, hi = E.wilson(30, 60)
    assert lo < 0.5 < hi


def test_pick_threshold_respects_false_alarm_budget():
    calls = [{'label': 0}] * 100 + [{'label': 1}] * 10
    rng = np.random.RandomState(0)
    scores = [[float(x)] for x in rng.rand(100)] + [[0.99]] * 10
    thr = E.pick_threshold(calls, scores)
    fpr = sum(s[0] >= thr for s in scores[:100]) / 100
    assert fpr <= E.MAX_FPR
    assert sum(s[0] >= thr - 0.005 for s in scores[:100]) / 100 > E.MAX_FPR  # наименьший такой порог


def test_tactic_feats_running_max():
    P = np.array([[0.9, 0.1, 0.0], [0.2, 0.6, 0.0], [0.1, 0.1, 0.95]])
    F = E.tactic_feats(P)
    assert F.shape == (3, 3 + 5)
    assert np.allclose(F[2, :3], [0.9, 0.6, 0.95])
    assert np.allclose(F[2, 3:], [0.95, 1.85, 2.45, 3, 2])
    assert (np.diff(F[:, :3], axis=0) >= 0).all()  # приёмы только накапливаются


def test_first_at():
    assert E.first_at([0.1, 0.5, 0.9], 0.5) == 1
    assert E.first_at([0.1, 0.2], 0.5) is None


def test_ngrams_match_sklearn_char_wb():
    """порт n-грамм в JS/PHP повторяет sklearn — проверяем эталонную реализацию на реальных репликах"""
    M = json.loads((ROOT / 'bank-api/v1/lib/callguard-v3.json').read_text(encoding='utf-8'))
    ref = X.Ref(M)
    an = TfidfVectorizer(analyzer='char_wb', ngram_range=(2, 5), preprocessor=E.canon).build_analyzer()
    corpus, _ = E.load()
    for c in corpus[::50]:
        for line in c['lines']:
            assert ref.ngrams(line) == an(line)


def test_exported_model_matches_reference_scores():
    M = json.loads((ROOT / 'bank-api/v1/lib/callguard-v3.json').read_text(encoding='utf-8'))
    ref = X.Ref(M)
    fx = json.loads((ROOT / 'tests/fixtures/callguard-v3-ref.json').read_text(encoding='utf-8'))
    assert fx['thr'] == M['thr']
    for c in fx['cases']:
        assert np.allclose(ref.scan(c['lines']), c['p'], atol=1e-5)
    assert M['quantization']['alert_agreement'] >= 0.99


def test_report_matches_exported_threshold():
    rep = json.loads((ROOT / 'reports/ml-eval.json').read_text(encoding='utf-8'))
    M = json.loads((ROOT / 'bank-api/v1/lib/callguard-v3.json').read_text(encoding='utf-8'))
    assert rep['selected_browser'] == 'blend_char' == rep['export']['model']
    assert math.isclose(rep['thresholds']['blend_char'], M['thr'])
