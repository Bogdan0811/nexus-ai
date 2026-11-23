/* =====================================================================
   [bcc] NEXUS Банк · демо — слой синхронизации единого интерфейса с сервером (PHP + MySQL).
   Подключается сразу после core.js на client.html и bank.html (перед client.js / bank.js).

   Интерфейс — тот же, что на основном сайте (client.js, bank.js и модули без изменений, кроме
   маленьких хуков с пометкой // [bcc]). Этот файл:
   · проверяет вход (api ?action=me): клиент → client.html, аналитик → bank.html, иначе → login.html;
   · кабинет клиента: NX.state.user (имя, телефон, IBAN, карта, баланс), история операций, «Близкие»,
     последние получатели — из ?action=state; общий стоп-лист (?action=stoplist) зеркалируется в NX.iocs;
     перевод → transfer / transfer_confirm / transfer_cancel (решение сервера показывает обычный UI перевода);
     «Сообщить в банк» → check_message + report_message; «Близкие» → contact_add / contact_remove /
     guardian_decide; кредитный замок → credit_lock / credit_apply; помощник → ai_chat;
     обращения модулей (NX.inbox.push) → incident_push; состояние модулей без своего API (правила,
     «Карты для магазинов», «Безопасная сделка», «Не стань дропом» …) → user_state (до 200 КБ, по аккаунту);
   · панель банка: an_dashboard / an_stoplist / an_users / an_audit, действия аналитика → an_* (см. bank.js);
   · вместо BroadcastChannel между пользователями — опрос сервера каждые 10 с и при возврате на вкладку.
   Финансовая правда (баланс, переводы, стоп-лист) — всегда на сервере.
   В режиме сцены (?embed=1 — stage.html) слой выключен: client.html / bank.html работают как на основном
   сайте, на демо-данных в localStorage.
   ===================================================================== */
(function () {
  'use strict';
  const NX = window.NX;
  const A = window.NXBCC;
  if (!NX || !A) return;

  const PAGE = /bank\.html$/i.test(window.location.pathname) ? 'bank' : 'client';
  const FLAGS = NX.flags || {};
  const STAMP = 'nexus_ai_bcc_stamp'; // чей кабинет лежит в localStorage (id пользователя); префикс nexus_ai_ — сброс демо его стирает
  const USTATE_AT = 'nexus_ai_bcc_ustate_at'; // updated_at сохранённого на сервере состояния модулей, которое лежит в этом браузере
  const IOC_KEY = (NX.KEYS && NX.KEYS.iocs) || 'nexus_ai_iocs_v1';
  const STATE_KEY = (NX.KEYS && NX.KEYS.state) || 'nexus_ai_state_v1';
  // ключи модулей кабинета, которые следуют за аккаунтом (user_state); стоп-лист, входящие банка и шина — нет
  const PERSIST = ['nexus_ai_constitution_v1', 'nexus_ai_creditlock_v1', 'nexus_ai_leak_v1', 'nexus_ai_muleexit_v1', 'nexus_ai_recover_v1', 'nexus_ai_safedeal_v1', 'nexus_ai_consent', 'nexus_ai_consent_asked', 'nexus_ai_last_why'];
  const POLL_MS = 10000;
  const esc = (s) => NX.esc(s);
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));

  const ls = {
    get(k) { try { return window.localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { window.localStorage.setItem(k, v); return true; } catch (e) { return false; } },
    del(k) { try { window.localStorage.removeItem(k); } catch (e) { /* ignore */ } },
  };
  function clearLocal() {
    try {
      const ks = [];
      for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && k.indexOf('nexus_ai_') === 0) ks.push(k); }
      ks.forEach((k) => localStorage.removeItem(k));
    } catch (e) { /* ignore */ }
    try { sessionStorage.clear(); } catch (e) { /* ignore */ }
  }
  function unboot() {
    document.documentElement.classList.remove('bcc-wait');
    const b = document.getElementById('bccBoot'); if (b) b.remove();
  }
  function bootMsg(html) { const m = document.getElementById('bccBootMsg'); if (m) m.innerHTML = html; }

  /* ---------------- сцена (?embed=1): чистое демо, как на основном сайте ---------------- */
  if (FLAGS.embed) {
    // в этом браузере лежит кэш настоящего кабинета или зеркало серверного стоп-листа — сцене нужны демо-данные
    const hasReal = !!ls.get(STAMP) || /"srv":true/.test(ls.get(IOC_KEY) || '');
    if (hasReal) {
      clearLocal();
      try { NX.reloadState(); } catch (e) { /* ignore */ }
    }
    unboot();
    return;
  }

  const bcc = NX.bcc = { page: PAGE, api: A.api, me: null, ready: false, skew: 0 };
  const loginUrl = () => 'login.html?' + (PAGE === 'bank' ? 'role=analyst&' : '') + 'next=' + encodeURIComponent(window.location.pathname.split('/').pop() + window.location.search + window.location.hash);
  const ts = (s) => A.parseTs(s, bcc.skew);
  const toastErr = (title, e) => NX.toast(title, (e && e.message) || 'Ошибка сервера', 'warn', 'info');
  function goLogin() { clearLocal(); window.location.replace(loginUrl()); }
  function isAuthErr(e) { return e && (e.code === 'auth' || e.code === 'role' || e.status === 401); }

  /* ================= общий стоп-лист → NX.iocs ================= */
  const ACTIVE = { suspected: 1, corroborated: 1, confirmed: 1 };
  const YEAR = 365 * 86400000;
  function iocRecord(it, withHistory) {
    const now = Date.now();
    const first = ts(it.first_seen) || now;
    const changed = ts(it.updated_at) || first;
    const sources = Array.isArray(it.sources) && it.sources.length ? it.sources.map(String) : ['NEXUS Банк'];
    const indep = Math.max(1, Number(it.independent) || sources.length);
    // независимость источников считает сервер (один клиент = один источник); для NX.iocs — по одной «сессии» на источник
    const srcMeta = sources.map((s, i) => ({ source: s, session: '', client: 'srv' + i }));
    for (let i = sources.length; i < indep; i++) srcMeta.push({ source: sources[sources.length - 1], session: '', client: 'srv' + i });
    const st = it.status === 'revoked' ? 'revoked' : (ACTIVE[it.status] ? it.status : 'suspected');
    const rec = {
      id: 'srv_ioc_' + it.id, srv: true, srvId: Number(it.id), kind: it.kind, value: it.value, raw: it.display || it.value,
      status: st, alpha: st === 'confirmed' ? 9 : st === 'corroborated' ? 4 : 1, beta: st === 'revoked' ? 13 : 3,
      sources, source: sources[0], signals: [], srcMeta,
      ts: first, firstSeen: first, lastSeen: ts(it.last_seen) || changed, lastChange: changed,
      // у сервера нет срока проверки: запись действует, пока её не снимет аналитик
      ttl: YEAR, expiresAt: now + YEAR,
      history: [], mine: !!it.mine,
    };
    rec.conf = Math.round((rec.alpha / (rec.alpha + rec.beta)) * 100) / 100;
    if (it.held && it.hold_until) rec.hold = { by: it.sign1 ? 'Аналитик ' + it.sign1 : 'Аналитик NEXUS Банка', why: 'Первая подпись аналитика: удержание 72 ч', at: changed, until: ts(it.hold_until) };
    if (it.status === 'revoked') rec.revokedAt = changed;
    if (withHistory && Array.isArray(it.history)) {
      rec.history = it.history.map((h) => ({ ts: ts(h.created_at), action: h.action === 'corroborate' ? 'corroborate' : h.action, from: h.from_status || '', by: h.by_label || 'NEXUS Банк', why: h.why || '' }));
    } else {
      rec.history = [{ ts: first, action: 'suspected', by: sources[0], why: 'Запись общего стоп-листа NEXUS Банка' }];
      if (st !== 'suspected') rec.history.push({ ts: changed, action: st, by: 'NEXUS Банк', why: it.status_label || '' });
    }
    return rec;
  }
  // серверные записи заменяют всё «srv»; локальные (приманка, демо-модули) остаются, если сервер о них не знает
  function mirrorIocs(items, withHistory) {
    let local = [];
    try { local = JSON.parse(ls.get(IOC_KEY) || '[]'); } catch (e) { local = []; }
    if (!Array.isArray(local)) local = [];
    const srv = (items || []).filter((x) => x && x.kind && x.value).map((x) => iocRecord(x, withHistory));
    const keys = new Set(srv.map((r) => r.kind + ':' + r.value));
    const prev = new Map(local.filter((r) => r && r.srv).map((r) => [r.kind + ':' + r.value, r]));
    const keep = local.filter((r) => r && !r.srv && !keys.has(r.kind + ':' + r.value));
    ls.set(IOC_KEY, JSON.stringify(srv.concat(keep).slice(0, 300)));
    const fresh = srv.filter((r) => !prev.has(r.kind + ':' + r.value));
    const changed = srv.filter((r) => { const p = prev.get(r.kind + ':' + r.value); return p && (p.status !== r.status || !!p.hold !== !!r.hold); });
    return { fresh, changed, all: srv };
  }
  bcc.srvIoc = function (kind, value) {
    try { const r = NX.iocs.find(kind, value); return r && r.srv ? r : null; } catch (e) { return null; }
  };

  /* ================= вход, заслонка, опрос ================= */
  async function start() {
    let me;
    try { me = await A.api('me', undefined, { timeout: 12000 }); } catch (e) {
      bootMsg('Нет связи с сервером NEXUS Банка. <a href="' + esc(window.location.pathname.split('/').pop()) + '">Повторить</a>');
      return;
    }
    const need = PAGE === 'bank' ? 'analyst' : 'client';
    if (!me || !me.user || me.user.role !== need) { goLogin(); return; }
    bcc.me = me.user;
    if (PAGE === 'client' && ls.get(STAMP) === String(me.user.id)) {
      // правила и модули меняли на другом устройстве — перезагружаем кабинет с сервера
      try {
        const us = await A.api('user_state', undefined, { timeout: 8000 });
        if (us && us.updated_at && us.updated_at !== (ls.get(USTATE_AT) || '')) ls.del(STAMP);
      } catch (e) { if (isAuthErr(e)) { goLogin(); return; } }
    }
    if (PAGE === 'client' && ls.get(STAMP) !== String(me.user.id)) {
      bootMsg('Загружаем ваш кабинет с сервера…');
      try { await bootstrapClient(me.user); } catch (e) {
        if (isAuthErr(e)) { goLogin(); return; }
        bootMsg('Не удалось загрузить кабинет: ' + esc(e.message) + '. <a href="client.html">Повторить</a>');
        return;
      }
      window.location.reload();
      return;
    }
    unboot();
    bcc.ready = true;
    try { mountChrome(); } catch (e) { console.error('[bcc] chrome', e); }
    pull(true);
    setInterval(() => { if (!document.hidden) pull(false); }, POLL_MS);
    window.addEventListener('focus', () => pull(false));
    document.addEventListener('visibilitychange', () => { if (!document.hidden) pull(false); });
  }
  let pulling = null;
  function pull(initial) {
    if (pulling) return pulling;
    const job = PAGE === 'bank' ? pullBank(initial) : pullClient(initial);
    pulling = job.then(() => setConn(true), (e) => {
      if (isAuthErr(e)) { NX.toast('Сессия завершилась', 'Войдите снова', 'warn', 'lock'); setTimeout(goLogin, 1200); return; }
      setConn(false);
      console.warn('[bcc] pull', e && e.message);
    }).then(() => { pulling = null; });
    return pulling;
  }
  bcc.pull = () => pull(false);
  let online = true;
  function setConn(ok) {
    if (ok === online) return;
    online = ok;
    $$('[data-bcc-conn]').forEach((el) => { el.classList.toggle('off', !ok); el.textContent = ok ? 'сервер' : 'нет связи'; });
    if (!ok) NX.toast('Нет связи с сервером', 'Данные обновятся, когда связь появится', 'warn', 'info');
  }
  function logout() {
    const done = () => { clearLocal(); window.location.replace(PAGE === 'bank' ? 'login.html?role=analyst' : 'login.html'); };
    const go = () => A.api('logout', {}).then(done, done);
    if (PAGE === 'client') pushNow().then(go, go); else go();
  }
  bcc.logout = logout;

  /* =====================================================================
     КАБИНЕТ КЛИЕНТА
     ===================================================================== */
  const KNOWN = NX.KNOWN_RECIPIENTS;
  const KNOWN_DEMO = Array.isArray(KNOWN) ? KNOWN.slice() : []; // seedState() основного сайта опирается на демо-получателей
  function applyRecipients(list) {
    if (!Array.isArray(KNOWN)) return;
    const next = (Array.isArray(list) ? list : []).slice(0, 6).map((r, i) => ({ id: 'srvr_' + i, name: String(r.label || r.display || 'Получатель'), account: String(r.display || r.value || ''), relation: 'вы уже переводили', srv: true }));
    KNOWN.splice(0, KNOWN.length, ...next);
  }
  function freshState() {
    const cur = KNOWN.slice();
    KNOWN.splice(0, KNOWN.length, ...KNOWN_DEMO);
    let s;
    try { s = NX.seedState(); } finally { KNOWN.splice(0, KNOWN.length, ...cur); }
    s.transactions = [];
    s.family = [];
    s.scans = 0;
    s.user.savings = 0;
    s.events = [{ id: NX.uid('ev'), ts: Date.now(), type: 'login', source: 'Cyber Security', severity: 'low', title: 'Вход в кабинет NEXUS Банка', details: 'Счёт и операции загружены с сервера' }];
    return s;
  }
  const initials = (n) => String(n || '').trim().split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w.charAt(0).toUpperCase()).join('') || '•';
  // история операций сервера → NX.state.transactions (формат основного сайта)
  function mapLedger(rows, old) {
    const extra = new Map();
    (old || []).forEach((t) => { if (t && t.transferId && !extra.has(t.transferId)) extra.set(t.transferId, t); });
    const out = [];
    (rows || []).forEach((r) => {
      if (r.kind === 'refund') return; // возврат показывает сама удержанная операция («отменён»)
      const t = { id: 'srv_l' + r.id, ts: ts(r.created_at), merchant: r.title || r.note || 'Операция', amount: Number(r.amount) || 0, srv: true, transferId: r.transfer_id || null };
      if (r.score != null) t.risk = r.score;
      if (r.kind === 'opening') Object.assign(t, { category: 'Доход', type: 'income', merchant: 'Стартовый демо-баланс NEXUS Банка' });
      else if (r.kind === 'in') Object.assign(t, { category: 'Переводы', type: 'income' });
      else if (r.kind === 'out') Object.assign(t, { category: 'Переводы', type: 'transfer' });
      else if (r.kind === 'hold') {
        const s = r.transfer_status;
        if (s === 'held') Object.assign(t, { category: 'Переводы', type: 'transfer_blocked', status: 'blocked' });
        else if (s === 'done') Object.assign(t, { category: 'Переводы', type: 'transfer', status: 'released' });
        else Object.assign(t, { category: 'Переводы', type: 'transfer_cancelled', status: 'cancelled' });
      } else Object.assign(t, { category: 'Переводы', type: 'transfer' });
      const x = t.transferId ? extra.get(t.transferId) : null;
      if (x) ['why', 'dnaTier', 'guardianApproved', 'recipient'].forEach((k) => { if (x[k] !== undefined && t[k] === undefined) t[k] = x[k]; });
      out.push(t);
    });
    return out.sort((a, b) => b.ts - a.ts);
  }
  function applyState(state, st) {
    if (!state || !st || !st.user || !st.account) return;
    bcc.skew = Date.now() - A.parseTs(st.server_time, 0);
    const u = st.user, a = st.account;
    state.user = Object.assign({}, state.user || {}, {
      name: u.name, short: String(u.name || '').split(/\s+/)[0] || u.name, phone: u.phone_fmt || u.phone,
      iban: a.iban_fmt, card: a.card_masked, cardFull: a.card_fmt, balance: Number(a.balance) || 0, savings: 0,
    });
    state.transactions = mapLedger(st.ledger, state.transactions);
    // «Кого защищаю я» — клиенты, которые добавили вас доверенным лицом
    const oldFam = new Map((state.family || []).map((f) => [f.id, f]));
    const reqs = st.guardian_requests || [];
    state.family = (st.trusted_by || []).map((t) => {
      const id = 'srvb_' + t.id, p = oldFam.get(id) || {};
      return { id, name: t.name, relation: 'Добавил(а) вас доверенным лицом · NEXUS Банк', phone: 'реквизиты скрыты', protected: p.protected !== undefined ? p.protected : true, limit: p.limit || 100000, alerts: reqs.filter((q) => q.who === t.name).length, guardian: true, srv: true };
    });
    state.bccRecipients = st.recipients || [];
    applyRecipients(state.bccRecipients);
    state.bcc = { contacts: st.contacts || [], trustedBy: st.trusted_by || [], requests: reqs, transfers: st.transfers || [], credit: st.credit || null, checks: st.checks || [], account: { iban: a.iban_fmt, card: a.card_masked, phone: u.phone_fmt } };
  }
  async function bootstrapClient(user) {
    clearLocal();
    const [st, us, sl] = await Promise.all([
      A.api('state'),
      A.api('user_state').catch(() => ({ data: null })), // таблицы нет (миграция не выполнена) — начнём с чистого кабинета
      A.api('stoplist').catch(() => ({ items: [] })),
    ]);
    const blob = us && us.data && typeof us.data === 'object' ? us.data : null;
    const base = freshState();
    const state = blob && blob.state && blob.state.version === 2 ? Object.assign(base, blob.state, { user: Object.assign(base.user, (blob.state.user || {})) }) : base;
    if (!Array.isArray(state.events)) state.events = base.events;
    applyState(state, st);
    ls.set(STATE_KEY, JSON.stringify(state));
    if (blob && blob.keys && typeof blob.keys === 'object') PERSIST.forEach((k) => { if (typeof blob.keys[k] === 'string') ls.set(k, blob.keys[k]); });
    mirrorIocs(sl && sl.items, false);
    ls.set(USTATE_AT, (us && us.updated_at) || '');
    ls.set(STAMP, String(user.id));
  }

  /* ---------- сохранение состояния модулей на сервер (user_state) ---------- */
  let lastBlob = '';
  let pushTimer = null;
  function makeBlob() {
    const st = NX.state || {};
    const s = Object.assign({}, st);
    delete s.transactions; delete s.bcc; delete s.bccRecipients;
    s.user = { cardBlocked: !!(st.user && st.user.cardBlocked), iin: st.user && st.user.iin };
    s.events = (st.events || []).slice(0, 120);
    const keys = {};
    PERSIST.forEach((k) => { const v = ls.get(k); if (v != null) keys[k] = v; });
    return { v: 1, state: s, keys };
  }
  const byteLen = (str) => { try { return new Blob([str]).size; } catch (e) { return str.length * 2; } };
  function canPush() { return PAGE === 'client' && bcc.ready && bcc.me && ls.get(STAMP) === String(bcc.me.id) && !(NX.isResetting && NX.isResetting()); }
  function pushNow(keepalive) {
    if (!canPush()) return Promise.resolve(false);
    let b = makeBlob();
    let json = JSON.stringify(b);
    if (json === lastBlob) return Promise.resolve(false);
    if (byteLen(json) > 190000) { b.state.events = b.state.events.slice(0, 30); json = JSON.stringify(b); }
    if (byteLen(json) > 190000) { console.warn('[bcc] состояние кабинета больше 190 КБ — не сохраняется на сервере'); return Promise.resolve(false); }
    const sent = json;
    return A.api('user_state_save', { data: b }, { keepalive: !!keepalive && byteLen(json) < 60000 })
      .then((d) => { lastBlob = sent; if (d && d.updated_at) ls.set(USTATE_AT, d.updated_at); return true; }, (e) => { console.warn('[bcc] user_state_save', e && e.message); return false; });
  }
  function schedulePush() { clearTimeout(pushTimer); pushTimer = setTimeout(() => pushNow(false), 4000); }

  /* ---------- синхронизация кабинета ---------- */
  const seenTransfers = new Map(); // id → status
  const seenRequests = new Set();
  let firstClientPull = true;
  let lastSig = '';
  let creditBusyUntil = 0;
  async function pullClient(initial) {
    const [st, sl] = await Promise.all([A.api('state'), A.api('stoplist').catch(() => null)]);
    bcc.serverState = st;
    const ioc = sl ? mirrorIocs(sl.items, false) : { fresh: [], changed: [] };
    applyState(NX.state, st);
    try { NX.save(); } catch (e) { /* ignore */ }
    notifyClient(st, ioc, initial || firstClientPull);
    firstClientPull = false;
    if (Date.now() > creditBusyUntil) syncCredit(st.credit);
    const sig = JSON.stringify([st.account && st.account.balance, (st.ledger || []).map((r) => r.id + r.transfer_status), st.contacts, st.trusted_by, st.guardian_requests, st.transfers && st.transfers.map((t) => t.id + t.status), st.credit && [st.credit.locked, st.credit.unlock_at], sl && sl.items.map((x) => x.id + x.status + (x.held ? 'h' : ''))]);
    if (sig !== lastSig) {
      lastSig = sig;
      refreshClientUI();
    }
    if (lastBlob === '') lastBlob = JSON.stringify(makeBlob()); // первое состояние уже на сервере (или пустое)
  }
  function refreshClientUI() {
    try { if (NX.ClientUI && NX.ClientUI.refresh) NX.ClientUI.refresh(); } catch (e) { console.error('[bcc] refresh', e); }
    try { refreshRecipientSelect(); } catch (e) { /* ignore */ }
    try { renderFamilyCard(); } catch (e) { console.error('[bcc] family', e); }
    try { renderAccountCard(); } catch (e) { /* ignore */ }
    const av = $('#avatar'); if (av && NX.state && NX.state.user) av.textContent = initials(NX.state.user.name);
  }
  function notifyClient(st, ioc, silent) {
    (st.transfers || []).forEach((t) => {
      const prev = seenTransfers.get(t.id);
      seenTransfers.set(t.id, t.status);
      if (silent || !prev || prev === t.status) return;
      if (prev === 'held' && t.status === 'done') NX.toast('Удержанный перевод проведён', NX.fmt(t.amount) + ' → ' + t.to_label + (t.decision_note ? ' · ' + t.decision_note : ''), 'ok', 'check');
      else if (prev === 'held' && (t.status === 'rejected' || t.status === 'stopped')) NX.toast(t.status === 'rejected' ? 'Перевод отклонён банком' : 'Перевод остановлен', NX.fmt(t.amount) + ' вернулись на ваш счёт' + (t.decision_note ? ' · ' + t.decision_note : ''), 'ok', 'shieldCheck');
    });
    (st.guardian_requests || []).forEach((q) => {
      if (seenRequests.has(q.id)) return;
      seenRequests.add(q.id);
      if (silent) return;
      NX.toast('«Близкие»: нужна ваша проверка', q.who + ' пытается перевести ' + q.amount_label + ' — перевод удержан банком', 'high', 'users');
      try { NX.addEvent({ type: 'guardian_push', source: 'Семья', severity: 'high', title: '«Близкие»: удержан перевод ' + q.who, details: q.amount_label + ' · откройте «Правила → Близкие»' }); } catch (e) { /* ignore */ }
    });
    if (!silent) (ioc.changed || []).forEach((r) => { if (r.mine) NX.toast('Реквизит из вашей жалобы: ' + NX.iocs.label(r.status), r.raw + (r.hold ? ' · удержан аналитиком' : ''), 'info', 'dna'); });
  }

  /* ---------- перевод через сервер ---------- */
  let ui = null; // функции client.js: complete, confirm, block, render
  bcc.clientUI = (fns) => { ui = fns; };
  const USER_RULES = { over_limit: 1, night_limit: 1, scam_call_protect: 1, scam_call: 1, remote_access: 1, geo_lock: 1, emergency: 1, emergency_confirm: 1, dna_hold: 1, dna_cooling: 1, dna_check: 1 };
  // собственные правила клиента (настройки, конституция, «Заблокировать всё», профиль переводов): могут только ужесточить решение сервера
  function clientRuleDecision(r) {
    let dec = 'allow';
    const reasons = [];
    const up = (d) => { if (d === 'block' || (d === 'confirm' && dec === 'allow')) dec = d === 'block' ? 'block' : 'confirm'; };
    // профиль «ваш обычный перевод» (dna_*) — только пауза и подтверждение в кабинете: в очередь аналитика его не отправляем
    (r.rules || []).forEach((x) => { if (x && (x.constitution || USER_RULES[x.key])) { up(x.decision === 'block' && !x.dna ? 'block' : 'confirm'); if (reasons.length < 6) reasons.push(String(x.t || x.key)); } });
    (r.factors || []).forEach((f) => { if (f && (f.key === 'rule_emergency' || f.key === 'answer' || f.key === 'rule_guardian')) { up('block'); if (reasons.length < 6) reasons.push(String(f.t || '')); } });
    return { decision: dec, reasons };
  }
  function fromServer(r, d) {
    const r2 = Object.assign({}, r);
    const dec = d.decision === 'hold' ? 'block' : d.decision === 'confirm' ? 'confirm' : 'allow';
    r2.decision = dec;
    r2.scoreDecision = dec;
    r2.score = Number(d.score) || 0;
    r2.level = NX.level(r2.score);
    // свои правила клиента (конституция, настройки, профиль переводов) показываем как в основном сайте
    const keep = (r.factors || []).filter((f) => f && (f.constitution || f.dna || f.key === 'rule_emergency' || f.key === 'answer' || f.key === 'rule_guardian' || (f.rule && USER_RULES[String(f.key || '').replace(/^rule_/, '')])));
    const srvF = (d.reasons || []).filter((x) => x && x.t && !x.client).map((x, i) => ({ w: Number(x.w) || 0, rule: !!x.rule, key: (x.rule ? 'rule_srv' : 'srv_') + i, t: String(x.t), d: String(x.d || '') }));
    r2.factors = keep.concat(srvF);
    r2.srv = d;
    return r2;
  }
  let pendingT = null; // { id, inp, r, resolving }
  bcc.transfer = function (inp, r) {
    if (!ui) return false;
    const cr = clientRuleDecision(r);
    const btn = $('#trForm [type="submit"]');
    if (btn) btn.disabled = true;
    A.api('transfer', {
      to: String(inp.account || '').trim(), amount: inp.amount, purpose: String(inp.purpose || ''), on_call: !!(inp.onCall || inp.thirdParty),
      client_decision: cr.decision, client_reasons: cr.reasons,
    }).then((d) => {
      const r2 = fromServer(r, d);
      if (d.status === 'done') { r2.__srv = 'final'; ui.complete(inp, r2); }
      else if (d.status === 'pending') { r2.__srv = 'pending'; pendingT = { id: d.id, inp, r: r2, resolving: false, opened: false }; ui.confirm(inp, r2); }
      else { r2.__srv = 'final'; showHeld(inp, r2, d); }
      pull(false);
    }).catch((e) => toastErr('Перевод не выполнен', e)).then(() => { if (btn) btn.disabled = false; });
    return true;
  };
  function showHeld(inp, r2, d) {
    bcc.skipInbox = true;
    try { ui.block(inp, r2); } finally { bcc.skipInbox = false; }
    const tx = (NX.state.transactions || [])[0];
    if (tx && tx.type === 'transfer_blocked' && !tx.transferId) tx.transferId = d.id;
    if (d.contacts_notified) NX.toast('Близкие уведомлены', NX.countOf(d.contacts_notified, ['близкий получил', 'близких получили', 'близких получили']) + ' запрос: «≈ сумма» без получателя и баланса', 'info', 'users');
    const box = $('#trRisk');
    const cancel = box && box.querySelector('[data-held-cancel]');
    if (cancel) cancel.addEventListener('click', () => {
      A.api('transfer_cancel', { id: d.id }).then((x) => { NX.toast('Удержанный перевод отменён', x.message, 'ok', 'shieldCheck'); pull(false); }, (e) => toastErr('Не удалось отменить перевод', e));
    });
  }
  // client.js: completeTransfer / blockTransfer спрашивают, не нужно ли сначала решение сервера
  bcc.intercept = function (kind, inp, r) {
    if (!r || r.__srv !== 'pending') return false;
    const p = pendingT && pendingT.r === r ? pendingT : null;
    if (!p) return false;
    p.resolving = true;
    const body = { id: p.id };
    if (kind === 'block') {
      const ans = (r.factors || []).find((f) => f && f.key === 'answer');
      if (ans) body.answer = /банка|полиции/.test(String(ans.t)) ? 'bank' : 'online';
      const cr = clientRuleDecision(r);
      body.client_decision = 'block';
      body.client_reasons = cr.reasons.length ? cr.reasons : ['перевод удержан по правилу клиента'];
    } else body.answer = 'me';
    A.api('transfer_confirm', body).then((d) => {
      pendingT = null;
      const r3 = fromServer(r, d);
      r3.__srv = 'final';
      if (d.status === 'held') showHeld(inp, r3, d);
      else ui.complete(inp, r3);
      pull(false);
    }).catch((e) => { pendingT = null; toastErr('Перевод не выполнен', e); pull(false); });
    return true;
  };
  bcc.releaseHeld = function (txId) {
    const t = (NX.state.transactions || []).find((x) => x.id === txId);
    if (!t || !t.transferId) return false;
    NX.toast('Перевод на проверке в банке', 'Удержанный перевод проводит аналитик NEXUS Банка или близкий в разделе «Близкие»', 'info', 'shield');
    return true;
  };
  // окно подтверждения закрыли без решения — шаг подтверждения на сервере отменяем
  // первое NX.modal после ответа сервера — окно подтверждения; его закрытие или замена другим окном без
  // «Перевести» (completeTransfer / blockTransfer в том же такте) = отказ
  function wrapModal() {
    const close = NX.closeModal, open = NX.modal;
    const check = (p) => setTimeout(() => {
      if (!p || p.resolving || pendingT !== p) return;
      pendingT = null;
      A.api('transfer_cancel', { id: p.id }).then(() => pull(false), () => { /* истечёт сам через 15 мин */ });
    }, 0);
    NX.closeModal = function () {
      const r = close.apply(this, arguments);
      if (pendingT && pendingT.opened) check(pendingT);
      return r;
    };
    NX.modal = function () {
      const p = pendingT;
      if (p && p.opened) check(p);
      const r = open.apply(this, arguments);
      if (p && !p.opened) p.opened = true;
      return r;
    };
  }

  /* ---------- «Сообщить в банк» и проверки сообщений ---------- */
  const CH = [[/whats/i, 'whatsapp'], [/telegram|телеграм/i, 'telegram'], [/mail|почт|e-?mail/i, 'email'], [/sms|смс/i, 'sms']];
  const chan = (s) => { const x = CH.find((c) => c[0].test(String(s || ''))); return x ? x[1] : 'other'; };
  const checks = new Map();
  function checkFor(text, channel) {
    const t = String(text || '').slice(0, 5000);
    const key = channel + '|' + t;
    if (checks.has(key)) return checks.get(key);
    const p = A.api('check_message', { text: t, channel }).then((d) => d.check_id);
    p.catch(() => checks.delete(key));
    checks.set(key, p);
    if (checks.size > 30) checks.delete(checks.keys().next().value);
    return p;
  }
  bcc.noteScan = function (text, source) {
    const t = String(text || '').trim();
    if (t.length < 3) return;
    checkFor(t, chan(source)).catch(() => { /* лимит или нет связи — не мешаем проверке */ });
  };
  bcc.reportScam = function (res, source, input, o) {
    const text = String(input || '').trim();
    let found = [];
    try { found = NX.extractIocs(text).filter((x) => x.kind === 'iban' || x.kind === 'card' || x.kind === 'phone'); } catch (e) { found = []; }
    const t = text.length >= 3 ? text : ((res && res.category) || 'Подозрительное сообщение') + ' · ' + String(source || '');
    checkFor(t, chan(o && o.message ? source : '')).then((id) => A.api('report_message', { check_id: id })).then((d) => {
      const first = (d.items || [])[0];
      NX.toast('Обращение отправлено в банк', first ? first.display + ': ' + first.message : d.message, 'ok', 'shieldCheck');
      pull(false);
    }).catch((e) => toastErr('Жалоба не отправлена', e));
    return found.length;
  };

  /* ---------- кредитный замок ---------- */
  bcc.creditLock = function (on) {
    creditBusyUntil = Date.now() + 8000;
    A.api('credit_lock', { on: !!on }).then((d) => { if (!on) NX.toast('Кредитный замок · сервер', d.message, 'info', 'lock'); creditBusyUntil = Date.now() + 3000; pull(false); }, (e) => toastErr('Кредитный замок не сохранён', e));
  };
  bcc.creditApply = function (amount) {
    A.api('credit_apply', { amount: Number(amount) || 150000 }).then((d) => {
      NX.toast(d.status === 'rejected' ? 'Заявка на кредит отклонена (сервер)' : 'Заявка на кредит одобрена (сервер)', d.message, d.status === 'rejected' ? 'ok' : 'warn', 'card');
    }, (e) => toastErr('Заявка на кредит', e));
  };
  function syncCredit(c) {
    if (!c) return;
    const KEY = 'nexus_ai_creditlock_v1';
    let s = null;
    try { s = JSON.parse(ls.get(KEY) || 'null'); } catch (e) { s = null; }
    if (!s || s.v !== 1) s = { v: 1, mode: 'off', changedAt: 0, unlock: null, batches: [] };
    let ch = false;
    if (c.locked && s.mode === 'off') { s.mode = 'full'; s.changedAt = Date.now(); ch = true; }
    if (!c.locked && s.mode !== 'off') { s.mode = 'off'; s.unlock = null; s.changedAt = Date.now(); ch = true; }
    if (c.locked && c.unlock_at && !s.unlock) { const u = ts(c.unlock_at); s.unlock = { target: 'off', at: u - 86400000, until: u }; ch = true; }
    if (c.locked && !c.unlock_at && s.unlock) { s.unlock = null; ch = true; }
    if (ch) ls.set(KEY, JSON.stringify(s));
  }

  /* ---------- помощник: ai_chat ---------- */
  bcc.aiChat = function (payload) {
    const msgs = ((payload && payload.messages) || []).map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', text: String(m.content || '').slice(0, 2000) })).filter((m) => m.text);
    const lang = window.NXI18N && window.NXI18N.lang === 'kk' ? 'kk' : '';
    return A.api('ai_chat', { messages: msgs.slice(-10), context: payload && payload.context, lang }, { timeout: 12000 }).then((d) => {
      if (!d || d.offline || !d.reply) { const e = new Error('Помощник на сервере недоступен'); e.reason = d && d.offline ? 'not_configured' : 'empty'; throw e; }
      return { reply: d.reply, model: d.model || 'Gemini' };
    });
  };

  /* ---------- «Близкие» (сервер) ---------- */
  function renderFamilyCard() {
    const view = $('#view-family');
    if (!view) return;
    let box = $('#bccFamily');
    if (!box) {
      const col = view.querySelector('.col') || view;
      box = document.createElement('div');
      box.className = 'card';
      box.id = 'bccFamily';
      col.insertBefore(box, col.firstChild);
      box.addEventListener('click', onFamilyClick);
      box.addEventListener('submit', onFamilySubmit);
    }
    const b = (NX.state && NX.state.bcc) || {};
    const reqs = b.requests || [], contacts = b.contacts || [], by = b.trustedBy || [];
    const reqHtml = reqs.map((q) => '<div class="bcc-req"><div class="row between wrap gap-s"><span class="bcc-req-t">' + NX.icon('users', '', 15) + ' ' + esc(q.who) + ' пытается перевести ' + esc(q.amount_label) + '</span><span class="tiny muted">' + esc(NX.ago(ts(q.created_at))) + '</span></div>' +
      '<p class="small muted mt-s">Банк удержал перевод. Получатель и баланс вам не видны.' + (q.bank_only ? ' Получатель в стоп-листе — провести перевод может только банк, но остановить его можете вы.' : '') + '</p>' +
      '<div class="row wrap gap-s mt-s"><button type="button" class="btn danger sm" data-bcc-g="stop" data-id="' + esc(q.id) + '">' + NX.icon('lock', '', 14) + 'Остановить перевод</button><button type="button" class="btn ok sm" data-bcc-g="approve" data-id="' + esc(q.id) + '">' + NX.icon('check', '', 14) + 'Это я разрешаю</button></div></div>').join('');
    const cHtml = contacts.map((c) => '<div class="li"><div class="avatar" style="width:36px;height:36px">' + esc(initials(c.name)) + '</div><div class="grow"><div class="t">' + esc(c.name) + '</div><div class="s mono">' + esc(c.phone) + '</div></div><button type="button" class="btn sm ghost" data-bcc-rm="' + esc(c.id) + '" aria-label="Удалить из близких: ' + esc(c.name) + '">Удалить</button></div>').join('');
    box.innerHTML = '<div class="card-h"><h3>Близкие в NEXUS Банке</h3><span class="bcc-src" data-bcc-conn>сервер</span></div>' +
      (reqHtml ? '<h4 class="small mb-s">Нужна ваша проверка</h4>' + reqHtml : '') +
      '<h4 class="small mt mb-s">Мои близкие</h4><p class="small muted mb-s">Когда банк удерживает ваш подозрительный перевод, они получат запрос: «≈ сумма» — без получателя и баланса — и смогут остановить перевод.</p>' +
      (cHtml ? '<div class="list">' + cHtml + '</div>' : '<div class="empty" style="padding:10px 4px">Пока никого. Близкий должен быть зарегистрирован в NEXUS Банке (демо).</div>') +
      (contacts.length < 5 ? '<form class="bcc-form mt-s" data-bcc-add><div class="field"><label for="bccAddPhone">Телефон близкого</label><input class="input mono" id="bccAddPhone" type="tel" inputmode="tel" maxlength="20" placeholder="+7 7__ ___ __ __"></div><button class="btn sm primary" type="submit">Добавить</button></form>' : '') +
      (by.length ? '<h4 class="small mt mb-s">Вы — доверенное лицо для</h4><div class="row wrap gap-s">' + by.map((x) => '<span class="badge violet plain">' + esc(x.name) + '</span>').join('') + '</div>' : '') +
      '<p class="tiny muted mt-s">Ниже — демо «Близких» основного сайта (сценарий с мамой), он работает на синтетических данных.</p>';
    if (!online) $$('[data-bcc-conn]', box).forEach((el) => { el.classList.add('off'); el.textContent = 'нет связи'; });
  }
  function onFamilyClick(e) {
    const g = e.target.closest && e.target.closest('[data-bcc-g]');
    if (g) {
      g.disabled = true;
      A.api('guardian_decide', { transfer_id: Number(g.getAttribute('data-id')), decision: g.getAttribute('data-bcc-g') })
        .then((d) => { NX.toast(g.getAttribute('data-bcc-g') === 'stop' ? 'Перевод остановлен' : 'Ответ отправлен', d.message, 'ok', 'users'); pull(false); }, (x) => { g.disabled = false; toastErr('Решение не принято', x); });
      return;
    }
    const rm = e.target.closest && e.target.closest('[data-bcc-rm]');
    if (rm) {
      rm.disabled = true;
      A.api('contact_remove', { id: Number(rm.getAttribute('data-bcc-rm')) }).then((d) => { NX.toast('Близкие', d.message, 'info', 'users'); pull(false); }, (x) => { rm.disabled = false; toastErr('Не удалось удалить', x); });
    }
  }
  function addContact(phone) {
    return A.api('contact_add', { phone: String(phone || '').trim() }).then((d) => { NX.toast('Близкий добавлен', d.message, 'ok', 'users'); pull(false); return true; }, (x) => { toastErr('Близкий не добавлен', x); return false; });
  }
  function onFamilySubmit(e) {
    const f = e.target.closest && e.target.closest('[data-bcc-add]');
    if (!f) return;
    e.preventDefault();
    const inp = $('#bccAddPhone', f);
    addContact(inp ? inp.value : '').then((ok) => { if (ok && inp) inp.value = ''; });
  }
  // «+ Добавить» в «Кого защищаю я»: на сервере защищают вас те, кого добавили вы
  bcc.addMemberModal = function () {
    const box = NX.modal('<h3>Близкие в NEXUS Банке</h3><p class="small muted">Защищать можно только того, кто сам добавил ваш номер в своих «Близких». Отправьте близкому ваш номер: <b class="mono">' + esc((NX.state.user && NX.state.user.phone) || '') + '</b>.</p>' +
      '<p class="small muted mt-s">А чтобы близкий защищал вас — добавьте его номер. Он должен быть зарегистрирован в NEXUS Банке (демо).</p>' +
      '<div class="field mt"><label for="bccMPhone">Телефон близкого</label><input class="input mono" id="bccMPhone" type="tel" inputmode="tel" maxlength="20" placeholder="+7 7__ ___ __ __"></div>' +
      '<div class="row mt" style="justify-content:flex-end"><button class="btn" type="button" data-close>Отмена</button><button class="btn primary" type="button" data-bcc-msave>Добавить в мои близкие</button></div>');
    const save = box && $('[data-bcc-msave]', box);
    if (save) save.onclick = () => { save.disabled = true; addContact(($('#bccMPhone', box) || {}).value).then((ok) => { save.disabled = false; if (ok) NX.closeModal(); }); };
    return true;
  };

  /* ---------- карточка «Ваш счёт» и выход ---------- */
  function renderAccountCard() {
    const host = $('#bccAccount');
    const b = (NX.state && NX.state.bcc) || {};
    const u = (NX.state && NX.state.user) || {};
    if (!host) return;
    host.innerHTML = '<div class="small muted">Вы вошли · <span class="bcc-src" data-bcc-conn>сервер</span></div><b>' + esc(u.name || '') + '</b>' +
      '<div class="tiny muted mono mt-s">' + esc((b.account && b.account.phone) || u.phone || '') + '</div>' +
      '<div class="tiny muted mono" title="IBAN счёта (демо)">' + esc((b.account && b.account.iban) || '') + '</div>' +
      '<div class="tiny muted mono" title="Демо-карта">' + esc((b.account && b.account.card) || '') + '</div>' +
      '<button class="btn ghost sm block mt-s" type="button" data-bcc-logout>' + NX.icon('lock', '', 14) + 'Выйти</button>';
    if (!online) $$('[data-bcc-conn]', host).forEach((el) => { el.classList.add('off'); el.textContent = 'нет связи'; });
  }
  function mountChrome() {
    document.addEventListener('click', (e) => { if (e.target.closest && e.target.closest('[data-bcc-logout]')) { e.preventDefault(); logout(); } });
    if (PAGE === 'client') {
      const foot = $('.sidebar-foot');
      if (foot && !$('#bccAccount')) {
        const c = document.createElement('div');
        c.className = 'card pad-s';
        c.id = 'bccAccount';
        foot.insertBefore(c, foot.firstChild);
      }
      renderAccountCard();
      renderFamilyCard();
    } else mountBankChrome();
  }
  function refreshRecipientSelect() {
    const sel = $('#trRecipient');
    if (!sel) return;
    const cur = sel.value;
    const html = KNOWN.map((r) => '<option value="' + esc(r.id) + '">' + esc(r.name) + ' · ' + esc(r.account) + '</option>').join('') + '<option value="new">Новый получатель…</option>';
    if (sel.getAttribute('data-bcc-html') === html) return;
    sel.innerHTML = html;
    sel.setAttribute('data-bcc-html', html);
    sel.value = KNOWN.some((r) => r.id === cur) ? cur : 'new';
    try { sel.dispatchEvent(new Event('change')); } catch (e) { /* ignore */ }
  }

  if (PAGE === 'client') {
    // последние получатели из кэша — до того, как client.js построит список «Кому»
    try { applyRecipients(NX.state && NX.state.bccRecipients); } catch (e) { /* ignore */ }
    // обращения модулей → сервер (переводы и жалобы сервер регистрирует сам)
    const push = NX.inbox.push;
    NX.inbox.push = function (item) {
      push.call(NX.inbox, item);
      if (bcc.skipInbox || !item || item.demo || !bcc.ready) return;
      if (item.type === 'Жалоба на мошенничество' || item.source === 'NEXUS AI Core · Проверка перевода') return;
      let slim = null;
      try { slim = JSON.parse(JSON.stringify(item)); } catch (e) { slim = { id: item.id, title: item.title, type: item.type, kind: item.kind }; }
      A.api('incident_push', { item: slim }).catch((e) => console.warn('[bcc] incident_push', e && e.message));
    };
    const save = NX.save;
    NX.save = function () { const r = save.apply(this, arguments); if (canPush()) schedulePush(); return r; };
    // «Сбросить демо»: сбрасываем и сохранённое на сервере состояние модулей (счёт и переводы не трогаются)
    const reset = NX.resetAll;
    NX.resetAll = function (opts) {
      const run = () => reset.call(NX, opts);
      if (bcc.me) A.api('user_state_save', { delete: true }).then(run, run); else run();
      return true;
    };
    setInterval(() => { if (canPush()) pushNow(false); }, 30000);
    window.addEventListener('pagehide', () => { if (canPush()) pushNow(true); });
    wrapModal();
  }

  /* =====================================================================
     ПАНЕЛЬ БАНКА
     ===================================================================== */
  let bank = null; // функции bank.js
  const bankQueue = [];
  bcc.attachBank = (fns) => { bank = fns; bankQueue.splice(0).forEach((f) => { try { f(); } catch (e) { console.error(e); } }); };
  const whenBank = (f) => { if (bank) f(); else bankQueue.push(f); };
  if (PAGE === 'bank') {
    // демо-состояние панели — отдельно от сцены; входящие — только с сервера
    if (NX.KEYS) NX.KEYS.bank = 'nexus_ai_bank_bcc_v1';
    NX.inbox.all = () => [];
  }
  bcc.dash = null; bcc.stop = null; bcc.users = null; bcc.audit = null;
  const srvAccounts = new Set();
  let firstBankPull = true;
  let lastBankSig = '';
  async function pullBank(initial) {
    const [dash, stop] = await Promise.all([A.api('an_dashboard'), A.api('an_stoplist')]);
    bcc.skew = Date.now() - A.parseTs(dash.server_time, 0);
    bcc.dash = dash; bcc.stop = stop;
    const m = mirrorIocs(stop.items, true);
    srvAccounts.clear();
    const addAcc = (v) => { try { const p = NX.parseAccount(String(v || '').replace(/^(Счёт IBAN|Карта|Телефон)\s+/, '')); if (p) srvAccounts.add(p.kind + ':' + p.value); } catch (e) { /* ignore */ } };
    (dash.holds || []).forEach((h) => addAcc(h.to_value));
    (dash.reports || []).forEach((r) => (r.requisites || []).forEach(addAcc));
    const sig = JSON.stringify([dash.stats, (dash.holds || []).map((h) => h.id + h.status + (h.guardian_decision || '')), (dash.reports || []).map((r) => r.id), (dash.client_incidents || []).map((c) => c.id), stop.items.map((x) => x.id + x.status + (x.held ? 'h' : '') + x.updated_at)]);
    const silent = initial || firstBankPull;
    firstBankPull = false;
    whenBank(() => {
      if (NX.Graph) m.fresh.forEach((r) => { try { NX.Graph.addIoc(r, { status: r.status, history: false }); } catch (e) { /* ignore */ } });
      feedIncidents(dash, silent);
      if (!silent) {
        m.fresh.forEach((r) => NX.toast('Новый реквизит в стоп-листе', r.raw + ' · ' + NX.iocs.label(r.status) + ' · ' + r.sources.join(', '), 'warn', 'dna'));
        m.changed.forEach((r) => NX.toast('Стоп-лист: ' + NX.iocs.label(r.status), r.raw + (r.hold ? ' · удержание 72 ч' : ''), 'info', 'dna'));
      }
      if (sig !== lastBankSig) {
        lastBankSig = sig;
        try { bank.renderImmunity(false); } catch (e) { /* ignore */ }
        try { bank.render(); } catch (e) { console.error('[bcc] bank render', e); }
      }
      renderNowStrip();
      if (bank.current() === 'server') renderServerView(false);
    });
  }
  function holdType(h) {
    const txt = (h.reasons || []).map((x) => x.t).join(' ');
    if (/стоп-лист|удержан аналитиком/i.test(txt)) return 'Перевод на реквизит из стоп-листа';
    if (/звонок|звонит/i.test(txt)) return 'Социальная инженерия';
    if (/Правило клиента/i.test(txt)) return 'Удержан правилом клиента';
    return 'Социальная инженерия';
  }
  const H_STATUS = { held: 'удержан, ждёт решения', done: 'проведён', rejected: 'отклонён банком', stopped: 'остановлен (близкий или клиент)', cancelled: 'отменён', pending: 'ждёт подтверждения' };
  function incFromHold(h) {
    const at = ts(h.at);
    return {
      id: 'srv_t_' + h.id, ts: at, client: h.user, type: holdType(h), title: 'Удержан перевод ' + NX.fmt(h.amount) + ' → ' + h.to,
      score: h.score, amount: h.amount, account: h.to_value || h.to, source: 'NEXUS Банк · проверка перевода (сервер)',
      status: h.status === 'held' ? 'new' : 'resolved', heldTransfer: true,
      factors: (h.reasons || []).map((x) => String(x.t || '')).filter(Boolean),
      details: (h.purpose ? 'Назначение: «' + h.purpose + '». ' : '') + (h.on_call ? 'Клиент отметил: идёт звонок / просят перевести. ' : '') + (h.hold_strict ? 'Получатель в стоп-листе — близкий провести перевод не может.' : ''),
      chain: [{ t: 'Попытка перевода ' + NX.fmt(h.amount) + ' — удержан для проверки', ts: at }],
      notes: h.status !== 'held' ? [{ ts: ts(h.decided_at) || at, t: 'Решение: ' + (H_STATUS[h.status] || h.status) + (h.note ? ' · ' + h.note : ''), by: 'NEXUS Банк' }] : [],
      srv: { kind: 'transfer', id: h.id, status: h.status, guardian: h.guardian_decision || null },
    };
  }
  function incFromReport(r) {
    return {
      id: 'srv_r_' + r.id, ts: ts(r.at), client: r.user, type: 'Жалоба на мошенничество', title: 'Клиент сообщил: ' + (r.category || 'мошенничество') + ' (' + r.channel + ')',
      score: r.score, amount: 0, account: (r.requisites && r.requisites[0]) ? String(r.requisites[0]).replace(/^(Счёт IBAN|Карта|Телефон)\s+/, '') : '—',
      source: 'Сообщение · ' + r.channel + ' (сервер)', status: 'new', details: r.excerpt, factors: (r.reasons || []).concat((r.requisites || []).map((x) => 'Реквизит: ' + x)), chain: [],
      srv: { kind: 'report', id: r.id },
    };
  }
  function incFromClient(c) {
    const p = c.payload && typeof c.payload === 'object' ? c.payload : {};
    return Object.assign({ notes: [], factors: [], chain: [] }, p, {
      id: 'srv_c_' + c.id, ts: ts(c.at) || Date.now(), client: c.user + (p.client && p.client !== c.user ? ' · ' + p.client : ''), title: c.title || p.title || 'Обращение клиента',
      type: p.type || 'Обращение клиента', status: 'new', srv: { kind: 'client', id: c.id },
    });
  }
  function feedIncidents(dash, silent) {
    const items = [];
    (dash.holds || []).forEach((h) => items.push(incFromHold(h)));
    (dash.reports || []).forEach((r) => items.push(incFromReport(r)));
    (dash.client_incidents || []).forEach((c) => items.push(incFromClient(c)));
    // новые — через обычный импорт bank.js (очередь, граф, счётчики); от старых к новым — новые окажутся сверху
    items.sort((a, b) => (a.ts || 0) - (b.ts || 0));
    bank.importInbox(silent, items);
    // решения по удержанным переводам (аналитик в другой вкладке, близкий, клиент) — обновляем статус карточек
    let changed = false;
    (dash.holds || []).forEach((h) => {
      const inc = bank.getB().incidents.find((i) => i.id === 'srv_t_' + h.id);
      if (!inc || !inc.srv) return;
      if (inc.srv.status !== h.status) {
        const was = inc.srv.status;
        inc.srv.status = h.status;
        if (was === 'held' && h.status !== 'held') {
          inc.status = 'resolved';
          (inc.notes = inc.notes || []).push({ ts: Date.now(), t: 'Решение: ' + (H_STATUS[h.status] || h.status) + (h.note ? ' · ' + h.note : ''), by: 'NEXUS Банк' });
          if (!silent) NX.toast('Удержанный перевод: ' + (H_STATUS[h.status] || h.status), h.user + ' · ' + NX.fmt(h.amount) + (h.note ? ' · ' + h.note : ''), 'info', 'check');
        }
        changed = true;
      }
      if ((inc.srv.guardian || null) !== (h.guardian_decision || null)) {
        inc.srv.guardian = h.guardian_decision || null;
        if (h.guardian_decision) (inc.notes = inc.notes || []).push({ ts: Date.now(), t: 'Близкий клиента: ' + (h.guardian_decision === 'stop' ? '«Остановить перевод»' : '«Это я разрешаю»'), by: 'NEXUS Банк' });
        changed = true;
      }
    });
    if (changed) bank.saveB();
  }
  // кнопки карточки инцидента для удержанного перевода
  bcc.incActions = function (i, acts) {
    if (!i.srv || i.srv.kind !== 'transfer') return;
    const held = i.srv.status === 'held';
    const b = (id, label, cls, icon, dis) => '<button type="button" class="btn' + (cls ? ' ' + cls : '') + '" id="' + id + '"' + (dis ? ' disabled' : '') + '>' + (icon ? NX.icon(icon) : '') + esc(label) + '</button>';
    acts.primary = b('bccApprove', held ? 'Одобрить и провести' : 'Решение принято: ' + (H_STATUS[i.srv.status] || i.srv.status), 'ok', 'check', !held);
    acts.secondary = held ? b('bccReject', 'Отклонить, вернуть деньги', 'danger', 'lock', false) : '';
    acts.ghost = '';
  };
  bcc.bindIncident = function (i, box, note) {
    if (!i.srv || i.srv.kind !== 'transfer' || !box) return;
    const act = (decision) => (e) => {
      const btn = e.currentTarget; btn.disabled = true;
      A.api('an_transfer_decide', { id: i.srv.id, decision, note: note() }).then((d) => {
        NX.toast(decision === 'approve' ? 'Перевод одобрен' : 'Перевод отклонён', d.message, 'ok', decision === 'approve' ? 'check' : 'lock');
        NX.closeModal(); pull(false);
      }, (x) => { btn.disabled = false; toastErr('Решение не сохранено', x); });
    };
    const ap = $('#bccApprove', box), rj = $('#bccReject', box);
    if (ap) ap.addEventListener('click', act('approve'));
    if (rj) rj.addEventListener('click', act('reject'));
  };
  // решения по реквизитам стоп-листа: две подписи — на сервере (вторая — другой аналитик)
  bcc.iocSign = function (r) {
    A.api('an_ioc_sign', { id: r.srvId }).then((d) => { NX.toast(d.result === 'confirmed' ? 'Реквизит подтверждён аналитиками' : 'Подпись 1 из 2 · удержание 72 ч', d.message, 'ok', 'shieldCheck'); pull(false); }, (e) => toastErr('Подпись не принята', e));
    return 'requested';
  };
  bcc.iocRevoke = function (r, why) {
    A.api('an_ioc_revoke', { id: r.srvId, why: String(why || '') }).then((d) => { NX.toast('Реквизит снят', d.message, 'info', 'check'); pull(false); }, (e) => toastErr('Не удалось снять', e));
    return true;
  };
  // «Подтвердить фрод» в инциденте: реальный реквизит (из сервера) → стоп-лист сервера + первая подпись
  bcc.enforceHold = function (p, why) {
    if (!p || ['iban', 'phone', 'card'].indexOf(p.kind) < 0) return undefined;
    const key = p.kind + ':' + p.value;
    const rec = bcc.srvIoc(p.kind, p.value);
    if (!rec && !srvAccounts.has(key)) return undefined; // синтетический счёт графа — демо, как на основном сайте
    if (rec) {
      if (!rec.hold && rec.status !== 'confirmed') bcc.iocSign(rec);
      return rec;
    }
    A.api('an_ioc_add', { value: p.raw || p.value, note: String(why || '').slice(0, 200) })
      .then((d) => (d.id ? A.api('an_ioc_sign', { id: d.id }) : d))
      .then(() => { NX.toast('Реквизит в стоп-листе сервера', (p.raw || p.value) + ' · первая подпись: удержание 72 ч', 'ok', 'lock'); pull(false); }, (e) => toastErr('Реквизит не добавлен', e));
    return null;
  };

  /* ---------- «Сейчас»: строка с данными сервера; раздел «База NEXUS Банка» ---------- */
  function kpi(label, value, sub) { return '<div class="kpi"><div class="label">' + esc(label) + '</div><div class="value">' + value + '</div>' + (sub ? '<div class="delta muted">' + esc(sub) + '</div>' : '') + '</div>'; }
  function renderNowStrip() {
    const view = $('#view-overview');
    if (!view || !bcc.dash) return;
    let box = $('#bccNow');
    if (!box) { box = document.createElement('div'); box.id = 'bccNow'; box.className = 'card mb'; view.insertBefore(box, view.firstChild); }
    const s = bcc.dash.stats || {}, io = s.ioc || {};
    const html = '<div class="card-h"><h3>NEXUS Банк · данные сервера</h3><div class="row gap-s"><span class="bcc-src" data-bcc-conn>MySQL</span><button type="button" class="btn sm" data-goto="server">Открыть базу</button></div></div>' +
      '<div class="bcc-kpis">' + kpi('Клиентов', NX.num(s.users || 0)) + kpi('Переводов сегодня', NX.num(s.transfers_today || 0)) +
      kpi('Удержано сейчас', NX.num(s.held_now || 0), 'ждут решения аналитика') + kpi('Спасено, ₸', NX.fmt(s.saved || 0), 'отклонённые и остановленные') +
      kpi('Жалоб сегодня', NX.num(s.reports_today || 0), 'проверок: ' + NX.num(s.checks_today || 0)) +
      kpi('Стоп-лист', NX.num((io.suspected || 0) + (io.corroborated || 0) + (io.confirmed || 0)), 'на проверке ' + (io.suspected || 0) + ' · корреляция ' + (io.corroborated || 0) + ' · аналитиком ' + (io.confirmed || 0)) + '</div>' +
      '<p class="tiny muted mt-s">Ниже — демо-панель основного сайта: синтетический поток, граф и аналитика (демо-данные). Инциденты и стоп-лист — с сервера.</p>';
    if (box.getAttribute('data-h') !== html) { box.innerHTML = html; box.setAttribute('data-h', html); }
  }
  const ST_BADGE = { suspected: 'warn', corroborated: 'high', confirmed: 'high', revoked: 'info' };
  const ROLE_RU = { client: 'клиент', analyst: 'аналитик' };
  let srvTab = 'stop';
  function renderServerView(fetchExtra) {
    const box = $('#bccServer');
    if (!box) return;
    if (fetchExtra || (srvTab === 'users' && !bcc.users) || (srvTab === 'audit' && !bcc.audit)) {
      if (srvTab === 'users') A.api('an_users').then((d) => { bcc.users = d.items; renderServerView(false); }, (e) => toastErr('Клиенты', e));
      if (srvTab === 'audit') A.api('an_audit').then((d) => { bcc.audit = d.items; renderServerView(false); }, (e) => toastErr('Журнал', e));
    }
    const d = bcc.dash || {}, st = (bcc.stop && bcc.stop.items) || [];
    const tabs = [['queue', 'Очередь (' + ((d.queue || []).length) + ')'], ['stop', 'Стоп-лист (' + st.filter((x) => x.status !== 'revoked').length + ')'], ['reports', 'Жалобы'], ['client', 'Обращения'], ['users', 'Клиенты'], ['audit', 'Журнал']];
    let body = '';
    if (srvTab === 'queue') {
      body = (d.queue || []).map((t) => '<div class="li"><div class="grow"><div class="t">' + esc(t.sender) + ' → ' + esc(t.to_label) + ' · <b class="tnum">' + NX.fmt(t.amount) + '</b></div><div class="s">' + esc(NX.ago(ts(t.created_at))) + ' · индекс ' + esc(t.score) + (t.hold_strict ? ' · получатель в стоп-листе' : '') + (t.guardian ? ' · близкий: ' + esc(t.guardian) : '') + '</div>' +
        '<div class="tiny muted">' + (t.reasons || []).slice(0, 4).map((x) => esc(x.t)).join(' · ') + '</div></div><div class="bcc-row-acts"><button type="button" class="btn sm ok" data-bcc-td="approve" data-id="' + esc(t.id) + '">Одобрить</button><button type="button" class="btn sm danger" data-bcc-td="reject" data-id="' + esc(t.id) + '">Отклонить</button></div></div>').join('') || '<div class="empty">Удержанных переводов нет</div>';
      body = '<div class="list">' + body + '</div>';
    } else if (srvTab === 'stop') {
      body = '<form class="bcc-form mb" data-bcc-iocadd><div class="field"><label for="bccIocVal">Телефон, IBAN или карта</label><input class="input mono" id="bccIocVal" maxlength="64" placeholder="+7 7… / KZ… / 16 цифр"></div><div class="field"><label for="bccIocNote">Основание</label><input class="input" id="bccIocNote" maxlength="200" placeholder="Например: подтверждено звонком клиенту"></div><button class="btn sm primary" type="submit">Добавить вручную</button></form>' +
        '<div class="table-wrap"><table class="bcc-table"><thead><tr><th>Реквизит</th><th>Статус</th><th>Источники</th><th></th><th>Обновлён</th></tr></thead><tbody>' +
        st.map((x) => '<tr><td class="mono"><div class="tiny muted">' + esc(x.kind_label) + '</div>' + esc(x.display) + '</td><td><span class="badge ' + (ST_BADGE[x.status] || 'plain') + '">' + esc(x.status_label) + '</span>' + (x.held ? '<div class="tiny muted mt-s">удержание до ' + esc(NX.dateTime(ts(x.hold_until))) + (x.sign1 ? ' · подпись: ' + esc(x.sign1) : '') + '</div>' : '') + '</td>' +
          '<td class="small">' + esc((x.sources || []).join(', ')) + '<div class="tiny muted">независимых: ' + esc(x.independent) + ' · сообщений: ' + esc(x.reports) + '</div>' +
          ((x.history || []).length ? '<details class="bcc-hist"><summary>История</summary>' + x.history.map((h) => '<div>' + esc(NX.dateTime(ts(h.created_at))) + ' · ' + esc(h.by_label) + ': ' + esc(h.why || h.action) + '</div>').join('') + '</details>' : '') + '</td>' +
          '<td><div class="bcc-row-acts">' + (x.status !== 'revoked' && x.status !== 'confirmed' ? '<button type="button" class="btn sm" data-bcc-sign="' + esc(x.id) + '">Подписать</button>' : '') + (x.status !== 'revoked' ? '<button type="button" class="btn sm ghost" data-bcc-revoke="' + esc(x.id) + '">Снять</button>' : '') + '</div></td>' +
          '<td class="tiny muted">' + esc(NX.ago(ts(x.updated_at))) + '</td></tr>').join('') + '</tbody></table></div>' +
        '<p class="tiny muted mt-s">Первая подпись аналитика — удержание 72 ч; подпись второго, другого аналитика — «подтверждён аналитиком». Снятие — с основанием, попадает в журнал.</p>';
    } else if (srvTab === 'reports') {
      body = '<div class="list">' + ((d.reports || []).map((r) => '<div class="li" data-inc="srv_r_' + esc(r.id) + '" role="button" tabindex="0" style="cursor:pointer"><div class="grow"><div class="t">' + esc(r.user) + ' · ' + esc(r.channel) + ' · ' + esc(r.category) + '</div><div class="s">' + esc(NX.ago(ts(r.at))) + ' · индекс ' + esc(r.score) + (r.requisites && r.requisites.length ? ' · ' + esc(r.requisites.join(', ')) : '') + '</div><div class="tiny muted" style="white-space:normal">' + esc(r.excerpt) + '</div></div></div>').join('') || '<div class="empty">Жалоб пока нет</div>') + '</div>';
    } else if (srvTab === 'client') {
      body = '<div class="list">' + ((d.client_incidents || []).map((c) => '<div class="li" data-inc="srv_c_' + esc(c.id) + '" role="button" tabindex="0" style="cursor:pointer"><div class="grow"><div class="t">' + esc(c.title) + '</div><div class="s">' + esc(c.user) + ' · ' + esc(c.kind || 'обращение') + ' · ' + esc(NX.ago(ts(c.at))) + '</div></div></div>').join('') || '<div class="empty">Обращений из модулей кабинета пока нет (или не выполнена миграция migrate.php)</div>') + '</div>';
    } else if (srvTab === 'users') {
      body = bcc.users ? '<div class="table-wrap"><table class="bcc-table"><thead><tr><th>Имя</th><th>Телефон</th><th>Баланс</th><th>Переводы</th><th>Счёт</th><th>Вход</th></tr></thead><tbody>' + bcc.users.map((u) => '<tr><td>' + esc(u.name) + ' <span class="tiny muted">' + esc(ROLE_RU[u.role] || u.role) + '</span>' + (u.credit_lock ? ' <span class="badge ok plain">замок</span>' : '') + '</td><td class="mono">' + esc(u.phone) + '</td><td class="mono">' + (u.balance != null ? NX.fmt(u.balance) : '—') + '</td><td class="small">' + esc(u.transfers_done) + ' · удержано ' + esc(u.transfers_held) + ' · близких ' + esc(u.contacts) + '</td><td class="mono tiny">' + esc(u.iban) + '<br>' + esc(u.card) + '</td><td class="tiny muted">' + esc(u.last_login_at ? NX.dateTime(ts(u.last_login_at)) : '—') + '</td></tr>').join('') + '</tbody></table></div>' : '<div class="empty">Загружаем…</div>';
    } else if (srvTab === 'audit') {
      body = bcc.audit ? '<div class="list">' + (bcc.audit.map((a) => '<div class="li"><span class="mono tiny muted">' + esc(NX.dateTime(ts(a.created_at))) + '</span><div class="grow"><div class="small">' + esc(a.action) + (a.details ? ' · ' + esc(a.details) : '') + '</div><div class="tiny muted">' + esc(a.analyst || '—') + ' · ' + esc(a.target_type) + ' ' + esc(a.target_id == null ? '' : a.target_id) + '</div></div></div>').join('') || '<div class="empty">Записей нет</div>') + '</div>' : '<div class="empty">Загружаем…</div>';
    }
    const html = '<div class="card"><div class="card-h"><h3>База NEXUS Банка</h3><div class="row gap-s"><span class="bcc-src" data-bcc-conn>MySQL</span><button type="button" class="btn sm ghost" data-bcc-refresh>Обновить</button></div></div>' +
      '<div class="seg mb" role="tablist">' + tabs.map((t) => '<button type="button" role="tab" data-bcc-tab="' + t[0] + '" class="' + (t[0] === srvTab ? 'on' : '') + '" aria-selected="' + (t[0] === srvTab) + '">' + esc(t[1]) + '</button>').join('') + '</div>' + body + '</div>';
    // не перерисовываем, если ничего не изменилось (иначе сбивается ввод в форме)
    if (box.getAttribute('data-h') === html) return;
    const active = document.activeElement && box.contains(document.activeElement) && /INPUT|TEXTAREA/.test(document.activeElement.tagName);
    if (active && !fetchExtra) return;
    box.innerHTML = html;
    box.setAttribute('data-h', html);
  }
  bcc.renderServerView = () => renderServerView(true);
  function onServerClick(e) {
    const t = e.target.closest ? e.target : null;
    if (!t) return;
    let el;
    if ((el = t.closest('[data-bcc-tab]'))) { srvTab = el.getAttribute('data-bcc-tab'); renderServerView(srvTab === 'users' || srvTab === 'audit'); return; }
    if ((el = t.closest('[data-bcc-refresh]'))) { bcc.users = null; bcc.audit = null; pull(false); renderServerView(true); return; }
    if ((el = t.closest('[data-bcc-td]'))) {
      el.disabled = true;
      const decision = el.getAttribute('data-bcc-td');
      A.api('an_transfer_decide', { id: Number(el.getAttribute('data-id')), decision, note: '' }).then((d) => { NX.toast(decision === 'approve' ? 'Перевод одобрен' : 'Перевод отклонён', d.message, 'ok', 'check'); bcc.audit = null; pull(false); }, (x) => { el.disabled = false; toastErr('Решение не сохранено', x); });
      return;
    }
    if ((el = t.closest('[data-bcc-sign]'))) { el.disabled = true; bcc.iocSign({ srvId: Number(el.getAttribute('data-bcc-sign')) }); bcc.audit = null; return; }
    if ((el = t.closest('[data-bcc-revoke]'))) { revokeModal(Number(el.getAttribute('data-bcc-revoke'))); }
  }
  function revokeModal(id) {
    const x = ((bcc.stop && bcc.stop.items) || []).find((i) => i.id === id);
    const box = NX.modal('<h3>Снять реквизит</h3><p class="small muted">' + esc(x ? x.kind_label + ' ' + x.display : '') + ' — переводы на него больше не будут удерживаться. Основание попадёт в журнал.</p>' +
      '<div class="field mt"><label for="bccWhy">Основание</label><input class="input" id="bccWhy" maxlength="255" placeholder="Например: ложное срабатывание, владелец подтвердил"></div>' +
      '<div class="row mt" style="justify-content:flex-end"><button class="btn" type="button" data-close>Отмена</button><button class="btn danger" type="button" data-bcc-rv>Снять</button></div>');
    const go = box && $('[data-bcc-rv]', box);
    if (go) go.onclick = () => {
      const why = ($('#bccWhy', box) || {}).value || '';
      if (!why.trim()) return NX.toast('Укажите основание', 'Для снятия реквизита нужна причина', 'warn', 'info');
      NX.closeModal(); bcc.audit = null; bcc.iocRevoke({ srvId: id }, why.trim());
    };
  }
  function onServerSubmit(e) {
    const f = e.target.closest && e.target.closest('[data-bcc-iocadd]');
    if (!f) return;
    e.preventDefault();
    const v = ($('#bccIocVal', f) || {}).value || '', n = ($('#bccIocNote', f) || {}).value || '';
    if (!v.trim()) return NX.toast('Укажите реквизит', 'Телефон (+7…), IBAN (KZ…) или номер карты', 'warn', 'info');
    A.api('an_ioc_add', { value: v.trim(), note: n.trim() }).then((d) => { NX.toast('Реквизит добавлен', d.message, 'ok', 'dna'); bcc.audit = null; const box = $('#bccServer'); if (box) box.removeAttribute('data-h'); f.reset(); pull(false); }, (x) => toastErr('Реквизит не добавлен', x));
  }
  function mountBankChrome() {
    const nm = $('#analystName'), rl = $('#analystRole');
    if (nm) nm.textContent = bcc.me.name;
    if (rl) rl.textContent = 'Аналитик · вход NEXUS Банка';
    const card = $('.sidebar-foot .card');
    if (card && !$('[data-bcc-logout]', card)) card.insertAdjacentHTML('beforeend', '<div class="tiny muted mt-s">Демо-роли ниже — только для синтетических кейсов; реквизиты сервера подписываются вашим входом.</div><button class="btn ghost sm block mt-s" type="button" data-bcc-logout>' + NX.icon('lock', '', 14) + 'Выйти</button>');
    const nav = $('.nav-btn[data-view="server"]');
    if (nav) nav.classList.remove('hidden');
    const sv = $('#bccServer');
    if (sv) { sv.addEventListener('click', onServerClick); sv.addEventListener('submit', onServerSubmit); }
  }

  start();
})();
