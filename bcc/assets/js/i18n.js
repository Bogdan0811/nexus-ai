/* =====================================================================
   NEXUS AI · i18n.js — переключатель языка интерфейса «ҚАЗ / РУС».
   · Язык хранится в localStorage['nx_lang'] ('kk' | 'ru'). Ключ намеренно БЕЗ префикса nexus_ai_ —
     сброс демо (NX.resetAll) удаляет только nexus_ai_*, язык переживает сброс.
   · Смена языка = сохранить + location.reload().
   · Русский режим: ничего не переводится, словарь даже не загружается — поведение сайта прежнее.
   · Казахский режим: словарь assets/data/i18n-kk.js (точные строки RU → KK, шаблоны с {0}, регулярки),
     перевод текстовых узлов и атрибутов placeholder/title/aria-label/alt/value (кнопки), document.title;
     MutationObserver переводит всё, что приложение дорисовывает позже (innerHTML, тосты, модалки, чат).
     Не трогает <script>, <style>, <code>, <textarea>, поля ввода, contenteditable, [data-nx-noi18n].
     Номера счетов, IBAN, телефоны, бренды не переводятся: словарь ищет только известные фразы,
     а подставляемые значения шаблонов ({0}) переносятся как есть.
   · Подключается первым скриптом в <head>. Кнопка — любой элемент с атрибутом data-nx-lang
     (если на странице его нет — рисуется маленькая плашка в углу).
   ===================================================================== */
(function () {
  'use strict';
  var KEY = 'nx_lang';
  var lang = 'ru';
  try {
    var q = /[?&]lang=(kk|kz|ru)\b/i.exec(location.search);
    if (q) { lang = q[1].toLowerCase() === 'ru' ? 'ru' : 'kk'; localStorage.setItem(KEY, lang); }
    else if (localStorage.getItem(KEY) === 'kk') lang = 'kk';
  } catch (e) { /* storage недоступен — русский */ }

  var SELF = (document.currentScript && document.currentScript.src) || '';
  var API = window.NXI18N = {
    lang: lang,
    set: function (l) {
      l = l === 'kk' ? 'kk' : 'ru';
      try { localStorage.setItem(KEY, l); } catch (e) { /* ignore */ }
      // ?lang= в адресе перебил бы выбор — убираем его перед перезагрузкой
      if (/[?&]lang=/.test(location.search)) {
        var s = location.search.replace(/([?&])lang=[^&]*(&|$)/, function (m, a, b) { return b ? a : ''; }).replace(/[?&]$/, '');
        location.replace(location.pathname + s + location.hash);
      } else location.reload();
    },
    toggle: function () { API.set(lang === 'kk' ? 'ru' : 'kk'); },
    t: function (s) { return s; }
  };

  /* ---------------- кнопка-переключатель (оба режима) ---------------- */
  var CSS =
    '.nx-lang{display:inline-flex;align-items:center;gap:2px;flex:none;height:32px;padding:0 10px;border-radius:999px;' +
    'border:1px solid var(--line2,rgba(148,170,220,.24));background:var(--panel2,#131B2E);color:var(--muted,#95A1BE);' +
    'font:700 12px/1 var(--mono,"JetBrains Mono",ui-monospace,monospace);letter-spacing:.04em;cursor:pointer;white-space:nowrap;' +
    'transition:border-color .15s,background .15s}' +
    '.nx-lang:hover{border-color:var(--accent,#6366F1);background:var(--panel3,#1A2440)}' +
    '.nx-lang:focus-visible{outline:2px solid var(--focus,#818CF8);outline-offset:2px}' +
    '.nx-lang .on{color:var(--text,#E8ECF7)}.nx-lang .sep{opacity:.45;padding:0 3px}' +
    // узкий экран: только язык, на который переключит кнопка
    '@media (max-width:560px){.nx-lang{padding:0 9px;height:30px}.nx-lang .on,.nx-lang .sep{display:none}.nx-lang span:not(.on){color:var(--text,#E8ECF7)}}' +
    '.nx-lang{align-self:center}' +
    '.nx-lang.nx-lang-fixed{position:fixed;right:12px;bottom:12px;z-index:2147483000;box-shadow:0 6px 20px rgba(0,0,0,.45)}' +
    'html.nx-i18n-wait body{opacity:0!important}';
  try {
    var st = document.createElement('style');
    st.id = 'nx-i18n-css';
    st.textContent = CSS;
    (document.head || document.documentElement).appendChild(st);
  } catch (e) { /* ignore */ }

  function paintBtn(b) {
    if (b.getAttribute('data-nx-lang-ready') === lang) return;
    b.setAttribute('data-nx-lang-ready', lang);
    b.setAttribute('data-nx-noi18n', '');
    if (!b.classList.contains('nx-lang')) b.classList.add('nx-lang');
    if (b.tagName === 'BUTTON' && !b.getAttribute('type')) b.setAttribute('type', 'button');
    b.innerHTML = '<span' + (lang === 'kk' ? ' class="on"' : '') + ' lang="kk">ҚАЗ</span><span class="sep" aria-hidden="true">/</span><span' + (lang === 'ru' ? ' class="on"' : '') + ' lang="ru">РУС</span>';
    var lbl = lang === 'kk' ? 'Тілді ауыстыру: орыс тіліне өту (Сменить язык на русский)' : 'Сменить язык: перейти на казахский (Қазақ тіліне ауысу)';
    b.setAttribute('aria-label', lbl);
    b.setAttribute('title', lbl);
  }
  function initBtns() {
    var bs = document.querySelectorAll('[data-nx-lang]');
    if (!bs.length && document.body) {
      var f = document.createElement('button');
      f.setAttribute('data-nx-lang', '');
      f.className = 'nx-lang nx-lang-fixed';
      document.body.appendChild(f);
      bs = [f];
    }
    for (var i = 0; i < bs.length; i++) paintBtn(bs[i]);
  }
  document.addEventListener('click', function (e) {
    var b = e.target && e.target.closest && e.target.closest('[data-nx-lang]');
    if (!b) return;
    e.preventDefault();
    e.stopPropagation();
    API.toggle();
  }, true);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initBtns);
  else initBtns();

  if (lang !== 'kk') return; /* ===== русский режим: дальше ничего не делаем ===== */

  document.documentElement.lang = 'kk';
  document.documentElement.classList.add('nx-i18n-wait');
  var unwait = function () { document.documentElement.classList.remove('nx-i18n-wait'); };
  setTimeout(unwait, 1500); // страховка: страница не останется скрытой ни при каких ошибках

  // словарь грузим синхронно и только в казахском режиме (тот же каталог assets/, что у этого файла)
  if (!window.NX_I18N_KK) {
    // версия словаря: новые строки доходят без Ctrl+F5
    var dictSrc = (SELF ? SELF.replace(/js\/i18n\.js(\?.*)?$/, 'data/i18n-kk.js') : 'assets/data/i18n-kk.js') + '?v=20261124b';
    try { document.write('<script src="' + dictSrc + '"><\/script>'); } catch (e) { /* ignore */ }
  }

  var CYR = /[А-Яа-яЁё]/;
  var KAZ = /[ӘәҒғҚқҢңӨөҰұҮүҺһІі]/;
  var NUM = /\d+(?:[ ,.]\d+)*/g;
  var EX = null, TPL = [], RX = [], cache = new Map(), produced = new Set();

  function esc(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
  function norm(s) { return s.replace(/[\s   ]+/g, ' ').trim(); }

  function build() {
    if (EX) return true;
    var D = window.NX_I18N_KK;
    if (!D) return false;
    EX = Object.create(null);
    var k;
    for (k in D) {
      if (!Object.prototype.hasOwnProperty.call(D, k)) continue;
      var nk = norm(k);
      EX[nk] = D[k];
      if (/\{\d\}/.test(nk)) {
        // шаблон: {0} — любой фрагмент; ключ для поиска — самый длинный литерал
        var lits = nk.split(/\{\d\}/), lit = '';
        for (var i = 0; i < lits.length; i++) if (lits[i].length > lit.length) lit = lits[i];
        if (lit.replace(/[^А-Яа-яЁё]/g, '').length < 3) continue;
        var re = '^' + esc(nk).replace(/\\\{(\d)\\\}/g, '(?<p$1>.+?)') + '$';
        try { TPL.push({ re: new RegExp(re), kk: D[k], lit: lit }); } catch (e) { /* дубль группы — пропуск */ }
      }
    }
    TPL.sort(function (a, b) { return b.lit.length - a.lit.length; });
    RX = window.NX_I18N_KK_RX || [];
    return true;
  }

  function fill(tpl, vals) {
    return tpl.replace(/\{(\d)\}/g, function (m, i) { var v = vals[i]; return v == null ? m : v; });
  }
  function capVal(v) {
    // подставляемое значение: если это известная фраза (имя категории, статус) — тоже переводим
    if (!CYR.test(v)) return v;
    var r = EX[norm(v)];
    if (r == null && v.length > 1) { var lw = v.charAt(0).toLowerCase() + v.slice(1); if (EX[lw] != null) r = EX[lw]; }
    return r == null ? v : r;
  }

  function look(s, deep) {
    var r = EX[s];
    if (r != null) return r;
    // регистр первой буквы
    var c0 = s.charAt(0), lo = c0.toLowerCase(), up = c0.toUpperCase();
    if (c0 !== lo && EX[lo + s.slice(1)] != null) { r = EX[lo + s.slice(1)]; return r.charAt(0).toUpperCase() + r.slice(1); }
    if (c0 !== up && EX[up + s.slice(1)] != null) { r = EX[up + s.slice(1)]; return r.charAt(0).toLowerCase() + r.slice(1); }
    // хвостовая/ведущая пунктуация и значки
    var m = /^([^А-Яа-яЁё\d«"(]*)([\s\S]*?)([\s.,:;!?…»")]*)$/.exec(s);
    if (m && (m[1] || m[3]) && m[2] && m[2] !== s) {
      r = look(m[2], deep);
      if (r != null) return m[1] + r + m[3];
      if (m[1] && m[3]) { // только префикс (скобка в конце может быть частью ключа)
        r = look(s.slice(m[1].length), true);
        if (r != null) return m[1] + r;
      }
    }
    // числа → {0}, {1}…
    var nums = [], i = 0;
    var ns = s.replace(NUM, function (x) { nums.push(x); return '{' + (i++) + '}'; });
    if (i && i < 10 && EX[ns] != null) return fill(EX[ns], nums);
    // шаблоны с произвольными подстановками
    for (var t = 0; t < TPL.length; t++) {
      var T = TPL[t];
      if (s.indexOf(T.lit) < 0) continue;
      var mm = T.re.exec(s);
      if (mm) {
        var g = mm.groups || {}, vals = {}, ok = true;
        for (var gk in g) {
          var cv = capVal(g[gk]);
          // подстановка — короткое значение (число, сумма, имя), а не кусок непереведённой фразы
          if (cv === g[gk] && CYR.test(cv) && (/\s[·—–|•→]\s|[.!?;]\s/.test(cv) || (cv.match(/[А-Яа-яЁё]+/g) || []).length > 3)) { ok = false; break; }
          vals[gk.slice(1)] = cv;
        }
        if (ok) return fill(T.kk, vals);
      }
    }
    // явные регулярки
    for (var x = 0; x < RX.length; x++) {
      var R = RX[x];
      if (R[0].test(s)) { R[0].lastIndex = 0; return s.replace(R[0], R[1]); }
    }
    return deep ? null : splitLook(s);
  }
  // составная строка: «A · B», «A — B», предложения; уже казахские части не трогаем
  function splitLook(s) {
    {
      var parts = s.split(/(\s+[·—–|•→]\s+|(?<=[.!?…;])\s+(?=[А-ЯЁA-Z«"(\d]))/);
      if (parts.length > 1) {
        var any = false, outp = [];
        for (var p = 0; p < parts.length; p++) {
          var seg = parts[p];
          if (p % 2 === 1 || !CYR.test(seg) || KAZ.test(seg)) { outp.push(seg); continue; }
          var rs = look(seg, true);
          if (rs == null && seg.indexOf(', ') > 0) {
            // список через запятую («новый получатель, новое устройство») — только если переведены все части
            var cp = seg.split(', '), co = [];
            for (var q = 0; q < cp.length; q++) {
              var rq = CYR.test(cp[q]) ? look(cp[q], true) : cp[q];
              if (rq == null) { co = null; break; }
              co.push(rq);
            }
            if (co) rs = co.join(', ');
          }
          if (rs != null) { any = true; outp.push(rs); } else outp.push(seg);
        }
        if (any) return outp.join('');
      }
    }
    return null;
  }

  function tr(raw) {
    if (!raw || !CYR.test(raw)) return null;
    var m = /^(\s*)([\s\S]*?)(\s*)$/.exec(raw);
    var core = norm(m[2]);
    if (!core || produced.has(core)) return null;
    var r = cache.get(core);
    if (r === undefined) {
      // строка уже с казахскими буквами (смешанный текст) — только точное совпадение, без разбора на части
      r = build() ? (KAZ.test(core) ? (EX[core] != null ? EX[core] : splitLook(core)) : look(core, false)) : null;
      if (r === core) r = null;
      if (EX) cache.set(core, r);
    }
    if (r == null) return null;
    produced.add(norm(r));
    return m[1] + r + m[3];
  }
  API.t = function (s) { var r = tr(String(s == null ? '' : s)); return r == null ? s : r; };

  /* ---------------- обход DOM ---------------- */
  var SKIP_TAGS = { SCRIPT: 1, STYLE: 1, CODE: 1, KBD: 1, SAMP: 1, TEXTAREA: 1, NOSCRIPT: 1, TEMPLATE: 1, IFRAME: 1 };
  // data-short / data-l выводятся через CSS content: attr(...) (мобильное меню кабинета, подписи столбцов таблиц)
  var ATTRS = ['placeholder', 'title', 'aria-label', 'alt', 'data-short', 'data-l'];
  var BTN_TYPES = { button: 1, submit: 1, reset: 1 };
  var seenText = new WeakMap();

  function skipEl(el) {
    if (SKIP_TAGS[el.tagName]) return true;
    if (el.hasAttribute('data-nx-noi18n')) return true;
    var ce = el.getAttribute('contenteditable');
    return ce != null && ce !== 'false';
  }
  function insideSkip(el) {
    for (var e = el; e && e.nodeType === 1; e = e.parentElement) if (skipEl(e)) return true;
    return false;
  }
  function doAttrs(el) {
    for (var i = 0; i < ATTRS.length; i++) {
      var a = ATTRS[i], v = el.getAttribute(a);
      if (v && CYR.test(v)) { var r = tr(v); if (r != null) el.setAttribute(a, r); }
    }
    if (el.tagName === 'INPUT' && BTN_TYPES[(el.getAttribute('type') || '').toLowerCase()]) {
      var vv = el.getAttribute('value');
      if (vv && CYR.test(vv)) { var rv = tr(vv); if (rv != null) { el.setAttribute('value', rv); el.value = rv; } }
    }
  }
  function doText(n) {
    var v = n.nodeValue;
    if (!v || seenText.get(n) === v) return;
    var r = tr(v);
    if (r != null) { n.nodeValue = r; seenText.set(n, r); } else seenText.set(n, v);
  }
  function walk(root) {
    if (!root) return;
    if (root.nodeType === 3) { if (!insideSkip(root.parentElement)) doText(root); return; }
    if (root.nodeType !== 1 && root.nodeType !== 9 && root.nodeType !== 11) return;
    if (root.nodeType === 1) { if (insideSkip(root)) return; doAttrs(root); }
    var w = document.createTreeWalker(root, 5 /* ELEMENT | TEXT */, {
      acceptNode: function (n) { return n.nodeType === 1 && skipEl(n) ? 2 /* REJECT */ : 1; }
    });
    var n;
    while ((n = w.nextNode())) { if (n.nodeType === 3) doText(n); else doAttrs(n); }
  }

  var obs = new MutationObserver(function (recs) {
    if (!build()) return;
    for (var i = 0; i < recs.length; i++) {
      var r = recs[i];
      if (r.type === 'childList') {
        for (var j = 0; j < r.addedNodes.length; j++) { var a = r.addedNodes[j]; if (a.isConnected) walk(a); }
      } else if (r.type === 'characterData') {
        var t = r.target;
        if (t.isConnected && t.parentElement && !insideSkip(t.parentElement)) doText(t);
      } else if (r.type === 'attributes') {
        var el = r.target;
        if (el.isConnected && !insideSkip(el)) doAttrs(el);
      }
    }
    obs.takeRecords(); // наши собственные правки — не обрабатываем повторно
  });
  obs.observe(document.documentElement, {
    childList: true, subtree: true, characterData: true,
    attributes: true, attributeFilter: ATTRS.concat(['value'])
  });

  function full() { if (build()) { walk(document.documentElement); obs.takeRecords(); } }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () {
      full();
      (window.requestAnimationFrame || setTimeout)(unwait);
    });
  } else { full(); unwait(); }
  window.addEventListener('load', full);

  /* ---------------- нативные диалоги и canvas ---------------- */
  ['alert', 'confirm', 'prompt'].forEach(function (fn) {
    var orig = window[fn];
    if (typeof orig !== 'function') return;
    window[fn] = function (msg) {
      var args = Array.prototype.slice.call(arguments);
      if (typeof msg === 'string') args[0] = API.t(msg);
      return orig.apply(window, args);
    };
  });
  try {
    var C2 = window.CanvasRenderingContext2D && CanvasRenderingContext2D.prototype;
    if (C2) ['fillText', 'strokeText', 'measureText'].forEach(function (fn) {
      var o = C2[fn];
      if (typeof o !== 'function') return;
      C2[fn] = function (text) {
        var args = Array.prototype.slice.call(arguments);
        if (typeof text === 'string' && CYR.test(text)) args[0] = API.t(text);
        return o.apply(this, args);
      };
    });
  } catch (e) { /* ignore */ }

  /* ---------------- AI-чат: просим отвечать по-казахски ---------------- */
  // Единственная точка — POST в api/chat (Vercel/Netlify) или api/chat.php: добавляем поле lang:'kk'
  // только для режимов chat/analyze (реплики приманки decoy не трогаем).
  try {
    var ofetch = window.fetch;
    if (typeof ofetch === 'function') {
      window.fetch = function (input, init) {
        try {
          var url = typeof input === 'string' ? input : (input && input.url) || '';
          if (init && typeof init.body === 'string' && /(^|\/)api\/chat(\.php)?(\?|$)/.test(url) && String(init.method || 'GET').toUpperCase() === 'POST') {
            var b = JSON.parse(init.body);
            if (b && typeof b === 'object' && (b.mode === 'chat' || b.mode === 'analyze') && !b.lang) {
              b.lang = 'kk';
              init = Object.assign({}, init, { body: JSON.stringify(b) });
            }
          }
        } catch (e) { /* тело не JSON — отправляем как есть */ }
        return ofetch.call(window, input, init);
      };
    }
  } catch (e) { /* ignore */ }
})();
