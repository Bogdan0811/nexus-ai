/* NEXUS AI · сцена — автопилот всего демо (A) и короткого показа. */
import { NX, $, sleep, mmss, waitFor, toast, errToast } from './helpers.js';
import { SHORT, STEPS, LAST, MORE, S } from './state.js';
import { bothReady } from './frames.js';
import { prepareScene } from './bus.js';
import { goStep } from './nav.js';
import { runCall, waitPhoneAnswer, trustAnswer } from './call.js';
import { startJudgeAuto, stopJudgeAuto, statusOf } from './decoy.js';
import { runBank, runSecond } from './bank.js';
import { runAnchor } from './ato.js';
import { runFusion, showRecover, runVerified } from './fusion.js';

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


export { autoAll, cancelAuto, manual };
