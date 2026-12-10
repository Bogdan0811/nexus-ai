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

import { NX, $, esc, FL, sleep, clamp, mmss, ic, isMobile, waitFor, toast, errToast, setupHelpers } from './helpers.js';
import { SHORT, STEPS, LAST, MORE, stepFrom, keyStep, S, resetSession } from './state.js';
import { FR, win, fnx, fdoc, has, call, bothReady, fitAll, layoutScale, loadFrame, setupFrames } from './frames.js';
import { ping, chipStates, updateLink, checkLlm, initVoices, markUsed, prepareScene, setupBus } from './bus.js';
import { goStep, next, prev, primary, setMTab, renderStepCard, isGated, setState } from './nav.js';
import { runCall, waitPhoneAnswer, trustAnswer, setupCall } from './call.js';
import { startJudgeAuto, stopJudgeAuto, toggleJudgeAuto, sendFromInput, toggleMic, startRec, stopMic, updateJudgeUi,
  statusOf, pickTarget, setupDecoy } from './decoy.js';
import { runBank, runSecond, dnaEngine } from './bank.js';
import { runAnchor, runAto } from './ato.js';
import { runFusion, showRecover, runVerified } from './fusion.js';
import { renderResult } from './results.js';
import { roiInst, loadBench, buildSlides } from './slides.js';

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

export { cancelAuto, onKey };
