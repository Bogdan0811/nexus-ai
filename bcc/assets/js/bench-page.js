/* [bcc] Скрипт страницы bench.html — вынесен из inline-<script> без изменений (CSP: script-src 'self'). */
(function () {
  'use strict';
  var NX = window.NX || {};
  var $ = function (s) { return document.querySelector(s); };
  var setT = function (id, t) { var el = document.getElementById(id); if (el) el.textContent = t; };
  var pct = function (x) { return isFinite(x) ? (x * 100).toFixed(1).replace('.', ',') + '%' : '—'; };

  /* --- первый экран: 4 числа (тот же движок и корпус, что ниже; без стоп-листа браузера) --- */
  (function top4() {
    var C = window.NX_CORPUS;
    if (NX.scanText && C && Array.isArray(C.train) && Array.isArray(C.holdout)) {
      var orig = NX.iocHits;
      var calc = function (list, thr) {
        var tp = 0, fn = 0, fp = 0, tn = 0;
        list.forEach(function (it) {
          var s = 0; try { s = Number(NX.scanText(it.t).score) || 0; } catch (e) { s = 0; }
          var p = s >= thr;
          if (it.y === 1) { if (p) tp++; else fn++; } else if (p) fp++; else tn++;
        });
        return { r: tp / Math.max(1, tp + fn), f: fp / Math.max(1, fp + tn) };
      };
      var a, b;
      try { NX.iocHits = function () { return []; }; a = calc(C.train, 25); b = calc(C.holdout, 25); } finally { NX.iocHits = orig; }
      setT('tRecall', pct(a.r)); setT('tHold', pct(b.r)); setT('tFpr', pct(a.f));
      setT('tRecallS', C.train.length + ' сообщений, порог 25');
      setT('tHoldS', C.holdout.length + ' сообщений другого стиля, порог 25');
    } else { setT('tRecall', '—'); setT('tHold', '—'); setT('tFpr', '—'); setT('tRecallS', 'корпус не загрузился'); }
    var B = NX.Bench, calls = window.NX_CALLS;
    if (B && typeof B.evalCalls === 'function' && Array.isArray(calls) && calls.length) {
      try {
        var s = B.callSummary(B.evalCalls(calls, 55));
        setT('tCode', s.withCode ? s.before + ' из ' + s.withCode : '—');
        setT('tCodeS', calls.length + ' синтетических звонков, порог 55');
      } catch (e) { setT('tCode', '—'); }
    } else setT('tCode', '—');
  })();

  /* --- части 1/2/3 как вкладки; ссылки #model, #calls, #demo, #selftest открывают нужную --- */
  var tabs = Array.prototype.slice.call(document.querySelectorAll('.ptab'));
  function show(id, scrollTo) {
    tabs.forEach(function (t) {
      var on = t.getAttribute('data-part') === id;
      t.setAttribute('aria-selected', on ? 'true' : 'false');
      t.classList.toggle('active', on);
      var p = document.getElementById(t.getAttribute('data-part'));
      if (p) p.hidden = !on;
    });
    // графики части 1 рисуются по ширине — перерисовать после показа
    if (id === 'p1') { try { window.dispatchEvent(new Event('resize')); } catch (e) { /* ignore */ } }
    if (scrollTo) { var el = document.getElementById(scrollTo); if (el) { try { el.scrollIntoView({ block: 'start' }); } catch (e) { /* ignore */ } } }
  }
  tabs.forEach(function (t) {
    t.addEventListener('click', function () {
      var id = t.getAttribute('data-part');
      show(id);
      try { history.replaceState(null, '', '#' + id); } catch (e) { /* ignore */ }
    });
  });
  function fromHash() {
    var h = (location.hash || '').slice(1);
    if (!h) return;
    var el = document.getElementById(h);
    var part = el ? (el.classList.contains('bpart') ? el : el.closest('.bpart')) : null;
    if (part) show(part.id, el === part ? null : h);
  }
  window.addEventListener('hashchange', fromHash);
  fromHash();

  /* --- STRIDE (рисует selftest.js в части 3) — свернуть по умолчанию --- */
  function foldStride() {
    var st = document.getElementById('st-stride');
    if (!st || st.closest('details')) return;
    var d = document.createElement('details');
    d.className = 'card mt bfold';
    var h = st.querySelector('.card-h');
    var sum = document.createElement('summary');
    sum.className = 'card-h';
    if (h) { while (h.firstChild) sum.appendChild(h.firstChild); h.remove(); } else sum.textContent = 'Модель угроз STRIDE';
    st.parentNode.insertBefore(d, st);
    d.appendChild(sum);
    st.classList.remove('card', 'mt');
    d.appendChild(st);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { setTimeout(foldStride, 0); });
  else setTimeout(foldStride, 0);
})();
