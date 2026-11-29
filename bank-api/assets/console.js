/* NEXUS Bank API · кабинет банка */
(function () {
  'use strict';
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmtN = (n) => Number(n || 0).toLocaleString('ru-RU');
  const fmtT = (iso) => { if (!iso) return '—'; const d = new Date(iso); return isNaN(d) ? iso : d.toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }); };
  const ago = (iso) => { if (!iso) return 'ещё не использовался'; const s = Math.round((Date.now() - new Date(iso)) / 1000); if (s < 60) return 'только что'; if (s < 3600) return Math.round(s / 60) + ' мин назад'; if (s < 86400) return Math.round(s / 3600) + ' ч назад'; return fmtT(iso); };
  const BASE_URL = location.origin + location.pathname.replace(/[^/]*$/, '') + 'v1';
  const store = { get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* ignore */ } } };

  let ME = null;
  let ENV = store.get('nx_env') === 'live' ? 'live' : 'test';
  let timer = null;

  /* ---------- запросы ---------- */
  async function call(method, path, body, opts) {
    opts = opts || {};
    const h = { Accept: 'application/json' };
    if (!opts.account) { h['X-Nexus-Console'] = '1'; h['X-Nexus-Env'] = ENV; }
    const init = { method, headers: h, credentials: 'same-origin' };
    if (body !== undefined && method !== 'GET') { h['Content-Type'] = 'application/json'; init.body = typeof body === 'string' ? body : JSON.stringify(body); }
    let r, j;
    try { r = await fetch('v1' + path, init); } catch (e) { throw { code: 'network', message: 'Нет связи с сервером' }; }
    try { j = await r.json(); } catch (e) { j = { ok: false, error: { code: 'bad_response', message: 'Сервер ответил не JSON (' + r.status + ')' } }; }
    if (r.status === 401 && j.error && j.error.code === 'not_signed_in') { showAuth('login'); throw j.error; }
    if (!r.ok || !j.ok) throw Object.assign({ status: r.status }, j.error || { message: 'Ошибка ' + r.status });
    return j.data;
  }
  const acc = (method, path, body) => call(method, '/account' + path + (method === 'GET' && /stats|requests/.test(path) ? (path.includes('?') ? '&' : '?') + 'env=' + ENV : ''), body, { account: true });

  function toast(msg) {
    const t = document.createElement('div'); t.className = 'toast-x'; t.textContent = msg; document.body.appendChild(t);
    setTimeout(() => t.remove(), 3200);
  }
  function modal(html, onMount) {
    const root = $('#modalRoot');
    root.innerHTML = '<div class="modal-bg"><div class="card modal" role="dialog" aria-modal="true">' + html + '</div></div>';
    const bg = root.firstChild;
    const close = () => { root.innerHTML = ''; };
    bg.addEventListener('click', (e) => { if (e.target === bg || e.target.closest('[data-close]')) close(); });
    if (onMount) onMount(bg.firstChild, close);
    const f = bg.querySelector('input,button'); if (f) f.focus();
    return close;
  }
  function confirmBox(title, text, okLabel, danger) {
    return new Promise((res) => {
      modal('<h3>' + esc(title) + '</h3><p class="muted">' + esc(text) + '</p><div class="foot"><button class="btn" data-close type="button">Отмена</button><button class="btn ' + (danger ? 'danger' : 'primary') + '" data-ok type="button">' + esc(okLabel) + '</button></div>',
        (m, close) => { m.querySelector('[data-ok]').onclick = () => { close(); res(true); }; m.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => res(false))); });
    });
  }
  const errText = (e) => (e && e.message) || 'Что-то пошло не так';

  /* ---------- вход и регистрация ---------- */
  function showAuth(mode) {
    $('#shell').hidden = true; $('#auth').hidden = false;
    setAuthMode(mode || 'login');
  }
  function setAuthMode(mode) {
    $$('[data-auth]').forEach((b) => b.classList.toggle('on', b.dataset.auth === mode));
    $('#loginForm').hidden = mode !== 'login'; $('#signupForm').hidden = mode !== 'signup';
    $('#authTitle').textContent = mode === 'login' ? 'Вход в кабинет' : 'Аккаунт банка';
    $('#authSub').textContent = mode === 'login' ? 'Ключи, вебхуки, журнал запросов и симулятор звонка' : 'Тестовое окружение и ключ — сразу после регистрации';
  }
  $$('[data-auth]').forEach((b) => b.addEventListener('click', () => setAuthMode(b.dataset.auth)));
  const formData = (f) => Object.fromEntries(new FormData(f).entries());
  $('#loginForm').addEventListener('submit', async (e) => {
    e.preventDefault(); const btn = e.target.querySelector('button[type=submit]'); btn.disabled = true; $('#loginErr').textContent = '';
    try { const d = await acc('POST', '/login', formData(e.target)); ME = d.account; enterApp('overview'); }
    catch (er) { $('#loginErr').textContent = errText(er); }
    btn.disabled = false;
  });
  $('#signupForm').addEventListener('submit', async (e) => {
    e.preventDefault(); const btn = e.target.querySelector('button[type=submit]'); btn.disabled = true; $('#signupErr').textContent = '';
    try {
      const d = await acc('POST', '/signup', formData(e.target)); ME = d.account; ENV = 'test'; store.set('nx_env', 'test');
      enterApp('overview');
      showSecret(d.first_key, 'Аккаунт создан — вот ваш первый тестовый ключ');
    } catch (er) { $('#signupErr').textContent = errText(er); }
    btn.disabled = false;
  });

  /* ---------- оболочка ---------- */
  const TITLES = { overview: 'Обзор', keys: 'Ключи API', calls: 'Звонки', webhooks: 'Вебхуки', logs: 'Журнал запросов', incidents: 'Инциденты', stoplist: 'Стоп-лист', explorer: 'Запросы к API', settings: 'Настройки' };
  function enterApp(view) {
    $('#auth').hidden = true; $('#shell').hidden = false;
    $('#sideOrg').textContent = ME.org; $('#sideEmail').textContent = ME.email;
    if (!location.hash || location.hash === '#signup' || location.hash === '#login') history.replaceState(null, '', '#' + (view || 'overview'));
    paintEnv(); route();
  }
  function paintEnv() {
    $$('.envsw button').forEach((b) => b.classList.toggle('on', b.dataset.env === ENV));
    const bn = $('#envBanner');
    bn.className = 'envbanner' + (ENV === 'live' ? ' live' : '');
    bn.textContent = ENV === 'live'
      ? 'Боевое окружение: реальные данные банка, запросы требуют HMAC-подписи.'
      : 'Тестовое окружение: демо-данные, можно сбрасывать. Ключи nx_test_… работают только здесь.';
  }
  $$('.envsw button').forEach((b) => b.addEventListener('click', () => { ENV = b.dataset.env; store.set('nx_env', ENV); paintEnv(); route(); }));
  addEventListener('hashchange', () => { if (ME) route(); });

  function route() {
    clearInterval(timer); timer = null;
    let v = location.hash.replace('#', '') || 'overview';
    if (!VIEWS[v]) v = 'overview';
    $$('.side a.nav[data-v]').forEach((a) => a.classList.toggle('on', a.dataset.v === v));
    $('#viewTitle').textContent = TITLES[v];
    document.title = TITLES[v] + ' — кабинет NEXUS Bank API';
    const el = $('#view');
    el.innerHTML = '<p class="muted">Загрузка…</p>';
    window.scrollTo(0, 0);
    Promise.resolve(VIEWS[v](el)).catch((e) => { if (e && e.code !== 'not_signed_in') el.innerHTML = '<div class="empty"><b>Не удалось загрузить</b>' + esc(errText(e)) + '</div>'; });
  }

  /* ---------- общие куски ---------- */
  const statusTag = (s) => '<span class="tag ' + ({ confirmed: 'bad', corroborated: 'bad', suspected: 'warn', revoked: '' }[s] || '') + '">' + esc(s) + '</span>';
  const decTag = (d) => '<span class="dec-pill ' + esc(d) + '">' + esc(d) + '</span>';
  function snippet(key) {
    return 'curl ' + BASE_URL + '/transfers/score \\\n  -H "Authorization: Bearer ' + key + '" \\\n  -H "Content-Type: application/json" \\\n  -d \'{"client_id":"c-1042","amount":450000,"recipient":{"value":"KZ33 9KZT 0031 7702 4419"}}\'';
  }
  function showSecret(k, title) {
    modal('<h3>' + esc(title || 'Ключ создан') + '</h3>' +
      '<div class="callout warn"><b>Сохраните сейчас.</b> Ключ и секрет показываются один раз. Потеряли — создайте новый и отзовите старый.</div>' +
      '<div class="secret-box">' +
      '<div><div class="lbl">API-ключ · ' + (k.mode === 'live' ? 'боевой' : 'тестовый') + '</div><div class="sv"><span>' + esc(k.key) + '</span><button class="btn sm" type="button" data-cp="' + esc(k.key) + '">Копировать</button></div></div>' +
      '<div><div class="lbl">Секрет для подписи' + (k.mode === 'live' ? ' (обязательна)' : ' (необязательна в тесте)') + '</div><div class="sv"><span>' + esc(k.secret) + '</span><button class="btn sm" type="button" data-cp="' + esc(k.secret) + '">Копировать</button></div></div>' +
      '<div><div class="lbl">Первый запрос</div><div class="pre-wrap"><pre>' + esc(snippet(k.key)) + '</pre></div></div>' +
      '</div><div class="foot"><button class="btn primary" type="button" data-close>Я сохранил</button></div>',
      (m) => {
        m.querySelectorAll('[data-cp]').forEach((b) => b.addEventListener('click', () => window.nxCopy(b.dataset.cp, b)));
        const pre = m.querySelector('.pre-wrap'); const b = document.createElement('button'); b.className = 'cp'; b.type = 'button'; b.textContent = 'Копировать';
        b.onclick = () => window.nxCopy(pre.querySelector('pre').innerText, b); pre.appendChild(b);
      });
  }

  /* ---------- разделы ---------- */
  const VIEWS = {};

  VIEWS.overview = async (el) => {
    const [s, keys] = await Promise.all([acc('GET', '/stats'), acc('GET', '/keys')]);
    const modeKeys = keys.items.filter((k) => k.mode === ENV && !k.revoked);
    const max = Math.max(1, ...s.requests_by_day.map((d) => d.count));
    const days = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];
    const steps = [
      [keys.items.some((k) => !k.revoked), 'Создать API-ключ', '#keys'],
      [s.requests_total > 0, 'Отправить первый запрос со своим ключом', 'docs.html#quickstart'],
      [s.webhooks > 0, 'Подписаться на вебхуки и отправить тест', '#webhooks'],
      [s.calls_seen > 0, 'Передать сигнал о звонке (или запустить симулятор)', '#calls'],
      [keys.items.some((k) => k.mode === 'live' && !k.revoked), 'Выпустить боевой ключ для пилота', '#keys'],
    ];
    const doneN = steps.filter((x) => x[0]).length;
    el.innerHTML =
      '<p class="sub">' + esc(ME.org) + ' · окружение <b>' + (ENV === 'live' ? 'боевое' : 'тестовое') + '</b> · активных ключей: ' + modeKeys.length + '</p>' +
      '<div class="kpis">' +
      '<div class="card kpi"><div class="l">Запросов сегодня</div><div class="v">' + fmtN(s.requests_today) + '</div><div class="d">ошибок: ' + fmtN(s.errors_today) + '</div></div>' +
      '<div class="card kpi"><div class="l">Удержано переводов</div><div class="v">' + fmtN(s.decisions.hold) + '</div><div class="d">на ' + fmtN(s.held_amount) + ' ₸</div></div>' +
      '<div class="card kpi"><div class="l">Клиентов на опасном звонке</div><div class="v">' + fmtN(s.active_calls) + '</div><div class="d">инцидентов: ' + fmtN(s.incidents) + '</div></div>' +
      '<div class="card kpi"><div class="l">Время ответа p95</div><div class="v">' + fmtN(s.latency_ms.p95) + ' <small style="font-size:14px">мс</small></div><div class="d">медиана ' + fmtN(s.latency_ms.p50) + ' мс</div></div>' +
      '</div>' +
      '<div class="grid-2">' +
      '<div class="card"><b>Запросы за 7 дней</b><div class="bars">' + s.requests_by_day.map((d) => {
        const dt = new Date(d.date + 'T12:00:00Z');
        return '<div class="b"><em>' + (d.count || '') + '</em><i style="height:' + Math.round((d.count / max) * 100) + '%"></i><span>' + days[dt.getUTCDay()] + '</span></div>';
      }).join('') + '</div>' +
      '<div class="codes" style="margin-top:14px"><span>' + decTag('allow') + ' ' + fmtN(s.decisions.allow) + '</span><span>' + decTag('confirm') + ' ' + fmtN(s.decisions.confirm) + '</span><span>' + decTag('hold') + ' ' + fmtN(s.decisions.hold) + '</span><span>в стоп-листе: ' + fmtN(s.stoplist) + '</span></div></div>' +
      '<div class="card"><b>Подключение · ' + doneN + ' из ' + steps.length + '</b><ul class="checklist">' + steps.map((x) =>
        '<li class="' + (x[0] ? 'done' : '') + '"><span class="ck">' + (x[0] ? '✓' : '') + '</span><span>' + esc(x[1]) + '</span>' + (x[0] ? '' : '<a href="' + x[2] + '">Открыть →</a>') + '</li>').join('') + '</ul></div>' +
      '</div>' +
      '<div class="card" style="margin-top:12px"><div class="two"><div><b>Базовый адрес</b><p><code class="copy" data-copy>' + esc(BASE_URL) + '</code></p></div><div><b>Нужна помощь?</b><p>Пошаговый <a href="docs.html#quickstart">быстрый старт</a>, <a href="docs.html#calls">подключение звонка</a> и <a href="openapi.json">OpenAPI-описание</a>.</p></div></div></div>';
    $$('[data-copy]', el).forEach((c) => c.addEventListener('click', () => { window.nxCopy(c.textContent.trim()); toast('Скопировано'); }));
  };

  VIEWS.keys = async (el) => {
    const keys = await acc('GET', '/keys');
    const items = keys.items.filter((k) => k.mode === ENV);
    el.innerHTML = '<p class="sub">Ключ передаётся в заголовке <code>Authorization: Bearer …</code>. ' + (ENV === 'live' ? 'Боевым ключам нужна HMAC-подпись — <a href="docs.html#auth">как подписать</a>.' : 'Тестовые ключи работают только с тестовыми данными.') + '</p>' +
      '<button class="btn primary" type="button" id="newKey">+ Создать ' + (ENV === 'live' ? 'боевой' : 'тестовый') + ' ключ</button>' +
      (items.length ? '<div class="list">' + items.map((k) =>
        '<div class="row' + (k.revoked ? ' off' : '') + '"><div><div class="t">' + esc(k.name) + ' ' + (k.revoked ? '<span class="tag">отозван</span>' : '<span class="tag ' + (k.mode === 'live' ? 'ok' : 'warn') + '">' + k.mode + '</span>') + '</div>' +
        '<div class="s"><code>' + esc(k.masked) + '</code> · создан ' + fmtT(k.created) + ' · ' + esc(ago(k.last_used)) + (k.signature_required ? ' · подпись обязательна' : '') + '</div></div>' +
        '<div class="acts">' + (k.revoked ? '' : '<button class="btn sm danger" type="button" data-revoke="' + esc(k.id) + '">Отозвать</button>') + '</div></div>').join('') + '</div>'
        : '<div class="empty"><b>Ключей пока нет</b>Создайте ключ, чтобы отправлять запросы из своей системы.</div>');
    $('#newKey').onclick = () => modal('<h3>Новый ' + (ENV === 'live' ? 'боевой' : 'тестовый') + ' ключ</h3><form id="kf"><div class="field"><label for="kn">Название (для себя)</label><input id="kn" maxlength="60" placeholder="Процессинг · сервер 1"></div>' +
      '<div class="form-err" id="kerr"></div><div class="foot"><button class="btn" type="button" data-close>Отмена</button><button class="btn primary" type="submit">Создать</button></div></form>', (m, close) => {
      m.querySelector('#kf').onsubmit = async (e) => {
        e.preventDefault();
        try { const k = await acc('POST', '/keys', { mode: ENV, name: m.querySelector('#kn').value }); close(); showSecret(k); route(); }
        catch (er) { m.querySelector('#kerr').textContent = errText(er); }
      };
    });
    $$('[data-revoke]', el).forEach((b) => b.addEventListener('click', async () => {
      if (!(await confirmBox('Отозвать ключ?', 'Запросы с этим ключом сразу начнут получать 401. Отменить отзыв нельзя.', 'Отозвать', true))) return;
      try { await acc('POST', '/keys/' + encodeURIComponent(b.dataset.revoke) + '/revoke', {}); toast('Ключ отозван'); route(); } catch (er) { toast(errText(er)); }
    }));
  };

  const PHRASES = [
    ['Звонящий', 'Здравствуйте, вас беспокоит служба безопасности банка. Меня зовут Арман.'],
    ['Звонящий', 'По вашей карте зафиксирована подозрительная операция, сейчас на вас оформляют кредит.'],
    ['Звонящий', 'Если ничего не сделать, через десять минут карта будет заблокирована. Действовать нужно срочно.'],
    ['Звонящий', 'Чтобы сохранить деньги, переведите все средства на безопасный счёт KZ12 9KZT 0000 1234 5678.'],
    ['Звонящий', 'И продиктуйте код из SMS, который сейчас придёт, — это для отмены кредита.'],
  ];
  VIEWS.calls = async (el) => {
    const live = ENV === 'live';
    el.innerHTML = '<p class="sub">Как передавать звонки из приложения, от оператора или из колл-центра — в <a href="docs.html#calls">документации</a>.</p>' +
      '<div class="card"><div style="display:flex;justify-content:space-between;gap:10px;align-items:center;flex-wrap:wrap"><b>Сейчас на звонке</b><span class="small muted">обновляется каждые 4 секунды</span></div><div id="active"></div></div>' +
      '<div class="card" style="margin-top:12px"><b>Симулятор звонка мошенника</b><p>Отправляйте фразы звонящего по одной — так же, как это делает SDK или речевая аналитика через <code>POST /v1/calls/transcript</code>.</p>' +
      (live ? '<div class="callout warn">Симулятор работает только в тестовом окружении, чтобы не создавать инциденты в боевых данных. Переключитесь на «Тест».</div>' :
        '<div class="sim"><div><div class="field"><label for="simClient">ID клиента</label><input id="simClient" value="c-demo-' + Math.floor(Math.random() * 900 + 100) + '"></div><div class="phrases" id="phrases">' +
        PHRASES.map((p, i) => '<button class="phrase" type="button" data-i="' + i + '"><small>' + p[0] + '</small>' + esc(p[1]) + '</button>').join('') + '</div></div>' +
        '<div><div class="card" style="background:rgba(0,0,0,.25)"><div class="l small muted">Риск звонка</div><div class="risk-num" id="riskNum">0</div><div class="meter"><i id="riskBar"></i></div><div class="small muted" id="riskScheme">Звонок ещё не начался</div><div class="stages" id="stages"></div><div id="simWarn"></div><div id="simReq"></div></div>' +
        '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px"><button class="btn primary" type="button" id="simTransfer">Клиент переводит 300 000 ₸ →</button><button class="btn" type="button" id="simEnd">Завершить звонок</button><button class="btn" type="button" id="simNew">Новый звонок</button></div>' +
        '<div id="simTr"></div></div></div>') + '</div>';

    async function loadActive() {
      const box = $('#active', el); if (!box) return;
      try {
        const d = await call('GET', '/calls/active');
        box.innerHTML = d.items.length ? '<div class="list">' + d.items.map((c) =>
          '<div class="row"><div><div class="t">' + (c.risk_score >= 55 ? '<span class="pulse"></span>' : '') + esc(c.client_id) + ' · риск ' + c.risk_score + '</div><div class="s">' + esc(c.scheme || 'схема не определена') + ' · источник ' + esc(c.source) + ' · с ' + fmtT(c.since) + '</div></div>' +
          '<div class="acts">' + (c.risk_score >= 55 ? '<span class="tag bad">переводы удерживаются</span>' : '<span class="tag warn">подтверждение</span>') + '</div></div>').join('') + '</div>'
          : '<div class="empty"><b>Никто не на звонке</b>Отправьте <code>calls/events</code> или запустите симулятор ниже.</div>';
      } catch (e) { box.innerHTML = '<div class="empty">' + esc(errText(e)) + '</div>'; }
    }
    loadActive(); timer = setInterval(loadActive, 4000);
    if (live) return;

    let callId = 'call-' + Date.now().toString(36);
    const cid = () => $('#simClient', el).value.trim() || 'c-demo';
    function paint(d) {
      $('#riskNum', el).textContent = d.risk_score;
      $('#riskBar', el).style.width = d.risk_score + '%';
      $('#riskScheme', el).textContent = (d.scheme || 'Схема пока не ясна') + ' · ' + d.transfers_policy;
      $('#stages', el).innerHTML = (d.stages || []).map((s) => '<span>' + esc(s.title) + '</span>').join('');
      $('#simWarn', el).innerHTML = d.client_warning ? '<div class="warn-box">Клиенту на экране: «' + esc(d.client_warning) + '»</div>' : '';
      if (d.reported_requisites && d.reported_requisites.length) $('#simReq', el).innerHTML = '<div class="callout" style="margin-bottom:0">Реквизит из речи мошенника отправлен в стоп-лист: ' + d.reported_requisites.map((r) => '<code>' + esc(r.value_masked) + '</code> ' + statusTag(r.stoplist_status)).join(' ') + '</div>';
    }
    $$('.phrase', el).forEach((b) => b.addEventListener('click', async () => {
      b.disabled = true;
      try { const d = await call('POST', '/calls/transcript', { client_id: cid(), call_id: callId, speaker: 'caller', text: PHRASES[+b.dataset.i][1] }); b.classList.add('sent'); paint(d); loadActive(); }
      catch (e) { toast(errText(e)); b.disabled = false; }
    }));
    $('#simTransfer', el).onclick = async () => {
      try {
        const d = await call('POST', '/transfers/score', { client_id: cid(), amount: 300000, recipient: { value: 'KZ12 9KZT 0000 1234 5678' }, purpose: 'перевод', client_profile: { avg_transfer: 30000, balance: 520000, known_recipient: false } });
        $('#simTr', el).innerHTML = '<div class="card" style="margin-top:10px"><div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap">' + decTag(d.decision) + '<b>риск ' + d.risk_score + '</b></div><p>' + esc(d.recommended_action) + '</p><ul class="small muted" style="margin:8px 0 0;padding-left:18px">' +
          d.reasons.slice(0, 4).map((r) => '<li>' + esc(r.title) + '</li>').join('') + '</ul></div>';
      } catch (e) { toast(errText(e)); }
    };
    $('#simEnd', el).onclick = async () => { try { await call('POST', '/calls/events', { client_id: cid(), event: 'ended', source: 'sdk' }); toast('Звонок завершён — переводы снова в обычном режиме'); loadActive(); } catch (e) { toast(errText(e)); } };
    $('#simNew', el).onclick = () => { callId = 'call-' + Date.now().toString(36); $('#simClient', el).value = 'c-demo-' + Math.floor(Math.random() * 900 + 100); route(); };
  };

  function deliveryText(st) {
    if (st === 'delivered') return 'Тест доставлен: ваш сервер ответил 2xx';
    const m = /^failed_(\d+)$/.exec(st);
    if (m) return 'Не доставлено: ваш сервер ответил ' + m[1] + ' (нужен 2xx на POST)';
    return { failed_connect: 'Не доставлено: сервер не отвечает', failed_dns: 'Не доставлено: домен не найден', blocked_private_address: 'Внутренние адреса запрещены — нужен публичный https', sandbox_logged: 'Записано в журнал песочницы' }[st] || 'Результат доставки: ' + st;
  }
  const EVENTS = ['transfer.held', 'transfer.confirm_required', 'call.high_risk', 'call.ended', 'incident.created', 'stoplist.status_changed'];
  VIEWS.webhooks = async (el) => {
    const [hooks, dl] = await Promise.all([call('GET', '/webhooks'), call('GET', '/webhooks/deliveries?limit=20')]);
    el.innerHTML = '<p class="sub">NEXUS отправляет POST с подписью <code>X-Nexus-Signature</code> на ваш адрес. <a href="docs.html#wh-verify">Как проверить подпись</a>.</p>' +
      '<button class="btn primary" type="button" id="newHook">+ Добавить адрес</button>' +
      (hooks.items.length ? '<div class="list">' + hooks.items.map((h) =>
        '<div class="row"><div><div class="t">' + esc(h.url) + '</div><div class="s">' + h.events.map((e) => '<code>' + esc(e) + '</code>').join(' ') + ' · создан ' + fmtT(h.created) + '</div></div>' +
        '<div class="acts"><button class="btn sm" type="button" data-test="' + esc(h.id) + '">Отправить тест</button><button class="btn sm danger" type="button" data-del="' + esc(h.id) + '">Удалить</button></div></div>').join('') + '</div>'
        : '<div class="empty"><b>Нет подписок</b>Добавьте адрес своей системы, например <code>https://antifraud.yourbank.kz/nexus</code>.</div>') +
      '<h3 style="margin-top:28px">Последние доставки</h3>' +
      (dl.items.length ? '<div class="list">' + dl.items.map((d, i) =>
        '<div class="row"><div><div class="t"><code>' + esc(d.event) + '</code> → ' + esc(d.url) + '</div><div class="s">' + fmtT(d.created) + ' · ' +
        (d.status === 'delivered' ? '<span class="code-ok">доставлено</span>' : '<span class="code-err">' + esc(deliveryText(d.status)) + '</span>') + '</div></div>' +
        '<div class="acts"><button class="btn sm" type="button" data-show="' + i + '">Тело</button></div></div>').join('') + '</div>'
        : '<div class="empty">Доставок ещё не было. Нажмите «Отправить тест» у подписки.</div>');
    $('#newHook').onclick = () => modal('<h3>Новый вебхук</h3><form id="hf"><div class="field"><label for="hu">Адрес (https)</label><input id="hu" type="url" required placeholder="https://antifraud.yourbank.kz/nexus"></div>' +
      '<div class="field"><label>События</label><div class="checks">' + EVENTS.map((e) => '<label><input type="checkbox" value="' + e + '" checked>' + e + '</label>').join('') + '</div></div>' +
      '<div class="form-err" id="herr"></div><div class="foot"><button class="btn" type="button" data-close>Отмена</button><button class="btn primary" type="submit">Подписаться</button></div></form>', (m, close) => {
      m.querySelector('#hf').onsubmit = async (e) => {
        e.preventDefault();
        const ev = $$('.checks input:checked', m).map((c) => c.value);
        try {
          const h = await call('POST', '/webhooks', { url: m.querySelector('#hu').value.trim(), events: ev.length === EVENTS.length ? ['*'] : ev });
          close();
          modal('<h3>Подписка создана</h3><p class="muted">Секрет для проверки подписи — показывается один раз:</p><div class="secret-box"><div class="sv"><span>' + esc(h.secret) + '</span><button class="btn sm" type="button" data-cp>Копировать</button></div></div><div class="foot"><button class="btn primary" type="button" data-close>Готово</button></div>',
            (mm) => { mm.querySelector('[data-cp]').onclick = (ev2) => window.nxCopy(h.secret, ev2.target); });
          route();
        } catch (er) { m.querySelector('#herr').textContent = errText(er); }
      };
    });
    $$('[data-test]', el).forEach((b) => b.addEventListener('click', async () => {
      b.disabled = true;
      try { const d = await call('POST', '/webhooks/' + encodeURIComponent(b.dataset.test) + '/test', {}); const st = d.delivery ? d.delivery.status : 'нет данных'; toast(deliveryText(st)); route(); }
      catch (e) { toast(errText(e)); b.disabled = false; }
    }));
    $$('[data-del]', el).forEach((b) => b.addEventListener('click', async () => {
      if (!(await confirmBox('Удалить подписку?', 'События перестанут приходить на этот адрес.', 'Удалить', true))) return;
      try { await call('DELETE', '/webhooks/' + encodeURIComponent(b.dataset.del)); route(); } catch (e) { toast(errText(e)); }
    }));
    $$('[data-show]', el).forEach((b) => b.addEventListener('click', () => {
      const d = dl.items[+b.dataset.show];
      modal('<h3>Доставка ' + esc(d.id) + '</h3><div class="lbl">Заголовки</div><pre>' + esc(JSON.stringify(d.headers, null, 2)) + '</pre><div class="lbl">Тело</div><pre>' + esc(JSON.stringify(d.body, null, 2)) + '</pre><div class="foot"><button class="btn" type="button" data-close>Закрыть</button></div>');
    }));
  };

  VIEWS.logs = async (el) => {
    el.innerHTML = '<p class="sub">Запросы с ваших ключей в ' + (ENV === 'live' ? 'боевом' : 'тестовом') + ' окружении. Запросы самого кабинета сюда не попадают.</p>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center"><select id="lf" class="btn sm" aria-label="Фильтр"><option value="">Все запросы</option><option value="err">Только ошибки</option></select>' +
      '<label class="small muted" style="display:flex;gap:6px;align-items:center"><input type="checkbox" id="la" checked> автообновление</label></div><div id="lt"></div>';
    async function load() {
      const d = await acc('GET', '/requests?limit=150');
      const f = $('#lf', el); if (!f) return;
      const items = d.items.filter((r) => !f.value || r.status >= 400);
      $('#lt', el).innerHTML = items.length ? '<div class="card tbl-wrap" style="margin-top:12px;padding:6px"><table class="log"><tr><th>Время</th><th>Метод</th><th>Путь</th><th>Код</th><th>мс</th><th>Клиент</th><th>Ключ</th><th>request_id</th></tr>' +
        items.map((r) => '<tr><td>' + fmtT(r.at) + '</td><td>' + esc(r.method) + '</td><td class="p">' + esc(r.path) + '</td><td class="' + (r.status >= 400 ? 'code-err' : 'code-ok') + '">' + r.status + '</td><td>' + r.ms + '</td><td>' + esc(r.client_id || '—') + '</td><td>' + esc(r.key) + '</td><td>' + esc(r.id) + '</td></tr>').join('') + '</table></div>'
        : '<div class="empty"><b>Запросов пока нет</b>Отправьте запрос со своим ключом — он появится здесь через секунду.<div class="pre-wrap" style="text-align:left;margin-top:12px"><pre>' + esc(snippet(ENV === 'live' ? 'nx_live_…' : 'nx_test_…')) + '</pre></div></div>';
    }
    await load();
    $('#lf', el).onchange = load;
    timer = setInterval(() => { const a = $('#la', el); if (a && a.checked) load().catch(() => {}); }, 5000);
  };

  VIEWS.incidents = async (el) => {
    const d = await call('GET', '/incidents?limit=60');
    el.innerHTML = '<p class="sub">Удержанные переводы и звонки с высоким риском. То же приходит вебхуком <code>incident.created</code>.</p>' +
      (d.items.length ? '<div class="list">' + d.items.map((i) => {
        const x = i.data || {};
        return '<div class="row"><div><div class="t">' + esc(i.title) + '</div><div class="s">' + fmtT(i.created) + ' · клиент ' + esc(x.client_id || '—') + (x.amount ? ' · ' + fmtN(x.amount) + ' ₸' : '') + (x.risk_score != null ? ' · риск ' + x.risk_score : '') + (x.scheme ? ' · ' + esc(x.scheme) : '') + '</div></div><div class="acts"><span class="tag ' + (i.type === 'transfer_held' ? 'bad' : 'warn') + '">' + esc(i.type) + '</span></div></div>';
      }).join('') + '</div>' : '<div class="empty"><b>Инцидентов нет</b>Они появятся, когда NEXUS удержит перевод или заметит опасный звонок.</div>');
  };

  VIEWS.stoplist = async (el) => {
    const d = await call('GET', '/stoplist?limit=100');
    el.innerHTML = '<p class="sub">Реквизиты мошенников. Один источник — «на проверке», два независимых или две подписи аналитиков — удержание.</p>' +
      '<form class="card" id="sc" style="display:flex;gap:8px;flex-wrap:wrap;align-items:flex-end"><div class="field" style="flex:1;min-width:220px;margin:0"><label for="sv">Проверить реквизит</label><input id="sv" placeholder="IBAN, карта или телефон" required></div><button class="btn primary" type="submit">Проверить</button></form><div id="sr"></div>' +
      (d.items.length ? '<div class="list">' + d.items.map((r) => '<div class="row"><div><div class="t"><code>' + esc(r.value_masked) + '</code> · ' + esc(r.type) + '</div><div class="s">' + esc(r.status_label) + ' · источников: ' + r.independent_sources + ' · обновлено ' + fmtT(r.updated) + '</div></div><div class="acts">' + statusTag(r.status) + '</div></div>').join('') + '</div>'
        : '<div class="empty">Стоп-лист пуст.</div>');
    $('#sc', el).onsubmit = async (e) => {
      e.preventDefault();
      try {
        const r = await call('GET', '/stoplist/check?value=' + encodeURIComponent($('#sv', el).value));
        $('#sr', el).innerHTML = '<div class="callout' + (r.found ? ' warn' : '') + '"><b>' + esc(r.value_masked) + '</b> — ' + esc(r.action) + (r.entry ? ' ' + statusTag(r.entry.status) : '') + '</div>';
      } catch (er) { $('#sr', el).innerHTML = '<div class="callout warn">' + esc(errText(er)) + '</div>'; }
    };
  };

  const EXAMPLES = [
    ['POST', '/transfers/score', { client_id: 'c-1042', amount: 450000, recipient: { value: 'KZ33 9KZT 0031 7702 4419' }, purpose: 'на безопасный счёт' }],
    ['POST', '/calls/events', { client_id: 'c-3003', event: 'risk_update', risk_score: 82, scheme: 'Ложная служба безопасности банка', source: 'sdk' }],
    ['POST', '/messages/check', { text: 'Ваша карта заблокирована. Срочно назовите код из SMS', channel: 'sms', client_id: 'c-1042' }],
    ['GET', '/stoplist/check?value=%2B77472103318'],
    ['GET', '/clients/c-3003/call-state'],
  ];
  VIEWS.explorer = async (el) => {
    el.innerHTML = '<p class="sub">Запросы от имени кабинета в ' + (ENV === 'live' ? '<b>боевое</b>' : 'тестовое') + ' окружение — без ключа. В своей системе используйте ключ и подпись.</p>' +
      '<div class="console card"><div class="presets">' + EXAMPLES.map((x, i) => '<button type="button" data-ex="' + i + '">' + x[0] + ' ' + esc(x[1].split('?')[0]) + '</button>').join('') + '</div>' +
      '<div class="req-line"><select id="em" aria-label="Метод"><option>POST</option><option>GET</option><option>DELETE</option></select><span class="base">/v1</span><input id="ep" aria-label="Путь" value="/transfers/score"><button class="btn primary" type="button" id="es">Отправить</button></div>' +
      '<div class="two"><div><div class="lbl">Тело (JSON)</div><textarea id="eb" spellcheck="false" aria-label="Тело"></textarea></div><div><div class="lbl">Ответ <span class="status" id="est"></span></div><pre class="out" id="eo">—</pre></div></div></div>';
    const pick = (i) => { const x = EXAMPLES[i]; $('#em', el).value = x[0]; $('#ep', el).value = x[1]; $('#eb', el).value = x[2] ? JSON.stringify(x[2], null, 2) : ''; $$('[data-ex]', el).forEach((b) => b.classList.toggle('on', +b.dataset.ex === i)); };
    $$('[data-ex]', el).forEach((b) => b.addEventListener('click', () => pick(+b.dataset.ex))); pick(0);
    $('#es', el).onclick = async () => {
      const m = $('#em', el).value; let p = $('#ep', el).value.trim(); if (!p.startsWith('/')) p = '/' + p;
      const body = $('#eb', el).value.trim();
      if (m !== 'GET' && body) { try { JSON.parse(body); } catch (e) { $('#est', el).className = 'status err'; $('#est', el).textContent = 'JSON'; $('#eo', el).textContent = 'Тело — не JSON: ' + e.message; return; } }
      const t0 = performance.now();
      const h = { 'X-Nexus-Console': '1', 'X-Nexus-Env': ENV };
      if (m !== 'GET') h['Content-Type'] = 'application/json';
      try {
        const r = await fetch('v1' + p, { method: m, headers: h, credentials: 'same-origin', body: m === 'GET' ? undefined : (body || '{}') });
        const txt = await r.text();
        $('#est', el).className = 'status ' + (r.ok ? 'ok' : 'err'); $('#est', el).textContent = r.status + ' · ' + Math.round(performance.now() - t0) + ' мс';
        try { $('#eo', el).textContent = JSON.stringify(JSON.parse(txt), null, 2); } catch (e) { $('#eo', el).textContent = txt; }
      } catch (e) { $('#eo', el).textContent = 'Запрос не дошёл: ' + e.message; }
    };
  };

  VIEWS.settings = async (el) => {
    el.innerHTML = '<div class="grid-2" style="margin-top:0"><form class="card" id="pf"><b>Профиль организации</b><div style="margin-top:12px"></div>' +
      '<div class="field"><label for="po">Организация</label><input id="po" maxlength="120" value="' + esc(ME.org) + '"></div>' +
      '<div class="field"><label for="pn">Ваше имя</label><input id="pn" maxlength="80" value="' + esc(ME.name) + '"></div>' +
      '<div class="field"><label>Почта</label><input value="' + esc(ME.email) + '" disabled></div>' +
      '<p class="small muted">ID аккаунта: <code>' + esc(ME.id) + '</code> · тариф: ' + esc(ME.plan === 'pilot' ? 'тест и пилот' : ME.plan) + ' · с ' + fmtT(ME.created) + '</p>' +
      '<button class="btn primary" type="submit">Сохранить</button></form>' +
      '<div class="card"><b>Тестовые данные</b><p>Вернуть тестовое окружение к исходным демо-данным: стоп-лист, переводы, звонки, инциденты и вебхуки будут удалены.</p><button class="btn danger" type="button" id="rst" style="margin-top:12px">Сбросить тестовое окружение</button>' +
      '<div style="border-top:1px solid var(--line);margin:18px 0"></div><b>Сессия</b><p>Вы вошли как ' + esc(ME.email) + '.</p><button class="btn" type="button" id="out" style="margin-top:12px">Выйти</button></div></div>';
    $('#pf', el).onsubmit = async (e) => {
      e.preventDefault();
      try { const d = await acc('POST', '/me', { org: $('#po', el).value, name: $('#pn', el).value }); ME = d.account; $('#sideOrg').textContent = ME.org; toast('Сохранено'); } catch (er) { toast(errText(er)); }
    };
    $('#rst', el).onclick = async () => {
      if (!(await confirmBox('Сбросить тестовое окружение?', 'Удалятся тестовые переводы, звонки, инциденты, вебхуки и стоп-лист. Боевое окружение и ключи не затрагиваются.', 'Сбросить', true))) return;
      const prev = ENV; ENV = 'test';
      try { await call('POST', '/sandbox/reset', {}); toast('Тестовое окружение сброшено'); } catch (er) { toast(errText(er)); }
      ENV = prev;
    };
    $('#out', el).onclick = async () => { try { await acc('POST', '/logout', {}); } catch (e) { /* ignore */ } ME = null; showAuth('login'); };
  };

  /* ---------- старт ---------- */
  (async function boot() {
    try { const d = await acc('GET', '/me'); ME = d.account; enterApp(); }
    catch (e) { showAuth(location.hash === '#signup' ? 'signup' : 'login'); }
  })();
})();
