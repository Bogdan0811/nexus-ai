/* [bcc] Скрипт страницы phone.html — вынесен из inline-<script> без изменений (CSP: script-src 'self'). */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var qs = new URLSearchParams(location.search);
  var room = (qs.get('room') || '').toLowerCase();
  // кто держит телефон: по умолчанию Ерлан (сцена), who=aigerim — дочь Гульнары-апа (кабинет клиента)
  if (qs.get('who') === 'aigerim') {
    document.title = 'NEXUS AI — телефон Айгерим';
    document.querySelector('#vJoin h1').textContent = 'Вы — Айгерим, дочь Гульнары-апа';
    document.querySelector('#vReq h1').textContent = 'Айгерим, маме звонит мошенник?';
  }
  $('roomId').textContent = room || 'нет';
  var views = ['vJoin', 'vWait', 'vReq', 'vDone'];
  function show(v) { views.forEach(function (x) { $(x).classList.toggle('hidden', x !== v); }); }
  if (!/^[a-z0-9]{6,24}$/.test(room)) { $('dotTxt').textContent = 'нет комнаты — отсканируйте QR со сцены'; return; }

  var R = NX.Relay.join(room, 'phone');
  var ready = false, audioCtx = null, reqId = null;
  function setDot() {
    var on = R.mode === 'php' || R.mode === 'ntfy';
    $('dot').classList.toggle('on', on);
    $('dotTxt').textContent = on ? 'связь со сценой есть' : (R.mode === 'offline' ? 'нет связи' : 'подключаемся…');
  }
  var dotT = setInterval(setDot, 700);
  function beep() {
    try {
      if (!audioCtx) return;
      [0, 0.35, 0.7].forEach(function (d) {
        var o = audioCtx.createOscillator(), g = audioCtx.createGain();
        o.type = 'sine'; o.frequency.value = 880; g.gain.value = 0.0001;
        o.connect(g); g.connect(audioCtx.destination);
        var t = audioCtx.currentTime + d;
        g.gain.exponentialRampToValueAtTime(0.25, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.25);
        o.start(t); o.stop(t + 0.3);
      });
    } catch (e) { /* без звука */ }
  }
  // подключаемся сразу, без кнопок; звук браузер разрешит после первого касания экрана
  ready = true;
  R.send({ type: 'hello' });
  function unlock() {
    try { if (!audioCtx) { var AC = window.AudioContext || window.webkitAudioContext; if (AC) audioCtx = new AC(); } if (audioCtx) audioCtx.resume(); } catch (e) { /* без звука */ }
  }
  document.addEventListener('pointerdown', unlock, { passive: true });
  function answer(v) {
    if (!reqId) return;
    R.send({ type: 'answer', v: v, req: reqId });
    reqId = null;
    $('doneH').textContent = v === 'check' ? 'Перевод остановлен' : 'Ответ отправлен';
    $('doneP').textContent = v === 'check' ? 'Деньги мамы остались на её счёте. Банк проверит получателя.' : 'Вы сказали, что вы рядом. Решение всё равно за банком: получатель в стоп-листе.';
    show('vDone');
  }
  $('ansCheck').addEventListener('click', function () { answer('check'); });
  $('ansOk').addEventListener('click', function () { answer('ok'); });
  R.on(function (m) {
    if (!m || !m.type) return;
    if (m.type === 'request') {
      reqId = m.req || 'r';
      if (m.amountText) $('reqAmt').textContent = m.amountText;
      show('vReq');
      beep();
      try { if (navigator.vibrate) navigator.vibrate([400, 150, 400, 150, 600]); } catch (e) { /* нет вибро */ }
    } else if (m.type === 'answered') {
      // на сцене ответили раньше (ведущий или автопилот)
      if (reqId) { reqId = null; $('doneH').textContent = 'Ответ уже дан'; $('doneP').textContent = m.text || 'Перевод остаётся удержанным.'; show('vDone'); }
    } else if (m.type === 'reset') {
      reqId = null; show('vJoin');
    } else if (m.type === 'saved') {
      $('doneP').textContent = m.text || $('doneP').textContent;
    } else if (m.type === 'ping' && ready) {
      R.send({ type: 'hello' });
    }
  });
  window.addEventListener('pagehide', function () { clearInterval(dotT); R.close(); });
})();
