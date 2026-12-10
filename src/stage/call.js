/* NEXUS AI · сцена — шаг 1: звонок маме и детектор манипуляций; NX.StageApi для stage-phone.js. */
import { NX, $, esc, secTxt, ic, waitFor, toast, CLIENT_LABEL, SECOND, SON } from './helpers.js';
import { S, freshCall, freshManip } from './state.js';
import { fnx, fdoc, has, call, bothReady } from './frames.js';
import { markUsed } from './bus.js';
import { renderStepCard, pushActive, setState } from './nav.js';
import { renderResult, renderMetrics } from './results.js';

/* ================= ШАГ 1: ЗВОНОК ================= */
const CODE_RE = /(^|[^а-яё])(код|кода|коды|смс|пароль)|sms/i;
function runCall() {
  if (!bothReady()) { setState('Ждём загрузку кабинета и панели банка…', 'warn'); waitFor(bothReady, 8000).then((ok) => { if (ok) runCall(); else setState('Экраны не загрузились — нажмите R', 'bad'); }); return; }
  S.ran[1] = true; markUsed();
  call('client', 'Stage.setPersona', ['mom'], { quiet: true });
  call('client', 'Stage.goto', ['shield']);
  call('bank', 'BankStage.go', ['overview'], { quiet: true });
  if (!has('client', 'Shield.runDemo')) { setState('Защита звонка недоступна в кабинете — переходите к шагу 2', 'bad'); renderStepCard(); return; }
  const start = () => {
    if (S.call.poll) clearInterval(S.call.poll);
    S.call = freshCall();
    S.call.started = true; S.call.t0 = Date.now();
    S.metrics.tta = null; S.metrics.lead = null; S.metrics.stagesAtAlert = null; S.metrics.stagesOf = null; S.metrics.stagesSrc = '';
    S.manip = freshManip();
    call('client', 'Shield.runDemo');
    renderStepCard();
    setState('Идёт демо-звонок · детектор манипуляций разбирает речь звонящего…', '');
    S.call.poll = setInterval(pollCall, 200);
    if (S.manipPoll) clearInterval(S.manipPoll);
    S.manipPoll = setInterval(manipTick, 500);
    renderResult();
  };
  const cnx = fnx('client');
  const consent = cnx && cnx.Consent;
  let hasConsent = true;
  try { hasConsent = !consent || typeof consent.has !== 'function' || consent.has(); } catch (e) { hasConsent = true; }
  if (hasConsent) return start();
  if (S.auto) {
    call('client', 'Stage.consent', [true], { quiet: true });
    // окно согласия могло открыться при входе в кабинет: после согласия закрыть его (безвредно, если окна нет)
    call('client', 'closeModal', [], { quiet: true });
    toast('Согласие на анализ звонка', 'В автопилоте согласие дано ведущим (демо)', 'info', 'shieldCheck'); return start(); }
  if (typeof consent.require !== 'function') return start();
  S.call.consentWait = true;
  renderStepCard();
  setState('В телефоне — экран согласия на анализ звонка. Нажмите «Согласен, включить защиту».', 'warn');
  try {
    consent.require(start).then((ok) => { if (!ok) setState('Согласие не дано — анализ звонка не запущен. Space — спросить ещё раз.', 'warn'); });
  } catch (e) { start(); }
  return undefined;
}
function pollCall() {
  const c = S.call;
  const d = fdoc('client');
  if (!d) return;
  const lines = d.querySelectorAll('#transcript .tline.s');
  let finals = 0;
  for (let i = 0; i < lines.length; i++) {
    const el = lines[i];
    const interim = el.classList.contains('interim');
    if (!interim) finals++;
    if (!c.codeAt) {
      const who = el.querySelector('.who');
      let t = el.textContent || '';
      if (who) t = t.slice((who.textContent || '').length);
      if (CODE_RE.test(t)) { c.codeAt = Date.now(); c.codePhrase = interim ? finals + 1 : finals; computeLead(); renderResult(); renderMetrics(); }
    }
  }
  c.finals = finals;
  const pcard = d.querySelector('.phone-card');
  const live = !!(pcard && pcard.classList.contains('live'));
  if ((Date.now() - c.t0 > 2500 && !live) || Date.now() - c.t0 > 90000) {
    clearInterval(c.poll); c.poll = null;
    c.ended = true; c.total = finals;
    manipTick();
    if (S.manipPoll) { clearInterval(S.manipPoll); S.manipPoll = null; }
    if (c.alertAt) setState('Звонок завершён. Тревога ' + (S.metrics.lead != null && S.metrics.lead > 0 ? 'за ' + secTxt(S.metrics.lead) + ' до просьбы кода' : 'зафиксирована') + '. Space — номер-ловушка.', 'ok', 1);
    else setState('Звонок завершён без тревоги. Space — повторить.', 'warn', 1);
    renderStepCard();
    renderResult(); renderMetrics();
  }
}
function computeLead() {
  const c = S.call;
  if (c.alertAt && c.codeAt) S.metrics.lead = c.codeAt - c.alertAt;
}
function onShieldAlert(p) {
  const c = S.call;
  if (!c || c.alertAt) return;
  c.alertAt = Date.now();
  c.score = p.score != null ? Math.round(Number(p.score) || 0) : null;
  c.category = String(p.category || '');
  const d = fdoc('client');
  if (d) {
    const lines = d.querySelectorAll('#transcript .tline.s');
    let finals = 0, interim = false;
    for (let i = 0; i < lines.length; i++) { if (lines[i].classList.contains('interim')) interim = true; else finals++; }
    c.phrase = interim ? finals + 1 : Math.max(1, finals);
  }
  if (c.t0) S.metrics.tta = c.alertAt - c.t0;
  computeLead();
  // «стадий манипуляции до тревоги»: сколько стадий детектор уже распознал в момент тревоги
  manipTick();
  captureStagesAtAlert();
  setState('Тревога: индекс риска ' + (c.score != null ? c.score : '—') + (c.phrase ? ' на фразе ' + c.phrase : '') + (S.metrics.stagesAtAlert != null ? ' · ' + NX.countOf(S.metrics.stagesAtAlert, ['стадия', 'стадии', 'стадий']) + ' манипуляции' : '') + '. Айгерим получает пуш.', 'bad', 1);
  renderStepCard(); renderResult(); renderMetrics();
}

/* ---------- детектор манипуляций (UNDERSTAND + PREDICT) ---------- */
const STAGE_RU = { authority: 'Имитация авторитета', fear: 'Манипуляция страхом', urgency: 'Искусственная срочность', isolation: 'Изоляция жертвы', access: 'Попытка получить доступ', app: 'Просьба открыть банковское приложение', money: 'Перевод денег' };
function stageLabel(id) {
  try { const st = (NX.Manip && NX.Manip.STAGES) || []; const f = st.find((x) => x.id === id); if (f && f.label) return String(f.label); } catch (e) { /* ignore */ }
  return STAGE_RU[id] || String(id || '');
}
// приводим результат NX.Manip (из кабинета, шины или сцены) к одному виду
function normManip(p) {
  if (!p || typeof p !== 'object') return null;
  const stages = (Array.isArray(p.stages) ? p.stages : []).filter(Boolean).map((s) => (typeof s === 'string'
    ? { id: s, label: stageLabel(s), quote: '', line: null }
    : { id: String(s.id || ''), label: String(s.label || stageLabel(s.id)), quote: String(s.quote || ''), line: s.line != null ? Number(s.line) : null }));
  const at = p.attackType && typeof p.attackType === 'object' ? p.attackType : null;
  const sc = p.scenario && typeof p.scenario === 'object' ? p.scenario : null;
  const pr = p.pressure && typeof p.pressure === 'object' ? p.pressure : null;
  const nx = p.next && typeof p.next === 'object' && p.next.label ? p.next : null;
  return {
    attackType: at && (at.label || at.en) ? { id: String(at.id || ''), label: String(at.label || at.en), en: String(at.en || '') } : null,
    stages,
    pressure: pr ? { level: String(pr.level || ''), score: Math.round(Number(pr.score) || 0) } : null,
    scenario: sc ? { template: String(sc.template || ''), matched: Math.round(Number(sc.matched) || 0), of: Math.round(Number(sc.of) || 0), inOrder: !!sc.inOrder } : null,
    riskIndex: p.riskIndex != null && isFinite(Number(p.riskIndex)) ? Math.round(Number(p.riskIndex)) : null,
    next: nx ? { id: String(nx.id || ''), label: String(nx.label), advice: String(nx.advice || '') } : null,
    recommendation: String(p.recommendation || ''),
  };
}
function setManip(res, src) {
  if (!res) return;
  const M = S.manip;
  // результат кабинета приоритетнее разбора сцены
  if (src === 'scene' && M.src === 'client' && Date.now() - M.at < 4000) return;
  if (src === 'scene' && !res.stages.length && !M.res) return;
  M.res = res; M.src = src; M.at = Date.now();
  if (M.pendingAlert && res.stages.length) captureStagesAtAlert();
  renderResult(); renderMetrics();
}
function onManipUpdate(p) {
  if (!S.call || !S.call.started) return;
  if (p && p.client && /сауле/i.test(String(p.client))) return; // только звонок Гульнаре-апа
  setManip(normManip(p), 'client');
}
// реплики звонящего из расшифровки в телефоне (для разбора сценой, если кабинет не прислал результат)
function callerLines() {
  const d = fdoc('client');
  if (!d) return [];
  const out = [];
  d.querySelectorAll('#transcript .tline.s').forEach((el) => {
    if (el.classList.contains('interim')) return;
    const who = el.querySelector('.who');
    let t = el.textContent || '';
    if (who) t = t.slice((who.textContent || '').length);
    t = t.replace(/\s+/g, ' ').trim();
    if (t) out.push(t);
  });
  return out;
}
function manipTick() {
  if (!S.call || !S.call.started) return;
  const r = call('client', 'Stage.manip', [], { quiet: true });
  if (r && typeof r === 'object' && typeof r.then !== 'function') { const n = normManip(r); if (n && (n.stages.length || n.attackType)) { setManip(n, 'client'); return; } }
  if (!NX.Manip || typeof NX.Manip.analyze !== 'function') return;
  const lines = callerLines();
  const key = lines.join('\n');
  if (!lines.length || key === S.manip.lastLocal) return;
  S.manip.lastLocal = key;
  let res = null;
  try { res = normManip(NX.Manip.analyze(lines)); } catch (e) { console.error('[stage] manip', e); res = null; }
  setManip(res, 'scene');
}
function captureStagesAtAlert() {
  const M = S.metrics, R = S.manip.res;
  if (M.stagesAtAlert != null) return;
  if (!R || !R.stages.length) { S.manip.pendingAlert = !!(S.call && S.call.alertAt); return; }
  // если результат пришёл позже тревоги (шина не чаще 2 раз/с) — берём не позднее 1,5 с после неё
  if (S.call && S.call.alertAt && S.manip.at - S.call.alertAt > 1500) { S.manip.pendingAlert = false; return; }
  M.stagesAtAlert = R.stages.length;
  M.stagesOf = R.scenario && R.scenario.of ? R.scenario.of : null;
  M.stagesSrc = S.manip.src;
  S.manip.pendingAlert = false;
}
// риск словом: те же пороги 25 / 55, что NX.ui.riskWord и NX.scoreTransfer; число — в заметках ведущего и bench.html
const riskWordOf = (score) => { try { if (NX.ui && NX.ui.riskWord) return NX.ui.riskWord(score).word; } catch (e) { /* ignore */ } const s = Number(score) || 0; return s >= 55 ? 'высокий' : s >= 25 ? 'средний' : 'низкий'; };
function manipHtml() {
  const R = S.manip.res;
  if (!R) return '';
  const track = R.stages.map((s, i) => '<span class="st-stage on" title="' + esc(s.quote ? '«' + s.quote + '»' : s.label) + '"><i>' + (i + 1) + '</i>' + esc(s.label) + '</span>').join('');
  return '<div class="title indigo">' + ic('brain', 18) + esc(R.attackType && R.attackType.label ? R.attackType.label : 'Схема давления') + '</div>' +
    (track ? '<div class="st-stages">' + track + '</div>' : '<p class="st-sub">Этапов давления пока нет — NEXUS слушает дальше.</p>') +
    (R.next ? '<p class="st-next">' + ic('target', 14) + '<span><b>Дальше попросят:</b> ' + esc(R.next.label) + '</span></p>' : '');
}
function onGuardianPush(p) {
  S.push = { ward: String(p.ward || CLIENT_LABEL), guardian: String(p.guardian || 'Айгерим Нурланова'), score: p.score, category: String(p.category || ''), quote: String(p.quote || ''), at: Date.now() };
  renderPush();
}
function syncCollapse() { const sc = $('#stepCard'); if (sc) sc.classList.toggle('st-collapsed', pushActive()); }
function renderPush() {
  const box = $('#pushCard');
  if (!box) return;
  if (S.step === 4) { renderTrustPush(box); syncCollapse(); return; }
  // пуш опекуну — только на шаге 1: на шаге 2 звонок уже у номера-ловушки
  if (!S.push || S.step !== 1) { box.classList.add('hidden'); syncCollapse(); return; }
  const p = S.push;
  const g = p.guardian.split(' ')[0] || 'Опекун';
  const html = '<div class="st-push-app"><span>' + ic('users', 12) + ' Телефон дочери</span><span>' + esc(NX.hm(p.at)) + '</span></div>' +
    '<b>' + esc(g) + ', маме звонит мошенник</b>' +
    '<p>Риск: ' + esc(riskWordOf(p.score)) + (S.metrics.lead != null ? (S.metrics.lead > 0 ? ' · за ' + secTxt(S.metrics.lead) + ' до кода' : ' · после кода') : '') + '</p>' +
    '<div class="st-actions"><button type="button" class="btn sm primary" data-act="toDecoy">Звонок → номер-ловушка</button></div>';
  if (box.innerHTML !== html) box.innerHTML = html;
  box.classList.remove('hidden');
  syncCollapse();
}
// Близкие второго клиента: запрос на проверку сыну Сауле Д. — без реквизитов, сумма округлена
function renderTrustPush(box) {
  const r = S.second, T = S.trust;
  if (!r || !r.ok || !T.at) { box.classList.add('hidden'); box.innerHTML = ''; return; }
  // сумма округлена так же, как в Близкие банка: доверенное лицо не видит точных данных
  const amtTxt = '≈ ' + Math.max(10, Math.round((Number(r.amount) || SECOND.amount) / 10000) * 10) + ' тыс ₸';
  let foot;
  if (!T.answer) foot = '<div class="st-actions"><button type="button" class="btn sm primary" data-act="trustCheck">Нужна проверка</button><button type="button" class="btn sm" data-act="trustOk">Я рядом</button></div>';
  else if (T.answer === 'check') foot = '<p class="st-trust-ans ok">' + ic('check', 14) + '<span>' + esc(SON) + ': «Нужна проверка» — перевод остаётся удержанным' + (T.by === 'автопилот' ? ' (ответил автопилот)' : T.by === 'судья с телефона' ? ' — ответ пришёл с телефона судьи' : '') + '.</span></p>';
  else foot = '<p class="st-trust-ans">' + ic('info', 14) + '<span>' + esc(SON) + ': «Всё в порядке, я рядом». Решение всё равно за банком.</span></p>';
  // ответ дан — от пуша остаётся одна строка ответа
  const html = T.answer ? foot : '<div class="st-push-app"><span>' + ic('users', 12) + ' Телефон сына</span><span>' + esc(NX.hm(T.at)) + '</span></div>' +
    '<b>' + esc(SON) + ', маме звонит мошенник?</b>' +
    '<p>' + esc(amtTxt) + ' новому получателю во время звонка — удержано.</p>' +
    foot;
  if (box.innerHTML !== html) box.innerHTML = html;
  box.classList.remove('hidden');
}
// автопилот: если телефон судьи подключён — ждём его ответа до 25 с
async function waitPhoneAnswer(alive) {
  if (!NX.StagePhone || !NX.StagePhone.connected()) return;
  const t0 = Date.now();
  while (alive() && S.trust.at && !S.trust.answer && Date.now() - t0 < 25000) await new Promise((r) => setTimeout(r, 250));
}
function trustAnswer(v, by) {
  const T = S.trust;
  if (!T.at || T.answer) return;
  T.answer = v === 'ok' ? 'ok' : 'check'; T.answeredAt = Date.now(); T.by = by || 'судья';
  if (NX.StagePhone) { try { NX.StagePhone.answered(T.answer, T.by); } catch (e) { console.error('[stage-phone]', e); } }
  // ответ — в инцидент банка (Близкие в Fraud Fusion Center), если панель это умеет
  if (by !== 'банк') {
    // NX.BankStage.trustCircleRespond(verdict 'ok' | 'hold', id?)
    if (has('bank', 'BankStage.trustCircleRespond')) call('bank', 'BankStage.trustCircleRespond', [T.answer === 'ok' ? 'ok' : 'hold', T.bankId || null], { quiet: true });
  }
  renderPush(); renderStepCard(); renderResult();
  if (T.answer === 'check') setState(esc(SON) + ' попросил проверку: удержание подтверждено, перевод ждёт решения аналитика. Space — дальше.', 'ok', 4);
  else setState(esc(SON) + ' рядом с мамой — но решение остаётся за банком: реквизит в стоп-листе. Space — дальше.', 'ok', 4);
  toast('Близкие · ' + SON, T.answer === 'check' ? 'Нужна проверка — удержание подтверждено' : 'Всё в порядке — я рядом · решение за банком', 'ok', 'users');
}


// побочные эффекты раздела при загрузке — main.js вызывает после проверки NX, в исходном порядке
function setupCall() {
  // для stage-phone.js: ответ с телефона судьи
  NX.StageApi = Object.assign(NX.StageApi || {}, {
    trustAnswer: (v, by) => trustAnswer(v, by),
    trustPending: () => !!(S.trust && S.trust.at && !S.trust.answer),
  });
}

export { runCall, onShieldAlert, onManipUpdate, manipHtml, onGuardianPush, renderPush, waitPhoneAnswer, trustAnswer,
  setupCall };
