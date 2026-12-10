// NEXUS AI 3.0: цикл защиты, детектор манипуляций, «Заблокировать всё», возврат денег, Trust Circle, Transaction DNA.

import { $, B, NX, audit, cnt, dead, dispAcc, esc, saveB, signer } from './state.js';
import { current, dispIoc, effSt, go, iocForAccount, render, safeParse, srcText, stLabel } from './ioc.js';
import { attackSince, closeBtn, isAttackLive, liveState, renderLive } from './overview.js';
import { CONS_WINDOW, gName, guardianOf, sameClient, str } from './constitution.js';
import { bmodal } from './monitor.js';
import { handleIocs, handleSeen, modalRefresh } from './intel.js';
import { chainForAccount } from './chain.js';

/* =====================================================================
   NEXUS AI 3.0 · цикл DETECT → UNDERSTAND → PREDICT → PROTECT → INVESTIGATE → RECOVER
   ===================================================================== */
const KIND_ICON = { safe_return: 'reset', emergency: 'shield', leak_merchant: 'card', leak_honey: 'target', sd_dispute: 'shieldCheck', mule_exit: 'users', credit_lock: 'lock' }; // в наборе иконок нет 'user' — берём 'users'
const KIND_RU = { safe_return: 'обращение клиента', emergency: 'обращение клиента', leak_merchant: 'Карты для магазинов · симуляция', leak_honey: 'Карты для магазинов · симуляция', sd_dispute: 'Безопасная сделка · симуляция', mule_exit: 'Не стань дропом · демо', credit_lock: 'Кредитный замок · демо' };
const isLeakKind = (i) => !!(i && (i.kind === 'leak_merchant' || i.kind === 'leak_honey'));
const LR = () => (NX.LeakRadar && typeof NX.LeakRadar.bankIncidentHTML === 'function' ? NX.LeakRadar : null);
const SD = () => (NX.SafeDeal && typeof NX.SafeDeal.bankIncidentHTML === 'function' ? NX.SafeDeal : null); // safe-deal.js
const MX = () => (NX.MuleExit && typeof NX.MuleExit.bankIncidentHTML === 'function' ? NX.MuleExit : null); // mule-exit.js
const CL = () => (NX.CreditLock && typeof NX.CreditLock.bankIncidentHTML === 'function' ? NX.CreditLock : null); // credit-lock.js
// у обращений клиента (Возврат денег, Emergency) нет индекса риска — показываем тип, а не «0 · низкий»
function scoreBadge(i) {
  if (i && i.kind && !(Number(i.score) > 0)) return '<span class="badge info plain">' + esc(KIND_RU[i.kind] || 'обращение') + '</span>';
  return NX.badge(Number(i && i.score) || 0);
}
function clientFromState() {
  try { const u = NX.state && NX.state.user; return u && u.name ? String(u.name) : 'Клиент'; } catch (e) { return 'Клиент'; }
}

/* ---------- полоса цикла защиты на обзоре ---------- */
const CYCLE = [
  ['detect', 'DETECT', 'Обнаружить', 'Звонок, SMS, ссылка, подозрительное поведение'],
  ['understand', 'UNDERSTAND', 'Понять', 'Сценарий атаки и давление, сравнение с обычным переводом клиента'],
  ['predict', 'PREDICT', 'Предсказать', 'Следующий шаг мошенника, цепочка дропов'],
  ['protect', 'PROTECT', 'Защитить', 'Правила клиента, правило 24 часов, «Близкие», «Заблокировать всё»'],
  ['investigate', 'INVESTIGATE', 'Расследовать', 'Граф, стоп-лист, инциденты'],
  ['recover', 'RECOVER', 'Вернуть', 'Возврат денег: хронология, доказательства, статус'],
];
const CYCLE_GO = { detect: ['monitor', 'Мониторинг'], understand: ['overview', 'Сейчас'], predict: ['graph', 'Граф'], protect: ['overview', 'Сейчас'], investigate: ['incidents', 'Инциденты'], recover: ['incidents', 'Инциденты'] };
const CYCLE_WINDOW = 2 * 3600000;
const CYCLE_LIVE = 15 * 60000;
function logCycle(st, t, ref) {
  if (dead || !CYCLE.some((c) => c[0] === st)) return;
  const text = String(t || '').replace(/\s+/g, ' ').trim().slice(0, 170);
  if (!text) return;
  const dup = B.cycle.find((e) => e.st === st && e.t === text && Date.now() - e.ts < 8000);
  if (dup) return;
  B.cycle.unshift({ id: NX.uid('cy'), ts: Date.now(), st, t: text, ref: ref || null });
  if (B.cycle.length > 80) B.cycle.length = 80;
  saveB();
  if (current === 'overview') renderCycle();
}
let cycHtml = '';
function renderCycle() {
  const box = $('#cycleStrip'); if (!box) return;
  const now = Date.now();
  // одна строка-индикатор: видна, только пока идёт атака (isAttackLive), и считает события этой атаки
  // (за 15 минут); рутинные действия аналитика без атаки индикатор не зажигают
  const since = attackSince();
  const recent = isAttackLive() ? B.cycle.filter((e) => now - e.ts <= CYCLE_LIVE && e.ts >= since) : [];
  if (!recent.length) { if (cycHtml) { box.innerHTML = ''; cycHtml = ''; } return; }
  const lastSt = recent[0].st;
  const html = '<div class="cyc-line mb" role="group" aria-label="Стадии защиты: где сейчас атака"><span class="tiny muted">Стадии:</span>' +
    CYCLE.map((c) => {
      const evs = recent.filter((e) => e.st === c[0]);
      return '<button type="button" class="cyc-c' + (evs.length ? ' has' : '') + (c[0] === lastSt ? ' now' : '') + '" data-cycle="' + c[0] + '" title="' + esc(evs[0] ? evs[0].t : c[3]) + '">' + esc(c[2]) + (evs.length ? ' · ' + evs.length : '') + '</button>';
    }).join('<span class="cyc-sep" aria-hidden="true">›</span>') + '</div>';
  if (html === cycHtml && box.firstChild) return;
  cycHtml = html; box.innerHTML = html;
}
function openCycle(st) {
  const c = CYCLE.find((x) => x[0] === st); if (!c) return;
  const evs = B.cycle.filter((e) => e.st === st).slice(0, 30);
  const g = CYCLE_GO[st];
  const box = bmodal('<div class="row between wrap"><h3>Стадия «' + esc(c[2]) + '»</h3><span class="badge plain">' + esc(cnt(evs.length, ['событие', 'события', 'событий'])) + '</span></div><p class="small muted">' + esc(c[3]) + '.</p>' +
    '<div class="list mt" style="max-height:52vh;overflow:auto">' + (evs.map((e) => '<div class="li"' + (e.ref && e.ref.inc ? ' data-inc="' + esc(e.ref.inc) + '" role="button" tabindex="0" style="cursor:pointer"' : '') + '><span class="mono tiny muted">' + NX.time(e.ts) + '</span><div class="grow"><div class="small" style="white-space:normal">' + esc(e.t) + '</div>' + (e.ref && e.ref.inc ? '<div class="tiny muted">открыть инцидент →</div>' : '') + '</div></div>').join('') || '<div class="empty">Событий этой стадии пока нет</div>') + '</div>' +
    '<div class="row wrap mt" style="justify-content:flex-end"><button type="button" class="btn" data-close>Закрыть</button><button type="button" class="btn primary" id="cycGo">Перейти: ' + esc(g[1]) + '</button></div>', { wide: true });
  const b = $('#cycGo', box); if (b) b.onclick = () => { NX.closeModal(); go(g[0]); };
}

/* ---------- детектор манипуляций (bus manip_update от shield.js) ---------- */
const MANIP_STAGES = { authority: 'Имитация авторитета', fear: 'Манипуляция страхом', urgency: 'Искусственная срочность', isolation: 'Изоляция жертвы', access: 'Попытка получить доступ', app: 'Просьба открыть банковское приложение', money: 'Перевод денег' };
const PRESSURE_CLS = { 'высокое': 'high', 'среднее': 'warn', 'низкое': 'info' };
function stageLabel(id, fb) {
  try {
    const S2 = NX.Manip && NX.Manip.STAGES;
    const s = Array.isArray(S2) ? S2.find((x) => x && x.id === id) : S2 && typeof S2 === 'object' ? S2[id] : null;
    if (s && (s.label || typeof s === 'string')) return String(s.label || s);
  } catch (e) { /* ignore */ }
  return str(fb) || MANIP_STAGES[id] || String(id || '');
}
// упорядоченные стадии шаблона сценария (если NX.Manip загружен); 'app/access' — альтернативы одной позиции
function templateSeq(m) {
  const tid = (m.scenario && str(m.scenario.template)) || (m.attackType && str(m.attackType.id));
  if (!tid) return null;
  let T = null;
  try {
    const TT = NX.Manip && NX.Manip.TEMPLATES;
    if (Array.isArray(TT)) T = TT.find((t) => t && t.id === tid) || null;
    else if (TT && typeof TT === 'object') T = TT[tid] || null;
  } catch (e) { T = null; }
  const raw = T && (T.stages || T.sequence || T.order);
  if (!Array.isArray(raw)) return null;
  const out = [];
  raw.forEach((x) => {
    const ids = Array.isArray(x) ? x : typeof x === 'string' ? x.split('/') : x && x.id ? [x.id] : [];
    ids.forEach((id) => { if (id && out.indexOf(String(id)) < 0) out.push(String(id)); });
  });
  return out.length ? out : null;
}
function handleManip(p) {
  const at0 = p.attackType;
  const at = at0 && typeof at0 === 'object' ? { id: str(at0.id), label: str(at0.label), en: str(at0.en) } : at0 ? { id: str(at0), label: str(at0), en: '' } : null;
  const stages = (Array.isArray(p.stages) ? p.stages : []).map((s) => (typeof s === 'string' ? { id: s } : s)).filter((s) => s && s.id).map((s) => ({ id: str(s.id), label: str(s.label), quote: str(s.quote) }));
  if (!stages.length && !(at && at.label)) return;
  const prev = liveState.manip;
  const riskIndex = NX.clamp(Math.round(Number(p.riskIndex) || 0), 0, 100);
  const next = p.next && typeof p.next === 'object' && (p.next.id || p.next.label) ? { id: str(p.next.id), label: str(p.next.label) || stageLabel(str(p.next.id)), advice: str(p.next.advice) } : null;
  const pr = p.pressure && typeof p.pressure === 'object' ? { level: str(p.pressure.level), score: p.pressure.score != null ? Math.round(Number(p.pressure.score) || 0) : null } : null;
  const sc = p.scenario && typeof p.scenario === 'object' ? { template: str(p.scenario.template), matched: Number(p.scenario.matched) || 0, of: Number(p.scenario.of) || 0, inOrder: !!p.scenario.inOrder } : null;
  const key = (at ? at.id : '') + '|' + stages.map((s) => s.id).join(',');
  const m = { client: str(p.client) || (prev && prev.client) || (liveState.call && liveState.call.client) || '', attackType: at, stages, pressure: pr, scenario: sc, next, riskIndex, ts: Date.now(), key };
  liveState.manip = m;
  if (!prev || prev.key !== key) {
    logCycle('understand', 'Детектор манипуляций: ' + (at && at.label ? at.label : 'сценарий атаки') + ' · ' + cnt(stages.length, ['стадия', 'стадии', 'стадий']) + (pr && pr.level ? ' · давление ' + pr.level : ''));
    if (!prev) NX.toast('Детектор манипуляций', (m.client ? m.client + ': ' : '') + (at && at.label ? at.label : 'сценарий атаки') + ' · ' + cnt(stages.length, ['стадия', 'стадии', 'стадий']), 'high', 'brain');
  }
  if (next && (!prev || !prev.next || prev.next.id !== next.id)) logCycle('predict', 'Прогноз следующего шага мошенника: ' + next.label);
  renderLive();
}
function manipHTML(m) {
  const hitIds = m.stages.map((s) => s.id);
  const seq = (templateSeq(m) || []).slice();
  hitIds.forEach((id) => { if (seq.indexOf(id) < 0) seq.push(id); });
  const nextId = m.next && m.next.id;
  if (nextId && seq.indexOf(nextId) < 0) seq.push(nextId);
  const pr = m.pressure, sc = m.scenario;
  const meta = [];
  if (m.attackType && m.attackType.label) meta.push('<span class="badge high plain">Тип атаки: ' + esc(m.attackType.label) + (m.attackType.en && m.attackType.en !== m.attackType.label ? ' · ' + esc(m.attackType.en) : '') + '</span>');
  if (pr && pr.level) meta.push('<span class="badge ' + (PRESSURE_CLS[pr.level] || 'warn') + ' plain">Давление: ' + esc(pr.level) + (pr.score != null ? ' · ' + pr.score + ' из 100' : '') + '</span>');
  if (sc && sc.of) meta.push('<span class="badge violet plain">Совпадение со сценарием: ' + sc.matched + ' из ' + sc.of + ' стадий' + (sc.inOrder ? ' · в порядке шаблона' : '') + '</span>');
  meta.push('<span class="badge plain">индекс риска ' + m.riskIndex + ' из 100</span>');
  const track = seq.map((id, k) => {
    const s = m.stages.find((x) => x.id === id);
    const hit = !!s, nx = !hit && id === nextId;
    const tip = s && s.quote ? '«' + s.quote.slice(0, 140) + '»' : hit ? 'стадия распознана' : nx ? 'прогноз по шаблону сценария' : 'стадия шаблона ещё не наблюдалась';
    return (k ? '<span class="mp-sep" aria-hidden="true">→</span>' : '') + '<span class="mp-st' + (hit ? ' hit' : nx ? ' next' : '') + '" title="' + esc(tip) + '">' + (hit ? NX.icon('check', '', 12) : nx ? NX.icon('clock', '', 12) : '') + esc(stageLabel(id, s && s.label)) + (nx ? '<i>прогноз</i>' : '') + '</span>';
  }).join('');
  const lastQ = m.stages.slice().reverse().find((s) => s.quote);
  return '<div class="mp-box"><div class="row between wrap" style="gap:8px"><b class="small">Детектор манипуляций · UNDERSTAND + PREDICT</b><span class="reality work">работает в прототипе · локальная модель сценариев</span></div>' +
    '<div class="mp-meta mt-s">' + meta.join('') + '</div>' +
    (track ? '<div class="mp-track" aria-label="Стадии сценария атаки">' + track + '</div>' : '') +
    (lastQ ? '<div class="mp-quote">Последний признак в речи звонящего: «' + esc(lastQ.quote.slice(0, 180)) + '»</div>' : '') +
    (m.next && m.next.label ? '<div class="mp-next"><b>Прогноз следующего шага:</b> ' + esc(m.next.label) + (m.next.advice ? ' — ' + esc(m.next.advice) : '') + '</div>' : '') +
    '<p class="tiny muted mt-s">«Совпадение N из M» — доля стадий шаблона, а не вероятность мошенничества. Анализ речи — в браузере по согласию клиента; для обычных звонков нужна мобильная интеграция.</p></div>';
}

/* ---------- «Заблокировать всё» (bus emergency_shield от rescue.js) ---------- */
const EM_ACTS = [['blockNewTransfers', 'Новые переводы заблокированы'], ['pauseRecipients', 'Добавление получателей приостановлено'], ['endSessions', 'Подозрительные сеансы завершены'], ['notify', 'Банк и доверенное лицо уведомлены']];
const EM_BY = { guardian: 'подтверждено доверенным лицом', bank: 'подтверждено банком', demo: 'демо-кнопка', client: 'клиентом после подтверждения' };
function handleEmergency(p) {
  const on = p.active !== false;
  const now = Date.now();
  if (on) {
    const client = str(p.client) || clientFromState();
    const at = Number(p.at) || now;
    const acts = p.actions && typeof p.actions === 'object' ? p.actions : {};
    // запрос клиента на снятие защиты (rescue.js requestRelease) — показываем аналитику, сам он защиту не снимает
    if (p.releaseRequested) {
      if (!B.em || !B.em.active) return;
      if (B.em.releaseAt) return;
      B.em.releaseAt = now; B.em.releaseGuardian = str(p.guardian);
      const rinc = B.incidents.find((i) => i.id === B.em.incidentId);
      if (rinc) rinc.chain.push({ t: 'Клиент просит снять «Заблокировать всё»' + (B.em.releaseGuardian ? ' · запрос доверенному лицу ' + B.em.releaseGuardian : ''), ts: now });
      saveB();
      logCycle('protect', '«Заблокировать всё»: ' + B.em.client + ' просит снять защиту', rinc ? { inc: rinc.id } : null);
      NX.toast('Запрос на снятие «Заблокировать всё»', B.em.client + ' просит снять защиту. Перед решением позвоните клиенту с официального номера', 'warn', 'shield');
      render(); renderLive();
      return;
    }
    if (B.em && B.em.active && B.em.at === at) return; // повтор того же события
    let inc = B.incidents.find((i) => i.kind === 'emergency' && i.status !== 'resolved' && i.status !== 'false_positive' && sameClient(i.client, client));
    const ctx = [];
    if (liveState.call && !liveState.call.ended) ctx.push('Во время активного звонка, распознанного Защитой звонка' + (liveState.call.score != null ? ' (индекс риска ' + liveState.call.score + ')' : ''));
    if (liveState.manip && liveState.manip.attackType && liveState.manip.attackType.label) ctx.push('Детектор манипуляций: ' + liveState.manip.attackType.label);
    if (!inc) {
      inc = { id: NX.uid('inc'), kind: 'emergency', ts: at, client, type: '«Заблокировать всё»', title: '«Заблокировать всё»: защита денег включена клиентом', score: null, amount: 0, account: '—', source: 'Кабинет клиента · «Заблокировать всё»', status: 'new', factors: ctx.slice(), chain: [], notes: [], fromClient: true };
      B.incidents.unshift(inc);
      if (B.incidents.length > 120) B.incidents.length = 120;
    } else ctx.forEach((x) => { if (inc.factors.indexOf(x) < 0) inc.factors.push(x); });
    inc.emActions = acts;
    inc.chain.push({ t: 'Клиент нажал «Защитить мои деньги» — «Заблокировать всё» включён', ts: at });
    EM_ACTS.forEach((a) => inc.chain.push({ t: (acts[a[0]] ? '' : 'Не выбрано клиентом: ') + a[1], ts: at }));
    B.em = { client, actions: acts, at, active: true, incidentId: inc.id };
    liveState.em = true;
    saveB();
    logCycle('protect', '«Заблокировать всё» включён: ' + client + ' — ' + EM_ACTS.filter((a) => acts[a[0]]).length + ' из 4 действий', { inc: inc.id });
    NX.toast('«Заблокировать всё»', client + ': защита денег включена · новые переводы приостановлены', 'high', 'shield');
  } else {
    if (!B.em) return;
    const by = str(p.by);
    B.em.active = false; B.em.offAt = now; B.em.by = by;
    const inc = B.incidents.find((i) => i.id === B.em.incidentId);
    if (inc) inc.chain.push({ t: '«Заблокировать всё» снят' + (EM_BY[by] ? ' — ' + EM_BY[by] : by ? ' — ' + by : ''), ts: now });
    liveState.em = true;
    saveB();
    logCycle('protect', '«Заблокировать всё» снят' + (EM_BY[by] ? ' — ' + EM_BY[by] : ''), inc ? { inc: inc.id } : null);
    NX.toast('«Заблокировать всё» снят', String(B.em.client || 'Клиент') + (EM_BY[by] ? ' · ' + EM_BY[by] : ''), 'info', 'shield');
  }
  render();
  renderLive();
}
// решение банка: снять «Заблокировать всё» клиента (rescue.js принимает {active:false, by:'bank'})
function emRelease() {
  const e = B.em;
  if (!e || !e.active) return;
  NX.bus.emit('emergency_shield', { client: e.client, active: false, by: 'bank', at: Date.now() });
  handleEmergency({ client: e.client, active: false, by: 'bank' }); // своё сообщение onBus не обрабатывает (local)
}
function emHTML() {
  const e = B.em;
  if (!e || liveState.em === null) return '';
  if (!e.active && (!e.offAt || Date.now() - e.offAt > CONS_WINDOW)) return '';
  const acts = e.actions || {};
  return '<div class="live-banner mb ' + (e.active ? 'em-live' : 'em-off') + '"><div class="row between wrap"><div class="row gap-s">' + (e.active ? '<span class="dot pulse" style="background:var(--danger);color:var(--danger)"></span>' : '<span class="dot" style="background:var(--muted);color:var(--muted)"></span>') +
    '<b>' + (e.active ? 'LIVE · «Заблокировать всё» · ' + esc(e.client) + ': защита денег включена' : '«Заблокировать всё» клиента ' + esc(e.client) + ' снят' + (EM_BY[e.by] ? ' — ' + esc(EM_BY[e.by]) : '')) + '</b></div><div class="row gap-s"><span class="tiny muted">' + NX.hm(e.active ? e.at : e.offAt) + '</span>' + closeBtn('em') + '</div></div>' +
    '<div class="em-acts">' + EM_ACTS.map((a) => '<span class="em-act ' + (acts[a[0]] ? 'on' : 'off') + '">' + NX.icon(acts[a[0]] ? 'check' : 'x', '', 13) + esc(a[1]) + '</span>').join('') + '</div>' +
    '<p class="small mt-s">' + (e.active ? 'Защитный режим конституции включён. Снять «Заблокировать всё» можно только через подтверждение доверенного лица или банка.' : 'Обычный режим восстановлен.') + '</p>' +
    (e.active && e.releaseAt ? '<div class="notice warn mt-s small"><b>Клиент просит снять защиту</b> · ' + esc(NX.hm(e.releaseAt)) + (e.releaseGuardian ? ' · запрос доверенному лицу: ' + esc(e.releaseGuardian) : '') + ' · перед решением позвоните клиенту с официального номера: рядом не должно быть «сотрудника банка» на линии.</div>' : '') +
    '<div class="row wrap gap-s mt-s" style="align-items:center"><span class="grow"></span>' +
    (e.active ? '<button type="button" class="btn sm ghost" data-em-release="1">Снять защиту — решение банка</button>' : '') +
    (e.incidentId ?'<button type="button" class="btn sm" data-inc="' + esc(e.incidentId) + '">Открыть обращение</button>' : '') + '</div></div>';
}

/* ---------- Возврат денег (bus safe_return_case / safe_return_update) ---------- */
const SR_ST = { registered: 'Инцидент зарегистрирован', sent: 'Информация передана в банк', checking: 'Операция проверяется', need_info: 'Запрошено дополнительное подтверждение', result: 'Результат рассмотрения' };
const SR_ORDER = ['registered', 'sent', 'checking', 'need_info', 'result'];
const SR_INC = { registered: 'new', sent: 'new', checking: 'progress', need_info: 'progress', result: 'resolved' };
const SR_NOTE = {
  checking: 'аналитик сверяет хронологию, получателя и доказательства из заявления.',
  need_info: 'пришлите, пожалуйста, скриншот перевода и номер, с которого звонили.',
  result: 'рассмотрение завершено, решение и дальнейшие шаги направлены клиенту. Возврат средств не гарантирован и зависит от результата проверки.',
};
const arr = (v) => (Array.isArray(v) ? v : v == null || v === '' ? [] : [v]);
function normEvidence(ev) {
  const e = ev && typeof ev === 'object' ? ev : {};
  const list = (v) => arr(v).map((x) => (typeof x === 'string' ? x.trim() : x && typeof x === 'object' ? str(x.value || x.text || x.url || x.number || x.name) : str(x))).filter(Boolean).slice(0, 12);
  const files = arr(e.files).map((f) => (typeof f === 'string' ? { name: f, size: null } : f && typeof f === 'object' ? { name: str(f.name) || 'файл', size: Number(f.size) || null } : null)).filter(Boolean).slice(0, 10);
  const sms = arr(e.sms).map((x) => (typeof x === 'string' ? x : x && typeof x === 'object' ? str(x.text) : '')).filter(Boolean).join('\n\n').slice(0, 2000);
  return { sms, links: list(e.links), phones: list(e.phones), files };
}
const fmtSize = (b) => (!b ? '' : b >= 1048576 ? String(Math.round(b / 104857.6) / 10).replace('.', ',') + ' МБ' : Math.max(1, Math.round(b / 1024)) + ' КБ');
function srFactors(inc) {
  const f = [];
  const hit = iocForAccount(inc.account);
  if (hit) f.push('Получатель уже в стоп-листе: ' + stLabel(effSt(hit)) + ' · ' + srcText(hit));
  const ch = chainForAccount(inc.account);
  if (ch) f.push('Получатель — узел цепочки ' + ch.id + (ch.ringName ? ' (' + ch.ringName + ')' : ''));
  const ev = inc.evidence || {};
  ev.phones.concat(ev.links).forEach((x) => { const h = iocForAccount(x); if (h && f.length < 6) f.push('Из доказательств в стоп-листе: ' + dispIoc(h) + ' · ' + stLabel(effSt(h))); });
  if (!f.length) f.push('Совпадений со стоп-листом и цепочками пока нет — реквизиты из заявления можно внести на проверку');
  return f;
}
function handleSafeReturn(p) {
  const caseId = str(p.caseId); if (!caseId) return;
  const status = SR_ST[p.status] ? p.status : 'sent';
  let inc = B.incidents.find((i) => i.kind === 'safe_return' && i.caseId === caseId);
  const isNew = !inc;
  const amount = Math.max(0, Number(p.amount) || 0);
  if (!inc) {
    inc = { id: NX.uid('inc'), kind: 'safe_return', caseId, ts: Date.now(), client: str(p.client) || clientFromState(), type: 'Возврат денег · «Меня обманули»', title: '', score: null, amount, account: str(p.recipient) || '—', source: 'Кабинет клиента · Возврат денег', status: SR_INC[status], factors: [], chain: [], notes: [], fromClient: true, srStatus: status, srHist: [] };
    B.incidents.unshift(inc);
    if (B.incidents.length > 120) B.incidents.length = 120;
  }
  if (amount) inc.amount = amount;
  if (str(p.recipient)) inc.account = str(p.recipient);
  inc.title = 'Возврат денег: клиент сообщил о мошенничестве' + (inc.amount ? ' · ' + NX.fmt(inc.amount) : '') + (inc.account && inc.account !== '—' ? ' → ' + dispAcc(inc.account) : '');
  const tl = arr(p.timeline).map((x) => (x && typeof x === 'object' ? { t: str(x.t || x.text || x.title), ts: Number(x.ts) || null } : typeof x === 'string' ? { t: x, ts: null } : null)).filter((x) => x && x.t).slice(0, 40);
  if (tl.length) inc.chain = tl;
  if (p.evidence) inc.evidence = normEvidence(p.evidence);
  else if (!inc.evidence) inc.evidence = normEvidence(null);
  // статус от клиента не откатывает решение аналитика назад
  const cur = SR_ORDER.indexOf(inc.srStatus || 'registered');
  if (isNew || SR_ORDER.indexOf(status) > cur) {
    inc.srStatus = status;
    inc.status = SR_INC[status];
    inc.srHist.push({ ts: Date.now(), status, by: 'клиент', note: str(p.note) });
  }
  inc.factors = srFactors(inc);
  saveB();
  if (isNew) {
    logCycle('recover', 'Возврат денег: ' + inc.client + ' — «Меня обманули»' + (inc.amount ? ', ' + NX.fmt(inc.amount) : ''), { inc: inc.id });
    NX.toast('Возврат денег: новое обращение', inc.client + (inc.amount ? ' · ' + NX.fmt(inc.amount) : '') + ' · хронология и доказательства приложены', 'high', 'reset');
  } else logCycle('recover', 'Возврат денег ' + caseId + ': ' + SR_ST[inc.srStatus], { inc: inc.id });
  render();
  if (modalRefresh && NX.isModalOpen()) modalRefresh();
}
function srUpdate(inc, status, noteText) {
  if (!inc || inc.kind !== 'safe_return' || !SR_ST[status]) return;
  const note = noteText || SR_NOTE[status] || SR_ST[status];
  inc.srStatus = status;
  inc.srHist = inc.srHist || [];
  inc.srHist.push({ ts: Date.now(), status, by: signer(), note });
  inc.status = SR_INC[status];
  inc.notes = inc.notes || [];
  inc.notes.push({ ts: Date.now(), t: SR_ST[status] + ': ' + note, by: signer() });
  audit('incident_status', 'inc:' + inc.id, inc.title, SR_ST[status], { dup: true });
  NX.bus.emit('safe_return_update', { caseId: inc.caseId, status, note: noteText || SR_ST[status] + ': ' + note });
  saveB();
  logCycle('recover', 'Возврат денег ' + inc.caseId + ': ' + SR_ST[status] + ' (аналитик)', { inc: inc.id });
  NX.toast('Статус отправлен клиенту', SR_ST[status], 'ok', 'send');
  render();
}
// RECOVER → INVESTIGATE: реквизиты из заявления пострадавшего попадают в стоп-лист «на проверке» —
// следующий клиент, который захочет перевести на них деньги, получит усиленную проверку
function srToStopList(inc) {
  const ev = inc.evidence || normEvidence(null);
  const text = [inc.account && inc.account !== '—' ? inc.account : ''].concat(ev.phones, ev.links).filter(Boolean).join('\n');
  let items = [];
  try { items = NX.extractIocs(text) || []; } catch (e) { items = []; }
  if (!items.length) { const p = safeParse(inc.account); if (p && p.value) items = [{ kind: p.kind, value: p.value, raw: inc.account }]; }
  if (!items.length) { NX.toast('Нет реквизитов', 'В заявлении нет счёта, номера или ссылки для стоп-листа', 'info', 'info'); return; }
  let fresh = [];
  try { fresh = NX.iocs.add(items, 'Возврат денег · заявление клиента', { session: 'sr:' + inc.caseId, client: inc.client }) || []; } catch (e) { fresh = []; }
  const seen = fresh.seen || [];
  if (fresh.length) handleIocs({ items: fresh, source: 'Возврат денег · заявление клиента', client: inc.client, t0: Date.now() });
  if (seen.length) handleSeen({ items: seen, source: 'Возврат денег · заявление клиента' });
  inc.notes = inc.notes || [];
  inc.notes.push({ ts: Date.now(), t: 'Реквизиты из заявления внесены в стоп-лист: новых — ' + fresh.length + ', уже были — ' + seen.length, by: signer() });
  inc.factors = srFactors(inc);
  saveB();
  if (!fresh.length && !seen.length) NX.toast('Стоп-лист не изменился', 'Реквизиты из заявления сняты аналитиком ранее или не распознаны', 'info', 'info');
}
function srHTML(i) {
  const ev = i.evidence || normEvidence(null);
  const cur = SR_ORDER.indexOf(i.srStatus || 'registered');
  const steps = SR_ORDER.map((s, k) => '<span class="sr-st' + (k < cur ? ' done' : k === cur ? ' cur' : '') + '">' + esc(SR_ST[s]) + '</span>').join('');
  const evRows = [];
  if (ev.sms) evRows.push('<dt>SMS / сообщения</dt><dd><div class="sr-sms">' + esc(ev.sms) + '</div></dd>');
  if (ev.links.length) evRows.push('<dt>Ссылки</dt><dd class="mono small">' + ev.links.map((x) => esc(x)).join('<br>') + '</dd>');
  if (ev.phones.length) evRows.push('<dt>Номера</dt><dd class="mono small">' + ev.phones.map((x) => esc(x)).join('<br>') + '</dd>');
  if (ev.files.length) evRows.push('<dt>Файлы</dt><dd class="small">' + ev.files.map((f) => esc(f.name) + (f.size ? ' <span class="muted">· ' + esc(fmtSize(f.size)) + '</span>' : '')).join('<br>') + '<div class="tiny muted">хранятся на устройстве клиента; в банк передаются имя и размер</div></dd>');
  const hist = (i.srHist || []).slice().reverse().slice(0, 6).map((h) => '<div class="li"><span class="mono tiny muted">' + NX.time(h.ts) + '</span><div class="grow"><div class="small" style="white-space:normal">' + esc(SR_ST[h.status] || h.status) + (h.note ? ' — ' + esc(h.note) : '') + '</div><div class="tiny muted">' + esc(h.by || '') + '</div></div></div>').join('');
  return '<h4 class="mt mb" style="font-size:13px">' + NX.icon('reset', '', 16) + ' Возврат денег · статус обращения</h4><div class="sr-steps">' + steps + '</div>' +
    '<p class="tiny muted mt-s">Возврат денег помогает быстро запустить процедуру: фиксация, хронология, доказательства и заявление. Возврат денег не гарантируется — решение принимается по результату проверки. Обращение по спорной операции в продукте требует интеграции с API банка.</p>' +
    '<h4 class="mt mb" style="font-size:13px">Доказательства · сводка</h4>' + (evRows.length ? '<dl class="sr-ev">' + evRows.join('') + '</dl>' : '<p class="small muted">Клиент не приложил доказательств — их можно запросить кнопкой «Запросить подтверждение».</p>') +
    (hist ? '<h4 class="mt mb" style="font-size:13px">История статусов</h4><div class="list">' + hist + '</div>' : '');
}
function emIncHTML(i) {
  const acts = i.emActions || {};
  const on = B.em && B.em.incidentId === i.id ? B.em : null;
  return '<h4 class="mt mb" style="font-size:13px">' + NX.icon('shield', '', 16) + ' «Заблокировать всё» · выбранные клиентом действия</h4><div class="em-acts">' + EM_ACTS.map((a) => '<span class="em-act ' + (acts[a[0]] ? 'on' : 'off') + '">' + NX.icon(acts[a[0]] ? 'check' : 'x', '', 13) + esc(a[1]) + '</span>').join('') + '</div>' +
    '<p class="small mt-s">' + (on && on.active ? 'Сейчас защита активна. Снять её можно только через подтверждение доверенного лица или банка — после контрольного звонка клиенту с официального номера.' : on ? 'Защита снята' + (EM_BY[on.by] ? ' — ' + esc(EM_BY[on.by]) : '') + '.' : 'Статус защиты — в кабинете клиента.') + '</p>' +
    '<div class="row wrap gap-s mt-s"><span class="reality sim">в прототипе — симуляция</span><span class="reality api">блокировка переводов и сессий — требует интеграции с API банка</span></div>';
}
function kindSummaryHTML(i) {
  if (i.kind === 'safe_return') return '<div class="notice"><b>' + esc(SR_ST[i.srStatus] || 'Обращение') + '</b><br>Кейс ' + esc(i.caseId || '') + ' · клиент сообщил о мошенничестве сам. Индекса риска у обращения нет.</div>';
  if (i.kind === 'emergency') return '<div class="notice warn"><b>Клиент сам включил защиту</b><br>«Заблокировать всё» — решение клиента в моменте опасности. Индекса риска у обращения нет.</div>';
  if (isLeakKind(i) && LR()) { try { return LR().bankIncidentSummary(i); } catch (e) { console.error(e); } }
  if (i.kind === 'sd_dispute' && SD()) { try { return SD().bankIncidentSummary(i); } catch (e) { console.error(e); } }
  if (i.kind === 'mule_exit' && MX()) { try { return MX().bankIncidentSummary(i); } catch (e) { console.error(e); } }
  if (i.kind === 'credit_lock' && CL()) { try { return CL().bankIncidentSummary(i); } catch (e) { console.error(e); } }
  return '';
}
function incExtraHTML(i) {
  let h = '';
  if (isLeakKind(i) && LR()) { try { h += LR().bankIncidentHTML(i); } catch (e) { console.error(e); } }
  if (i.kind === 'sd_dispute' && SD()) { try { h += SD().bankIncidentHTML(i); } catch (e) { console.error(e); } }
  if (i.kind === 'mule_exit' && MX()) { try { h += MX().bankIncidentHTML(i); } catch (e) { console.error(e); } }
  if (i.kind === 'credit_lock' && CL()) { try { h += CL().bankIncidentHTML(i); } catch (e) { console.error(e); } }
  if (i.kind === 'safe_return') h += srHTML(i);
  if (i.kind === 'emergency') h += emIncHTML(i);
  // сравнение с обычным переводом клиента — в «Подробнее» окна инцидента (openIncident)
  if (i.tcId) h += tcInlineHTML(i.tcId);
  const ch = chainForAccount(i.account);
  if (ch) h += '<div class="notice mt">Получатель — узел цепочки <b>' + esc(ch.id) + '</b>' + (ch.ringName ? ' (' + esc(ch.ringName) + ')' : '') + ': ' + esc(cnt(ch.hops, ['переход', 'перехода', 'переходов'])) + ' до обнала' + (ch.minutesToCashout != null ? ', около ' + ch.minutesToCashout + ' мин' : '') + '. <button type="button" class="btn sm" data-show-chain="' + esc(i.account) + '" style="margin-left:6px">Показать цепочку</button></div>';
  return h;
}
const BANK_CALL_TTL = 600; // с: сколько живёт отметка «звонит банк» в приложении клиента
// кнопка шага «обратный звонок»: пока отметка жива — «Завершить звонок»; TTL считается и в приложении клиента
// пояснение к отметке «звонит банк» — подсказкой на кнопке, а не сноской
const BANK_CALL_TIP = '«Позвонить клиенту с официального номера» — симуляция: в продукте отметка приходит с сервера банка в приложение, номер звонящего не учитывается. Отметка видна только в приложении клиента; если звонящий сам ссылается на «отметку», NEXUS считает это признаком манипуляции. Даже при отметке просьба кода или перевода поднимает тревогу.';
function bankCallBtn(i, b) {
  const live = i.bankCall && i.bankCall.until > Date.now();
  return live ? b('iBankCallEnd', 'Завершить звонок · снять отметку (до ' + NX.time(i.bankCall.until) + ')', '', 'phone', false, BANK_CALL_TIP)
    : b('iBankCall', 'Позвонить клиенту с официального номера', '', 'phone', false, BANK_CALL_TIP);
}
// стандартный подвал: primary · secondary · ghost + «Ещё ▾»; id кнопок прежние (обработчики в openIncident, #iBankCall читает сцена)
function incActions(i, hasAcc) {
  const b = (id, label, cls, icon, dis, tip) => '<button type="button" class="btn' + (cls ? ' ' + cls : '') + '" id="' + id + '"' + (dis ? ' disabled' : '') + (tip ? ' title="' + esc(tip) + '"' : '') + '>' + (icon ? NX.icon(icon) : '') + esc(label) + '</button>';
  const m = (id, label, icon, dis) => b(id, label, 'ghost sm bm-mi', icon, dis);
  const prog = (asMenu) => (asMenu ? m : (id, l, ic, dis) => b(id, l, '', ic, dis))('iProg', 'Взять в работу', 'folder', i.status === 'progress');
  const fp = b('iFp', 'Ложное срабатывание', 'ghost', '', i.status === 'false_positive');
  const call = bankCallBtn(i, b);
  if (isLeakKind(i)) {
    const primary = b('iFraud', i.kind === 'leak_merchant' ? 'Подтвердить компрометацию' : 'Подтвердить утечку', 'primary', 'lock', i.status === 'resolved');
    // инцидент по магазину объединяет нескольких клиентов — звонка «одному клиенту» у него нет
    return i.kind === 'leak_merchant' ? { primary, secondary: prog(false), ghost: fp, more: [] } : { primary, secondary: call, ghost: fp, more: [prog(true)] };
  }
  // спор по безопасной сделке: решение по конверту — кнопками в карточке сделки (safe-deal.js)
  // «Не стань дропом»: клиент сообщил сам; «Подтвердить: вербовка» — куратору hold 72 ч и реквизит на подтверждение
  if (i.kind === 'mule_exit') return { primary: b('iFraud', 'Подтвердить: вербовка', 'primary', 'lock', i.status === 'resolved', 'Счёт куратора — hold 72 ч, реквизит — на подтверждение в стоп-лист'), secondary: b('iContact', 'Связаться с клиентом', '', 'phone'), ghost: fp, more: [prog(true)] };
  // «Кредитный замок»: клиент ответил «Нет, это не я»; подтверждение — счёт выдачи на hold 72 ч и реквизит на подтверждение
  if (i.kind === 'credit_lock') return { primary: b('iFraud', 'Подтвердить: заём на чужое имя', 'primary', 'lock', i.status === 'resolved', 'Счёт выдачи — hold 72 ч, реквизит — на подтверждение в стоп-лист'), secondary: call, ghost: fp, more: [prog(true), b('iContact', 'Сообщение в кабинет клиента', 'ghost sm bm-mi', 'chat')] };
  if (i.kind === 'sd_dispute') return { primary: b('iFraud', 'Подтвердить мошенничество продавца', 'primary', 'lock', !hasAcc, 'Счёт продавца — hold 72 ч'), secondary: call, ghost: fp, more: [prog(true)] };
  if (i.kind === 'safe_return') {
    const cur = i.srStatus || 'registered';
    return {
      primary: b('srResult', 'Результат рассмотрения', 'primary', 'check', cur === 'result'), secondary: call,
      ghost: b('srNeed', 'Запросить подтверждение', 'ghost', '', cur === 'need_info'),
      more: [m('srChecking', 'Операция проверяется', 'search', cur === 'checking'), m('srIoc', 'Реквизиты из заявления — в стоп-лист', 'dna'), m('iStr', 'Сообщение в АФМ (черновик)', 'folder')],
    };
  }
  if (i.kind === 'emergency') return { primary: b('emDone', 'Закрыть обращение', 'primary', 'check', i.status === 'resolved'), secondary: call, ghost: b('iProg', 'Взять в работу', 'ghost', '', i.status === 'progress'), more: [] };
  return {
    primary: b('iFraud', 'Подтвердить фрод', 'primary', 'lock', i.status === 'resolved', hasAcc ? 'Получатель — hold 72 ч, реквизит — на подтверждение в стоп-лист' : ''),
    secondary: call, ghost: fp,
    more: [prog(true), m('iStr', 'Сообщение в АФМ (черновик)', 'folder'), m('iAfc', 'Реквизит в АФЦ (симуляция)', 'send', !hasAcc)],
  };
}

/* ---------- Trust Circle: запрос доверенному лицу без реквизитов ---------- */
const TC_ST = { pending: ['ожидает ответа', 'warn'], hold: ['«Нужна проверка — удержать»', 'high'], ok: ['«Всё в порядке — я рядом»', 'ok'] };
function approxAmount(a) {
  const n = Number(a) || 0;
  if (!n) return '';
  if (n >= 1000000) return '≈ ' + String(Math.round(n / 100000) / 10).replace('.', ',') + ' млн ₸';
  if (n >= 100000) return '≈ ' + Math.round(n / 10000) * 10 + ' тыс ₸';
  return '≈ ' + Math.max(1, Math.round(n / 1000)) + ' тыс ₸';
}
function tcAdd(o) {
  const g = guardianOf(o.guardian) || { name: 'Доверенное лицо', relation: '' };
  const id = str(o.id) || NX.uid('tc');
  const ex = B.tc.find((x) => x.id === id);
  if (ex) return ex;
  let client = str(o.client) || 'Клиент';
  if (/Айгерим/i.test(g.name) && client === 'Клиент') client = 'Гульнара-апа, 63';
  const amountText = approxAmount(o.amount);
  const who = client.split(',')[0];
  const call = o.call !== false && (o.source === 'second_client' || (liveState.call && !liveState.call.ended) || /звон/i.test(str(o.reason)));
  const msg = 'Клиент ' + who + (call ? ' разговаривает с предполагаемым мошенником' + (amountText ? ' и' : '') : '') + (amountText ? ' пытается отправить ' + amountText + ' новому получателю.' : call ? '. Нужна проверка ситуации.' : ': нужна проверка ситуации — ' + (str(o.reason) || 'операция под давлением') + '.');
  const e = { id, ts: Date.now(), client, guardian: g, amount: Number(o.amount) || 0, amountText, msg, reason: str(o.reason), status: 'pending', source: o.source || 'client', incId: o.incId || null };
  B.tc.unshift(e);
  if (B.tc.length > 30) B.tc.length = 30;
  if (current === 'overview') renderTc();
  return e;
}
function tcResolve(id, verdict, by) {
  const e = B.tc.find((x) => x.id === id);
  if (!e || e.status !== 'pending') return e || null;
  e.status = verdict === 'hold' ? 'hold' : 'ok';
  e.rts = Date.now(); e.by = by || '';
  if (e.incId) {
    const inc = B.incidents.find((i) => i.id === e.incId);
    if (inc) {
      inc.chain = inc.chain || [];
      inc.chain.push({ t: 'Близкие: ' + gName(e.guardian) + ' — ' + TC_ST[e.status][0], ts: e.rts });
      inc.notes = inc.notes || [];
      inc.notes.push({ ts: e.rts, t: e.status === 'hold' ? gName(e.guardian) + ' просит удержать: перевод остаётся удержанным, аналитик звонит клиенту с официального номера' : gName(e.guardian) + ' рядом с клиентом. Удержание автоматически не снимается: реквизит получателя в стоп-листе, нужен контрольный звонок клиенту', by: by === 'demo' ? 'Trust Circle · ответ в демо' : 'Trust Circle' });
    }
  }
  if (liveState.hold && liveState.hold.tcId === id) renderLive();
  return e;
}
function tcRespond(id, verdict) {
  const e = id ? B.tc.find((x) => x.id === id) : B.tc.find((x) => x.source === 'second_client' && x.status === 'pending');
  if (!e) return { ok: false, reason: 'no_request' };
  if (e.status !== 'pending') return { ok: false, reason: 'already', status: e.status };
  tcResolve(e.id, verdict === 'ok' || verdict === 'approve' ? 'ok' : 'hold', 'demo');
  NX.bus.emit('trust_circle_response', { id: e.id, verdict: e.status, by: 'demo', client: e.client, incidentId: e.incId });
  saveB();
  logCycle('protect', 'Близкие: ' + gName(e.guardian) + ' — ' + TC_ST[e.status][0], e.incId ? { inc: e.incId } : null);
  NX.toast('Близкие', gName(e.guardian) + ': ' + TC_ST[e.status][0], e.status === 'hold' ? 'high' : 'ok', 'users');
  render();
  renderLive();
  if (modalRefresh && NX.isModalOpen()) modalRefresh();
  return { ok: true, id: e.id, status: e.status };
}
function tcRowHTML(e, withBtns) {
  const st = TC_ST[e.status] || TC_ST.pending;
  const demo = e.source === 'second_client' && e.status === 'pending';
  return '<div class="tc-row ' + (e.status === 'pending' ? '' : e.status) + '"><div class="ic">' + NX.icon('users', '', 18) + '</div><div class="grow">' +
    '<div class="small"><b>' + esc(gName(e.guardian)) + '</b> <span class="muted">· доверенное лицо клиента ' + esc(e.client) + '</span></div>' +
    '<div class="tc-msg mt-s"><q>' + esc(e.msg) + '</q></div>' +
    '<div class="row wrap gap-s mt-s"><span class="badge ' + st[1] + '">' + esc(st[0]) + '</span><span class="tiny muted">' + esc(NX.ago(e.rts || e.ts)) + (e.by === 'demo' ? ' · ответ в демо' : '') + '</span>' + (e.incId ? '<button type="button" class="btn sm ghost" data-inc="' + esc(e.incId) + '">Инцидент</button>' : '') + '</div>' +
    (demo && withBtns !== false ? '<div class="row wrap gap-s mt-s"><span class="tiny muted">Ответ ' + esc(e.guardian.name) + ' (демо):</span><button type="button" class="btn sm danger" data-tc="' + esc(e.id) + '" data-tc-v="hold">Нужна проверка — удержать</button><button type="button" class="btn sm ok" data-tc="' + esc(e.id) + '" data-tc-v="ok">Всё в порядке — я рядом</button></div>' : '') +
    '</div></div>';
}
function tcInlineHTML(id) {
  const e = B.tc.find((x) => x.id === id);
  if (!e) return '';
  return '<div class="mt-s" style="border-top:1px solid var(--line);padding-top:6px"><div class="tiny muted">«Близкие» · доверенное лицо видит только это сообщение: без реквизитов и без доступа к деньгам</div>' + tcRowHTML(e) + '</div>';
}
let tcHtml = '';
function renderTc() {
  const box = $('#tcPanel'); if (!box) return;
  const html = (B.tc.length ? '<div>' + B.tc.slice(0, 4).map((e) => tcRowHTML(e)).join('') + '</div>' : '<p class="small muted">Запросов пока нет. Когда клиент с подключённым доверенным лицом попытается перевести деньги под давлением, доверенное лицо получит запрос на проверку.</p>') +
    '<p class="tiny muted mt-s">Доверенное лицо не видит реквизитов (сумма округлена, получатель — «новый получатель») и не распоряжается деньгами: оно подтверждает «нужна проверка» или «всё в порядке».</p>';
  if (html === tcHtml && box.firstChild) return;
  tcHtml = html; box.innerHTML = html;
}

/* ---------- Transaction DNA в инцидентах и удержаниях ---------- */
const DNA_TIER = { normal: 'обычная операция', check: 'дополнительная проверка', cooling: 'период охлаждения', hold: 'удержание и проверка банком' };
function dnaOf(x) {
  const d = x && (x.dna || x.transactionDna);
  return d && typeof d === 'object' && (d.index != null || Array.isArray(d.factors)) ? d : null;
}
function dnaTier(d) {
  if (d && DNA_TIER[d.tier]) return d.tier;
  const n = Math.round(Number(d && d.index) || 0);
  return n >= 80 ? 'hold' : n >= 60 ? 'cooling' : n >= 30 ? 'check' : 'normal';
}
const dnaTierLabel = (d) => str(d && d.tierLabel) || DNA_TIER[dnaTier(d)];
const dnaExplain = (d) => (Array.isArray(d && d.explain) ? d.explain.map(str).filter(Boolean).join(' ') : str(d && d.explain));
function dnaHTML(d) {
  const idx = NX.clamp(Math.round(Number(d.index) || 0), 0, 100);
  const tier = dnaTier(d);
  const cls = { hold: 'high', cooling: 'warn', check: 'warn', normal: 'ok' }[tier];
  const fs = (Array.isArray(d.factors) ? d.factors : []).filter((f) => f && typeof f === 'object');
  const rows = fs.map((f) => '<div class="fl">' + esc(str(f.label) || str(f.key)) + (str(f.detail) ? '<span>' + esc(str(f.detail)) + '</span>' : '') + '</div><div class="fp">' + (Number(f.points) ? '+' + Math.round(Number(f.points)) : '') + '</div>').join('');
  const ex = dnaExplain(d);
  const prof = str(d.profileSummary) || (d.profile && typeof d.profile === 'object' ? str(d.profile.summary) : str(d.profile));
  return '<div class="dna-box"><div class="dna-top">' + NX.icon('dna', '', 20) + '<b>Обычный перевод клиента</b><span class="dna-idx">' + idx + ' <small>индекс риска 0–100</small></span><span class="badge ' + cls + '">' + esc(dnaTierLabel(d)) + '</span></div>' +
    (prof ? '<div class="tiny muted mt-s">Профиль клиента: ' + esc(prof) + '</div>' : '') +
    (rows ? '<div class="dna-f">' + rows + '</div>' : '') +
    (ex ? '<div class="dna-explain"><b>Почему именно сейчас:</b> ' + esc(ex) + '</div>' : '') +
    '<p class="tiny muted mt-s">Итог — не сумма баллов: факторы объединяются с учётом пересечений, сочетание «звонок + новый получатель + крупная сумма» усиливает индекс. У клиента всегда есть безопасный путь подтвердить легитимную операцию: контрольный вопрос, охлаждение, доверенное лицо.</p></div>';
}

export { BANK_CALL_TTL, CL, KIND_ICON, KIND_RU, MX, SR_INC, SR_ST, TC_ST, clientFromState, dnaExplain, dnaHTML, dnaOf,
  dnaTierLabel, emHTML, emRelease, handleEmergency, handleManip, handleSafeReturn, incActions, incExtraHTML,
  isLeakKind, kindSummaryHTML, logCycle, manipHTML, openCycle, renderCycle, renderTc, scoreBadge, srToStopList,
  srUpdate, tcAdd, tcInlineHTML, tcResolve, tcRespond };
