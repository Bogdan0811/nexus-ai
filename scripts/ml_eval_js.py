"""Данные для results.html из reports/ml-eval.json → assets/data/ml-eval.js (window.NX_ML_EVAL).

    python scripts/ml_eval_js.py      # вызывается и в конце scripts/eval.py

Страница показывает только то, что посчитал scripts/eval.py: правила, прежнюю модель v2 и модель приложения v3.
"""
import json
import pathlib

ROOT = pathlib.Path(__file__).resolve().parents[1]
MODELS = {'rules': 'rules', 'v2': 'callguard_v2+rules', 'v3': 'blend_char+rules'}
SPLITS = ('test', 'holdout', 'external')
KEYS = ('n', 'scam', 'honest', 'tp', 'fp', 'recall', 'fpr', 'recall_ci95', 'fpr_ci95', 'before_code', 'mean_alert_line')


def build(report: dict) -> str:
    data = {
        'source': 'reports/ml-eval.json (python scripts/eval.py)',
        'model': report.get('selected_browser'),
        'split': {k: report['split'][k] for k in ('train', 'test', 'holdout', 'external')},
        'results': {s: {m: {k: report['results'][s][name][k] for k in KEYS} for m, name in MODELS.items()} for s in SPLITS},
    }
    return ('/* СОБРАНО scripts/ml_eval_js.py из reports/ml-eval.json — не редактировать вручную. */\n'
            'window.NX_ML_EVAL = ' + json.dumps(data, ensure_ascii=False, separators=(',', ':')) + ';\n')


def main():
    report = json.loads((ROOT / 'reports/ml-eval.json').read_text(encoding='utf-8'))
    (ROOT / 'assets/data/ml-eval.js').write_text(build(report), encoding='utf-8', newline='\n')


if __name__ == '__main__':
    main()
