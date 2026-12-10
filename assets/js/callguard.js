/* =====================================================================
   NEXUS CallGuard — обученная модель звонка, работает в браузере без сервера.
   Логистическая регрессия: хешированные n-граммы (FNV-1a, 16 384 корзины) + 26 смысловых признаков
   («авторитет», «код», «перевод», «безопасный счёт», «секретность», «срочность», их пары…).
   Текст сначала переводится в каноническую латиницу — кириллица, казахские буквы и транслит сходятся.
   Обучение и метрики: tools/train_model.py, веса — assets/data/callguard-model.js (int8).
   Тот же алгоритм в PHP: bank-api/v1/lib/callguard.php — оценки совпадают с Python до 1e-6.
   ===================================================================== */
(function () {
  'use strict';
  const NX = (window.NX = window.NX || {});
  const M = window.NX_CALLGUARD_MODEL;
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
  // пореплично: когда модель подняла бы тревогу
  function scanLines(lines) {
    const said = [], out = [];
    (lines || []).forEach((t) => { said.push(String(t)); out.push(score(said.join(' . '))); });
    return out;
  }
  NX.CallGuard = { score, scanLines, canon, thr: M.thr, version: M.v };
})();
