/* [bcc] NEXUS Банк · демо — вызов JSON API (api/index.php) с CSRF-токеном.
   Взято из прежнего assets/js/common.js. Подключается на login.html, client.html и bank.html.
   NXBCC.api('state') — GET; NXBCC.api('transfer', {...}) — POST с JSON и заголовком X-CSRF-Token.
   Ответ сервера {ok, data} → промис с data; {ok:false, error, code} → Error(error) с полем code и status. */
(function () {
  'use strict';
  const API = 'api/index.php';
  let csrf = '';

  function api(action, data, opts) {
    const o = opts || {};
    const req = { credentials: 'same-origin', headers: { Accept: 'application/json' }, cache: 'no-store' };
    if (data !== undefined) {
      req.method = 'POST';
      req.headers['Content-Type'] = 'application/json';
      req.headers['X-CSRF-Token'] = csrf;
      req.body = JSON.stringify(data || {});
      if (o.keepalive) req.keepalive = true;
    }
    let ctrl = null;
    try { ctrl = new AbortController(); req.signal = ctrl.signal; } catch (e) { ctrl = null; }
    const timer = setTimeout(() => { try { if (ctrl) ctrl.abort(); } catch (e) { /* ignore */ } }, o.timeout || 15000);
    return fetch(API + '?action=' + encodeURIComponent(action), req)
      .then((r) => r.json().then((j) => ({ j, status: r.status }), () => ({ j: { ok: false, error: 'Сервер вернул неожиданный ответ (HTTP ' + r.status + ')' }, status: r.status })),
        (e) => ({ j: { ok: false, error: e && e.name === 'AbortError' ? 'Сервер не ответил вовремя' : 'Нет связи с сервером. Проверьте интернет', code: 'network' }, status: 0 }))
      .then(({ j, status }) => {
        clearTimeout(timer);
        if (j && j.data && j.data.csrf) csrf = j.data.csrf;
        if (j && j.ok) return j.data;
        // токен устарел — обновляем и повторяем один раз
        if (j && j.code === 'csrf' && !o.retried && data !== undefined) return api('me').then(() => api(action, data, Object.assign({}, o, { retried: true })));
        const e = new Error((j && j.error) || 'Ошибка');
        e.code = j && j.code;
        e.status = status;
        throw e;
      });
  }

  // 'YYYY-MM-DD HH:MM:SS' (время сервера) → мс; skew — поправка «часы браузера − часы сервера»
  function parseTs(s, skew) {
    const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/.exec(String(s || ''));
    if (!m) return 0;
    return new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0)).getTime() + (Number(skew) || 0);
  }

  // безопасный адрес возврата после входа: только страницы этого сайта
  function safeNext(next, fallback) {
    try {
      if (!next) return fallback;
      const u = new URL(next, window.location.href);
      if (u.origin !== window.location.origin) return fallback;
      if (!/\/(client|bank)\.html$/.test(u.pathname)) return fallback;
      return u.pathname.split('/').pop() + u.search + u.hash;
    } catch (e) { return fallback; }
  }

  window.NXBCC = { api, parseTs, safeNext, csrf: () => csrf };
})();
