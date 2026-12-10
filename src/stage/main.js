/* =====================================================================
   NEXUS AI — сцена для жюри (stage.html), цикл DETECT → UNDERSTAND → PREDICT → PROTECT → INVESTIGATE → RECOVER
   - два iframe одного origin: client.html?embed=1&persona=mom (телефон) и bank.html?embed=1
   - степпер 0–8, горячие клавиши, автопилот (A), «Подготовить сцену» (R)
   - индикатор связи клиент↔банк (ping/pong по шине раз в 3 с)
   - шаг 1: Защита звонка + детектор манипуляций (bus manip_update / NX.Stage.manip; без них — NX.Manip сцены по расшифровке)
   - шаг 2: пульт судьи «Сыграйте мошенника»: реплики судьи → реквизиты в стоп-лист (NX.iocs.add),
     ответы приманки — Claude (/api/chat, mode decoy) или офлайн-движок, с пост-фильтром цифр
   - шаг 3: Цепочка дропов (NX.BankStage.showChain; без него — focusGraphOnIoc)
   - шаг 4: второй клиент Сауле Д., 67 — «Обычный перевод», удержание, запрос сыну Ерлану
   - шаг 5: мошенник уговаривает поднять лимит → Правило 24 часов (NX.Stage.constitutionAttack; без него —
     NX.Constitution.requestChange); захват аккаунта (ATO) — дополнительная кнопка
   - шаг 6: Fraud Fusion Center — схема целиком, «Заблокировать всё» (NX.Stage.emergency), «Меня обманули»
   - живые замеры: время до тревоги, стадий манипуляции до тревоги, запас до кода, доставка IOC,
     реплик до реквизита, индекс DNA второго перевода, решение по переводу, якорь
   - шаг 7: «Не только звонки» — Leak Radar и Безопасная сделка (stage-more.js), в ?short=1 пропускается
   - слайды шагов 0 и 8 (в шаге 0 — цикл и 6 тем брифа); ROI-калькулятор (roi.js) — только с ?full=1
   - ?short=1 — 3-минутный показ: 5 битов на тех же шагах (без шагов 3 и 5), свой автопилот на 3:00 (см. autoShortPath)
   - мобильная сцена ≤ 900px: вкладки «Телефон / Банк», нижняя панель ← действие →
   Код внутри iframe не меняется: только вызовы NX.Stage / NX.BankStage / NX.Shield / NX.Constitution
   (с проверкой наличия), чтение DOM и подключение assets/css/stage.css.
   Инновации в банкинге и кибербезопасность · концепт команды, не продукт банка-организатора.
   Все данные синтетические.
   ===================================================================== */
// ES-модули и так строгие; директива сохраняет строгий режим в собранном скрипте (раньше — 'use strict' в IIFE)
'use strict';

import { NX, $, esc, FL, perf, sleep, clamp, secTxt, msTxt, mmss, ic, isMobile, waitFor, toast, errToast,
  CLIENT_NAME, GUARDIAN, SECOND, ROLE_RU, setupHelpers } from './helpers.js';
import { SHORT, STEPS, LAST, MORE, isMore, stepFrom, keyStep, S, resetSession } from './state.js';
import { FR, win, fnx, fdoc, has, call, bothReady, fitAll, layoutScale, loadFrame, setupFrames } from './frames.js';
import { ping, chipStates, updateLink, checkLlm, initVoices, markUsed, prepareScene, setupBus } from './bus.js';
import { goStep, next, prev, primary, setMTab, renderStepCard, isGated, setState } from './nav.js';
import { runCall, manipHtml, renderPush, waitPhoneAnswer, trustAnswer, setupCall } from './call.js';
import { stBadge, startJudgeAuto, stopJudgeAuto, toggleJudgeAuto, sendFromInput, toggleMic, startRec, stopMic,
  updateJudgeUi, statusOf, pickTarget, setupDecoy } from './decoy.js';
import { runBank, chainHtml, runSecond, dnaEngine, dnaHtml } from './bank.js';
import { runAnchor, anchorHtml, atoHtml, runAto } from './ato.js';

/* ================= ШАГ 6: FRAUD FUSION CENTER · EMERGENCY SHIELD · SAFE RETURN ================= */
const EM_ACTIONS = [
  ['blockNewTransfers', 'Новые переводы заблокированы'],
  ['pauseRecipients', 'Добавление получателей приостановлено'],
  ['endSessions', 'Подозрительные сеансы завершены'],
  ['notify', 'Банк и Айгерим уведомлены'],
];
const EM_ALL = { blockNewTransfers: true, pauseRecipients: true, endSessions: true, notify: true };
async function runFusion() {
  if (!bothReady()) { setState('Ждём загрузку экранов…', 'warn'); waitFor(bothReady, 8000).then((ok) => { if (ok && S.step === 6 && !S.fusion.shield) runFusion(); }); return; }
  S.ran[6] = true; markUsed();
  const F = S.fusion;
  if (F.shield || F.busy) return;
  F.busy = true;
  // после шага 5 «звонок» уже не идёт
  call('client', 'Stage.setCallActive', [false], { quiet: true });
  call('client', 'closeModal', [], { quiet: true });
  let res;
  try {
    if (has('client', 'Stage.emergency')) { F.via = 'stage'; res = call('client', 'Stage.emergency'); }
    else if (has('client', 'Emergency.activate')) { F.via = 'engine'; call('client', 'Stage.goto', ['overview'], { quiet: true }); res = call('client', 'Emergency.activate', [Object.assign({}, EM_ALL)]); if (!res || typeof res !== 'object') res = { actions: Object.assign({}, EM_ALL) }; }
    else F.via = 'none';
    if (res && typeof res.then === 'function') res = await Promise.race([res, sleep(6000).then(() => null)]);
  } catch (e) { console.error('[stage] emergency', e); res = null; }
  F.busy = false;
  if (S.fusion !== F) return; // сцену сбросили
  const acts = (res && res.actions && typeof res.actions === 'object') ? res.actions : (F.via !== 'none' && res ? Object.assign({}, EM_ALL) : null);
  F.shield = { ok: F.via !== 'none' && !!acts, actions: acts || {} };
  F.shieldAt = Date.now();
  // банк: схема целиком (если панель умеет), иначе обзор Fraud Fusion Center
  if (has('bank', 'BankStage.showScheme')) { call('bank', 'BankStage.showScheme'); F.bankView = 'scheme'; }
  else { call('bank', 'BankStage.go', ['overview'], { quiet: true }); F.bankView = 'overview'; }
  if (F.shield.ok) setState('«Заблокировать всё» включён одним нажатием: переводы и получатели на паузе, банк и Айгерим уведомлены. В прототипе — симуляция, в банке нужен API. Space — «Меня обманули».', 'ok', 6);
  else setState('«Заблокировать всё» в этой сборке кабинета недоступен — показываем схему в банке. Space — «Меня обманули».', 'warn', 6);
  renderStepCard(); renderResult(); renderMetrics();
}
function showRecover() {
  const F = S.fusion;
  F.recoverShown = true;
  const ok = has('client', 'Stage.goto');
  if (ok) call('client', 'Stage.goto', ['recover']);
  call('bank', 'BankStage.go', ['incidents'], { quiet: true });
  F.bankView = 'incidents';
  const hasSR = (() => { const nx = fnx('client'); try { return !!(nx && nx.SafeReturn && typeof nx.SafeReturn.render === 'function'); } catch (e) { return false; } })();
  if (hasSR) setState('«Меня обманули» в телефоне: что случилось, хронология звонка и переводов за 24 ч, доказательства, готовое заявление и статус обращения. Это быстрый запуск процедуры, а не гарантия возврата денег. Space — экономика и пилот.', 'ok', 6);
  else setState('Раздел «Меня обманули» («Меня обманули») в этой сборке кабинета недоступен. Его путь: фиксация, хронология, доказательства, заявление, статус. Space — экономика и пилот.', 'warn', 6);
  renderStepCard(); renderResult();
}
function onEmergencyBus(p) {
  const F = S.fusion;
  if (!p) return;
  if (p.active === false) { if (F.shield) F.shield.off = true; }
  else { F.busAt = Date.now(); if (F.shield && p.actions && typeof p.actions === 'object') F.shield.actions = p.actions; }
  if (S.step === 6) renderResult();
}
const SR_STATUS = { registered: 'Инцидент зарегистрирован', sent: 'Информация передана в банк', checking: 'Операция проверяется', need_info: 'Запрошено дополнительное подтверждение', result: 'Результат рассмотрения' };
function onSafeReturnCase(p) {
  if (!p || !p.caseId) return;
  const F = S.fusion;
  F.caseId = String(p.caseId); F.caseStatus = String(p.status || '');
  if (S.step === 6) renderResult();
}
/* ---------- короткий показ, бит 5: «Звонит настоящий банк» + маскирование ---------- */
// реплика мошенника этого показа с реквизитом: до и после NX.maskPII (та же функция, что в кабинете перед LLM)
function maskExample() {
  if (typeof NX.maskPII !== 'function') return null;
  const t = S.iocs.find((x) => x.quote);
  let line = t ? String(t.quote) : '';
  if (!line) { const h = (S.judge.history || []).find((m) => m.role === 'user' && NX.extractIocs && (NX.extractIocs(m.content) || []).length); line = h ? String(h.content) : ''; }
  if (!line) return null;
  let stems = [];
  try { stems = NX.maskPII.stems([CLIENT_NAME, GUARDIAN]); } catch (e) { stems = []; }
  let out = line;
  try { out = NX.maskPII(line, { stems }); } catch (e) { console.error('[stage] maskPII', e); return null; }
  return { before: line, after: out, changed: out !== line };
}
function runVerified() {
  if (!bothReady()) { setState('Ждём загрузку экранов…', 'warn'); waitFor(bothReady, 8000).then((ok) => { if (ok && S.step === 6 && !S.vcall.started) runVerified(); }); return; }
  const V = S.vcall;
  if (V.started) return;
  S.ran[6] = true; markUsed();
  V.started = true; V.at = Date.now();
  call('client', 'Stage.setCallActive', [false], { quiet: true });
  call('client', 'closeModal', [], { quiet: true });
  call('client', 'Stage.goto', ['overview'], { quiet: true });
  V.mask = maskExample();
  // инцидент клиентки, если банк его завёл; в демо обычно это удержанный перевод Сауле Д. из бита 4 —
  // банк перезванивает ей с официального номера (шаг «обратный звонок»)
  let r = null;
  if (has('bank', 'BankStage.openIncidentFor')) {
    r = call('bank', 'BankStage.openIncidentFor', [CLIENT_NAME]);
    if (!r || !r.ok) r = call('bank', 'BankStage.openIncidentFor', [SECOND.client]);
  }
  if (!r || !r.ok) {
    V.reason = (r && r.reason) || 'no_api';
    call('bank', 'BankStage.go', ['incidents'], { quiet: true });
    setState('Инцидента по этому показу в панели банка нет — кнопку «Позвонить клиенту с официального номера» можно показать в любом инциденте. Space — финал.', 'warn', 6);
  } else {
    V.incId = String(r.id || '');
    V.client = String(r.client || '');
    V.already = !!r.live;
    const who = /сауле/i.test(V.client) ? SECOND.short : 'Гульнаре-апа';
    if (r.live) setState('Отметка о звонке банка уже действует. Space — финал.', 'ok', 6);
    else {
      setState('Аналитик открыл инцидент и звонит клиентке (' + esc(who) + ') с официального номера…', '', 6);
      // аналитик нажимает кнопку в окне инцидента — тот же обработчик, что и при ручном клике
      setTimeout(() => {
        if (S.vcall !== V || S.step !== 6) return;
        const d = fdoc('bank');
        const b = d && d.getElementById('iBankCall');
        if (b) { V.clicked = true; b.click(); }
        else setState('Кнопка «Позвонить клиенту с официального номера» не найдена в окне инцидента. Space — финал.', 'warn', 6);
        renderResult();
      }, 1600);
    }
  }
  renderStepCard(); renderResult();
}
function onBankCall(p) {
  const V = S.vcall;
  if (!V || !V.started || !p) return;
  // только звонок по инциденту, который открыл бит 5
  if (V.client && p.client && String(p.client) !== V.client) return;
  const mom = String(p.client || '').indexOf(String(CLIENT_NAME).split(' ')[0]) >= 0;
  V.bus = { client: String(p.client || ''), mom, employeeId: String(p.employeeId || ''), topic: String(p.topic || ''), ttl: Number(p.ttl) || 0, ts: Number(p.ts) || Date.now() };
  setState((mom ? 'В телефоне Гульнары-апа' : 'В приложении ' + esc(SECOND.short)) + ': «Сейчас вам действительно звонит банк»' + (V.bus.employeeId ? ', сотрудник №' + esc(V.bus.employeeId) : '') + ' · симуляция. Space — финал.', 'ok', 6);
  if (S.step === 6) { renderStepCard(); renderResult(); }
}
function verifiedHtml() {
  const V = S.vcall, B = V.bus, M = V.mask;
  let h = '<div class="title ok">' + ic('phone', 18) + 'Звонит настоящий банк · симуляция</div>';
  if (B) {
    h += '<p class="st-trust-ans ok">' + ic('shieldCheck', 14) + '<span>«Сейчас вам действительно звонит банк» · сотрудник №' + esc(B.employeeId || '—') + (B.topic ? ' · тема: ' + esc(B.topic) : '') + (B.ttl ? ' · ' + esc(Math.round(B.ttl / 60)) + ' мин' : '') + '</span></p>' +
      '';
  }
  else if (V.already) h += '<p>Отметка о звонке банка у клиентки уже действует.</p>';
  else if (V.reason) h += '<p>Инцидента по этому показу в панели банка нет — отметку не отправляли.</p>';
  else h += '<p>' + (V.clicked ? 'Отметка отправлена в приложение клиентки…' : 'Аналитик нажимает «Позвонить клиенту с официального номера»…') + '</p>';
  h += '<div class="sep"></div><div class="title">' + ic('lock', 18) + 'Что уходит в LLM</div>';
  if (M) {
    const cut = (x) => { const s = String(x || ''); return s.length > 64 ? s.slice(0, 62) + '…' : s; };
    h += '<p class="mono st-mask">' + esc(cut(M.before)) + '</p>' +
      '<p class="st-sub">→ после маскирования:</p><p class="mono st-mask">' + esc(cut(M.after)) + '</p>';
  } else h += '<p class="st-sub">Пример маскирования появится после бита 3.</p>';
  return h;
}
function fusionHtml() {
  const F = S.fusion, M = S.metrics, R = S.manip.res, C = S.chain, A = S.anchor, r2 = S.second;
  const det = S.call.alertAt ? 'тревога' + (M.lead != null && M.lead > 0 ? ' за ' + esc(secTxt(M.lead)) + ' до кода' : '') : 'звонок не запускали';
  const und = (R && R.attackType ? esc(R.attackType.label) : 'тип атаки не определён');
  const pre = R && R.next ? 'дальше: ' + esc(R.next.label) : C ? 'путь денег до обнала' : '—';
  const pro = [];
  if (r2 && r2.ok) pro.push(r2.decision === 'hold' ? 'перевод Сауле Д. удержан' : 'перевод Сауле Д. на проверке');
  if (A.refused) pro.push('лимит не ослаблен');
  if (F.shield && F.shield.ok) pro.push('всё заблокировано');
  const inv = S.iocs.length ? esc(NX.countOf(S.iocs.length, ['реквизит', 'реквизита', 'реквизитов'])) + ' в стоп-листе' : 'реквизитов нет';
  const rec = F.caseId ? 'обращение ' + esc(F.caseId) : F.recoverShown ? '«Меня обманули» открыто' : 'следующим нажатием';
  // цикл этого показа: 6 строк по-русски (английский код этапа — в подсказке)
  const R6 = [['Обнаружить', 'DETECT'], ['Понять', 'UNDERSTAND'], ['Предсказать', 'PREDICT'], ['Защитить', 'PROTECT'], ['Расследовать', 'INVESTIGATE'], ['Восстановить', 'RECOVER']];
  const rowR = (i, ok, text) => '<li class="' + (ok ? 'good' : '') + '" title="' + R6[i][1] + '"><span class="ph">' + esc(R6[i][0]) + '</span><span>' + text + '</span></li>';
  let h = '<div class="title">' + ic('shield', 18) + 'Цикл защиты этого показа</div><ul class="st-cycle">' +
    rowR(0, !!S.call.alertAt, det) + rowR(1, !!(R && R.attackType), und) + rowR(2, !!(R && R.next) || !!C, pre) +
    rowR(3, pro.length > 0, pro.length ? pro.join(' · ') : 'ещё не запускали') + rowR(4, S.iocs.length > 0, inv) + rowR(5, F.recoverShown || !!F.caseId, rec) + '</ul>';
  if (F.shield && !F.shield.ok) h += '<p class="st-sub">«Заблокировать всё» в этой сборке кабинета недоступно.</p>';
  return h;
}


let lastResultHtml = '';
let resultScrollT = 0, lastResultStep = -1;
/* ---------------- карточка результата шага ---------------- */
function renderResult() {
  const box = $('#resultCard');
  if (!box) return;
  let html = '', cls = 'st-card st-result';
  const st = S.step;
  if (st === 1 && S.push) renderPush(); // запас до кода появляется позже пуша
  if (st === 1 && S.call && (S.call.alertAt || S.manip.res)) {
    const c = S.call, lead = S.metrics.lead;
    // тревога и запас до кода — в пуше дочери и в полосе замеров; здесь — только схема и следующий шаг
    if (c.alertAt && !S.push) {
      html = '<div class="title bad">' + ic('alert', 18) + 'Тревога ' + (lead != null && lead > 0 ? 'до просьбы кода' : 'во время звонка') + '</div>';
    }
    const mh = manipHtml();
    if (mh) html += (html ? '<div class="sep"></div>' : '') + mh;
  } else if (st === 3 && S.bankFocus) {
    const f = S.bankFocus;
    if (!f.t) html = '<div class="title">' + ic('info', 18) + 'Стоп-лист пуст</div><p>Сначала шаг 2: судья должен назвать счёт, номер или карту.</p>';
    else if (S.chain) html = chainHtml();
    else {
      const r = f.r || {};
      const ppr = (r.ppr || []).slice(0, 3);
      html = '<div class="title">' + ic('graph', 18) + 'Реквизит в графе связей</div>' +
        '<p><span class="mono">' + esc(f.t.raw) + '</span> ' + stBadge(f.status) + '</p>' +
        (r.path ? '<p><span class="st-sub">Путь в графе:</span> ' + esc(r.path) + '</p>' : '') +
        (ppr.length ? '<p class="st-sub">Связанные счета по графу:</p><ul class="st-list">' + ppr.map((x) => '<li><span class="m">' + esc(x.account || '') + '</span><span>' + esc(ROLE_RU[x.role] || x.role || '') + (x.label ? ' · ' + esc(x.label) : '') + '</span></li>').join('') + '</ul>' : '') +
        '<p class="st-sub">Одно подозрение счёт не замораживает: решают аналитик и старший. История счёта в демо сгенерирована.</p>';
    }
  } else if (st === 4 && S.second) {
    const r = S.second;
    if (!r.ok) html = '<div class="title">' + ic('info', 18) + 'Перевод не выполнен</div><p>Нет реквизита из ловушки в стоп-листе. Вернитесь на шаг 2.</p>';
    else {
      const held = r.decision === 'hold';
      cls += held ? ' held' : r.decision === 'stepup' ? ' stepup' : '';
      html = '<div class="title ' + (held ? 'ok' : 'warn') + '">' + ic(held ? 'shieldCheck' : 'alert', 18) + esc((held ? 'Удержано до потери: ' : r.decision === 'stepup' ? 'Проверка перевода: ' : 'Не удержано: ') + NX.fmt(r.amount || SECOND.amount)) + '</div>' +
        '<p>' + esc(SECOND.short) + ' → реквизит из ловушки ' + stBadge(r.status) + '</p>' +
        dnaHtml(r.dna) +
        (STEPS[LAST].slides.indexOf('roi') >= 0 ? '<div class="st-actions"><button type="button" class="btn sm" data-act="roiCase">В ROI-калькулятор</button></div>' : '');
    }
  } else if (st === 6 && SHORT && S.vcall.started) {
    html = verifiedHtml();
    if (S.vcall.bus) cls += ' held';
  } else if (st === 6 && S.ran[6]) {
    html = fusionHtml();
    if (S.fusion.shield && S.fusion.shield.ok) cls += ' held';
  } else if (isMore(st)) {
    html = NX.StageMore.resultHtml();
    if (html && /class="title/.test(html)) cls += ' held';
  } else if (st === 5 && (S.anchor.started || S.ato.requested || S.ato.started)) {
    const A = S.anchor;
    if (A.started) {
      html = anchorHtml();
      if (A.done && A.refused) cls += ' anchor';
    }
    if (S.ato.requested || S.ato.started) html += (html ? '<div class="sep"></div>' : '') + atoHtml();
  }
  const changed = html !== lastResultHtml;
  lastResultHtml = html;
  box.className = cls + (html ? '' : ' hidden');
  // одинаковый HTML не переписываем (фокус кнопок, без лишней перерисовки на каждом тике)
  if (changed || (html && !box.firstChild) || (!html && box.firstChild)) box.innerHTML = html;
  // результат шага — в зоне видимости центральной колонки
  const sameStep = lastResultStep === st;
  lastResultStep = st;
  // при смене шага goStep сам ведёт окно к карточке шага — не перебиваем
  if (html && changed && isMobile() && sameStep) {
    // мобильный: #paneMid — display:contents, карточка результата идёт под экраном телефона/банка — докрутить окно к ней
    if (resultScrollT) clearTimeout(resultScrollT);
    resultScrollT = setTimeout(() => {
      resultScrollT = 0;
      if (box.classList.contains('hidden')) return;
      const r = box.getBoundingClientRect();
      const vh = window.innerHeight || document.documentElement.clientHeight || 0;
      if (r.top >= 0 && r.top < vh - 120) return; // уже на экране
      try { box.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } catch (e) { try { box.scrollIntoView(false); } catch (e2) { /* ignore */ } }
    }, 350);
  } else if (html && changed) {
    const mid = $('#paneMid');
    if (mid && mid.scrollHeight > mid.clientHeight + 4) {
      const top = box.offsetTop - mid.offsetTop - 8;
      if (top > mid.scrollTop + mid.clientHeight - 120 || top < mid.scrollTop) { try { mid.scrollTo({ top: Math.max(0, top - 60), behavior: 'smooth' }); } catch (e) { mid.scrollTop = Math.max(0, top - 60); } }
    }
  }
}

/* ---------------- живые замеры ---------------- */
// снимок для bench.html «Замеры демо (сцена)»: localStorage nexus_ai_stage_metrics_v1 (сбрасывается NX.resetAll)
let lastMetricsJson = '';
function saveMetrics() {
  try {
    const M = S.metrics || {}, c = S.call || {}, R = (S.manip && S.manip.res) || null;
    const decTxt = { hold: 'удержан для проверки', stepup: 'дополнительная проверка', pass: 'пропущен' };
    const snap = {};
    const put = (k, v) => { if (v != null && v !== '' && !(typeof v === 'number' && !isFinite(v))) snap[k] = v; };
    put('alertMs', M.tta); put('alertLine', c.phrase); put('codeLine', c.codePhrase);
    if (c.phrase != null && c.codePhrase != null) put('leadLines', c.codePhrase - c.phrase);
    put('manipStages', M.stagesAtAlert); put('manipOf', M.stagesOf);
    if (R && R.attackType && R.attackType.id !== 'none') put('attackType', R.attackType.label);
    put('iocLatencyMs', M.iocLat); put('secondDecisionMs', M.secondMs);
    if (M.secondDecision) put('secondDecision', decTxt[M.secondDecision] || String(M.secondDecision));
    put('dnaIndex', M.dnaIndex); put('dnaTier', M.dnaTier);
    if (!Object.keys(snap).length) return;
    const j = JSON.stringify(snap);
    if (j === lastMetricsJson) return;
    lastMetricsJson = j;
    snap.ts = Date.now();
    window.localStorage.setItem('nexus_ai_stage_metrics_v1', JSON.stringify(snap));
  } catch (e) { /* хранилище недоступно — замеры остаются только на сцене */ }
}
function renderMetrics() {
  const box = $('#metricsCard');
  if (!box || !S.metrics) return;
  saveMetrics();
  const M = S.metrics;
  const m = (label, val, sub, hit, extra) => '<div class="st-m' + (hit ? ' hit' : '') + (extra ? ' ' + extra : '') + '"><div class="l">' + esc(label) + '</div><div class="v">' + esc(val) + '</div><div class="s">' + esc(sub || '') + '</div></div>';
  const A = S.anchor;
  const aOn = A.started && !A.skipped;
  const aVal = !aOn ? '—' : !A.done && !A.refused ? 'проверка…' : A.refused ? 'отклонено' : 'не сработал';
  const aSub = A.skipped ? 'конституция в кабинете недоступна' : A.refused ? 'ослабление статьи ' + (A.articleN || 1) + ' во время звонка' + (A.ms != null ? ' · ' + msTxt(A.ms) : '') : 'попытка ослабить конституцию';
  const c = S.call || {};
  const dec = M.secondDecision === 'hold' ? 'удержан' : M.secondDecision === 'stepup' ? 'проверка' : M.secondDecision === 'pass' ? 'пропущен' : '—';
  const stVal = M.stagesAtAlert != null ? String(M.stagesAtAlert) + (M.stagesOf ? ' из ' + M.stagesOf : '') : '—';
  const stSub = M.stagesAtAlert != null ? 'распознано к моменту тревоги' + (M.stagesSrc === 'scene' ? ' · разбор сцены' : '') : 'детектор манипуляций, шаг 1';
  // полоса из 3 чисел (полный набор замеров — в bench.html, часть 2: сцена пишет их в localStorage)
  const html3 = '<h3>Живые замеры · в этом браузере</h3><div class="st-mstrip">' +
    m('До кода', M.lead != null ? (M.lead > 0 ? secTxt(M.lead) : 'после кода') : '—', '', M.lead != null && M.lead > 0) +
    m('В банке', M.iocLat != null ? msTxt(M.iocLat) : '—', '', M.iocLat != null) +
    m('2-й перевод', dec, '', M.secondDecision === 'hold') +
    '</div>';
  if (html3) { if (box._h !== html3) { box.innerHTML = html3; box._h = html3; } return; }
  const html = '<h3>Живые замеры <small>в этом браузере, не сценарий</small></h3><div class="st-mgrid">' +
    m('Время до тревоги', M.tta != null ? secTxt(M.tta) : '—', c.phrase ? 'фраза ' + c.phrase + ' звонящего' + ' · от начала звонка' : 'от начала звонка', M.tta != null) +
    m('Стадий манипуляции до тревоги', stVal, stSub, M.stagesAtAlert != null) +
    m('Запас до просьбы кода', M.lead != null ? (M.lead > 0 ? secTxt(M.lead) : 'после кода') : '—', M.lead != null && M.lead <= 0 ? 'тревога через ' + secTxt(-M.lead) + ' после' : 'тревога раньше просьбы кода', M.lead != null && M.lead > 0) +
    m('В банке', M.iocLat != null ? msTxt(M.iocLat) : '—', (M.iocLatSrc || 'BroadcastChannel') + ' · в проде Kafka', M.iocLat != null) +
    m('Реплик до реквизита', M.linesToIoc != null ? String(M.linesToIoc) : '—', 'реплик мошенника до первого реквизита', M.linesToIoc != null) +
    m('Индекс DNA второго перевода', M.dnaIndex != null ? M.dnaIndex + ' / 100' : '—', M.dnaIndex != null ? (M.dnaTier || '«Обычный перевод»') : SECOND.short + ' · «Обычный перевод»', M.dnaIndex != null) +
    m('Перевод второго клиента', dec, M.secondMs != null ? 'решение за ' + msTxt(M.secondMs) + (M.secondAge != null ? ' · через ' + mmss(M.secondAge) + ' после реквизита' : '') : SECOND.label, M.secondDecision === 'hold') +
    (SHORT ? '' : m('Правило 24 часов', aVal, aSub + (aOn && A.guardian ? ' · ' + GUARDIAN + ' уведомлена' : ''), aOn && !!A.refused, 'anchor')) +
    '</div>';
  // одинаковую разметку не переписываем (таймер ловушки тикает раз в секунду)
  if (box._h !== html) { box.innerHTML = html; box._h = html; }
}


let roiInst = null;
/* ================= СЛАЙДЫ ================= */
const SRC_INFORMBURO = 'https://informburo.kz/novosti/rekordnoe-kolicestvo-skolko-slucaev-mosennicestva-v-seti-zaregistrirovali-v-kazaxstane-v-2025-godu';
const SRC_BIZMEDIA = 'https://bizmedia.kz/2025-06-11-za-pervyj-god-raboty-antifrod-czentrom-predotvrashhyon-ushherb-na-summu-svyshe-25-mlrd-tenge/';
const SRC_FINRATINGS = 'https://finratings.kz/news/13359-49-mlrd-tenge-spaseny-kak-banki-rk-blokiruiut-moshennikov/';
const a = (href, text) => '<a href="' + href + '" target="_blank" rel="noopener noreferrer">' + text + '</a>';
function liveChips() {
  const M = S.metrics, out = [];
  if (M.tta != null) out.push('тревога через <b>' + secTxt(M.tta) + '</b> от начала звонка');
  if (M.stagesAtAlert != null) out.push('<b>' + esc(NX.countOf(M.stagesAtAlert, ['стадия', 'стадии', 'стадий'])) + '</b> манипуляции до тревоги');
  if (M.lead != null && M.lead > 0) out.push('за <b>' + secTxt(M.lead) + '</b> до просьбы кода');
  if (M.linesToIoc != null) out.push('реквизит на <b>' + M.linesToIoc + '-й</b> реплике мошенника');
  if (M.iocLat != null) out.push('Реквизит доставлен в банк за <b>' + esc(msTxt(M.iocLat)) + '</b>');
  if (S.chain) out.push('цепочка: <b>' + esc(NX.countOf(S.chain.hops, ['переход', 'перехода', 'переходов'])) + '</b>, связанных счетов — <b>' + esc(S.chain.linkedCount) + '</b>');
  if (M.dnaIndex != null) out.push('индекс DNA второго перевода <b>' + esc(M.dnaIndex) + '/100</b>');
  if (M.secondDecision === 'hold') out.push('перевод <b>' + esc(NX.fmt(SECOND.amount)) + '</b> удержан до потери' + (M.secondAge != null ? ' через <b>' + esc(mmss(M.secondAge)) + '</b>' : ''));
  const A = S.anchor;
  if (A.started && !A.skipped && A.refused) out.push('ослабление конституции <b>отклонено якорем</b>' + (A.ms != null ? ' за <b>' + esc(msTxt(A.ms)) + '</b>' : ''));
  if (S.fusion.shield && S.fusion.shield.ok) out.push('<b>«Заблокировать всё»</b> включён одним нажатием');
  return out.length ? '<div class="sl-live">' + out.map((x) => '<span>' + x + '</span>').join('') + '</div><p class="sl-foot">Замеры этого показа в этом браузере (шина BroadcastChannel), не заданы сценарием.</p>' : '<p class="sl-foot">Живые замеры этого показа появятся после ' + (SHORT ? 'битов 2–5' : 'шагов 1–6') + '.</p>';
}
const FOOT = 'Концепт команды NEXUS AI. Не является продуктом банка-организатора. Все данные синтетические.';
// цикл защиты — 6 значков на слайде вступления
const CYCLE = [
  ['search', 'Обнаружить', 'звонок и SMS'],
  ['brain', 'Понять', 'схему давления'],
  ['target', 'Предсказать', 'следующий шаг'],
  ['shieldCheck', 'Защитить', 'удержать перевод'],
  ['graph', 'Расследовать', 'найти дропов'],
  ['folder', 'Восстановить', 'обращение за минуты'],
];
// 6 тем брифа «Инновации в банкинге и кибербезопасность» — дословно (слайд 3-минутного показа)
const TOPICS = [
  'Выявление мошенничества и антифрод',
  'Защита клиентов и финансовых данных',
  'Кибербезопасность банковских систем',
  'Повышение безопасности финансовых операций',
  'Новые цифровые сервисы и технологии для банков',
  'Другие инновационные решения в сфере FinTech',
];
/* короткий показ: цифры бенча для финального слайда считаются здесь, в браузере, тем же NX.Bench
   (assets/js/bench.js) на том же корпусе звонков (assets/data/call-scenarios.js), что bench.html и лендинг */
let benchRes = null, benchState = 'loading';
function loadScript(src) {
  return new Promise((resolve) => {
    const s = document.createElement('script');
    s.src = src; s.async = false;
    s.onload = () => resolve(true); s.onerror = () => resolve(false);
    document.head.appendChild(s);
  });
}
function loadBench() {
  const need = [];
  if (!Array.isArray(window.NX_CALLS)) need.push('assets/data/call-scenarios.js');
  if (!NX.Bench) need.push('assets/js/bench.js');
  need.reduce((p, src) => p.then((ok) => (ok ? loadScript(src) : false)), Promise.resolve(true)).then(() => {
    const B = NX.Bench, calls = window.NX_CALLS;
    if (!B || typeof B.evalCalls !== 'function' || !Array.isArray(calls) || !calls.length) { benchState = 'fail'; }
    else {
      try {
        const t0 = perf();
        const s = B.callSummary(B.evalCalls(calls, 55));
        const v = typeof B.verifiedSummary === 'function' ? B.verifiedSummary(calls, 55) : null;
        benchRes = { s, v, n: calls.length, ms: perf() - t0 };
        benchState = 'ok';
      } catch (e) { console.error('[stage] bench', e); benchState = 'fail'; }
    }
    const el = document.querySelector('.st-slide[data-id="finale"]');
    if (el) el.innerHTML = SLIDES.finale();
  });
}
function benchCard() {
  if (benchState === 'loading') return '<li>Бенч считается…</li>';
  if (benchState !== 'ok' || !benchRes) return '<li>Бенч — в bench.html</li>';
  const s = benchRes.s;
  return '<li><b>Бенч:</b> тревога до кода — ' + esc(s.withCode ? s.before + ' из ' + s.withCode : '—') + ' звонков (' + a('bench.html', 'bench.html') + ')</li>';
}
/* Слайды: ≤ 40 слов, одна мысль. Длинные оговорки — в заметках ведущего (N) и docs/PRESENTER.md. */
const SLIDES = {
  title: () => '<div class="sl-kicker">Концепт команды NEXUS AI</div>' +
    '<h1 class="sl-h1">Атака на одного человека <span class="sl-grad">предотвращает потерю денег</span> другим</h1>' +
    '<p class="sl-lead">NEXUS слышит мошенника во время звонка и не даёт перевести деньги.</p>' +
    '<p class="sl-foot">Все данные синтетические. Не продукт банка-организатора.</p>',
  problem: () => '<div class="sl-kicker">Проблема в РК</div>' +
    '<h2 class="sl-h2">Чаще всего звонят «из банка»</h2>' +
    '<div class="sl-grid sl-g2">' +
      '<div class="sl-card"><div class="sl-num">26,3 тыс.</div><p>случаев интернет-мошенничества за январь–ноябрь 2025</p></div>' +
      '<div class="sl-card hl"><div class="sl-num acc">23,5%</div><p>из них — звонки и SMS от имени банков и полиции</p></div>' +
    '</div>' +
    '<div class="sl-src">Генпрокуратура РК через ' + a(SRC_INFORMBURO, 'Informburo.kz, 31.12.2025') + '</div>' +
    '<div class="sl-thesis">Реквизиты дропов банк узнаёт после жертвы. <b>NEXUS — до неё.</b></div>',
  cycle: () => '<div class="sl-kicker">Как работает</div>' +
    '<h2 class="sl-h2">Один цикл защиты</h2>' +
    '<div class="sl-icons">' + CYCLE.map((c) => '<div class="sl-ic"><span class="sl-ico">' + ic(c[0], 26) + '</span><div><b>' + esc(c[1]) + '</b><small>' + esc(c[2]) + '</small></div></div>').join('') + '</div>' +
    '<div class="sl-thesis">Реквизит из одного звонка <b>защищает следующего клиента.</b></div>',
  topics: () => '<div class="sl-kicker">6 тем брифа</div>' +
    '<h2 class="sl-h2">Один цикл <span class="sl-grad">закрывает все шесть</span></h2>' +
    '<ol class="sl-topics">' + TOPICS.map((t) => '<li>' + esc(t) + '</li>').join('') + '</ol>',
  finale: () => '<div class="sl-kicker">Честно о прототипе</div>' +
    '<h2 class="sl-h2">' + (SHORT ? 'Что работает и что дальше' : 'Что работает и что нужно банку') + '</h2>' +
    '<ul class="sl-bul">' +
      '<li><b>Работает:</b> детектор давления, приманка, стоп-лист, правила клиента.</li>' +
      (SHORT ? '' : '<li><b>Симуляция:</b> звонки, клиенты, счета.</li>') +
      '<li><b>Нужно от банка:</b> SDK, номер-ловушка, процессинг.</li>' +
      (SHORT ? '<li><b>Пилот:</b> 90 дней в тени, платит банк.</li>' : '') +
      benchCard() +
    '</ul>' + (SHORT ? '<p class="sl-foot">Данные синтетические.</p>' : ''),
  newfeat: () => '<div class="sl-kicker">Ещё две защиты</div>' +
    '<h2 class="sl-h2">В кабинете клиента — и сразу в банке</h2>' +
    '<div class="sl-grid sl-g2">' +
      '<div class="sl-card vi"><h4>Не стань дропом</h4><p>Счёт превращают в транзит — NEXUS показывает безопасный выход.</p></div>' +
      '<div class="sl-card vi"><h4>Кредитный замок</h4><p>Один переключатель — и заём на вас не оформить.</p></div>' +
    '</div>' +
    '<p class="sl-foot">Демо: Помощь и Правила → Кредиты. Данные синтетические.</p>',
  pilot: () => '<div class="sl-kicker">Пилот</div><h2 class="sl-h2">90 дней в тени: <span class="sl-grad">сначала замеры</span></h2>' +
    '<div class="sl-card"><h4>Что просим</h4><ul class="sl-bul"><li>SDK в приложении банка</li><li>доступ «в тени» к решению по переводу</li><li>обезличенная история операций</li></ul></div>' +
    '<p class="sl-thesis">Платит банк, клиент — ничего.</p>' +
    '<p class="sl-new">Ещё две защиты: «Не стань дропом» и «Кредитный замок» — в кабинете.</p>',
  roi: () => '<div class="sl-kicker">Экономика · допущения команды</div><h2 class="sl-h2">Сколько потерь клиентов не случится</h2><div id="roiMount"></div>',
};
function buildSlides() {
  const body = $('#slidesBody');
  if (!body) return;
  const all = [];
  STEPS.forEach((s, si) => { (s.slides || []).forEach((id, i) => all.push({ si, i, id })); });
  body.innerHTML = all.map((x) => '<section class="st-slide' + (x.id === 'roi' || x.id === 'reality' ? ' top' : '') + '" data-slide="' + x.si + '.' + x.i + '" data-id="' + x.id + '">' + SLIDES[x.id]() + '</section>').join('');
  mountRoi();
}
function mountRoi() {
  const el = $('#roiMount');
  if (!el || !NX.ROI || typeof NX.ROI.mount !== 'function') { if (el) el.innerHTML = '<p class="sl-foot">ROI-калькулятор не загрузился (assets/js/roi.js).</p>'; return; }
  roiInst = NX.ROI.mount(el, {
    getDemoCase: () => S.lastCase,
    toast: (t, x) => toast(t, x, 'info', 'info'),
  });
}
function refreshDynamicSlides() {
  ['arch', 'pilot', 'finale'].forEach((id) => {
    const el = document.querySelector('.st-slide[data-id="' + id + '"]');
    if (el) el.innerHTML = SLIDES[id]();
  });
  if (roiInst && S.iocs.length && roiInst.setIocYield) roiInst.setIocYield(Math.max(1, S.iocs.length), 'в демо: ' + NX.countOf(S.iocs.length, ['реквизит', 'реквизита', 'реквизитов']) + ' за сессию');
}
function renderSlides() {
  const layer = $('#slides');
  if (!layer) return;
  const s = STEPS[S.step];
  if (!s.slides) { layer.classList.add('hidden'); return; }
  layer.classList.remove('hidden');
  const key = S.step + '.' + S.sub;
  const id = s.slides[S.sub];
  if (id === 'pilot' || id === 'arch' || id === 'finale') {
    const el = document.querySelector('.st-slide[data-id="' + id + '"]');
    if (el) el.innerHTML = SLIDES[id]();
  }
  document.querySelectorAll('.st-slide').forEach((el) => el.classList.toggle('active', el.getAttribute('data-slide') === key));
  const dots = $('#slideDots');
  if (dots) dots.innerHTML = s.slides.map((_, i) => '<i class="' + (i === S.sub ? 'on' : '') + '"></i>').join('');
}


/* ================= АВТОПИЛОТ ВСЕГО ДЕМО (A) ================= */
// в этой сессии уже что-то запускали или в хранилище остались данные прошлого прогона
function sceneDirty() {
  if (S.used || Object.keys(S.ran || {}).length) return true;
  if ((S.call && S.call.started) || (S.judge && (S.judge.open || S.judge.opened || S.judge.lines || S.judge.apIdx)) || (S.iocs && S.iocs.length)) return true;
  if (S.second || S.bankFocus || S.anchor.started || S.ato.requested || S.ato.started || S.fusion.shield || S.fusion.recoverShown) return true;
  if (NX.StageMore && NX.StageMore.ran()) return true;
  try { return NX.iocs.all().length + NX.inbox.all().length > 0; } catch (e) { return false; }
}
// слайды шага n по очереди: ms на слайд
async function autoSlides(n, ms, alive) {
  const sl = STEPS[n].slides || [];
  goStep(n, 0);
  for (let i = 1; i < sl.length; i++) { await sleep(ms); if (!alive()) return false; goStep(n, i); }
  await sleep(ms); return alive();
}
/* Автопилот 3-минутного показа (?short=1): 5 битов. Каждый бит заканчивается на своей отметке хронометража
   (SHORT_MARKS, секунды от нажатия A) — под закадровый текст; переменные части (звонок, ловушка) идут
   в реальном времени, а пауза после них добирает время до отметки (но не меньше минимальной). Если что-то
   затянулось, бит держится минимум и показ идёт дальше. Возвращает длительность в мс или null (остановлен). */
const SHORT_MARKS = { problem: 17, topics: 38, call: 80, decoy: 116, second: 146, fusion: 158, end: 180 };
async function autoShortPath(alive, tA) {
  const hold = async (ms) => { await sleep(ms); return alive(); };
  // пауза до отметки mark (с), но не меньше minMs
  const until = (mark, minMs) => hold(Math.max(minMs || 0, tA + mark * 1000 - Date.now()));
  const M = SHORT_MARKS;
  // бит 1: проблема и 6 тем брифа
  goStep(0, 0); if (!(await until(M.problem, 8000))) return null;
  goStep(0, 1); if (!(await until(M.topics, 10000))) return null;
  // бит 2: звонок маме — тревога до просьбы кода
  goStep(1); if (!(await hold(800))) return null;
  runCall();
  await waitFor(() => !alive() || S.call.alertAt || S.call.ended, 60000); if (!alive()) return null;
  await waitFor(() => !alive() || S.call.codeAt || S.call.ended, 20000); if (!alive()) return null;
  if (!(await until(M.call, 2500))) return null;
  // бит 3: номер-ловушка — реквизит в стоп-лист
  goStep(2); if (!(await hold(1000))) return null;
  startJudgeAuto('auto');
  await waitFor(() => !alive() || S.iocs.length > 0, 45000); if (!alive()) return null;
  if (!(await until(M.decoy, 3500))) return null;
  // бит 4: Сауле Д. — удержание и Близкие (Цепочка дропов — одной фразой в подписи)
  goStep(4); if (!(await hold(700))) return null;
  runSecond();
  if (!(await until(M.second - 10, 5000))) return null;
  await waitPhoneAnswer(alive);
  if (S.second && S.second.ok && S.trust.at && !S.trust.answer) trustAnswer('check', 'автопилот');
  if (!(await until(M.second, 3500))) return null;
  // бит 5: ~10 секунд Fusion Center — «Звонит настоящий банк» и маскирование, затем финальный слайд
  goStep(6); if (!(await hold(700))) return null;
  runVerified();
  if (!(await until(M.fusion, 9000))) return null;
  goStep(LAST, 0);
  if (!(await until(M.end, 12000))) return null;
  return Date.now() - tA;
}
async function autoAll() {
  if (S.auto) { cancelAuto(false); return; }
  const tok = {};
  S.auto = tok;
  const btn = $('#btnAuto'); if (btn) btn.classList.add('on');
  const alive = () => S.auto === tok;
  const tA = Date.now();
  toast(SHORT ? 'Автопилот 3-минутного показа' : 'Автопилот демо', 'Шаги идут сами; любая клавиша навигации — стоп', 'info', 'play');
  try {
    if (!(await waitFor(() => !alive() || bothReady(), 9000)) || !alive()) return;
    // автопилот всегда идёт с чистой сцены: если что-то уже показывали — тот же сброс, что по R
    if (S.prepping) { await waitFor(() => !alive() || !S.prepping, 12000); if (!alive()) return; }
    if (sceneDirty()) {
      await prepareScene({ keepAuto: true }); if (!alive()) return;
      if (!(await waitFor(() => !alive() || (!S.prepping && S.framesUp && bothReady()), 9000)) || !alive()) return;
      await sleep(600); if (!alive()) return;
    }
    if (SHORT) {
      const ms = await autoShortPath(alive, tA);
      if (ms == null || !alive()) return;
      S.lastAutoMs = ms;
      try { document.body.setAttribute('data-auto-ms', String(ms)); } catch (e) { /* ignore */ }
      console.info('[stage] автопилот 3-минутного показа: ' + mmss(ms) + ' (' + ms + ' мс)');
      toast('Автопилот завершён за ' + mmss(ms), 'Биты 1–5 пройдены. A — ещё раз с чистой сцены, R — сброс', 'ok', 'check');
      return;
    }
    // 0: вступление — название, проблема, цикл, конституция
    if (!(await autoSlides(0, 5000, alive))) return;
    goStep(1); await sleep(900); if (!alive()) return;
    runCall();
    await waitFor(() => !alive() || S.call.alertAt || S.call.ended, 60000); if (!alive()) return;
    // дождаться просьбы кода: на сцене видно, что тревога пришла раньше неё (метрика «Запас до просьбы кода»)
    await waitFor(() => !alive() || S.call.codeAt || S.call.ended, 20000); if (!alive()) return;
    await sleep(2500); if (!alive()) return;
    goStep(2); await sleep(1200); if (!alive()) return;
    startJudgeAuto('auto');
    await waitFor(() => !alive() || S.iocs.length > 0, 45000); if (!alive()) return;
    await sleep(4500); if (!alive()) return;
    goStep(3); await sleep(700); if (!alive()) return;
    runBank();
    await waitFor(() => !alive() || S.chain || (S.bankFocus && S.bankFocus.t && NX.iocActive(statusOf(S.bankFocus.t)) && statusOf(S.bankFocus.t) !== 'suspected'), 6000); if (!alive()) return;
    await sleep(5500); if (!alive()) return; // зал читает цепочку счетов
    goStep(4); await sleep(700); if (!alive()) return;
    runSecond();
    await sleep(5500); if (!alive()) return; // «Обычный перевод» и удержание
    // Близкие: сын Сауле Д. просит проверку
    await waitPhoneAnswer(alive); if (!alive()) return;
    if (S.second && S.second.ok && S.trust.at && !S.trust.answer) { trustAnswer('check', 'автопилот'); await sleep(3500); if (!alive()) return; }
    goStep(5); await sleep(700); if (!alive()) return;
    // мошенник уговаривает ослабить конституцию → Правило 24 часов (без конституции — цепочка захвата аккаунта)
    runAnchor();
    await waitFor(() => !alive() || S.anchor.done, 15000); if (!alive()) return;
    if (S.anchor.skipped) { await waitFor(() => !alive() || S.ato.done, 25000); if (!alive()) return; }
    await sleep(6500); if (!alive()) return; // зал читает «Голос из спокойного времени»
    goStep(6); await sleep(900); if (!alive()) return;
    await runFusion(); if (!alive()) return;
    await sleep(6500); if (!alive()) return; // схема целиком + «Заблокировать всё»
    showRecover();
    await sleep(6000); if (!alive()) return; // «Меня обманули»
    // 7: не только звонки — маячок и CPP, конверт и телефон продавца, фейковая ссылка доставки
    if (MORE > 0 && NX.StageMore) {
      goStep(MORE); await sleep(800); if (!alive()) return;
      if (!(await NX.StageMore.auto(alive))) return;
    }
    if (!(await autoSlides(LAST, 6500, alive))) return;
    toast('Автопилот завершён', 'Вступление, 7 шагов и финал пройдены. A — ещё раз с чистой сцены, R — сброс', 'ok', 'check');
  } catch (e) {
    console.error('[stage] autopilot', e);
    errToast('Автопилот остановлен из-за сбоя');
  } finally {
    if (S.auto === tok) { S.auto = null; if (btn) btn.classList.remove('on'); }
  }
}
function cancelAuto(silent) {
  if (!S.auto) return;
  S.auto = null;
  const btn = $('#btnAuto'); if (btn) btn.classList.remove('on');
  if (S.judge && S.judge.apRunning) stopJudgeAuto(false);
  if (!silent) toast('Автопилот остановлен', 'Продолжайте вручную: → / Space', 'info');
}
function manual() { if (S.auto) cancelAuto(false); }


/* ---------------- прочие действия ---------------- */
function toggleFull() {
  const d = document, el = d.documentElement;
  try {
    if (d.fullscreenElement || d.webkitFullscreenElement) { (d.exitFullscreen || d.webkitExitFullscreen).call(d); }
    else if (el.requestFullscreen) { const p = el.requestFullscreen(); if (p && p.catch) p.catch(() => toast('Полный экран недоступен', 'Нажмите F11', 'info')); }
    else if (el.webkitRequestFullscreen) el.webkitRequestFullscreen();
    else toast('Полный экран недоступен', 'Нажмите F11', 'info');
  } catch (e) { toast('Полный экран недоступен', 'Нажмите F11', 'info'); }
  setTimeout(layoutScale, 300);
}
// L: переключить LLM на месте, без перезагрузки сцены — живые замеры, стоп-лист и лог судьи сохраняются
function toggleLlm() {
  const off = !FL.llmOff;
  FL.llmOff = off; // FL — это NX.flags: NX.llmStatus сразу видит новый режим
  [document.documentElement, document.body].forEach((el) => { try { if (el) el.classList.toggle('nx-llm-off', off); } catch (e) { /* ignore */ } });
  // экраны в iframe: тот же флаг, чтобы их ассистенты тоже перешли в нужный режим (при R он попадёт в URL экранов)
  ['client', 'bank'].forEach((k) => {
    const nx = fnx(k);
    try { if (nx && nx.flags) nx.flags.llmOff = off; } catch (e) { /* ignore */ }
  });
  // адрес сцены: ?llm=off переживёт перезагрузку страницы
  try {
    const p = new URLSearchParams(window.location.search);
    if (off) p.set('llm', 'off'); else p.delete('llm');
    p.delete('fresh');
    const q = p.toString();
    window.history.replaceState(null, '', window.location.pathname + (q ? '?' + q : '') + (window.location.hash || ''));
  } catch (e) { /* ignore */ }
  checkLlm(true);
  updateJudgeUi();
  toast(off ? 'LLM выключен' : 'Включаем LLM', off ? 'Приманка — на офлайн-движке. Данные демо на месте, сцена не перезагружалась' : 'Проверяем доступность LLM. Данные демо на месте, сцена не перезагружалась', 'info');
}
function toggleFocusBank() {
  document.body.classList.toggle('focus-bank');
  toast(document.body.classList.contains('focus-bank') ? 'Крупно: банк' : 'Обычная раскладка', 'Z — переключить', 'info');
  setTimeout(fitAll, 30); setTimeout(fitAll, 420);
}
function apiRow(ok, text) { return '<div><span class="' + (ok ? 'y' : 'n') + '">' + ic(ok ? 'check' : 'x', 14) + '</span> ' + esc(text) + '</div>'; }
// заметки ведущего: длинные оговорки шага (на сцене — только строка и короткая подпись); то же — в docs/PRESENTER.md
function notesHtml() {
  const s = STEPS[S.step];
  if (!s || !s.note) return '';
  return '<div class="st-help-h">Заметки ведущего · ' + esc(S.step === 0 ? 'вступление' : S.step === LAST ? 'финал' : 'шаг ' + S.step) + '</div><p class="st-cap" style="margin-top:.4rem">' + esc(s.note) + '</p>';
}
function showNotes() {
  const h = notesHtml();
  NX.modal('<h3>' + esc(STEPS[S.step].title) + '</h3>' + (h || '<p class="st-sub">Для этого шага заметок нет.</p>') +
    '<div class="st-help-foot"><p>N — заметки, ? — справка.</p><button type="button" class="btn primary" data-close>Понятно</button></div>');
}
function showHelp() {
  const story = SHORT ? [
    ['1', 'Проблема в цифрах РК и 6 тем брифа'],
    ['2', 'Звонок маме: тревога до просьбы кода, пуш дочери'],
    ['3', 'Номер-ловушка: судья или автопилот играет мошенника, реквизит — в стоп-лист'],
    ['4', 'Сауле Д., 67: перевод на тот же реквизит удержан, сыну — запрос проверить; цепочка дропов — одной фразой'],
    ['5', '10 секунд панели банка: звонок клиенту с официального номера и маскирование ПДн; финальный слайд — что работает, что нужно'],
    ['Q&A', 'Правило 24 часов, «Заблокировать всё», «Меня обманули», «Не стань дропом», «Кредитный замок» — в полной сцене и в кабинете'],
  ] : [
    ['0', 'Вступление: название, проблема в двух числах, цикл защиты'],
    ['1', 'Звонок маме: тревога до просьбы кода, следующий шаг мошенника, пуш дочери'],
    ['2', 'Номер-ловушка: судья играет мошенника, приманка добывает счёт, реквизит уходит в стоп-лист'],
    ['3', 'Банк: счёт в цепочке дропов, риск на связанных счетах'],
    ['4', 'Сауле Д., 67: перевод удержан, сын Ерлан получает запрос проверить'],
    ['5', 'Мошенник уговаривает поднять лимит → правило 24 часов отклоняет, голос дочери'],
    ['6', 'Банк видит схему целиком; «Заблокировать всё» у клиентки; «Меня обманули» — если деньги ушли'],
    ['7', 'Не только звонки: карта для магазина выдаёт утечку; безопасная сделка ловит фейковую ссылку доставки (симуляция)'],
    ['8', 'Финал: что работает и что нужно; ещё две защиты — «Не стань дропом» и «Кредитный замок»; пилот 90 дней' + (FL.full ? '; ROI (допущения)' : '')],
  ];
  const rows = [
    ['→ / ←', 'следующий / предыдущий шаг или слайд'],
    ['Space', 'выполнить шаг, затем дальше; на шаге 2 — автопилот мошенника, если судья молчит; на шаге 4 — ответ Ерлана; на шаге 6 — щит, затем «Меня обманули»'],
    ['0–8', 'перейти к шагу (0 — вступление, 8 — финал) — без проверки «сначала завершите шаг»'],
    ['N', 'заметки ведущего к текущему шагу (оговорки: SDK, официальный номер, возврат денег)'],
    ['R', 'подготовить сцену: очистить оба экрана, «Сцена готова»'],
    ['A', 'автопилот всего демо (любая навигация — стоп)'],
    ['J', 'судья / автопилот мошенника'],
    ['M', 'микрофон судьи (Chrome / Edge, https или localhost)'],
    ['L', 'LLM вкл. / выкл. (?llm=off) — на месте, без перезагрузки сцены'],
    ['F', 'полный экран'],
    ['Z', 'крупно панель банка'],
    ['Печать', 'на шаге 2 первая буква открывает поле реплики; кириллица — всегда текст, горячие клавиши там — в латинской раскладке'],
    ['Enter', 'в поле реплики — отправить за мошенника; Esc — выйти из поля'],
  ];
  const cAtk = has('client', 'Stage.constitutionAttack'), cEng = has('client', 'Constitution.requestChange');
  const api = '<div class="st-help-h">Интерфейсы экранов</div><div class="st-api">' +
    apiRow(has('client', 'Stage.runDemoCore'), 'Кабинет: NX.Stage (персона, переходы, ATO, второй клиент)') +
    apiRow(has('client', 'Shield.runDemo'), 'Кабинет: NX.Shield.runDemo (демо-звонок)') +
    apiRow(has('client', 'Decoy.startInteractive'), 'Кабинет: NX.Decoy.startInteractive' + (has('client', 'Decoy.startInteractive') ? '' : ' — нет, используется пульт судьи на сцене')) +
    apiRow(cAtk, 'Кабинет: NX.Stage.constitutionAttack (Правило 24 часов)' + (cAtk ? '' : cEng ? ' — нет, шаг 5 вызывает движок конституции напрямую' : ' — нет, шаг 5 показывает цепочку захвата аккаунта')) +
    apiRow(cEng, 'Кабинет: NX.Constitution (финансовая конституция)') +
    apiRow(has('bank', 'BankStage.focusGraphOnIoc'), 'Банк: NX.BankStage.focusGraphOnIoc') +
    apiRow(has('client', 'Stage.manip') || !!(NX.Manip && NX.Manip.analyze), 'Детектор манипуляций: ' + (has('client', 'Stage.manip') ? 'NX.Stage.manip в кабинете' : NX.Manip && NX.Manip.analyze ? 'нет NX.Stage.manip — разбор сценой (NX.Manip)' : 'NX.Manip не загружен')) +
    apiRow(has('client', 'Stage.emergency'), 'Кабинет: NX.Stage.emergency («Заблокировать всё»)' + (has('client', 'Stage.emergency') ? '' : has('client', 'Emergency.activate') ? ' — нет, вызывается NX.Emergency.activate' : ' — нет')) +
    apiRow(has('bank', 'BankStage.showChain'), 'Банк: NX.BankStage.showChain (Цепочка дропов)' + (has('bank', 'BankStage.showChain') ? '' : ' — нет, шаг 3 показывает граф')) +
    apiRow(!!dnaEngine(), '«Обычный перевод» (NX.DNA)') +
    apiRow(has('bank', 'BankStage.secondClientTransfer'), 'Банк: NX.BankStage.secondClientTransfer') +
    (FL.full ? apiRow(!!(NX.ROI && NX.ROI.mount), 'ROI-калькулятор (roi.js)') : '') + '</div>';
  const keys = isMobile()
    ? '<p class="st-cap" style="margin-top:.6rem">На телефоне горячие клавиши не нужны: внизу — «←», действие шага и «→», над экраном — вкладки «Телефон / Банк». R — «Подготовить» и A — «Автопилот» в шапке.</p>'
    : '<div class="st-help-h">Горячие клавиши</div><div class="st-keys">' + rows.map((r) => '<kbd>' + esc(r[0]) + '</kbd><span>' + esc(r[1]) + '</span>').join('') + '</div>';
  NX.modal('<h3>Сцена NEXUS AI' + (SHORT ? ' · 3 минуты' : '') + '</h3><p class="st-sub">' + (SHORT ? 'Пять битов за 3 минуты (видео и отборочный тур). Автопилот (A) проходит их сам с чистой сцены и держит финальный слайд до отметки 3:00. Клавиши 1–5 — биты.' : '7 шагов + финал, примерно 5 минут. Автопилот (A) проходит их сам, каждый раз с чистой сцены.') + '</p>' +
    '<div class="st-help-h">Готовность сцены</div><div class="st-api">' + chipStates().map((c) => '<div><span class="' + (c.cls === 'ok' ? 'y' : 'n') + '">' + ic(c.cls === 'ok' ? 'check' : 'alert', 14) + '</span> ' + esc(c.text) + (c.title ? ' <span class="muted">— ' + esc(c.title) + '</span>' : '') + '</div>').join('') + '</div>' +
    notesHtml() +
    '<div class="st-help-h">Сюжет</div><div class="st-help-story">' + story.map((r) => '<div><b>' + esc(r[0]) + '.</b> ' + esc(r[1]) + '</div>').join('') + '</div>' +
    keys + api +
    '<div class="st-help-foot"><p>Сбой на сцене: R (сброс за ~3 с) или A (автопилот). Нет звука — демо идёт текстом. LLM недоступен — офлайн-приманка.</p><button type="button" class="btn primary" data-close>Понятно</button></div>');
}
function checkScamInClient() {
  const t = S.second && S.second.raw ? S.second.raw : (pickTarget() || {}).raw;
  if (!t) return;
  call('client', 'Stage.goto', ['scam']);
  setTimeout(() => {
    const d = fdoc('client');
    const ta = d && d.getElementById('scamText');
    const btn = d && d.getElementById('scanTextBtn');
    if (!ta || !btn) { toast('Раздел «Проверить» недоступен', '', 'warn'); return; }
    ta.value = 'Для защиты средств переведите деньги на счёт ' + t;
    try { ta.dispatchEvent(new (win('client').Event)('input', { bubbles: true })); } catch (e) { /* ignore */ }
    btn.click();
  }, 250);
}

/* ---------------- клавиатура ---------------- */
const KEYMAP = { KeyR: 'r', KeyA: 'a', KeyJ: 'j', KeyL: 'l', KeyF: 'f', KeyM: 'm', KeyZ: 'z', KeyH: 'h', KeyN: 'n' };
// поля, где клавиши — это ввод текста; ползунки, флажки и кнопки-инпуты навигацию не глотают
const NON_TEXT_INPUT = ['range', 'checkbox', 'radio', 'button', 'submit', 'reset', 'color', 'file', 'image'];
const CYR_RE = /[Ѐ-ӿ]/;
// пульт судьи открыт на шаге 2, поле реплики не в фокусе
const judgeConsoleOpen = () => S.step === 2 && S.judge && S.judge.open && S.judge.mode === 'console' && !!$('#judgeCard') && !$('#judgeCard').classList.contains('hidden');
// первая печатная клавиша на шаге 2 — фокус в поле реплики и сам символ туда же
function forwardToJudge(ch) {
  const inp = $('#judgeInput');
  if (!inp) return false;
  if (S.judge.apRunning) { stopJudgeAuto(false); inp.value = ''; } // судья перехватывает реплику у автопилота
  try { inp.focus(); } catch (e) { /* ignore */ }
  const v = String(inp.value || '');
  const max = Number(inp.getAttribute('maxlength')) || 400;
  if (v.length < max) {
    inp.value = v + ch;
    try { inp.setSelectionRange(inp.value.length, inp.value.length); } catch (e) { /* ignore */ }
  }
  try { inp.dispatchEvent(new Event('input', { bubbles: true })); } catch (e) { S.judge.idleAt = Date.now(); }
  return true;
}
function onKey(e, src) {
  if (!e || e.defaultPrevented) return;
  const t = e.target;
  const tag = t && t.tagName ? t.tagName : '';
  const itype = tag === 'INPUT' ? String(t.type || 'text').toLowerCase() : '';
  const typing = (tag === 'INPUT' && NON_TEXT_INPUT.indexOf(itype) < 0) || tag === 'TEXTAREA' || tag === 'SELECT' || !!(t && t.isContentEditable);
  const k = e.key;
  if (typing) {
    // кликер ведущего (PageDown/PageUp) работает из любого поля
    if (k === 'PageDown' || k === 'PageUp') {
      e.preventDefault(); try { t.blur(); } catch (er) { /* ignore */ }
      manual(); if (k === 'PageDown') next(); else prev();
      return;
    }
    if (src === 'stage' && t.id === 'judgeInput') {
      const empty = !String(t.value || '').trim();
      // стрелки и пробел — навигация, когда поле реплики пустое
      if (empty && (k === 'ArrowRight' || k === ' ')) { e.preventDefault(); try { t.blur(); } catch (er) { /* ignore */ } manual(); if (k === ' ') primary(); else next(); return; }
      if (empty && k === 'ArrowLeft') { e.preventDefault(); try { t.blur(); } catch (er) { /* ignore */ } manual(); prev(); return; }
      if (k === 'Enter' && !e.shiftKey) { e.preventDefault(); sendFromInput(); }
      else if (k === 'Escape') { try { t.blur(); } catch (er) { /* ignore */ } }
      else S.judge.idleAt = Date.now();
    }
    return;
  }
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (src === 'stage' && NX.isModalOpen && NX.isModalOpen()) return; // справка открыта: Esc закрывает
  if (src !== 'stage') { const fn = fnx(src); try { if (fn && fn.isModalOpen && fn.isModalOpen() && (k === ' ' || k === 'Enter' || k === 'Escape')) return; } catch (er) { /* ignore */ } }
  const onBtn = tag === 'BUTTON' || tag === 'A' || tag === 'SUMMARY' || (tag === 'INPUT' && itype !== 'range') || !!(src !== 'stage' && t && t.closest && t.closest('[tabindex],[role="button"],[data-inc],[data-tx]'));
  // шаг 2, поле реплики не в фокусе: печатная клавиша, которая не горячая (латинские R/A/J/L/F/M/Z/H, 0–7, ?),
  // открывает поле и печатается в него. Кириллица на шаге 2 — всегда текст судьи (чтобы «Код…» не сбросил сцену).
  if (src === 'stage' && k && k.length === 1 && k !== ' ' && judgeConsoleOpen()) {
    const cyr = CYR_RE.test(k);
    const hot = !cyr && (!!KEYMAP[e.code] || /^[0-8?]$/.test(k));
    if (!hot && forwardToJudge(k)) { e.preventDefault(); e.stopPropagation(); return; }
  }
  const letter = KEYMAP[e.code] || (k && k.length === 1 ? k.toLowerCase() : '');
  let handled = true;
  if (k === 'ArrowRight' || k === 'PageDown') { manual(); next(); }
  else if (k === 'ArrowLeft' || k === 'PageUp') { manual(); prev(); }
  else if (k === ' ' || k === 'Spacebar') { if (onBtn) handled = false; else { manual(); primary(); } }
  else if (/^[0-8]$/.test(k)) { manual(); goStep(keyStep(Number(k)), 0); }
  else if (k === '?' ) showHelp();
  else if (letter === 'r') prepareScene();
  else if (letter === 'a') autoAll();
  else if (letter === 'j') { manual(); toggleJudgeAuto(); }
  else if (letter === 'l') toggleLlm();
  else if (letter === 'f') toggleFull();
  else if (letter === 'm') toggleMic();
  else if (letter === 'z') toggleFocusBank();
  else if (letter === 'h') showHelp();
  else if (letter === 'n') showNotes();
  else handled = false;
  if (handled) { e.preventDefault(); e.stopPropagation(); }
}

/* ---------------- клики ---------------- */
function onAct(act) {
  if (act === 'primary') { manual(); primary(); }
  else if (act === 'next') { manual(); next(); }
  else if (act === 'prev') { manual(); prev(); }
  else if (act === 'toDecoy') { manual(); goStep(2); }
  else if (act === 'callMom') toast('Звонок маме', 'Айгерим перезванивает Гульнаре-апа (симуляция)', 'info', 'phone');
  else if (act === 'judgeAuto') toggleJudgeAuto();
  else if (act === 'why') {
    // во время ATO-прогона openWhy закрыл бы окно атаки и оборвал цепочку
    if (S.step === 5 && S.ato && !S.ato.done) { toast('Дождитесь конца цепочки', '«Почему?» откроется после решения NEXUS Core', 'info', 'clock'); return; }
    call('client', 'Stage.openWhy', ['last']);
  }
  else if (act === 'trustCheck') { manual(); trustAnswer('check', 'судья'); }
  else if (act === 'trustOk') { manual(); trustAnswer('ok', 'судья'); }
  else if (act === 'ato') { manual(); if (S.step === 5 && !S.ato.requested) runAto(); }
  else if (act === 'bankInc') { call('bank', 'BankStage.go', ['incidents']); S.fusion.bankView = 'incidents'; if (isMobile()) setMTab('bank', true); }
  else if (act === 'openIoc') { const f = S.bankFocus; if (f && f.t) call('bank', 'BankStage.openIoc', [f.t.value]); }
  else if (act === 'checkScam') checkScamInClient();
  else if (act === 'roiCase') {
    if (STEPS[LAST].slides.indexOf('roi') < 0) return;
    goStep(LAST, STEPS[LAST].slides.indexOf('roi'));
    if (roiInst && S.lastCase) {
      const added = roiInst.addDemoCase(S.lastCase);
      if (added === 'dup') toast('Кейс уже в расчёте', NX.fmt(S.lastCase.amount) + ' · ' + S.lastCase.client + ' — один перевод учитывается один раз', 'info', 'info');
      else if (added) toast('Кейс добавлен в ROI', NX.fmt(S.lastCase.amount) + ' · ' + S.lastCase.client, 'ok', 'check');
    }
  }
}
function bind(id, fn) { const el = document.getElementById(id); if (el) el.addEventListener('click', fn); }


// побочные эффекты раздела при загрузке — main.js вызывает после проверки NX, в исходном порядке
function setupInput() {
  document.addEventListener('keydown', (e) => onKey(e, 'stage'));
  document.addEventListener('click', (e) => {
    const t = e.target && e.target.closest ? e.target : null;
    if (!t) return;
    const st = t.closest('[data-step]');
    if (st) {
      const n = Number(st.getAttribute('data-step'));
      if (isGated(n)) { toast('Сначала завершите шаг', 'Следующий шаг — ' + stepFrom(Math.min(LAST, (S.maxStep || 0) + 1), 1) + '. Ведущему: цифры 0–8 переходят без проверки', 'info', 'info'); return; }
      manual(); goStep(n, 0); return;
    }
    if (t.closest('#stReady')) { showHelp(); return; }
    const mt = t.closest('[data-mtab]');
    if (mt) { setMTab(mt.getAttribute('data-mtab'), true); return; }
    const cap = t.closest('.st-stepcard .st-cap');
    if (cap && isMobile()) { cap.classList.toggle('open'); return; }
    const act = t.closest('[data-act]');
    if (act) { onAct(act.getAttribute('data-act')); }
  });
  // после клика мышью кнопка не держит фокус: иначе Space «нажимал» бы её снова (R, автопилот, микрофон)
  // вместо шага демо. Слушатель в фазе всплытия — срабатывает после обработчиков самих кнопок.
  document.addEventListener('click', (e) => {
    const b = e.target && e.target.closest ? e.target.closest('button, summary, a[href]') : null;
    if (b && document.activeElement === b) { try { b.blur(); } catch (er) { /* ignore */ } }
  });
  bind('btnPrep', () => prepareScene());
  bind('btnAuto', () => autoAll());
  bind('btnFull', () => toggleFull());
  bind('btnHelp', () => showHelp());
  bind('slidePrev', () => { manual(); prev(); });
  bind('slideNext', () => { manual(); next(); });
  bind('judgeSend', () => { sendFromInput(); const i = $('#judgeInput'); if (i) { try { i.focus(); } catch (e) { /* ignore */ } } });
  bind('judgeMic', () => toggleMic());
  bind('judgeAuto', () => toggleJudgeAuto());
  bind('judgeLang', () => {
    const J = S.judge;
    J.lang = J.lang === 'kz' ? 'ru' : 'kz';
    if (J.recOn) { stopMic(true); J.recOn = true; J.recFails = 0; startRec(); }
    updateJudgeUi();
    toast('Язык распознавания: ' + (J.lang === 'kz' ? 'казахский' : 'русский'), 'Приманка отвечает на языке реплики', 'info');
  });
  bind('judgeVoice', () => { const J = S.judge; J.voice = !J.voice; if (!J.voice) { try { if (NX.tts) NX.tts.cancel(); else window.speechSynthesis.cancel(); } catch (e) { /* ignore */ } } updateJudgeUi(); });
  const ji = $('#judgeInput');
  // программная печать автопилота (typeInto) событие input не порождает — сюда приходит только судья
  if (ji) ji.addEventListener('input', () => {
    S.judge.idleAt = Date.now();
    if (S.judge.apRunning) { /* судья начал печатать — перехватывает реплику */ stopJudgeAuto(false); }
    manual(); // и автопилот всего демо: дальше ведёт судья
  });
}

/* ---------------- старт ---------------- */
function parseHash() {
  const m = /s=(\d)(?:\.(\d+))?/.exec(window.location.hash || '');
  if (!m) return { step: 0, sub: 0 };
  return { step: clamp(Number(m[1]), 0, STEPS.length - 1), sub: Number(m[2] || 0) };
}
// часы в статус-баре телефона
function tickClock() { const el = $('#phoneTime'); if (el) { const d = new Date(); el.textContent = d.getHours() + ':' + NX.pad(d.getMinutes()); } }
function init() {
  // шаг 7 «Не только звонки» (stage-more.js): только вызовы API экранов через тот же call()
  if (NX.StageMore) NX.StageMore.init({
    step: MORE, call, has, fdoc, fnx, isMobile, toast,
    isCurrent: () => S.step === MORE,
    setState: (html, kind, step) => setState(html, kind, step),
    refresh: () => { S.ran[MORE] = true; markUsed(); renderStepCard(); renderResult(); },
    setMTab: (t) => setMTab(t, false),
    next: () => next(),
  });
  tickClock(); setInterval(tickClock, 15000);
  resetSession();
  buildSlides();
  if (SHORT) { try { document.body.classList.add('st-short'); } catch (e) { /* ignore */ } }
  loadBench(); // финальный слайд: «тревога до кода» тем же NX.Bench, что bench.html
  initVoices();
  checkLlm(false);
  setInterval(() => checkLlm(false), 60000);
  const h = parseHash();
  S.step = h.step; S.sub = h.sub;
  goStep(h.step, h.sub, { noEnter: true });
  S.pendingEnter = true;
  layoutScale();
  loadFrame('client'); loadFrame('bank');
  ping();
  updateLink();
  setTimeout(() => {
    if (!FR.client.loaded || !FR.bank.loaded) toast('Экраны загружаются дольше обычного', 'Проверьте, что сайт открыт через сервер (serve.ps1 или деплой), а не через file://', 'warn', 'clock');
  }, 9000);
  if (window.location.protocol === 'file:') toast('Сцена открыта как файл', 'Для связи клиента и банка откройте её через serve.ps1 (localhost) или деплой', 'warn', 'info');
}

if (!NX) {
  document.addEventListener('DOMContentLoaded', () => { document.body.innerHTML = '<p style="padding:24px;font-family:sans-serif;color:var(--text,#E8ECF7);background:var(--bg,#05070D)">Не загрузился assets/js/core.js — сцена не может работать. Проверьте, что сайт открыт через сервер (serve.ps1 или деплой).</p>'; });
} else {
  NX.page = 'stage';
  setupHelpers();
  setupFrames();
  setupBus();
  setupCall();
  setupDecoy();
  setupInput();
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
}

export { roiInst, runFusion, showRecover, onEmergencyBus, onSafeReturnCase, runVerified, onBankCall, renderResult,
  renderMetrics, refreshDynamicSlides, renderSlides, cancelAuto, onKey };
