/* NEXUS AI · stoplist-remote.js — общий стоп-лист на сервере (Bank API, bank-api/v1).
   Раньше стоп-лист жил только в localStorage этого браузера: счёт, который выманила приманка у одного клиента,
   не видел никто другой. Теперь:
   1) реквизит, извлечённый на этом устройстве (приманка, защита звонка, проверка сообщения), уходит на сервер
      POST /stoplist/reports — сервер хранит только HMAC-хеш и маску;
   2) перед переводом новому получателю приложение спрашивает GET /stoplist/check и кладёт ответ в локальный кэш
      (NX.iocs.mergeRemote), дальше работает прежняя проверка NX.scoreTransfer.
   Ключ nx_pub_client_2026 — публикуемый: сервер разрешает ему только эти два метода и считает источник по IP,
   поэтому один человек не может сам поднять статус чужого счёта. Без сети остаётся локальный кэш (офлайн-режим).
   Адрес API: <meta name="nexus-stoplist-api" content="...">; на localhost — /bank-api/v1 того же сервера,
   иначе https://itudron.ru/bank-api/v1 */
(function () {
  'use strict';
  const NX = window.NX;
  if (!NX || !NX.iocs || !NX.bus) return;

  const meta = document.querySelector('meta[name="nexus-stoplist-api"]');
  const local = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
  const BASE = ((meta && meta.content) || (local ? location.origin + '/bank-api/v1' : 'https://itudron.ru/bank-api/v1')).replace(/\/+$/, '');
  const KEY = 'nx_pub_client_2026';
  const TIMEOUT_MS = 2500;
  const CACHE_MS = 30000;
  const KINDS = { iban: 1, card: 1, phone: 1 };
  const SERVER_LABEL = 'Общий стоп-лист NEXUS';
  const NOT_REPORTED = [SERVER_LABEL, 'База дропов банка', 'Граф связей'];

  const cache = new Map(); // 'kind:value' → {t, entry}
  const state = { online: null, lastError: '', checks: 0, reports: 0 };

  function url(route, qs) {
    return BASE + '/index.php?route=' + route + (qs ? '&' + qs : '');
  }
  function call(method, route, qs, body) {
    const ctl = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = setTimeout(() => { if (ctl) ctl.abort(); }, TIMEOUT_MS);
    return fetch(url(route, qs), {
      method, cache: 'no-store', signal: ctl ? ctl.signal : undefined,
      headers: Object.assign({ Authorization: 'Bearer ' + KEY }, body ? { 'Content-Type': 'application/json' } : {}),
      body: body ? JSON.stringify(body) : undefined,
    }).then((r) => r.json().then((j) => {
      if (!r.ok || !j || !j.ok) throw new Error((j && j.error && j.error.code) || 'http_' + r.status);
      state.online = true;
      return j.data;
    })).catch((e) => {
      state.online = false; state.lastError = String(e && e.message || e);
      throw e;
    }).finally(() => clearTimeout(timer));
  }

  // реквизит → запись сервера (entry) или null; при ошибке сети — undefined (неизвестно, работаем по кэшу)
  function check(kind, value) {
    const v = NX.normIoc(kind, value);
    if (!v || !KINDS[kind]) return Promise.resolve(null);
    const ck = kind + ':' + v;
    const hit = cache.get(ck);
    if (hit && Date.now() - hit.t < CACHE_MS) {
      if (hit.entry) NX.iocs.mergeRemote(kind, v, hit.entry); // локальный кэш могли очистить — возвращаем запись
      return Promise.resolve(hit.entry);
    }
    state.checks++;
    return call('GET', '/stoplist/check', 'type=' + encodeURIComponent(kind) + '&value=' + encodeURIComponent(v))
      .then((d) => {
        const entry = d && d.found ? d.entry : null;
        cache.set(ck, { t: Date.now(), entry });
        if (entry) NX.iocs.mergeRemote(kind, v, entry);
        return entry;
      })
      .catch(() => undefined);
  }

  // все реквизиты из текста (номер получателя): Promise<[{kind, value, entry}]>
  function ensure(text) {
    const found = (NX.extractIocs(String(text || '')) || []).filter((x) => KINDS[x.kind]);
    return Promise.all(found.map((x) => check(x.kind, x.value).then((entry) => ({ kind: x.kind, value: x.value, entry }))));
  }

  function report(kind, value, source) {
    const v = NX.normIoc(kind, value);
    if (!v || !KINDS[kind]) return Promise.resolve(null);
    state.reports++;
    cache.delete(kind + ':' + v);
    return call('POST', '/stoplist/reports', '', { type: kind, value: v, source, comment: 'Приложение NEXUS' })
      .then((d) => {
        const entry = d && d.entry;
        if (entry) NX.iocs.mergeRemote(kind, v, entry);
        return entry || null;
      })
      .catch(() => null);
  }

  // новые реквизиты, найденные НА ЭТОМ устройстве, — в общий стоп-лист.
  // События из других вкладок (local=false) и записи, пришедшие с сервера, не отправляем повторно.
  NX.bus.on((msg, local) => {
    if (!local || !msg || msg.type !== 'ioc' || msg.muted) return;
    const p = msg.payload || {};
    if (p.remote || NOT_REPORTED.indexOf(p.source) >= 0) return;
    const source = p.source === 'NEXUS Decoy' ? 'decoy' : 'client_report';
    (p.items || []).forEach((it) => { if (it && KINDS[it.kind] && !it.mule) report(it.kind, it.value, source); });
  });

  NX.remoteStop = { check, ensure, report, state, base: BASE };
})();
