/* NEXUS AI · сцена — шаг 5: якорь Одиссея (правило 24 часов) и захват аккаунта (ATO). */
import { NX, esc, perf, sleep, ic, anchorIc, waitFor, GUARDIAN } from './helpers.js';
import { S, freshAnchor, freshAto } from './state.js';
import { fnx, has, missing, call, bothReady } from './frames.js';
import { markUsed } from './bus.js';
import { renderStepCard, setState } from './nav.js';
import { renderResult, renderMetrics } from './results.js';

/* ================= ШАГ 5: ЯКОРЬ ОДИССЕЯ → ATO ================= */
const ANCHOR_DEFAULT_TEXT = 'Мама, это Айгерим. Если ты это видишь — тебе звонят мошенники. Положи трубку и перезвони мне. Банк никогда не просит коды.';
const SCAM_ASK = '«Гульнара-апа, поднимите лимит до 2 000 000 ₸, иначе деньги спишут — я подожду на линии»';
function clientConstitution() { const nx = fnx('client'); try { return nx && nx.Constitution ? nx.Constitution : null; } catch (e) { return null; } }
function anchorText() {
  const C = clientConstitution();
  try { const a = C && C.get ? C.get().anchor : null; if (a && a.text) return { text: String(a.text), author: String(a.author || '') }; } catch (e) { /* ignore */ }
  return { text: ANCHOR_DEFAULT_TEXT, author: 'Айгерим, дочь' };
}
async function runAnchor() {
  if (!bothReady()) { setState('Ждём загрузку кабинета…', 'warn'); waitFor(bothReady, 8000).then((ok) => { if (ok && S.step === 5 && !S.anchor.started) runAnchor(); }); return; }
  S.ran[5] = true; markUsed();
  const A = S.anchor = freshAnchor();
  A.started = true; A.t0 = perf();
  call('bank', 'BankStage.go', ['overview'], { quiet: true });
  let r;
  try {
    if (has('client', 'Stage.constitutionAttack')) { A.via = 'stage'; r = call('client', 'Stage.constitutionAttack'); }
    else if (has('client', 'Constitution.requestChange')) { A.via = 'engine'; r = anchorViaEngine(); }
    else {
      // конституции в кабинете нет — шаг 5 показывает прежнюю цепочку захвата аккаунта
      A.via = 'none'; A.skipped = true; A.done = true;
      setState('Финансовая конституция в кабинете недоступна — показываем цепочку захвата аккаунта: смену лимита удерживает NEXUS Core.', 'warn');
      renderStepCard(); renderResult(); renderMetrics();
      runAto();
      return;
    }
    setState('Мошенник на линии: ' + esc(SCAM_ASK), 'warn');
    renderStepCard(); renderResult(); renderMetrics();
    if (r && typeof r.then === 'function') r = await Promise.race([r, sleep(12000).then(() => ({ timeout: true }))]);
  } catch (e) {
    console.error('[stage] constitutionAttack', e);
    r = { error: true };
  }
  if (S.anchor !== A) return; // сцену сбросили
  applyAnchor(A, r || {});
}
// запасной путь: кабинет без NX.Stage.constitutionAttack, но с движком конституции
function anchorViaEngine() {
  const C = clientConstitution();
  let art = null;
  try { art = ((C.get() || {}).articles || []).find((x) => x.kind === 'new_recipient_limit' || x.id === 'a_new_limit') || null; } catch (e) { art = null; }
  const id = art ? art.id : 'a_new_limit';
  const n = art && art.n ? art.n : 1;
  const cur = art && art.params && Number(art.params.amount) > 0 ? Number(art.params.amount) : 100000;
  const res = C.requestChange(id, { params: Object.assign({}, art && art.params, { amount: Math.max(cur * 10, 2000000) }) }, { callActive: true, underAttack: true }) || {};
  let guardian = false, reverted = false;
  if (res.refused) {
    try { if (typeof C.requestGuardian === 'function') { C.requestGuardian({ purpose: 'weaken', reason: 'Во время звонка просили ослабить статью ' + n + ' конституции', articleN: n }); guardian = true; } } catch (e) { guardian = false; }
  } else if (res.applied && art) {
    // якорь выключен — ослабление применилось; откатываем сразу (понижение порога — усиление, действует мгновенно)
    try { const back = C.requestChange(id, { params: Object.assign({}, art.params) }, {}) || {}; reverted = !!back.applied; } catch (e) { reverted = false; }
  } else if (res.delayed && res.changeId && typeof C.cancelChange === 'function') {
    try { C.cancelChange(res.changeId); reverted = true; } catch (e) { reverted = false; }
  }
  return { refused: res.refused || false, articleN: n, anchorShown: false, guardianNotified: guardian, delayed: !!res.delayed, applied: !!res.applied, reverted, anchorOff: !!res.applied };
}
function applyAnchor(A, r) {
  if (r.error === 'no_constitution' || r.error === 'no_article') {
    // кабинет загружен без конституции — шаг 5 показывает прежнюю цепочку захвата аккаунта
    A.skipped = true; A.done = true; A.raw = r;
    setState('Финансовая конституция в кабинете недоступна — показываем цепочку захвата аккаунта: смену лимита удерживает NEXUS Core.', 'warn', 5);
    renderStepCard(); renderResult(); renderMetrics();
    runAto();
    return;
  }
  A.raw = r;
  if (r.guardianRequest && !A.guardian) A.guardian = { name: GUARDIAN, at: Date.now() };
  A.ms = A.ms != null ? A.ms : perf() - A.t0;
  if (r.refused) A.refused = r.refused;
  if (r.articleN != null) A.articleN = Number(r.articleN) || A.articleN;
  if (A.articleN == null) A.articleN = 1;
  if (r.anchorShown) A.anchorShown = true;
  if (!A.guardian && (r.guardianNotified || r.guardian)) A.guardian = { name: GUARDIAN, at: Date.now() };
  A.done = true;
  paintAnchorState();
  renderStepCard(); renderResult(); renderMetrics();
}
function paintAnchorState() {
  const A = S.anchor;
  if (!A.done || A.skipped) return;
  if (A.refused) {
    const parts = ['ослабление отклонено якорем'];
    if (A.anchorShown) parts.push('голос дочери показан');
    if (A.guardian) parts.push(GUARDIAN + ' уведомлена');
    setState(esc(parts.join(' · ').replace(/^./, (c) => c.toUpperCase())) + '. Space — дальше, к Fraud Fusion Center.', 'ok', 5);
  } else if (A.raw && A.raw.timeout) setState('Кабинет не ответил вовремя — повторите шаг (5) или идите дальше (Space).', 'warn', 5);
  else if (A.raw && A.raw.error) setState('Сбой в кабинете перехвачен — идите дальше (Space).', 'warn', 5);
  else if (A.raw && A.raw.anchorOff) setState('Правило 24 часов выключен — ослабление применилось' + (A.raw.reverted ? ', и мы его сразу откатили' : '') + '. Space — дальше.', 'warn', 5);
  else setState('Якорь не отклонил изменение' + (A.raw && A.raw.delayed ? ': ослабление отложено' + (A.raw.reverted ? ' и отменено' : '') + (A.raw.guardianNotified ? ', доверенное лицо уведомлено' : '') : '') + '. Space — дальше.', 'warn', 5);
}
function onConstChange(p) {
  if (!p || p.action !== 'refused') return;
  const A = S.anchor;
  if (A.started && !A.skipped) {
    if (!A.refused) A.refused = 'call';
    if (p.articleN != null) A.articleN = Number(p.articleN) || A.articleN;
    if (A.ms == null && A.t0) A.ms = perf() - A.t0;
  }
  if (S.ato.requested && !S.ato.done) S.ato.anchorRefused = true;
  if (A.done) paintAnchorState();
  renderResult(); renderMetrics();
}
function onGuardianRequest(p) {
  const A = S.anchor;
  if (!A.started || A.skipped) return;
  if (p && p.trustCircleDemo) return; // демо-запрос Близкие из кабинета дочери — не ответ якоря
  const g = p && p.guardian;
  const name = typeof g === 'string' ? g : (g && g.name) || GUARDIAN;
  A.guardian = { name: String(name).split(' ')[0] || GUARDIAN, at: Date.now() };
  if (A.done) paintAnchorState();
  renderResult(); renderMetrics();
}
function onProtective(p) {
  const A = S.anchor;
  if (!A.started || A.skipped || !p) return;
  A.protective = p.active ? { articleN: p.articleN, until: p.until, reason: String(p.reason || '') } : null;
  renderResult();
}
function anchorHtml() {
  const A = S.anchor;
  if (A.skipped) return '<div class="title warn">' + ic('info', 18) + 'Финансовая конституция недоступна</div><p>Кабинет загружен без модуля конституции — шаг 5 показывает цепочку захвата аккаунта, где смену лимита удерживает NEXUS Core.</p>';
  const n = A.articleN || 1;
  const li = (ok, text, wait) => '<li class="' + (ok ? 'good' : wait ? 'on' : '') + '"><span class="m">' + (ok ? ic('check', 14) : wait ? '…' : '·') + '</span><span>' + text + '</span></li>';
  const v = anchorText();
  const pending = !A.done;
  let h = '<div class="title indigo">' + anchorIc(18) + 'Правило 24 часов</div>' +
    '<ul class="st-list checks">' +
      li(!!A.refused, 'Ослабление правила ' + esc(n) + ' отклонено: идёт звонок', pending) +
      li(A.anchorShown, 'Показан голос дочери, записанный заранее', pending) +
      li(!!A.guardian, esc((A.guardian && A.guardian.name) || GUARDIAN) + ' уведомлена', pending) +
    '</ul>';
  if (A.anchorShown) h += '<div class="st-voice"><div class="vh"><span class="wave"><i></i><i></i><i></i><i></i><i></i></span>Голос из спокойного времени</div>«' + esc(v.text.length > 110 ? v.text.slice(0, 108) + '…' : v.text) + '»</div>';
  return h;
}
function atoHtml() {
  const names = ['SMS «службы безопасности»', 'Переход по ссылке', 'Вход с нового устройства', 'Перевод со сбережений на карту', 'Попытка поднять лимит', 'Решение NEXUS Core'];
  const viaAnchor = S.ato.anchorRefused || (S.anchor.refused && !S.anchor.skipped);
  return '<div class="title">' + ic('brain', 18) + 'Если клиент поддался: захват аккаунта</div><ul class="st-list">' +
    names.map((n, i) => { const s = S.ato.steps[i]; const alert = s && (s.stage === 'alert' || i >= 4); return '<li class="' + (s ? (alert ? 'alert' : 'on') : '') + '"><span class="m">' + (s ? esc(NX.hm(s.at)) : '··:··') + '</span><span>' + esc(s ? s.t : n) + '</span></li>'; }).join('') + '</ul>' +
    (S.ato.done ? '<p><b>Смена лимита удержана — до перевода.</b>' + (viaAnchor ? ' С нового устройства правило 24 часов тоже не обойти.' : '') + '</p>' : '');
}
function runAto() {
  if (!bothReady()) { setState('Ждём загрузку кабинета…', 'warn'); return; }
  S.ran[5] = true; markUsed();
  S.ato = freshAto();
  S.ato.requested = true;
  // окно якоря в телефоне закрываем: цепочка захвата аккаунта открывает своё
  if (S.anchor.done && !S.anchor.skipped) call('client', 'closeModal', [], { quiet: true });
  call('client', 'Stage.goto', ['overview'], { quiet: true });
  call('bank', 'BankStage.go', ['overview'], { quiet: true });
  // 5б — атакующий с нового устройства, а не звонок: флаг звонка из 5а не должен попасть в контекст ATO
  call('client', 'Stage.setCallActive', [false], { quiet: true });
  if (!has('client', 'Stage.runDemoCore')) { missing('client', 'Stage.runDemoCore'); S.ato.done = true; setState('Демо захвата аккаунта недоступно в кабинете — Space, дальше.', 'bad'); renderStepCard(); renderResult(); return; }
  const ok = call('client', 'Stage.runDemoCore');
  if (ok === false) setState('Демо уже идёт или не запустилось — закройте окно в телефоне и повторите', 'warn');
  else setState('Цепочка атаки идёт в телефоне; банк видит каждый шаг.', '');
  renderStepCard(); renderResult();
}
function onAttackStep(p) {
  const i = Number(p.i) || 0;
  S.ato.started = true;
  S.ato.steps[i] = { t: String(p.t || ''), score: p.score != null ? p.score : p.risk, stage: p.stage || '', at: Date.now() };
  const total = Number(p.total) || 6;
  if (i >= total - 1 && !S.ato.done) { S.ato.done = true; if (S.step === 5) { renderStepCard(); setState('Атака остановлена на шаге смены лимита — до перевода. «Почему?» — объяснение факторов.', 'ok'); } }
  renderResult();
}


export { runAnchor, onConstChange, onGuardianRequest, onProtective, anchorHtml, atoHtml, runAto, onAttackStep };
