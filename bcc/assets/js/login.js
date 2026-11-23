/* [bcc] login.html — вход / регистрация клиента и вход аналитика (NEXUS Банк · демо).
   После входа локальные данные прошлого пользователя (ключи nexus_ai_* в localStorage) стираются:
   кабинет (server.js) заново загрузит своё состояние с сервера. */
(function () {
  'use strict';
  const B = window.NXBCC;
  const $ = (s) => document.querySelector(s);
  const qs = new URLSearchParams(window.location.search);
  const analyst = qs.get('role') === 'analyst';
  const next = B.safeNext(qs.get('next'), analyst ? 'bank.html' : 'client.html');

  function clearLocal() {
    try {
      const ks = [];
      for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && k.indexOf('nexus_ai_') === 0) ks.push(k); }
      ks.forEach((k) => localStorage.removeItem(k));
    } catch (e) { /* ignore */ }
    try { sessionStorage.clear(); } catch (e) { /* ignore */ }
  }
  function err(msg) {
    const el = $('#lgErr');
    if (!el) return;
    el.textContent = msg || '';
    el.classList.toggle('hidden', !msg);
  }
  function go(user) {
    const dest = user.role === 'analyst' ? (/^bank\.html/.test(next) ? next : 'bank.html') : (/^client\.html/.test(next) ? next : 'client.html');
    window.location.replace(dest);
  }
  function busy(btn, p) {
    if (btn) btn.disabled = true;
    return p.finally(() => { if (btn) btn.disabled = false; });
  }

  // режим страницы
  if (analyst) {
    $('#lgClient').classList.add('hidden');
    $('#lgAnalyst').classList.remove('hidden');
    $('#lgSub').textContent = 'Панель банка · NEXUS Банк (демо)';
    document.title = 'NEXUS AI — Вход для аналитика';
  }

  // вкладки «Вход | Регистрация»
  function tab(which) {
    const reg = which === 'register';
    $('#fLogin').classList.toggle('hidden', reg);
    $('#fReg').classList.toggle('hidden', !reg);
    [['#tabLogin', !reg], ['#tabReg', reg]].forEach(([id, on]) => { const b = $(id); b.classList.toggle('on', on); b.setAttribute('aria-selected', on ? 'true' : 'false'); });
    err('');
  }
  document.querySelectorAll('[data-lg-tab]').forEach((b) => b.addEventListener('click', () => tab(b.getAttribute('data-lg-tab'))));
  if (qs.get('tab') === 'register' || window.location.hash === '#register') tab('register');

  document.querySelectorAll('[data-demo]').forEach((b) => b.addEventListener('click', () => {
    const [p, w] = String(b.getAttribute('data-demo')).split('|');
    tab('login');
    $('#lPhone').value = p; $('#lPass').value = w;
    $('#lGo').focus();
  }));

  // уже вошли — сразу в кабинет / панель
  B.api('me').then((d) => {
    if (d && d.user && ((analyst && d.user.role === 'analyst') || (!analyst && d.user.role === 'client'))) go(d.user);
  }).catch(() => { /* покажем форму */ });

  $('#fLogin').addEventListener('submit', (e) => {
    e.preventDefault(); err('');
    const phone = $('#lPhone').value.trim(), password = $('#lPass').value;
    if (!phone || !password) return err('Укажите телефон и пароль');
    busy($('#lGo'), B.api('me').then(() => B.api('login', { phone, password })))
      .then((d) => { clearLocal(); go(d.user); })
      .catch((x) => err(x.message));
  });
  $('#fReg').addEventListener('submit', (e) => {
    e.preventDefault(); err('');
    const name = $('#rName').value.trim(), phone = $('#rPhone').value.trim(), password = $('#rPass').value;
    if (name.length < 2) return err('Укажите имя (буквы, от 2 символов)');
    if (!phone) return err('Укажите телефон в формате +7 7XX XXX XX XX');
    if (password.length < 8) return err('Пароль — от 8 символов');
    busy($('#rGo'), B.api('me').then(() => B.api('register', { name, phone, password })))
      .then((d) => { clearLocal(); go(d.user); })
      .catch((x) => err(x.message));
  });
  $('#fAnalyst').addEventListener('submit', (e) => {
    e.preventDefault(); err('');
    const phone = $('#aPhone').value.trim(), password = $('#aPass').value;
    if (!phone || !password) return err('Укажите телефон и пароль');
    busy($('#aGo'), B.api('me').then(() => B.api('an_login', { phone, password })))
      .then((d) => { clearLocal(); go(d.user); })
      .catch((x) => err(x.message));
  });
})();
