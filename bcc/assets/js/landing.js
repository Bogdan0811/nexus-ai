/* [bcc] Скрипт страницы index.html — вынесен из inline-<script> без изменений (CSP: script-src 'self'). */
(function () {
  'use strict';
  var NX = window.NX || {};
  var $ = function (s) { return document.querySelector(s); };
  var esc = function (s) { return NX.esc ? NX.esc(s) : String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var fmt = function (n) { return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + ' ₸'; };
  var setText = function (sel, t) { var el = $(sel); if (el) el.textContent = t; };
  var riskWord = function (score) {
    if (NX.ui && typeof NX.ui.riskWord === 'function') return NX.ui.riskWord(score);
    var s = Number(score) || 0, level = s >= 55 ? 'high' : s >= 25 ? 'mid' : 'low';
    return { level: level, word: { low: 'низкий', mid: 'средний', high: 'высокий' }[level] };
  };
  try { if (NX.renderIcons) NX.renderIcons(); } catch (e) { /* без иконок страница работает */ }

  /* --- шапка: тень при прокрутке --- */
  var nav = $('#lnav');
  var onScroll = function () { if (nav) nav.classList.toggle('scrolled', window.scrollY > 8); };
  window.addEventListener('scroll', onScroll, { passive: true }); onScroll();

  /* --- «Честно»: таблица из того же списка функций, что поповер «Что работает в прототипе» (NX.ui.FEATURES) --- */
  (function honestTable() {
    var box = $('#honTable');
    var F = NX.ui && Array.isArray(NX.ui.FEATURES) ? NX.ui.FEATURES : null;
    if (!box || !F) return;
    // обе новые функции собраны в прототипе (mule-exit.js, credit-lock.js), их модули на лендинге не загружаются
    try { NX.ui.markReady('mule_exit'); NX.ui.markReady('credit_lock'); } catch (e) { /* ignore */ }
    var byId = {}; F.forEach(function (f) { byId[f.id] = f; });
    var GR = [
      { t: 'Звонок', ids: ['call', 'decoy'], open: true },
      { t: 'Переводы и правила клиента', ids: ['transfer', 'scan', 'rules', 'family'] },
      { t: 'Банк', ids: ['stoplist'] },
      { t: 'После звонка и другие каналы', ids: ['help', 'leak', 'deal', 'mule_exit', 'credit_lock'] },
    ];
    var used = {};
    var rows = function (ids) {
      return ids.filter(function (id) { return byId[id]; }).map(function (id) {
        var f = byId[id]; used[id] = 1;
        return '<tr><td>' + esc(f.name) + '</td><td data-l="Работает в прототипе">' + esc(f.works) + '</td><td data-l="Данные симулированы">' + esc(f.sim) + '</td><td data-l="Нужна интеграция">' + esc(f.integ) + '</td></tr>';
      }).join('');
    };
    var html = GR.map(function (g) {
      var r = rows(g.ids);
      return r ? '<details class="hon-grp"' + (g.open ? ' open' : '') + '><summary>' + esc(g.t) + '</summary><div class="table-wrap" style="border:0;border-radius:0"><table class="rt"><thead><tr><th>Функция</th><th><i class="lv-dot l1"></i>Работает в прототипе</th><th><i class="lv-dot l2"></i>Данные симулированы</th><th><i class="lv-dot l3"></i>Нужна интеграция с банком</th></tr></thead><tbody>' + r + '</tbody></table></div></details>' : '';
    }).join('');
    var rest = F.filter(function (f) { return !used[f.id]; }).map(function (f) { return f.id; });
    if (rest.length) html += '<details class="hon-grp"><summary>Другое</summary><div class="table-wrap" style="border:0;border-radius:0"><table class="rt"><tbody>' + rows(rest) + '</tbody></table></div></details>';
    box.innerHTML = html;
  })();

  /* --- Правило 24 часа: интерактивная иллюстрация --- */
  (function anchor() {
    var limit = 100000, amendment = 2, pending = null;
    var log = $('#anchorLog'), lim = $('#anchorLimit'), call = $('#anchorCall');
    if (!log || !lim || !call) return;
    var stamp = function (d) { return d.toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric' }) + ' ' + d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }); };
    var add = function (kind, title, text, extra) {
      var e = document.createElement('div');
      e.className = 'e ' + kind;
      e.innerHTML = '<b>' + esc(title) + '</b>' + esc(text) + (extra || '');
      log.insertBefore(e, log.firstChild);
      while (log.children.length > 2) log.removeChild(log.lastChild);
      return e;
    };
    var render = function () { lim.textContent = fmt(limit); };
    $('#anchorStrengthen').addEventListener('click', function () {
      if (limit <= 50000) { add('ok', 'Уже усилено', 'Порог правила 1 и так 50 000 ₸.'); return; }
      var from = limit; limit = 50000; amendment++; render();
      add('ok', 'Применено сразу — это усиление', 'Изменение №' + amendment + ' · ' + stamp(new Date()) + ' · правило 1: ' + fmt(from) + ' → ' + fmt(limit) + '.');
    });
    $('#anchorWeaken').addEventListener('click', function () {
      if (call.checked) {
        add('bad', 'Отказано: идёт звонок', 'Во время звонка ослаблять правила нельзя — мошенник не уговорит отключить защиту, пока он на линии. Айгерим получила уведомление о попытке.');
        return;
      }
      if (pending) { add('warn', 'Изменение уже ждёт', 'Предыдущий запрос вступит в силу ' + stamp(pending) + '.'); return; }
      pending = new Date(Date.now() + 24 * 3600 * 1000);
      var e = add('warn', 'Ослабление ждёт 24 часа', 'Правило 1: ' + fmt(limit) + ' → 500 000 ₸ вступит в силу ' + stamp(pending) + '. Айгерим получила уведомление.',
        '<button class="btn sm" type="button">Отменить изменение</button>');
      e.querySelector('button').addEventListener('click', function () {
        pending = null;
        e.className = 'e'; e.innerHTML = '<b>Изменение отменено</b>Порог остаётся ' + esc(fmt(limit)) + '. Запись об отмене — в журнале.';
      });
    });
    render();
  })();

  /* --- «Честно»: 3 числа бенчмарка (как в bench.html: без стоп-листа браузера; порог 25 «предупреждение») --- */
  (function metrics() {
    var C = window.NX_CORPUS;
    var note = $('#lmNote');
    if (!NX.scanText || !C || !Array.isArray(C.train) || !Array.isArray(C.holdout)) {
      if (note) note.textContent = 'Движок или корпус не загрузился — откройте бенчмарк, он покажет причину.';
      return;
    }
    var pct = function (x) { return isFinite(x) ? (x * 100).toFixed(1).replace('.', ',') + '%' : '—'; };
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
    setText('#lmTrainR', pct(a.r)); setText('#lmTrainF', pct(a.f));
    var calls = '';
    var B = NX.Bench, CL = window.NX_CALLS;
    if (B && typeof B.evalCalls === 'function' && Array.isArray(CL) && CL.length) {
      try {
        var s = B.callSummary(B.evalCalls(CL, 55));
        setText('#lcBefore', s.withCode ? s.before + ' из ' + s.withCode : '—');
        calls = ' Звонки: ' + CL.length + ' синтетических, порог 55.';
      } catch (e) { calls = ' Звонки не посчитались — подробности в бенчмарке.'; }
    }
    if (note) note.textContent = (C.train.length + C.holdout.length) + ' сообщений RU+KZ, порог 25. На отложенной выборке другого стиля слабее: найдено ' + pct(b.r) + ', ложных тревог ' + pct(b.f) + '.' + calls + ' Это тест логики, а не качество на данных банка.';
  })();

  /* --- детектор манипуляций: звонок по репликам --- */
  (function manipDemo() {
    var root = $('#mxDemo'); if (!root) return;
    var M = NX.Manip;
    var box = root.querySelector('.demo-box');
    if (!M || typeof M.analyze !== 'function') {
      if (box) box.innerHTML = '<div class="small muted">Модуль детектора манипуляций не загрузился. Его работу можно увидеть в кабинете клиента, раздел «Звонок».</div><a class="btn sm" href="client.html#shield" target="nexus_client" data-icon="phone">Открыть «Звонок»</a>';
      try { NX.renderIcons(box); } catch (e) { /* без иконки */ }
      return;
    }
    var CALLS = {
      bank: ['Здравствуйте, служба безопасности банка, старший специалист Ермеков.',
        'По вашей карте подозрительная операция: на вас прямо сейчас оформляют кредит.',
        'Только никому не говорите и не кладите трубку, это конфиденциальная процедура.',
        'Откройте приложение банка, я подскажу, куда нажать.',
        'Сейчас придёт код из SMS — продиктуйте его, чтобы отменить заявку.',
        'Для защиты переведите деньги на безопасный счёт, я продиктую номер.'],
      police: ['Сәлеметсіз бе, полиция бөлімінен хабарласып тұрмын, тергеуші Серіков.',
        'Сіздің атыңызға алаяқтар несие рәсімдеп жатыр, бұл қылмыстық іс.',
        'Бұл туралы ешкімге айтпаңыз, тергеу құпиясы.',
        'Тез арада әрекет ету керек, әйтпесе ақшаңыз жоғалады.',
        'Телефоныңызға келген кодты айтыңыз.',
        'Ақшаны қауіпсіз шотқа аударыңыз, мен нөмірін айтамын.'],
      courier: ['Добрый день, курьерская служба, у вас доставка на сегодня.',
        'Буду у подъезда с 14 до 15 часов, вам удобно?',
        'Оплата при получении — картой или наличными, как вам удобнее.',
        'Хорошо, тогда позвоню, когда подъеду. Всего доброго.']
    };
    var cur = 'bank', shown = 0;
    var lines = $('#mxLines'), out = $('#mxOut'), next = $('#mxNext');
    var STAGES = Array.isArray(M.STAGES) ? M.STAGES : [];
    function set(el, html) { if (el._h !== html) { el._h = html; el.innerHTML = html; } }
    function render() {
      var list = CALLS[cur], said = list.slice(0, shown), r = null;
      if (shown) { try { r = M.analyze(said); } catch (e) { r = null; } }
      var byLine = {};
      ((r && r.stages) || []).forEach(function (s) { if (s && s.line != null) (byLine[s.line] = byLine[s.line] || []).push(s.label || s.id); });
      set(lines, said.length ? said.map(function (t, i) {
        return '<div class="ln"><span class="tiny muted">' + (i + 1) + '.</span> ' + esc(t) + (byLine[i] ? '<span class="st">' + esc(byLine[i].join(' · ')) + '</span>' : '') + '</div>';
      }).join('') : '<div class="small muted">Нажмите «Следующая реплика» — звонящий начнёт говорить.</div>');
      lines.scrollTop = lines.scrollHeight;
      next.disabled = shown >= list.length;
      if (!r) { set(out, ''); return; }
      var ri = Math.max(0, Math.min(100, Number(r.riskIndex) || 0));
      var rw = riskWord(ri);
      var on = {}; (r.sequence || (r.stages || []).map(function (s) { return s.id; })).forEach(function (id) { on[id] = 1; });
      var sc = r.scenario || {};
      var at = r.attackType && r.attackType.label ? r.attackType.label : null;
      var html = '<div class="mx-row"><span class="mx-word ' + esc(rw.level) + '">Риск: ' + esc(rw.word) + '</span>' +
        (at ? '<span class="badge violet">' + esc(at) + '</span>' : '<span class="badge plain">схема не распознана</span>') + '</div>' +
        (STAGES.length ? '<div class="mx-stages">' + STAGES.map(function (s) { return '<span class="' + (on[s.id] ? 'on' : '') + '">' + esc(s.label) + '</span>'; }).join('') + '</div>' : '') +
        (r.next ? '<div class="mx-next"><b>Дальше попросят: ' + esc(r.next.label) + '.</b> ' + esc(r.next.advice || '') + '</div>' : '') +
        '<details class="more"><summary>Подробнее</summary><div class="more-b small muted">Индекс риска ' + esc(ri) + ' из 100' +
        (r.pressure ? ' · давление: ' + esc(r.pressure.level) : '') +
        (sc.of ? ' · совпадение со схемой: ' + esc(sc.matched) + ' из ' + esc(sc.of) + ' этапов' + (sc.inOrder ? ', по порядку' : '') : '') +
        '. Это не вероятность, а доля этапов шаблона.</div></details>';
      set(out, html);
    }
    root.addEventListener('click', function (e) {
      var c = e.target.closest ? e.target.closest('[data-mx]') : null;
      if (!c) return;
      cur = c.getAttribute('data-mx'); shown = 0;
      root.querySelectorAll('[data-mx]').forEach(function (b) { b.classList.toggle('active', b === c); });
      render();
    });
    next.addEventListener('click', function () { if (shown < CALLS[cur].length) { shown++; render(); } });
    $('#mxAll').addEventListener('click', function () { shown = CALLS[cur].length; render(); });
    $('#mxReset').addEventListener('click', function () { shown = 0; render(); });
    render();
  })();

  /* --- «Ваш обычный перевод»: решение словом, причины, число — в «Подробнее» --- */
  (function dnaDemo() {
    var root = $('#dnaDemo'); if (!root) return;
    var D = NX.DNA, out = $('#dnaOut');
    if (!D || typeof D.assess !== 'function') {
      var b = root.querySelector('.demo-box');
      if (b) b.innerHTML = '<div class="small muted">Модуль не загрузился. Решение видно в кабинете клиента при переводе.</div><a class="btn sm" href="client.html#transfer" target="nexus_client" data-icon="send">Открыть перевод</a>';
      try { NX.renderIcons(b); } catch (e) { /* без иконки */ }
      return;
    }
    var amt = $('#dnaAmt'), amtV = $('#dnaAmtV');
    var TIER = { normal: 'low', check: 'mid', cooling: 'mid', hold: 'high' };
    var last = '';
    function render() {
      var a = Number(amt.value) || 0;
      amtV.textContent = fmt(a);
      var isNew = $('#dnaNew').checked;
      var tx = { amount: a, newRecipient: isNew, recipient: isNew ? 'Ерболат К. (вымышл.)' : undefined, hour: $('#dnaNight').checked ? 2 : 14 };
      var ctx = { callActive: $('#dnaCall').checked, scamSignal: false, weakenAttempt: $('#dnaWeak').checked, emergency: false };
      var r = null;
      try { r = D.assess(tx, ctx); } catch (e) { r = null; }
      var html;
      if (!r) html = '<div class="small muted">Не удалось оценить перевод для этих условий.</div>';
      else {
        var idx = Math.max(0, Math.min(100, Number(r.index) || 0));
        var lvl = TIER[r.tier] || riskWord(idx).level;
        var f = (r.factors || []).filter(function (x) { return x && (x.points == null || x.points > 0); });
        html = '<div class="mx-row"><span class="mx-word ' + esc(lvl) + '">' + esc(r.tierLabel || r.tier || '') + '</span></div>' +
          (f.length ? '<ul class="ul" style="margin-top:6px">' + f.slice(0, 3).map(function (x) { return '<li>' + esc(x.label) + '</li>'; }).join('') + '</ul>' : '<div class="small muted">Перевод похож на обычные переводы клиента.</div>') +
          '<details class="more"><summary>Подробнее</summary><div class="more-b small muted">Индекс ' + esc(idx) + ' из 100' +
          (f.length ? ' · ' + f.map(function (x) { return esc(x.label) + (x.points != null ? ' +' + esc(x.points) : ''); }).join(' · ') : '') +
          '. Очки не складываются: итог учитывает сочетания.' + (r.explain ? ' ' + esc(r.explain) : '') + '</div></details>';
      }
      if (html !== last) { last = html; out.innerHTML = html; }
    }
    ['dnaNew', 'dnaCall', 'dnaNight', 'dnaWeak'].forEach(function (id) { $('#' + id).addEventListener('change', render); });
    amt.addEventListener('input', render);
    render();
  })();
})();
