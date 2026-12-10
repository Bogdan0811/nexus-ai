/* =====================================================================
   NEXUS CallGuard — обученная модель звонка, работает в браузере без сервера.
   Логистическая регрессия: хешированные n-граммы (FNV-1a, 16 384 корзины) + 26 смысловых признаков
   («авторитет», «код», «перевод», «безопасный счёт», «секретность», «срочность», их пары…).
   Текст сначала переводится в каноническую латиницу — кириллица, казахские буквы и транслит сходятся.
   Обучение и метрики: tools/train_model.py, веса — assets/data/callguard-model.js (int8).
   Тот же алгоритм в PHP: bank-api/v1/lib/callguard.php — оценки совпадают с Python до 1e-6.

   v3 (assets/data/callguard-v3.js, scripts/eval.py --export): среднее двух моделей —
   та же архитектура CallGuard, переобученная без утечки шаблонов, и модель ТАКТИК ДАВЛЕНИЯ: по каждой реплике
   TF-IDF символьных n-грамм → вероятности 8 приёмов (легенда, деньги, код, срочность, изоляция, удалённый доступ,
   страх, выгода), затем звонок оценивается по накопленным приёмам. Выбрана групповой кросс-валидацией;
   метрики и сравнение — reports/ml-eval.md. Если v3 не загружена, работает v2.
   ===================================================================== */
(function () {
  'use strict';
  const NX = (window.NX = window.NX || {});
  const V3 = window.NX_CALLGUARD_V3 || null;
  const M = V3 ? Object.assign({ v: 3, thr: V3.thr }, V3.cg) : window.NX_CALLGUARD_MODEL;
  if (!M) return;
  const LAT = { 'а': 'a', 'б': 'b', 'в': 'v', 'г': 'g', 'д': 'd', 'е': 'e', 'ё': 'e', 'ж': 'zh', 'з': 'z', 'и': 'i', 'й': 'y', 'к': 'k', 'л': 'l', 'м': 'm',
    'н': 'n', 'о': 'o', 'п': 'p', 'р': 'r', 'с': 's', 'т': 't', 'у': 'u', 'ф': 'f', 'х': 'h', 'ц': 'ts', 'ч': 'ch', 'ш': 'sh', 'щ': 'sch',
    'ъ': '', 'ы': 'y', 'ь': '', 'э': 'e', 'ю': 'yu', 'я': 'ya', 'ә': 'a', 'ғ': 'g', 'қ': 'k', 'ң': 'n', 'ө': 'o', 'ұ': 'u', 'ү': 'u', 'һ': 'h', 'і': 'i' };
  const LABELS = { auth: 'представляется банком или органами', code: 'просит код, PIN или данные карты', xfer: 'говорит о переводе или передаче денег',
    safe: '«безопасный» или «резервный» счёт', secret: 'просит никому не говорить', urgent: 'торопит', threat: 'пугает последствиями',
    remote: 'просит установить приложение или показать экран', greed: 'обещает выигрыш или доход', handover: 'просит карту или пропускать через неё деньги',
    second: 'просит зайти в приложение самому или со второго телефона',
    ask: 'сам просит продиктовать код или данные карты', fee: 'просит сначала оплатить комиссию или налог' };

  let W = null;
  function weights() {
    if (W) return W;
    const bin = atob(M.w);
    W = new Float32Array(bin.length);
    for (let i = 0; i < bin.length; i++) { let b = bin.charCodeAt(i); if (b > 127) b -= 256; W[i] = b * M.scale; }
    return W;
  }
  const RX = M.concepts.map((c) => [c[0], new RegExp(c[1])]);

  function canon(s) {
    let out = '';
    for (const ch of String(s || '').toLowerCase()) out += Object.prototype.hasOwnProperty.call(LAT, ch) ? LAT[ch] : ch;
    return out.replace(/[^a-z0-9]+/g, ' ').replace(/\d/g, '0').trim();
  }
  function fnv(s) {
    let h = 0x811c9dc5;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    return h >>> 0;
  }
  function features(c) {
    const toks = c ? c.split(' ') : [];
    const set = new Set();
    toks.forEach((w) => {
      set.add('w:' + w);
      const p = ' ' + w + ' ';
      [3, 4].forEach((n) => { for (let i = 0; i + n <= p.length; i++) set.add('c' + p.slice(i, i + n)); });
    });
    for (let i = 0; i + 1 < toks.length; i++) set.add('b:' + toks[i] + ' ' + toks[i + 1]);
    const idx = new Set();
    set.forEach((f) => idx.add(fnv(f) % M.dim));
    return Array.from(idx);
  }
  // p — вероятность мошеннического звонка по накопленному тексту звонящего; why — сработавшие смысловые признаки
  function score(text) {
    const w = weights();
    const c = canon(text);
    const idx = features(c);
    let z = 0;
    idx.forEach((i) => { z += w[i]; });
    if (idx.length) z /= Math.sqrt(idx.length);
    const on = new Set(RX.filter((r) => r[1].test(c)).map((r) => r[0]));
    const nC = RX.length;
    RX.forEach((r, k) => { if (on.has(r[0])) z += w[M.dim + k]; });
    M.pairs.forEach((pr, k) => { if (on.has(pr[0]) && on.has(pr[1])) z += w[M.dim + nC + k]; });
    z += M.bias;
    const p = 1 / (1 + Math.exp(-z));
    return { p, risk: Math.round(p * 100), alert: p >= M.thr, thr: M.thr, why: Array.from(on).map((k) => LABELS[k] || k) };
  }
  /* ---------- v3: тактики давления по репликам ---------- */
  let TAC = null;
  function tac() {
    if (TAC || !V3) return TAC;
    const t = V3.tac;
    const vocab = new Map();
    t.vocab.forEach((g, i) => vocab.set(g, i));
    const heads = t.heads.map((h) => {
      const bin = atob(h.w);
      const w = new Float32Array(bin.length);
      for (let i = 0; i < bin.length; i++) { let b = bin.charCodeAt(i); if (b > 127) b -= 256; w[i] = b * h.scale; }
      return { w, b: h.b };
    });
    TAC = { vocab, idf: t.idf, heads, top: t.top, lo: t.ngram[0], hi: t.ngram[1], names: t.tactics, labels: t.labels };
    return TAC;
  }
  // n-граммы как sklearn TfidfVectorizer(analyzer='char_wb'): внутри слов, слово обрамлено пробелами
  function ngrams(line, lo, hi) {
    const out = [];
    canon(line).split(' ').filter(Boolean).forEach((w0) => {
      const w = ' ' + w0 + ' ';
      for (let n = lo; n <= hi; n++) {
        let off = 0;
        out.push(w.slice(off, off + n));
        while (off + n < w.length) { off++; out.push(w.slice(off, off + n)); }
        if (off === 0) break;
      }
    });
    return out;
  }
  const sig = (z) => 1 / (1 + Math.exp(-z));
  function lineTactics(line) {
    const T = tac();
    const tf = new Map();
    ngrams(line, T.lo, T.hi).forEach((g) => { const i = T.vocab.get(g); if (i !== undefined) tf.set(i, (tf.get(i) || 0) + 1); });
    const x = [];
    let norm = 0;
    tf.forEach((n, i) => { const v = (1 + Math.log(n)) * T.idf[i]; x.push([i, v]); norm += v * v; });
    norm = Math.sqrt(norm) || 1;
    return T.heads.map((h) => { let z = h.b; x.forEach(([i, v]) => { z += h.w[i] * v / norm; }); return sig(z); });
  }
  // признаки префикса — как tactic_feats() в scripts/eval.py
  function prefixFeats(run) {
    const s = run.slice().sort((a, b) => b - a);
    return run.concat([s[0], s[0] + s[1], s[0] + s[1] + s[2], run.filter((v) => v > 0.5).length, run.filter((v) => v > 0.8).length]);
  }
  // v3: по репликам звонящего; возвращает оценку последнего префикса и пореплично
  function scanV3(lines) {
    const T = tac();
    let run = T.names.map(() => 0);
    const said = [], out = [];
    (lines || []).forEach((t) => {
      said.push(String(t));
      const lt = lineTactics(String(t));
      run = run.map((v, j) => Math.max(v, lt[j]));
      const f = prefixFeats(run);
      let z = T.top.b;
      f.forEach((v, j) => { z += T.top.w[j] * v; });
      const cg = score(said.join(' . '));
      const p = (cg.p + sig(z)) / 2;
      const why = T.names.map((n, j) => [run[j], T.labels[j]]).filter((x) => x[0] >= 0.5).sort((a, b) => b[0] - a[0]).map((x) => x[1]);
      out.push({ p, risk: Math.round(p * 100), alert: p >= V3.thr, thr: V3.thr, why: why.length ? why : cg.why,
        tactics: T.names.reduce((o, n, j) => { o[n] = Math.round(run[j] * 100) / 100; return o; }, {}) });
    });
    return out;
  }
  // пореплично: когда модель подняла бы тревогу
  function scanLines(lines) {
    if (V3) return scanV3(lines);
    const said = [], out = [];
    (lines || []).forEach((t) => { said.push(String(t)); out.push(score(said.join(' . '))); });
    return out;
  }
  // оценка звонка по списку реплик (последний префикс)
  function scoreLines(lines) {
    const r = scanLines((lines || []).filter((t) => String(t).trim()));
    return r.length ? r[r.length - 1] : { p: 0, risk: 0, alert: false, thr: M.thr, why: [] };
  }
  // совместимость: текст целиком — делим на фразы
  function scoreText(text) {
    if (!V3) return score(text);
    return scoreLines(String(text || '').split(/(?<=[.!?…])\s+/));
  }
  NX.CallGuard = { score: scoreText, scoreLines, scanLines, canon, thr: M.thr, version: M.v, lineTactics: V3 ? lineTactics : null };
})();
