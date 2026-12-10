"""results.html показывает только числа из reports/ml-eval.json: assets/data/ml-eval.js должен совпадать с отчётом."""
import json
import pathlib

import ml_eval_js

ROOT = pathlib.Path(__file__).resolve().parents[2]


def test_page_data_matches_report():
    report = json.loads((ROOT / 'reports/ml-eval.json').read_text(encoding='utf-8'))
    on_disk = (ROOT / 'assets/data/ml-eval.js').read_text(encoding='utf-8').replace('\r\n', '\n')
    assert on_disk == ml_eval_js.build(report), 'assets/data/ml-eval.js устарел: python scripts/ml_eval_js.py'


def test_page_shows_app_model():
    report = json.loads((ROOT / 'reports/ml-eval.json').read_text(encoding='utf-8'))
    assert report['selected_browser'] == 'blend_char'  # в приложении (callguard-v3.js) именно эта модель
