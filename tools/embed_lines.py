# -*- coding: utf-8 -*-
"""Эмбеддинги реплик предобученным многоязычным энкодером (тот же ONNX-файл, что грузит браузер).
Считает вектор для каждой уникальной реплики корпуса и внешнего слепого набора, кладёт в tools/out/emb_<name>.npz.
Запуск: python tools/embed_lines.py e5        (или minilm / labse)
"""
import json, sys, pathlib, time
import numpy as np
import onnxruntime as ort
from tokenizers import Tokenizer
from huggingface_hub import hf_hub_download

ROOT = pathlib.Path(__file__).resolve().parent.parent
MODELS = {
    'e5': ('Xenova/multilingual-e5-small', 'query: ', 'mean'),
    'minilm': ('Xenova/paraphrase-multilingual-MiniLM-L12-v2', '', 'mean'),
    'labse': ('Xenova/LaBSE', '', 'cls'),
}
name = sys.argv[1] if len(sys.argv) > 1 else 'e5'
repo, prefix, pool = MODELS[name]
onnx_path = hf_hub_download(repo, 'onnx/model_quantized.onnx')
tok = Tokenizer.from_file(hf_hub_download(repo, 'tokenizer.json'))
tok.enable_truncation(128)
sess = ort.InferenceSession(onnx_path, providers=['CPUExecutionProvider'])
inputs = {i.name for i in sess.get_inputs()}


def load_js(path, key):
    s = (ROOT / path).read_text(encoding='utf-8')
    return json.loads(s[s.index('{', s.index(key)):s.rstrip().rstrip(';').rindex('}') + 1])


calls = load_js('assets/data/call-corpus.js', 'NX_CALLS2')['calls']
ext = json.loads((ROOT / 'assets/data/external-set.json').read_text(encoding='utf-8'))['calls']
extra = []
for p in sys.argv[2:]:
    extra += json.loads(pathlib.Path(p).read_text(encoding='utf-8'))['calls']
lines = sorted({t for c in calls + ext + extra for t in c['lines']})


def embed(batch):
    enc = tok.encode_batch([prefix + t for t in batch])
    L = max(len(e.ids) for e in enc)
    ids = np.array([e.ids + [0] * (L - len(e.ids)) for e in enc], dtype=np.int64)
    am = np.array([e.attention_mask + [0] * (L - len(e.ids)) for e in enc], dtype=np.int64)
    feed = {'input_ids': ids, 'attention_mask': am}
    if 'token_type_ids' in inputs:
        feed['token_type_ids'] = np.zeros_like(ids)
    h = sess.run(None, feed)[0]
    if pool == 'cls':
        v = h[:, 0]
    else:
        v = (h * am[..., None]).sum(1) / am.sum(1, keepdims=True)
    return v / np.linalg.norm(v, axis=1, keepdims=True)


t0 = time.time(); out = []
for i in range(0, len(lines), 32):
    out.append(embed(lines[i:i + 32]))
E = np.concatenate(out).astype(np.float32)
(ROOT / 'tools/out').mkdir(exist_ok=True)
np.savez_compressed(ROOT / f'tools/out/emb_{name}.npz', lines=np.array(lines, dtype=object), E=E)
print(name, len(lines), E.shape, '%.0fs' % (time.time() - t0), pathlib.Path(onnx_path).stat().st_size // 1e6, 'MB')
