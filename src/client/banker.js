// AI-банкир: чат, LLM (Claude) через /api/chat с псевдонимизированным контекстом, и «Почему?» — объяснение решений.
import { clientState } from './state.js';
import { $, $$, FLAGS, FULL, LLM_TIMEOUT, NX, S, esc, factorList, hashStr, iocNotice, levelIcon, safeIocs, sleep, withTimeout } from './base.js';
import { Consent } from './persona.js';
import { go } from './nav.js';
import { renderCorePill } from './home.js';
import { lastScan, runTextScan, startDecoy, switchScamTab } from './scam.js';
import { DEC_VIEW, callActive, prefillTransfer } from './transfer.js';
import { killOtherSessions, protection, setCardBlocked } from './security.js';
import { bankFactors, cxHitsHtml } from './constitution.js';


/* ================= AI-БАНКИР ================= */
const chatLog = () => $('#chatLog');
const SUGGEST = ['Мне звонят из банка — что делать?', 'Почему удержан перевод?', 'Что происходит с моим счётом?', 'Проверь: Служба безопасности банка, назовите код из SMS', 'Как повысить безопасность?', 'Переведи 15000 маме', 'Какой у меня баланс?', 'Заблокируй карту'];
const SUGGEST_FIN = ['Сколько я потратил на кафе за 30 дней?', 'На что я трачу больше всего?', 'Покажи мои подписки', 'Как мне сэкономить?'];
function addMsg(who, html, actions, meta) {
  const log = chatLog(); if (!log) return null;
  const el = document.createElement('div');
  el.className = 'msg ' + who;
  el.innerHTML = (who === 'bot' ? '<div class="who">' + BOT_NAME + (meta && meta.engine ? ' <span class="tag">' + esc(meta.engine) + '</span>' : '') + '</div>' : '') + html;
  if (actions && actions.length) {
    const box = document.createElement('div'); box.className = 'actions';
    actions.forEach((a) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'btn sm ' + (a.cls || ''); b.textContent = a.label; b.onclick = a.fn; box.appendChild(b); });
    el.appendChild(box);
  }
  log.appendChild(el);
  log.scrollTop = log.scrollHeight;
  return el;
}
function typingEl() {
  const log = chatLog();
  const t = document.createElement('div');
  t.className = 'msg bot'; t.innerHTML = '<div class="typing"><span></span><span></span><span></span></div>';
  if (log) { log.appendChild(t); log.scrollTop = log.scrollHeight; }
  return t;
}
const BOT_NAME = FULL ? 'AI-банкир NEXUS' : 'NEXUS';
let chatQueue = Promise.resolve();
export function initChat() {
  const list = FULL ? SUGGEST.concat(SUGGEST_FIN) : SUGGEST;
  const sug = $('#chatSuggest');
  if (sug) {
    sug.innerHTML = list.map((x, i) => '<button class="chip" type="button" data-sug="' + i + '">' + esc(x) + '</button>').join('');
    $$('.chip', sug).forEach((c) => (c.onclick = () => ask(list[+c.dataset.sug])));
  }
  const chat = $('#view-banker .chat');
  if (chat && !$('#llmBadge')) chat.insertAdjacentHTML('afterbegin', '<div class="row between" style="padding-bottom:10px;border-bottom:1px solid var(--line)"><div><b>' + BOT_NAME + '</b><div class="tiny muted">Вы общаетесь с ИИ · операции выполняются только с вашим подтверждением</div></div><span class="badge info" id="llmBadge">проверка LLM…</span></div>');
  initCtxPreview();
  // прежний текст обещал «обезличенный снимок» — теперь это правда; уточняем формулировку
  const note = $('#view-banker .notice');
  if (note && /обезличенн/.test(note.textContent || '')) note.textContent = 'Свободные вопросы может обрабатывать LLM Claude через серверную функцию. Она получает псевдонимизированный снимок без имени, карт, счетов, магазинов и геолокации, плюс сигналы NEXUS Core (см. «Что отправляется в LLM»). Операции выполняет только встроенный движок с вашим подтверждением. В продукте LLM работает в контуре банка в РК. Без серверной функции чат работает на встроенных сценариях.';
  checkLlm();
  const form = $('#chatForm');
  if (form) form.onsubmit = (e) => { e.preventDefault(); const inp = $('#chatInput'); const v = inp ? inp.value.trim() : ''; if (v) { ask(v); inp.value = ''; } };
  const a = NX.Core.assess();
  addMsg('bot', 'Здравствуйте, ' + esc(S().user.short) + '! Я ' + BOT_NAME + '. Объясню, почему NEXUS удержал перевод или поднял тревогу, подскажу, что делать, если звонят «из банка», и проверю подозрительное сообщение.' +
    (a.score >= 30 ? '<br><br><b>NEXUS Core видит подозрительную активность (индекс риска ' + a.score + ').</b> Спросите «что происходит?», и я объясню.' : ''));
}

/* ---------- LLM (Claude) через серверную функцию /api/chat ---------- */
export const LLM = { endpoint: 'api/chat', ok: false, model: '', reason: '', checkedAt: 0, checking: null };
const chatHistory = []; // { role, content } — только текст (не путать с window.history)
function htmlToText(html) {
  const src = String(html || '').replace(/<br\s*\/?>/gi, '\n').replace(/<\/(li|p|div|h4|ol|ul)>/gi, '\n');
  try {
    const doc = new DOMParser().parseFromString('<!doctype html><body>' + src, 'text/html'); // инертный документ: скрипты и обработчики не выполняются
    return (doc.body.textContent || '').replace(/\n{3,}/g, '\n\n').trim();
  } catch (e) { return src.replace(/<[^>]*>/g, ' ').trim(); }
}
// Маскирование перед отправкой в LLM: IBAN, номера карт, телефоны, ИИН и имена (клиент, семья, получатели, дропы)
function llmNameStems() {
  const st = S() || {};
  const names = [];
  const addName = (n) => { if (n) names.push(String(n)); };
  if (st.user) { addName(st.user.name); addName(st.user.short); }
  (st.family || []).forEach((m) => addName(m && m.name));
  (NX.KNOWN_RECIPIENTS || []).forEach((r) => addName(r && r.name));
  (NX.MULE_ACCOUNTS || []).forEach((r) => addName(r && r.name));
  return NX.maskPII.stems(names); // основа: «Гульнар» ловит «Гульнаре», «Гульнарой»
}
// правила — NX.maskPII (core.js), копия server/mask-pii.mjs; паритет: node scripts/mask-parity.mjs
function redactForLlm(text) {
  let stems = [];
  try { stems = llmNameStems(); } catch (e) { stems = []; }
  return NX.maskPII(text, { stems });
}
function redactDeep(v) {
  if (typeof v === 'string') return redactForLlm(v);
  if (Array.isArray(v)) return v.map(redactDeep);
  if (v && typeof v === 'object') { const o = {}; Object.keys(v).forEach((k) => { o[k] = redactDeep(v[k]); }); return o; }
  return v;
}
// ровно то, что уходит в /api/chat (кроме mode): последние реплики и снимок — после маскирования
function llmPayload(context) {
  return {
    messages: chatHistory.slice(-16).map((m) => ({ role: m.role, content: redactForLlm(m.content) })),
    context: redactDeep(context),
  };
}
function mdToHtml(text) {
  const lines = esc(text).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').split('\n');
  let out = '', inList = false;
  lines.forEach((l) => {
    const m = l.match(/^\s*(?:[-•*]|\d+[.)])\s+(.*)$/);
    if (m) { if (!inList) { out += '<ul>'; inList = true; } out += '<li>' + m[1] + '</li>'; return; }
    if (inList) { out += '</ul>'; inList = false; }
    out += l.trim() ? l + '<br>' : '<br>';
  });
  if (inList) out += '</ul>';
  return out.replace(/(<br>)+$/, '').replace(/(<br>){3,}/g, '<br><br>');
}
function pseudoId() { return 'client_' + hashStr('nexus|' + ((S().user && S().user.iin) || 'demo')); }
// Псевдонимизированный контекст: без имени, номеров карт/счетов, магазинов, получателей и геолокации
function buildContext(extra) {
  const st = S(), f = NX.finance(), a = NX.Core.assess(), cs = NX.cyberScore();
  const r1000 = (v) => Math.round((Number(v) || 0) / 1000) * 1000;
  const byCat = (o) => { const out = {}; Object.keys(o || {}).forEach((k) => { out[k] = r1000(o[k]); }); return out; };
  const d30 = Date.now() - 30 * 86400000;
  const tr30 = st.transactions.filter((t) => (t.type === 'transfer' || t.type === 'transfer_blocked') && t.ts >= d30);
  const iocs = safeIocs();
  const byStatus = {};
  iocs.forEach((r) => { byStatus[r.status] = (byStatus[r.status] || 0) + 1; });
  const set = st.settings || {};
  const ctx = {
    privacy_note: 'Псевдонимизированный снимок прототипа: без имени, номеров карт и счетов, магазинов, получателей и геолокации. Данные синтетические.',
    today: new Date().toISOString().slice(0, 10),
    client_id: pseudoId(),
    account: { balance_kzt: r1000(st.user.balance), savings_kzt: r1000(st.user.savings), card_blocked: !!st.user.cardBlocked, daily_transfer_limit_kzt: set.transferLimit },
    last_30_days: { income_kzt: r1000(f.income30), spend_kzt: r1000(f.spend30), spend_by_category_kzt: byCat(f.last30), savings_rate_pct: Math.round(f.rate * 100) },
    previous_30_days: { spend_kzt: r1000(f.spendPrev30), spend_by_category_kzt: byCat(f.prev30) },
    subscriptions: { count: f.subs.length, monthly_total_kzt: r1000(f.subTotal) },
    transfers_last_30_days: { count: tr30.length, total_kzt: r1000(tr30.reduce((s, t) => s + Math.abs(t.amount), 0)), held_for_review: tr30.filter((t) => t.status === 'blocked').length },
    known_recipients_count: NX.KNOWN_RECIPIENTS.length,
    nexus_core: { risk_index_0_100: a.score, attack_chain_detected: a.chain, signals_last_hour: a.parts.map((p) => ({ signal: p.key, label: p.t, minutes_ago: Math.max(0, Math.round((Date.now() - p.ev.ts) / 60000)) })) },
    security: {
      protection_index_0_100: cs.score, grade: cs.grade,
      missing_protections: cs.items.filter((i) => !i.ok).map((i) => i.t),
      enforced_rules: { scam_call_protect: !!set.scamCallProtect, night_limit: !!set.nightLimit, remote_access_block: !!set.remoteAccessBlock, geo_lock: !!set.geoLock, cooling_period: !!set.coolingPeriod },
      call_analysis_consent: Consent.has(),
    },
    devices: { total: st.devices.length, trusted: st.devices.filter((d) => d.trusted).length, suspicious: st.devices.filter((d) => d.attacker).length },
    family_protection: { members: st.family.length, protected: st.family.filter((x) => x.protected).length },
    stop_list: { active_iocs: iocs.length, by_status: byStatus },
    last_held: clientState.lastHeld ? whyBrief(clientState.lastHeld) : null,
  };
  if (extra) ctx.request = extra;
  return ctx;
}
function initCtxPreview() {
  const chat = $('#view-banker .chat');
  if (!chat || $('#llmCtx')) return;
  const d = document.createElement('details');
  d.id = 'llmCtx';
  d.className = 'small';
  d.style.cssText = 'margin:8px 0 4px';
  d.innerHTML = '<summary style="cursor:pointer;color:var(--muted)">Что отправляется в LLM</summary>' +
    '<p class="tiny muted mt-s">Ровно то, что уходит в серверную функцию: псевдонимизированный снимок без имени, магазинов и геолокации и последние реплики диалога (ваши вопросы и ответы ассистента). Номера карт, счетов, телефонов, ИИН и имена (ваше, семьи, получателей) перед отправкой заменяются метками [карта], [счёт], [телефон], [имя]. LLM не выполняет операций. В продукте — модель в контуре банка в РК.</p>' +
    '<pre class="mono tiny" id="llmCtxJson" style="max-height:220px;overflow:auto;white-space:pre-wrap;word-break:break-word;background:var(--bg2);padding:10px;border-radius:10px;margin:6px 0 0"></pre>';
  d.addEventListener('toggle', () => { if (d.open) refreshCtxPreview(); });
  const log = $('#chatLog');
  if (log && log.parentNode === chat) chat.insertBefore(d, log); else chat.appendChild(d);
}
function refreshCtxPreview() {
  const d = $('#llmCtx'), pre = $('#llmCtxJson');
  if (!d || !pre || !d.open) return;
  try { pre.textContent = JSON.stringify(llmPayload(buildContext()), null, 2); } catch (e) { pre.textContent = 'Не удалось собрать контекст'; }
}
const LLM_REASON = {
  disabled_by_flag: 'LLM выключен параметром ?llm=off — работают встроенные сценарии',
  local_static_server: 'Локальный сервер без серверной функции — работают встроенные сценарии',
  not_configured: 'Ключ API не настроен на сервере — работают встроенные сценарии',
  timeout: 'Серверная функция не ответила вовремя — работают встроенные сценарии',
};
function setLlmBadge() {
  const b = $('#llmBadge'); if (!b) return;
  b.className = 'badge ' + (LLM.ok ? 'violet' : 'info');
  b.textContent = LLM.ok ? 'Claude · ' + (LLM.model || 'LLM') : 'Локальный AI-движок';
  b.title = LLM.ok ? 'Свободные вопросы обрабатывает LLM через серверную функцию' : (LLM_REASON[LLM.reason] || 'Серверная функция /api/chat недоступна — работают встроенные сценарии');
}
function checkLlm(force) {
  if (LLM.checking) return LLM.checking;
  if (typeof NX.llmStatus !== 'function') { LLM.ok = false; setLlmBadge(); return Promise.resolve(LLM); }
  LLM.checking = NX.llmStatus({ timeout: 1500, force: !!force })
    .then((j) => { LLM.ok = !!(j && j.ok); LLM.model = (j && j.model) || ''; LLM.reason = (j && j.reason) || ''; })
    .catch(() => { LLM.ok = false; LLM.reason = 'network'; })
    .then(() => { LLM.checking = null; LLM.checkedAt = Date.now(); setLlmBadge(); return LLM; });
  return LLM.checking;
}
async function askLlm(context) {
  let ctrl = null;
  try { ctrl = new AbortController(); } catch (e) { ctrl = null; }
  const timer = setTimeout(() => { try { if (ctrl) ctrl.abort(); } catch (e) { /* ignore */ } }, LLM_TIMEOUT);
  try {
    const req = fetch(NX.llmEndpoint || LLM.endpoint, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(Object.assign({ mode: 'chat' }, llmPayload(context))), signal: ctrl ? ctrl.signal : undefined,
    }).then((r) => r.json().catch(() => ({})).then((j) => ({ r, j })));
    const res = await withTimeout(req, LLM_TIMEOUT + 300, 'timeout');
    if (!res.r.ok || !res.j || !res.j.reply) { const err = new Error((res.j && (res.j.message || res.j.error)) || 'HTTP ' + res.r.status); err.reason = (res.j && (res.j.reason || res.j.error)) || 'http_' + res.r.status; throw err; }
    return res.j;
  } finally { clearTimeout(timer); }
}
// opts: {advice, scan, display, displayHtml, llmContent, local, contextExtra}
export function ask(q, opts) {
  const o = opts || {};
  addMsg('user', o.displayHtml || esc(o.display || q));
  let local;
  try { local = o.local || (o.advice ? adviceAnswer(o.scan || lastScan) : answer(q)); } catch (e) { console.error(e); local = { fallback: true, html: 'Не получилось обработать вопрос встроенным движком.' }; }
  if (local.event) { try { NX.addEvent(local.event); } catch (e) { console.error(e); } }
  if (!LLM.ok && !FLAGS.llmOff && Date.now() - LLM.checkedAt > 30000) checkLlm();
  const llmContent = o.llmContent || q;
  chatQueue = chatQueue.then(async () => {
    chatHistory.push({ role: 'user', content: llmContent });
    const t = typingEl();
    if (local.action || !LLM.ok) {
      await sleep(350 + Math.random() * 400);
      t.remove();
      chatHistory.push({ role: 'assistant', content: htmlToText(local.html) });
      addMsg('bot', local.html, local.actions);
      return;
    }
    // свободный вопрос → LLM; при ошибке или таймауте — встроенный ответ
    try {
      const j = await askLlm(buildContext(o.contextExtra));
      t.remove();
      chatHistory.push({ role: 'assistant', content: j.reply });
      addMsg('bot', (local.llmPrefix || '') + mdToHtml(j.reply), local.actions && local.actions.length && !local.fallback ? local.actions : null, { engine: 'Claude' });
    } catch (e) {
      t.remove();
      LLM.ok = false; LLM.reason = (e && e.reason) || 'request_failed'; LLM.checkedAt = Date.now();
      if (typeof NX.llmMarkDown === 'function') NX.llmMarkDown(LLM.reason);
      setLlmBadge();
      chatHistory.push({ role: 'assistant', content: htmlToText(local.html) });
      addMsg('bot', local.html + '<div class="tiny muted mt-s">LLM сейчас недоступна — ответ встроенного движка.</div>', local.actions);
    }
  }).catch((e) => console.error(e));
  refreshCtxPreview();
}

const CAT_WORDS = [
  [/кафе|ресторан|кофе|кофейн|еда вне|обед|доставк[а-я]* еды/, 'Кафе и рестораны'],
  [/продукт|супермаркет|магазин|продовол/, 'Продукты'],
  [/такси|транспорт|бензин|азс|проезд|машин/, 'Транспорт'],
  [/подписк/, 'Подписки'],
  [/развлеч|кино|игр|steam/, 'Развлечения'],
  [/аптек|здоров|врач|лекарств|клиник/, 'Здоровье'],
  [/онлайн|маркетплейс|wildberries|ozon|покупк/, 'Онлайн-покупки'],
  [/коммун|свет|газ|интернет|связь/, 'Коммунальные'],
  [/перевод/, 'Переводы'],
];
function parsePeriod(s) {
  const now = new Date();
  const d0 = new Date(now); d0.setHours(0, 0, 0, 0);
  if (/сегодня/.test(s)) return { from: d0.getTime(), label: 'сегодня' };
  if (/вчера/.test(s)) return { from: d0.getTime() - 86400000, to: d0.getTime(), label: 'вчера' };
  if (/недел/.test(s)) return { from: Date.now() - 7 * 86400000, label: 'за 7 дней' };
  if (/прошл[а-я]*\s+месяц/.test(s)) return { from: new Date(now.getFullYear(), now.getMonth() - 1, 1).getTime(), to: new Date(now.getFullYear(), now.getMonth(), 1).getTime(), label: 'в прошлом месяце' };
  if (/3\s*месяц|квартал|три месяц/.test(s)) return { from: Date.now() - 90 * 86400000, label: 'за 3 месяца' };
  if (/этом месяце|этот месяц|текущ[а-я]* месяц/.test(s)) return { from: new Date(now.getFullYear(), now.getMonth(), 1).getTime(), label: 'в этом месяце' };
  // по умолчанию — скользящие 30 дней: ответ не зависит от даты выступления
  return { from: Date.now() - 30 * 86400000, label: 'за 30 дней' };
}
function spendIn(p, cat) {
  let sum = 0, n = 0; const by = {};
  S().transactions.forEach((t) => {
    if (t.amount >= 0 || t.status === 'blocked' || t.ts < p.from || (p.to && t.ts >= p.to)) return;
    if (cat && t.category !== cat) return;
    sum += -t.amount; n++; by[t.category] = (by[t.category] || 0) + -t.amount;
  });
  return { sum, n, by };
}
function table(rows) { return '<table class="mini-table">' + rows.map((r) => '<tr><td>' + r[0] + '</td><td>' + r[1] + '</td></tr>').join('') + '</table>'; }

const CALL_RE = /(мне|маме|папе|бабушке|дедушке|нам)\s+(сейчас\s+)?звон|звонят|звонит[\s\S]{0,40}(банк|служб|полиц|следоват|сотрудник)|позвонил[аи]?[\s\S]{0,40}(банк|служб|полиц|следоват)|что делать[\s\S]{0,30}звон/;
const TRANSFER_RE = /(переведи|перевести|отправь|отправить|скинь|скинуть|оплати(?![а-я]))\D*?(\d+(?:[\s ]\d{3})*(?:[.,]\d+)?)(к(?![а-я])|\s?тыс[а-я]*\.?|\s?т\.(?![а-я]))?/;

function answer(raw) {
  const s = String(raw || '').toLowerCase().replace(/ё/g, 'е');
  const st = S();
  const scanInput = String(raw || '').replace(/^\s*(проверь|проверить)[:\s-]*/i, '');
  const scanTrigger = /^\s*(проверь|проверить|это мошенник|это развод|это скам)/.test(s) || NX.extractUrls(raw).length > 0;
  // 0) «почему удержан перевод?» — объяснение из факторов, без LLM
  if (/почему/.test(s) && /(удерж|заблок|останов|отклон|не прош|не уш|подтвержд|тревог)/.test(s)) {
    const w = resolveWhy(/тревог/.test(s) ? 'core' : 'last');
    return { action: true, html: explainHtml(w), actions: whyActions(w) };
  }
  // 1) «мне звонят — что делать?» с контекстом Core и стоп-листа
  if (!scanTrigger && CALL_RE.test(s)) return callAdvice();
  // 2) проверка подозрительного сообщения (ручная проверка: Core не считает её атакой)
  const scan = NX.scanText(scanInput);
  if (scanTrigger || scan.score >= 55) {
    const lvl = scan.level;
    const reasons = scan.reasons.filter((r) => !r.good).slice(0, 4);
    return {
      action: true,
      html: levelIcon(lvl, 16) + ' <b>' + esc(scan.verdict) + '</b> (индекс риска ' + scan.score + '/100)<br>Категория: ' + esc(scan.category) +
        (reasons.length ? '<ul>' + reasons.map((r) => '<li>' + esc(r.why) + '</li>').join('') + '</ul>' : '<br>') +
        ((scan.iocHits || []).length ? 'Реквизиты из сообщения уже известны банку: ' + scan.iocHits.map((h) => esc(h.matched || h.raw) + ' — ' + esc(NX.iocs.label(h.status))).join('; ') + '.<br>' : '') +
        '<b>Что делать:</b> ' + esc(scan.advice[0]) + '.',
      actions: [{ label: 'Подробный разбор', fn: () => { go('scam'); switchScamTab('text'); const ta = $('#scamText'); if (ta) ta.value = scanInput; runTextScan(); } }],
      event: { type: 'scan_manual', manual: true, source: 'AI-банкир', severity: lvl, title: 'Проверка сообщения в чате', details: scan.category + ' · индекс ' + scan.score },
    };
  }
  // 3) объяснение тревог Core («опасн» — только как отдельное слово, не «безопасность»)
  if (/что происходит|тревог|угроз|атак|(^|[^a-z])core|(^|[^а-я])опасн/.test(s) && !/cyberscore|киберскор|индекс защиты/.test(s)) {
    const a = NX.Core.assess();
    if (!a.parts.length) return { html: 'NEXUS Core не видит сигналов атаки за последний час. Защита звонка, проверка сообщений и проверка переводов работают в штатном режиме.' };
    const hasDevice = a.parts.some((p) => p.key === 'device' || p.key === 'remote');
    const actions = [];
    if (hasDevice) actions.push({ label: 'Завершить чужие сеансы', cls: 'danger', fn: () => { const n = killOtherSessions(); addMsg('bot', 'Чужие сеансы завершены (' + NX.countOf(n, ['устройство', 'устройства', 'устройств']) + '). Сигналы Core отмечены как разобранные.'); } });
    actions.push({ label: 'Открыть «Проверку защиты»', fn: () => go('security') });
    return { action: true, html: explainCore(), actions };
  }
  // 4) перевод (только повелительное наклонение или инфинитив; «к» — вплотную к числу)
  const tm = s.match(TRANSFER_RE);
  if (tm) {
    let amount = parseFloat(tm[2].replace(/[\s ]/g, '').replace(',', '.'));
    if (tm[3]) amount *= 1000;
    if (!amount || !isFinite(amount)) return { html: 'Не понял сумму перевода. Напишите, например: «Переведи 15000 маме».' };
    const rc = NX.KNOWN_RECIPIENTS.find((r) => {
      const n = r.name.toLowerCase();
      return (/мам/.test(s) && /мама/.test(n)) || (/сестр/.test(s) && /сестра/.test(n)) || (/аренд|марат/.test(s) && /марат/.test(n)) || n.split(/[\s.()]+/).some((w) => w.length > 3 && s.includes(w.slice(0, -1)));
    });
    const risk = NX.scoreTransfer({ amount, recipientId: rc ? rc.id : null, account: rc ? rc.account : '', purpose: '', onCall: callActive });
    return {
      action: true,
      html: 'Подготовил перевод <b>' + NX.fmt(amount) + '</b> → ' + (rc ? '<b>' + esc(rc.name) + '</b>' : 'новому получателю') + '.<br>Предварительная оценка перевода: ' + NX.badge(risk.score) + ' — ' + esc((DEC_VIEW[risk.decision] || DEC_VIEW.allow).title.toLowerCase()) +
        (risk.factors.length ? '<ul>' + risk.factors.slice(0, 3).map((f) => '<li>' + esc(f.t) + '</li>').join('') + '</ul>' : ''),
      actions: [{ label: 'Открыть форму перевода', cls: 'primary', fn: () => { go('transfer'); prefillTransfer(rc ? rc.id : 'new', amount); } }],
    };
  }
  // 5) карта
  if (/разблок/.test(s) && /карт/.test(s)) {
    return { action: true, html: 'Разблокировать карту ' + esc(st.user.card) + '?', actions: [{ label: 'Да, разблокировать', cls: 'ok', fn: () => { setCardBlocked(false); addMsg('bot', 'Карта разблокирована.'); } }] };
  }
  if (/заблок|блокир|украл|потерял/.test(s) && /карт/.test(s)) {
    return { action: true, html: 'Заблокировать карту <b>' + esc(st.user.card) + '</b>? Все операции по карте будут остановлены. Разблокировать можно в разделе «Помощь → Проверка защиты».', actions: [{ label: 'Заблокировать', cls: 'danger', fn: () => { setCardBlocked(true); addMsg('bot', 'Карта заблокирована. Если вы сообщали кому-то данные карты — смените и пароль от приложения.'); } }, { label: 'Отмена', fn: () => addMsg('bot', 'Хорошо, карта остаётся активной.') }] };
  }
  // 6) безопасность / индекс защиты (до финансовых интентов)
  if (/cyberscore|киберскор|кибер|безопасн|защит|индекс защиты|скор/.test(s)) {
    const cs = protection();
    const miss = cs.items.filter((i) => !i.ok);
    return {
      html: (FULL ? 'Защищённость: <b>' + cs.score + '/100</b> — ' + esc(cs.grade) + '.' : 'Включено мер защиты: <b>' + (cs.items.length - miss.length) + ' из ' + cs.items.length + '</b>.') +
        (miss.length ? '<br>Чтобы повысить безопасность:<ul>' + miss.slice(0, 4).map((i) => '<li>' + esc(i.t) + (FULL ? ' (+' + i.pts + ')' : '') + '</li>').join('') + '</ul>' : '<br>Все меры защиты включены.') +
        (FULL && cs.threatPenalty ? '<br>Активные сигналы NEXUS Core снижают индекс на ' + cs.threatPenalty + '.' : '') +
        '<br>Включённые настройки «Безопасности» применяются к переводам как правила.',
      actions: [{ label: 'Открыть «Проверку защиты»', fn: () => go('security') }],
    };
  }
  // 7) баланс
  if (/баланс|сколько (у меня )?денег|остаток|на счет|на карте/.test(s)) {
    return { html: 'Доступный баланс: <b>' + NX.fmt(st.user.balance) + '</b><br>На накопительном счёте: <b>' + NX.fmt(st.user.savings) + '</b>' + (st.user.cardBlocked ? '<br>Карта сейчас заблокирована.' : '') };
  }
  // 8) подписки
  if (/подписк/.test(s)) {
    const f = NX.finance();
    return { html: 'Найдено <b>' + NX.countOf(f.subs.length, ['регулярная подписка', 'регулярные подписки', 'регулярных подписок']) + '</b> на <b>' + NX.fmt(f.subTotal) + '</b> в месяц (' + NX.fmt(f.subTotal * 12) + ' в год):' + table(f.subs.map((x) => [esc(x.merchant) + (st.subsCancelled.includes(x.merchant) ? ' <span class="muted">(отключена)</span>' : ''), NX.fmt(x.amount)])), actions: FULL ? [{ label: 'Управлять подписками', fn: () => go('finance') }] : null };
  }
  // 9) доходы
  if (/доход|зарплат|заработ|поступлен/.test(s) && !/прогноз|хватит|до зарплат/.test(s)) {
    const p = parsePeriod(s);
    const inc = st.transactions.filter((t) => t.amount > 0 && t.type !== 'internal' && t.ts >= p.from && (!p.to || t.ts < p.to));
    const sum = inc.reduce((a, t) => a + t.amount, 0);
    return { html: 'Доходы ' + p.label + ': <b>' + NX.fmt(sum) + '</b>' + (inc.length ? table(inc.slice(0, 5).map((t) => [esc(t.merchant) + ' · ' + NX.date(t.ts), NX.fmt(t.amount)])) : '') };
  }
  // 10) экономия / советы
  if (/эконом|сэконом|накоп|совет|бюджет|сберечь|отложить|цел[ьи]/.test(s)) {
    const f = NX.finance();
    return { html: 'Мои рекомендации на основе ваших трат:<ul>' + f.insights.map((i) => '<li><b>' + esc(i.t) + '</b> — ' + esc(i.d) + '</li>').join('') + '</ul>Цель «' + esc(st.goal.name) + '»: накоплено ' + NX.fmt(st.goal.saved) + ' из ' + NX.fmt(st.goal.target) + '.', actions: FULL ? [{ label: 'Открыть «Финансы»', fn: () => go('finance') }] : null };
  }
  // 11) прогноз
  if (/прогноз|хватит|до зарплат|конец месяц/.test(s)) {
    const now = new Date();
    const p = { from: new Date(now.getFullYear(), now.getMonth(), 1).getTime() };
    const sp = spendIn(p).sum;
    const day = now.getDate();
    const dim = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
    const forecast = (sp / Math.max(day, 1)) * dim;
    return { html: 'Вы потратили <b>' + NX.fmt(sp) + '</b> за ' + NX.countOf(day, ['день', 'дня', 'дней']) + ' месяца. При текущем темпе расходы за месяц составят около <b>' + NX.fmt(forecast) + '</b>. Баланса ' + NX.fmt(st.user.balance) + ' ' + (st.user.balance > forecast - sp ? '<b class="ok-text">хватит</b> до конца месяца.' : '<b class="warn-text">может не хватить</b> — сократите необязательные траты.') };
  }
  // 12) история операций
  if (/последн|истори|операци|выписк|транзакц/.test(s)) {
    return { html: 'Последние операции:' + table(st.transactions.slice(0, 7).map((t) => [esc(t.merchant) + ' <span class="muted">· ' + NX.date(t.ts) + '</span>', '<span style="color:' + (t.amount > 0 ? 'var(--ok)' : 'inherit') + '">' + NX.fmtSigned(t.amount) + '</span>'])) };
  }
  // 13) расходы (категория / период)
  if (/потрат|трат|расход|ушло|стоил|спустил|оплатил|заплатил|больше всего/.test(s) || CAT_WORDS.some(([re]) => re.test(s))) {
    const p = parsePeriod(s);
    const catEntry = CAT_WORDS.find(([re]) => re.test(s));
    if (catEntry && !/больше всего/.test(s)) {
      const r = spendIn(p, catEntry[1]);
      const all = spendIn(p).sum;
      return { html: 'На «' + esc(catEntry[1]) + '» ' + p.label + ' — <b>' + NX.fmt(r.sum) + '</b> (' + NX.countOf(r.n, ['операция', 'операции', 'операций']) + ', ' + (all ? Math.round((r.sum / all) * 100) : 0) + '% всех расходов).' };
    }
    const r = spendIn(p);
    const top = Object.entries(r.by).sort((a, b) => b[1] - a[1]);
    const topCat = top.find((x) => x[0] !== 'Переводы');
    return { html: 'Расходы ' + p.label + ': <b>' + NX.fmt(r.sum) + '</b>. Больше всего (без учёта переводов) уходит на <b>' + esc(topCat ? topCat[0] : '—') + '</b>.' + table(top.slice(0, 6).map(([c, v]) => [esc(c), NX.fmt(v)])), actions: FULL ? [{ label: 'Подробная аналитика', fn: () => go('finance') }] : null };
  }
  // 14) как распознать мошенников
  if (/мошенн|развод|звонок|как распознать|обман|скам/.test(s)) {
    return { html: 'Главные признаки мошенников:<ul><li>Представляются «службой безопасности», полицией, госорганами</li><li>Просят код из SMS, CVV, пароль</li><li>Предлагают перевести деньги на «безопасный счёт»</li><li>Торопят и пугают: «срочно», «через 10 минут»</li><li>Просят установить приложение (AnyDesk и др.)</li></ul>Пришлите мне текст подозрительного сообщения — я проверю его.', actions: [{ label: 'Проверить звонок', fn: () => { go('scam'); switchScamTab('call'); } }, { label: 'Защита звонка', fn: () => go('shield') }] };
  }
  if (/привет|здравств|салем|сәлем|добрый|hello|(^|[^a-z])hi([^a-z]|$)/.test(s)) return { html: 'Здравствуйте! Чем могу помочь? Объясню решение NEXUS, подскажу, что делать при подозрительном звонке, проверю сообщение или подготовлю перевод.' };
  if (/спасибо|рахмет|благодар/.test(s)) return { html: 'Пожалуйста! Берегите себя и свои деньги.' };
  if (/что (ты )?умеешь|помощ|help|команд/.test(s)) return { html: 'Я умею:<ul><li>объяснять, почему NEXUS удержал перевод или поднял тревогу («Почему?»)</li><li>подсказывать, что делать, если звонят «из банка» или полиции</li><li>проверять сообщения и ссылки на мошенничество</li><li>готовить переводы с проверкой</li><li>блокировать карту</li><li>отвечать на вопросы о балансе и расходах</li></ul>' };
  return { fallback: true, html: 'Я пока не уверен, что понял вопрос. Попробуйте спросить по-другому, например:', actions: SUGGEST.slice(0, 4).map((x) => ({ label: x, fn: () => ask(x) })) };
}

function callAdvice() {
  const st = S();
  const a = NX.Core.assess();
  const callPart = a.parts.find((p) => p.key === 'call');
  const prot = !!st.settings.scamCallProtect;
  const nIoc = safeIocs().length;
  let html = '<b>Если вам звонят «из банка», полиции или госоргана:</b><ol style="margin:6px 0 0;padding-left:18px">' +
    '<li><b>Положите трубку.</b> Настоящий банк не просит коды из SMS, CVV и перевод на «безопасный счёт».</li>' +
    '<li>Перезвоните в банк сами — по номеру на обороте карты.</li>' +
    '<li>Не устанавливайте приложения (AnyDesk, RustDesk) по просьбе звонящего.</li>' +
    '<li>Если уже назвали код или данные карты — заблокируйте карту.</li></ol>';
  if (callPart) html += '<div class="notice warn mt-s">NEXUS уже распознал звонок мошенника ' + esc(NX.ago(callPart.ev.ts)) + '. ' + (prot ? 'Переводы во время звонка удерживаются для проверки.' : 'Переводы сейчас требуют подтверждения.') + '</div>';
  else html += '<div class="notice mt-s">Включите «Защиту звонка» — NEXUS распознает сценарий мошенника во время разговора и предупредит до просьбы кода.</div>';
  if (!prot) html += '<div class="small muted mt-s">Совет: включите «Защиту от звонков мошенников» — тогда переводы во время подозрительного звонка будут удерживаться для проверки.</div>';
  if (nIoc) html += '<div class="small muted mt-s">В стоп-листе NEXUS сейчас ' + NX.countOf(nIoc, ['реквизит', 'реквизита', 'реквизитов']) + ' мошенников: перевод на них будет остановлен для проверки.</div>';
  const actions = [{ label: 'Защита звонка', cls: 'primary', fn: () => go('shield') }];
  if (!prot) actions.push({ label: 'Включить защиту от звонков', fn: () => { S().settings.scamCallProtect = true; NX.save(); NX.toast('Защита включена', 'Переводы во время подозрительного звонка удерживаются', 'ok'); addMsg('bot', 'Готово: переводы во время подозрительного звонка будут удерживаться для проверки.'); renderCorePill(); } });
  actions.push({ label: 'Заблокировать карту', cls: 'danger', fn: () => { setCardBlocked(true); addMsg('bot', 'Карта заблокирована. Разблокировать можно в разделе «Помощь → Проверка защиты».'); } });
  return { action: true, html, actions };
}

const CAT_ADVICE = {
  'Ложная служба безопасности': ['Не отвечайте и не перезванивайте по номерам из сообщения', 'Банк никогда не просит коды, CVV и перевод на «безопасный счёт»', 'Позвоните в банк сами по номеру на обороте карты'],
  'Выманивание кодов': ['Никому не называйте код из SMS — им подтверждают операции', 'Если код уже назван — сразу позвоните в банк по номеру на карте'],
  'Фишинг': ['Не открывайте ссылку и не вводите данные карты', 'Откройте приложение банка вручную, а не по ссылке'],
  'Ложная блокировка': ['Проверьте статус карты в приложении банка, а не по ссылке из сообщения'],
  '«Родственник в беде»': ['Позвоните родственнику на старый, знакомый номер', 'Не переводите деньги на карту «друга»', 'Задайте вопрос, ответ на который знает только он'],
  'Приз / компенсация': ['Настоящие розыгрыши не просят оплатить доставку или ввести данные карты', 'Не переходите по ссылке из сообщения'],
  'Инвестиционный скам': ['Гарантированной доходности не бывает — это признак пирамиды', 'Проверьте компанию в реестре лицензий АРРФР'],
  'Удалённый доступ': ['Не устанавливайте AnyDesk / RustDesk по просьбе собеседника', 'Если уже установили — удалите приложение и позвоните в банк'],
  'Лжеправоохранители': ['Полиция не проводит «спецопераций» по телефону и не просит переводить деньги', 'Положите трубку и позвоните в 102 сами'],
  'Мошенничество с объявлениями': ['Не вносите предоплату по ссылке из мессенджера', 'Пользуйтесь безопасной сделкой только внутри площадки'],
  'Известная мошенническая сеть': ['Реквизиты из сообщения уже в стоп-листе — не переводите на них деньги'],
  'QR-фишинг (квишинг)': ['Не сканируйте QR-коды с наклеек и из рассылок', 'Не вводите данные карты на сайте из QR-кода'],
};
function adviceAnswer(ls) {
  const res = ls && ls.res;
  if (!res) return { html: 'Пришлите текст сообщения в разделе «Проверить» — я разберу его и подскажу, что делать.', actions: [{ label: 'Открыть «Проверить»', fn: () => go('scam') }] };
  const steps = (CAT_ADVICE[res.category] || []).concat(res.advice || []).filter((x, i, arr) => arr.indexOf(x) === i).slice(0, 5);
  const verdictLine = '<div class="notice" style="margin-bottom:8px">Вердикт NEXUS (детерминированный антифрод — LLM его не меняет): <b>' + esc(res.verdict) + '</b> · индекс риска ' + res.score + '/100 · ' + esc(res.category) + '</div>';
  const ifDone = res.level === 'low' ? '' : '<div class="small mt-s"><b>Если вы уже:</b><ul><li>перешли по ссылке и ввели данные — заблокируйте карту и смените пароль приложения;</li><li>назвали код из SMS — сразу позвоните в банк по номеру на обороте карты;</li><li>перевели деньги — позвоните в банк немедленно (чем раньше, тем выше шанс задержать платёж), затем подайте заявление в полицию (102).</li></ul></div>';
  const html = verdictLine + '<b>Что делать с этим сообщением</b><ol style="margin:6px 0 0;padding-left:18px">' + steps.map((x) => '<li>' + esc(x) + '</li>').join('') + '</ol>' + ifDone;
  const actions = [];
  if (res.level !== 'low') actions.push({ label: 'Заблокировать карту', cls: 'danger', fn: () => { setCardBlocked(true); addMsg('bot', 'Карта заблокирована. Разблокировать можно в разделе «Помощь → Проверка защиты».'); } });
  if (res.level === 'high' && NX.Decoy) actions.push({ label: 'Передать роботу-приманке', fn: () => startDecoy() });
  return { html, actions, llmPrefix: verdictLine };
}

/* ================= «ПОЧЕМУ?» — ОБЪЯСНЕНИЕ РЕШЕНИЙ ================= */
const LAST_WHY_KEY = 'nexus_ai_last_why';
export function whySnapshot(kind, inp, r, extra) {
  return Object.assign({
    kind, ts: Date.now(), amount: Math.abs(inp.amount || 0), to: inp.name || inp.account || '',
    score: r.score || 0, decision: r.decision || 'allow', scoreDecision: r.scoreDecision || '',
    factors: (r.factors || []).slice(0, 10).map((f) => ({ t: f.t, d: f.d || '', w: f.w || 0, rule: !!f.rule, core: !!f.core, key: f.key || '' })),
    ioc: r.ioc ? { kind: r.ioc.kind, raw: r.ioc.raw, status: r.ioc.status, label: r.ioc.label, sources: (r.ioc.sources || []).slice(), firstSeen: r.ioc.firstSeen || r.ioc.ts || 0 } : null,
    mule: r.mule ? { note: r.mule.note } : null, chain: !!r.chain,
    constitution: r.constitution && Array.isArray(r.constitution.hits) && r.constitution.hits.length ? r.constitution.hits.map((h) => ({ n: h.n, title: h.title || '', decision: h.decision, why: h.why || '' })) : null,
  }, extra || {});
}
export function rememberWhy(w) {
  clientState.lastHeld = w;
  try { window.sessionStorage.setItem(LAST_WHY_KEY, JSON.stringify(w)); } catch (e) { /* ignore */ }
}
export function loadLastWhy() {
  try { const raw = window.sessionStorage.getItem(LAST_WHY_KEY); if (raw) { const w = JSON.parse(raw); if (w && w.kind) clientState.lastHeld = w; } } catch (e) { /* ignore */ }
}
function resolveWhy(ref) {
  if (ref && typeof ref === 'object') {
    if (ref.kind) return ref;
    if (Array.isArray(ref.factors)) return whySnapshot('transfer', { amount: ref.amount || 0, name: ref.to || '' }, ref);
  }
  const key = ref == null ? 'last' : String(ref);
  if (key === 'core' || key === 'shield' || key === 'call' || key === 'alert') return { kind: 'core' };
  if (key === 'last' || key === '') {
    if (clientState.lastHeld) return clientState.lastHeld;
    const t = S().transactions.find((x) => x.why);
    return t ? t.why : { kind: 'core' };
  }
  const tx = S().transactions.find((x) => x.id === key);
  if (tx && tx.why) return tx.why;
  if (tx) return { kind: 'transfer', ts: tx.ts, amount: Math.abs(tx.amount), to: tx.merchant, score: tx.risk || 0, decision: tx.status === 'blocked' ? 'block' : 'allow', factors: [] };
  return { kind: 'core' };
}
function explainCore() {
  const a = NX.Core.assess();
  if (!a.parts.length) return '<b>NEXUS Core сейчас не видит сигналов атаки</b><p class="small mt-s">За последние 60 минут нет мошеннических SMS, переходов по фишинговым ссылкам, входов с новых устройств и распознанных звонков мошенников. Ручные проверки сообщений не считаются атакой.</p>';
  return '<b>' + (a.chain ? 'Почему NEXUS Core видит цепочку атаки' : 'Почему NEXUS Core поднял тревогу') + '</b><p class="small mt-s">Индекс риска ' + a.score + '/100 по сигналам за последние 60 минут:</p><ul class="reasons">' +
    a.parts.map((p) => '<li><span class="ri" style="color:var(--violet-ink)">' + NX.icon('brain', '', 14) + '</span><span><b>' + esc(p.t) + '</b><div class="tiny muted">' + esc(p.ev.source || '') + ' · ' + esc(NX.ago(p.ev.ts)) + '</div></span><span class="w">+' + p.w + '</span></li>').join('') + '</ul>' +
    (a.chain ? '<p class="small">По отдельности эти события выглядят безобидно, вместе — типичный сценарий захвата аккаунта. Поэтому переводы сейчас проверяются строже.</p>' : '') +
    '<p class="small"><b>Что делать:</b> не подтверждайте переводы по просьбе звонящих; если вход был не ваш — завершите чужие сеансы.</p>';
}
function explainHtml(w) {
  if (!w || w.kind === 'core') return explainCore();
  const head = w.decision === 'block' ? (w.kind === 'demo' ? 'Почему NEXUS удержал смену лимита' : 'Почему перевод удержан для проверки')
    : w.decision === 'confirm' ? 'Почему перевод потребовал подтверждения' : 'Как NEXUS оценил перевод';
  let h = '<b>' + esc(head) + '</b><div class="small mt-s">' + NX.fmt(w.amount || 0) + ' → ' + esc(w.to || 'получатель') + ' · ' + esc(NX.dateTime(w.ts || Date.now())) + '</div>';
  h += '<p class="small mt-s">Индекс риска <b>' + (w.score || 0) + '/100</b>. Пороги проверки перевода: от 30 — подтверждение, от 60 — удержание для проверки.</p>';
  if (w.note) h += '<div class="notice mt-s">' + esc(w.note) + '</div>';
  if (w.coreParts && w.coreParts.length) h += '<div class="small mt-s"><b>Сигналы NEXUS Core с устройства клиента:</b></div><ul class="reasons">' + w.coreParts.map((p) => '<li><span class="ri" style="color:var(--violet-ink)">' + NX.icon('brain', '', 14) + '</span><span>' + esc(p.t) + '</span><span class="w">+' + (p.w || 0) + '</span></li>').join('') + '</ul>';
  if (w.constitution && w.constitution.length) h += '<div class="small mt-s"><b>Сработали ваши правила</b> — те, что вы установили сами:</div>' + cxHitsHtml(w.constitution);
  const fac = w.constitution && w.constitution.length ? bankFactors(w.factors) : (w.factors || []);
  const rules = fac.filter((f) => f.rule), other = fac.filter((f) => !f.rule);
  if (rules.length) h += '<div class="small mt-s"><b>Сработали правила</b> (решают независимо от индекса):</div>' + factorList(rules);
  if (other.length) h += '<div class="small mt-s"><b>Факторы индекса риска:</b></div>' + factorList(other, 6);
  if (w.ioc) h += iocNotice(w.ioc);
  if (w.mule) h += '<div class="notice warn mt-s">Получатель есть в базе дропов банка (синтетические данные): ' + esc(w.mule.note) + '.</div>';
  const next = w.decision === 'block'
    ? 'Деньги остались на счёте. Сотрудник антифрод-центра перезвонит с номера на обороте карты; если операция ваша — подтвердите её в этом разговоре. На звонки с других номеров не отвечайте.'
    : w.decision === 'confirm' ? 'Перевод пройдёт после контрольного вопроса и паузы. Если вас торопят по телефону — положите трубку.' : 'Перевод не вызвал подозрений.';
  h += '<p class="small mt-s"><b>Что дальше:</b> ' + next + '</p><div class="tiny muted mt-s">Объяснение собрано из факторов проверки перевода и сигналов NEXUS Core — без LLM.</div>';
  return h;
}
function plainExplain(w) {
  if (!w || w.kind === 'core') return esc(htmlToText(explainCore())).replace(/\n+/g, '<br>');
  const top = (w.factors || []).filter((f) => !f.rule).slice(0, 2).map((f) => f.t.toLowerCase());
  return (w.decision === 'block' ? 'Коротко: NEXUS придержал операцию' : 'Коротко: NEXUS попросил подтверждение') + (top.length ? ', потому что ' + esc(top.join(' и ')) : '') + '. Деньги в безопасности, а решение можно подтвердить в звонке с банком.';
}
function whyBrief(w) {
  if (!w) return null;
  if (w.kind === 'core') { const a = NX.Core.assess(); return { kind: 'core', risk_index: a.score, signals: a.parts.map((p) => p.t) }; }
  return { kind: w.kind, decision: w.decision, risk_index: w.score, rules: (w.factors || []).filter((f) => f.rule).map((f) => f.t), factors: (w.factors || []).filter((f) => !f.rule).map((f) => f.t), stop_list_status: w.ioc ? w.ioc.status : null, constitution_articles: w.constitution ? w.constitution.map((x) => 'Статья ' + x.n + ': ' + x.title) : [] };
}
function whyActions(w) {
  const actions = [];
  if (LLM.ok) actions.push({ label: 'Объяснить проще', fn: () => ask('Объясни простыми словами, почему NEXUS так решил', { local: { html: plainExplain(w) }, contextExtra: { explain: whyBrief(w) } }) });
  if (w && w.kind === 'core' && NX.Core.assess().parts.some((p) => p.key === 'device' || p.key === 'remote')) actions.push({ label: 'Завершить чужие сеансы', cls: 'danger', fn: () => { killOtherSessions(); addMsg('bot', 'Чужие сеансы завершены, сигналы Core отмечены как разобранные.'); } });
  actions.push({ label: 'Мне звонят — что делать?', fn: () => ask('Мне звонят из банка — что делать?') });
  return actions;
}
// «Почему?» на удержанном переводе, алерте или по ссылке: открывает ассистента с объяснением
export function openWhy(ref) {
  const w = resolveWhy(ref);
  const html = explainHtml(w); // до закрытия окна: закрытие демо помечает события Core разобранными
  const actions = whyActions(w);
  if (NX.isModalOpen && NX.isModalOpen()) NX.closeModal();
  go('banker');
  const q = w.kind === 'core' ? 'Почему NEXUS поднял тревогу?' : 'Почему?';
  chatQueue = chatQueue.then(() => {
    addMsg('user', esc(q));
    chatHistory.push({ role: 'user', content: q });
    chatHistory.push({ role: 'assistant', content: htmlToText(html) });
    addMsg('bot', html, actions);
  }).catch((e) => console.error(e));
  return w;
}
