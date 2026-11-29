/* NEXUS Bank API — консоль песочницы на странице для банков */
(function () {
  'use strict';
  const KEY = 'nx_test_sandbox_2026';
  const BASE = 'v1';
  const $ = (s) => document.querySelector(s);
  const j = (o) => JSON.stringify(o, null, 2);

  const PRESETS = [
    { label: 'Перевод на счёт из стоп-листа', method: 'POST', path: '/transfers/score', body: {
      client_id: 'c-1042', amount: 450000, recipient: { value: 'KZ33 9KZT 0031 7702 4419' }, purpose: 'на безопасный счёт', channel: 'mobile',
      client_profile: { avg_transfer: 35000, balance: 610000, known_recipient: false } } },
    { label: 'Обычный перевод', method: 'POST', path: '/transfers/score', body: {
      client_id: 'c-2001', amount: 12000, recipient: { type: 'phone', value: '+7 701 555 12 34' }, purpose: 'за обед', channel: 'mobile',
      client_profile: { avg_transfer: 15000, balance: 250000, known_recipient: true } } },
    { label: 'Сигнал: опасный звонок', method: 'POST', path: '/calls/events', body: {
      client_id: 'c-3003', event: 'risk_update', risk_score: 82, scheme: 'Ложная служба безопасности банка' } },
    { label: '…и перевод во время звонка', method: 'POST', path: '/transfers/score', body: {
      client_id: 'c-3003', amount: 300000, recipient: { value: 'KZ12 9KZT 0000 1234 5678' }, channel: 'mobile' } },
    { label: 'Звонок: фраза мошенника', method: 'POST', path: '/calls/transcript', body: {
      client_id: 'c-5005', call_id: 'call-1', speaker: 'caller', text: 'Здравствуйте, служба безопасности банка. По вашей карте подозрительная операция, карта будет заблокирована.' } },
    { label: '…он диктует счёт', method: 'POST', path: '/calls/transcript', body: {
      client_id: 'c-5005', call_id: 'call-1', speaker: 'caller', text: 'Срочно переведите все деньги на безопасный счёт KZ12 9KZT 0000 1234 5678 и назовите код из SMS.' } },
    { label: 'Кто сейчас на звонке', method: 'GET', path: '/calls/active', body: null },
    { label: 'Проверить реквизит', method: 'GET', path: '/stoplist/check?value=%2B77472103318', body: null },
    { label: 'Сообщить о реквизите', method: 'POST', path: '/stoplist/reports', body: {
      value: '+7 705 000 11 22', source: 'decoy', reporter_id: 'client-77', comment: 'Назвал номер роботу-приманке' } },
    { label: 'Проверить WhatsApp', method: 'POST', path: '/messages/check', body: {
      text: 'Здравствуйте, это служба безопасности банка. Ваша карта заблокирована. Срочно переведите остаток на защищённый счёт KZ33 9KZT 0031 7702 4419 и назовите код из SMS.',
      channel: 'whatsapp', client_id: 'c-1042' } },
    { label: 'Инциденты', method: 'GET', path: '/incidents?limit=5', body: null },
    { label: 'Подписать вебхук', method: 'POST', path: '/webhooks', body: { url: 'https://antifraud.yourbank.kz/nexus', events: ['transfer.held', 'call.high_risk'] } },
    { label: 'Доставки вебхуков', method: 'GET', path: '/webhooks/deliveries?limit=3', body: null },
  ];

  const box = $('#presets');
  const mEl = $('#cMethod'), pEl = $('#cPath'), bEl = $('#cBody'), out = $('#cOut'), st = $('#cStatus'), curl = $('#cCurl');
  function curlFor() {
    const url = location.origin + location.pathname.replace(/[^/]*$/, '') + BASE + pEl.value;
    let c = 'curl -X ' + mEl.value + " '" + url + "' \\\n  -H 'Authorization: Bearer " + KEY + "'";
    if (mEl.value === 'POST') c += " \\\n  -H 'Content-Type: application/json' \\\n  -d '" + (bEl.value || '{}').replace(/'/g, "'\\''") + "'";
    curl.textContent = c;
  }
  function pick(p, btn) {
    mEl.value = p.method; pEl.value = p.path; bEl.value = p.body ? j(p.body) : '';
    bEl.disabled = p.method !== 'POST';
    box.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b === btn));
    curlFor();
  }
  PRESETS.forEach((p, i) => {
    const b = document.createElement('button');
    b.type = 'button'; b.textContent = p.label;
    b.onclick = () => pick(p, b);
    box.appendChild(b);
    if (i === 0) pick(p, b);
  });
  [mEl, pEl, bEl].forEach((el) => el.addEventListener('input', () => { bEl.disabled = mEl.value !== 'POST'; curlFor(); }));

  async function send(method, path, bodyText) {
    st.className = 'status'; st.textContent = '…'; out.textContent = 'Отправляю…';
    const opt = { method, headers: { Authorization: 'Bearer ' + KEY } };
    if (method === 'POST') {
      try { JSON.parse(bodyText || '{}'); } catch (e) { st.className = 'status err'; st.textContent = 'JSON'; out.textContent = 'Тело запроса — не JSON: ' + e.message; return; }
      opt.headers['Content-Type'] = 'application/json';
      opt.body = bodyText || '{}';
    }
    const t0 = performance.now();
    try {
      const r = await fetch(BASE + path, opt);
      const txt = await r.text();
      const ms = Math.round(performance.now() - t0);
      st.className = 'status ' + (r.ok ? 'ok' : 'err');
      st.textContent = r.status + ' · ' + ms + ' мс';
      try { out.textContent = j(JSON.parse(txt)); } catch (e) { out.textContent = txt; }
    } catch (e) {
      st.className = 'status err'; st.textContent = 'сеть'; out.textContent = 'Запрос не дошёл: ' + e.message;
    }
  }
  $('#cSend').onclick = () => send(mEl.value, pEl.value.startsWith('/') ? pEl.value : '/' + pEl.value, bEl.value);
  $('#cReset').onclick = () => send('POST', '/sandbox/reset', '{}');

})();
