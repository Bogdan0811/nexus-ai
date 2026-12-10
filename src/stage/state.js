/* NEXUS AI · сцена — шаги сцены (полный и короткий показ) и состояние сцены S, сброс сессии. */
import { NX, $, FL, qp, clamp } from './helpers.js';
import { setRibbon, stopMic, updateJudgeUi } from './decoy.js';
import { renderMetrics } from './results.js';
import { roiInst } from './slides.js';

/* ---------------- шаги ---------------- */
/* Карточка шага: title — одна строка «на что смотреть», cap — до 25 слов, note — заметки ведущего
   (длинные оговорки: SDK, официальный номер, возврат денег); заметки открываются клавишей N или в справке «?». */
const STEPS_FULL = [
  { short: 'Вступление', title: 'Проблема и цикл защиты', layout: 'slides', slides: ['title', 'problem', 'cycle'] },
  { short: 'Звонок маме', title: 'Тревога раньше, чем мошенник попросит код', layout: 'client', action: 'Запустить демо-звонок', phase: 'DETECT · UNDERSTAND · PREDICT',
    cap: 'Гульнаре-апа (63) звонит «служба безопасности банка». NEXUS узнаёт схему давления по порядку фраз, предупреждает до просьбы кода, дочь получает пуш.',
    note: 'Детектор манипуляций распознаёт стадии давления по порядку — авторитет, страх, изоляция, доступ, — определяет тип атаки и прогнозирует следующий шаг мошенника. Звонящему «из банка» без отметки в приложении NEXUS отвечает «Банк сейчас вам не звонил»; когда звонит настоящий банк, панель банка ставит отметку (симуляция) — тревоги нет, но просьба кода или перевода всё равно её поднимет. Звонок в демо синтетический: обычные телефонные звонки браузер не слышит, в продукте нужен мобильный SDK.' },
  { short: 'Номер-ловушка', title: 'Сыграйте мошенника', layout: 'decoy', action: 'Открыть номер-ловушку', phase: 'DETECT · INVESTIGATE',
    cap: 'Звонок переадресован на номер-ловушку банка. Придумайте свой «безопасный счёт» — приманка тянет время и записывает реквизиты, сама цифр не называет.',
    note: 'Мошенника играет судья или автопилот (J). Приманка не знает данных клиентки и не совершает операций; пост-фильтр убирает из её ответов цифры, IBAN, ссылки и e-mail. Названный реквизит сразу уходит в стоп-лист банка со статусом «на проверке».' },
  { short: 'Цепочка дропов', title: 'Банк находит этот счёт в цепочке дропов', layout: 'bank', action: 'Показать цепочку счетов', phase: 'INVESTIGATE · PREDICT',
    cap: 'Жертвы → дроп-счёт → транзит → обнал. Риск переходит на связанные счета до жалоб новых жертв. Связь — не вина: решает аналитик.',
    note: 'Панель банка находит реквизит из ловушки в цепочке: веерные поступления на дроп-счёт, перемещение за минуты. Подозрение можно снять, каждое решение — в журнале. В демо история счетов сгенерирована, поэтому связь с дроп-сетью — иллюстрация механизма, а не находка.' },
  { short: 'Второй клиент', title: 'Тот же счёт удерживает перевод другой клиентки', layout: 'bank', action: 'Перевод Сауле Д.', phase: 'UNDERSTAND · PROTECT',
    cap: 'Сауле Д., 67 (синтетический клиент) переводит 380 000 ₸ на тот же реквизит. Перевод удержан, сын Ерлан получает запрос проверить.',
    note: 'Решение — самое строгое из стоп-листа, правил клиента и сравнения с её обычными переводами (профиль «обычный перевод»). Сын получает запрос без реквизитов: только суть и округлённая сумма; деньгами он не распоряжается.' },
  { short: 'Правило 24 часов', title: 'Ослабить защиту во время звонка нельзя', layout: 'client', action: 'Мошенник просит поднять лимит', phase: 'PROTECT',
    cap: 'Мошенник уговаривает Гульнару-апа поднять лимит. Правило 24 часов отклоняет изменение, всплывает голос дочери, Айгерим получает уведомление.',
    note: 'Ослабить любое правило можно только через 24 часа; во время звонка — нельзя совсем. «Голос из спокойного времени» записан заранее. Кнопка «Если клиент поддался» показывает захват аккаунта с нового устройства: смену лимита тоже удерживает NEXUS Core.' },
  { short: 'Схема целиком', title: 'Схема целиком и «Заблокировать всё»', layout: 'client', action: 'Включить «Заблокировать всё»', phase: 'INVESTIGATE · PROTECT · RECOVER',
    cap: 'Новые переводы и получатели на паузе, банк и Айгерим уведомлены. Если деньги уже ушли — «Меня обманули» собирает обращение за минуты.',
    note: 'Банк видит звонок, ловушку, цепочку счетов, удержание второго клиента и попытку ослабить защиту. В прототипе «Заблокировать всё» — защитный режим кабинета; блокировка реальных переводов и сеансов требует API банка. «Меня обманули» — быстрый запуск процедуры, возврат денег не гарантируется.' },
  // шаг 7 — два модуля вне звонка (assets/js/stage-more.js): карты для магазинов и безопасная сделка; в ?short=1 пропускается
  { short: 'Не только звонки', title: 'Утечка карты и покупка с рук — тот же стоп-лист', layout: 'bank', action: 'Карта: утечка у магазина', phase: 'DETECT · INVESTIGATE · PROTECT', more: true,
    cap: 'Своя карта для каждого магазина показывает, где утекли данные. Безопасная сделка держит деньги в банке до вручения товара. Всё — симуляция.',
    note: 'Номер Гульнары-апа знал только «Сайт объявлений», а им попытались оплатить в другом месте — вероятный источник утечки. Банк сводит сигналы независимых клиентов; по одному сигналу магазин не обвиняется. Фейковую «ссылку доставки» NEXUS ловит до оплаты. Требует интеграции: виртуальные карты в процессинге, договор и счёт для сделок, API доставки.' },
  // финал: что работает / новые защиты / пилот; ROI-калькулятор (допущения команды) — только с ?full=1
  { short: 'Финал', title: 'Что работает и что дальше', layout: 'slides', slides: FL.full ? ['finale', 'newfeat', 'roi', 'pilot'] : ['finale', 'newfeat', 'pilot'] },
];
/* ?short=1 — 3-минутный показ (видео и отборочный тур): 5 битов на тех же индексах шагов 0–8.
   Шаги 3 (цепочка дропов — одной фразой в бите 4) и 5 (правило 24 часов) пропускаются; шаг 6 — 10 секунд панели банка:
   «Звонит настоящий банк» и маскирование ПДн; шаг 7 (не только звонки) пропускается; шаг 8 — один финальный слайд. «Заблокировать всё» и «Меня обманули» — в Q&A. */
const SHORT = qp('short') === '1';
function shortSteps(F) {
  const s = F.map((x) => Object.assign({}, x));
  s[0] = { short: 'Проблема', title: 'Проблема и 6 тем брифа', layout: 'slides', slides: ['problem', 'topics'], beat: 1 };
  s[1] = Object.assign(s[1], { beat: 2, cap: 'Гульнаре-апа (63) звонит «служба безопасности банка». NEXUS предупреждает до просьбы кода, дочь получает пуш. Звонок синтетический.' });
  s[2] = Object.assign(s[2], { beat: 3, cap: 'Звонок переадресован на номер-ловушку. Приманка выспрашивает реквизиты, сама цифр не называет. Названный счёт сразу уходит в стоп-лист банка.' });
  s[3] = Object.assign(s[3], { skip: true });
  s[4] = Object.assign(s[4], { beat: 4, cap: 'Сауле Д., 67 (синтетический клиент) переводит 380 000 ₸ на тот же реквизит. Перевод удержан, сын получает запрос проверить.',
    note: s[4].note + ' Цепочка дропов одной фразой: тот же реквизит банк находит в цепочке дроп-счетов и повышает риск связанных счетов (подробно — шаг 3 полной сцены).' });
  s[5] = Object.assign(s[5], { skip: true });
  s[6] = { short: 'Панель банка', title: 'Честный звонок банка — с отметкой', layout: 'bank', action: 'Позвонить клиенту с официального номера', phase: 'INVESTIGATE · PROTECT', beat: 5,
    cap: 'Аналитик перезванивает клиентке с официального номера — в её приложении отметка «Сейчас вам действительно звонит банк» (симуляция).',
    note: 'Аналитик открывает инцидент этого показа (удержанный перевод). Ниже — реплика мошенника из этого показа до и после маскирования ПДн, которое стоит перед любым запросом к LLM.' };
  s[7] = Object.assign(s[7], { skip: true }); // «Не только звонки» — только в полной сцене
  s[8] = { short: 'Финал', title: 'Что работает и что дальше', layout: 'slides', slides: ['finale'], beat: 5 };
  return s;
}
const STEPS = SHORT ? shortSteps(STEPS_FULL) : STEPS_FULL;
const LAST = STEPS.length - 1;
const MORE = STEPS.findIndex((x) => x.more); // шаг «Не только звонки» (7)
const isMore = (n) => n === MORE && !SHORT && !!NX.StageMore;
const BEAT_RU = ['Проблема', 'Звонок маме', 'Номер-ловушка', 'Второй клиент', 'Банк и финал'];
const BEATS = SHORT ? BEAT_RU.map((short, i) => ({ n: i + 1, short, first: STEPS.findIndex((x) => x.beat === i + 1) })) : null;
const isSkip = (n) => !!(STEPS[n] && STEPS[n].skip);
// ближайший непропускаемый шаг от n в направлении dir (+1 / −1)
function stepFrom(n, dir) {
  let i = clamp(n, 0, LAST);
  while (isSkip(i) && i + dir >= 0 && i + dir <= LAST) i += dir;
  if (isSkip(i)) { i = clamp(n, 0, LAST); while (isSkip(i) && i - dir >= 0 && i - dir <= LAST) i -= dir; }
  return i;
}
// клавиши 1–5 в коротком показе — биты; 0 — начало
const keyStep = (d) => (!SHORT ? d : d <= 0 ? 0 : d <= BEATS.length ? BEATS[d - 1].first : LAST);

/* ---------------- состояние сцены ---------------- */
const S = {
  step: 0, sub: 0, ran: {}, auto: null, prepping: false, framesUp: false, pendingEnter: true, used: false,
  llm: null, ruVoice: null, kkVoice: null,
  call: null, judge: null, iocs: [], metrics: null, lastCase: null, ato: null, bankFocus: null, push: null, second: null,
};
function freshCall() { return { t0: 0, alertAt: 0, score: null, category: '', phrase: null, finals: 0, codeAt: 0, codePhrase: null, total: 0, ended: false, poll: null, started: false, consentWait: false }; }
function freshJudge() {
  return {
    open: false, mode: 'console', t0: 0, lines: 0, replies: 0, history: [], chain: Promise.resolve(),
    slots: { acc: false, owner: false, alt: false, site: false, askedOwner: false }, accs: [], used: {}, lastPool: '', finalSaid: false,
    idleAt: 0, apRunning: false, apToken: 0, apIdx: 0, apIban: '', lang: 'ru', rec: null, recOn: false, recFails: 0,
    voice: true, timer: null,
  };
}
function freshMetrics() { return { tta: null, lead: null, iocLat: null, iocLatSrc: '', linesToIoc: null, secondMs: null, secondAge: null, secondDecision: null, stagesAtAlert: null, stagesOf: null, stagesSrc: '', dnaIndex: null, dnaTier: '' }; }
// детектор манипуляций (шаг 1): последний результат и его источник
const freshManip = () => ({ res: null, src: '', at: 0, pendingAlert: false, lastLocal: '' });
// Близкие второго клиента (шаг 4): запрос сыну Ерлану
const freshTrust = () => ({ at: 0, answer: '', answeredAt: 0, by: '' });
// шаг 6: «Заблокировать всё» и «Меня обманули»
const freshFusion = () => ({ shield: null, shieldAt: 0, via: '', recoverShown: false, bankView: '', caseId: '' });
// шаг 5, часть 1: попытка мошенника ослабить конституцию во время звонка
function freshAnchor() { return { started: false, done: false, skipped: false, via: '', t0: 0, ms: null, refused: null, articleN: null, anchorShown: false, guardian: null, protective: null, raw: null }; }
const freshAto = () => ({ started: false, requested: false, steps: [], done: false, anchorRefused: false });
// короткий показ, бит 5: «Звонит настоящий банк» + пример маскирования
const freshVcall = () => ({ started: false, at: 0, incId: '', client: '', reason: '', clicked: false, already: false, bus: null, mask: null });
// начальные значения сразу: сообщения шины могут прийти до init()
S.call = freshCall(); S.judge = freshJudge(); S.metrics = freshMetrics(); S.ato = freshAto(); S.anchor = freshAnchor();
S.manip = freshManip(); S.trust = freshTrust(); S.fusion = freshFusion(); S.chain = null; S.vcall = freshVcall();
S.mTab = 'phone'; S.mTabUserStep = -1;
S.state = null; // последняя строка статуса шага: {step, html, kind}
// id прогона сцены: meta.session для NX.iocs.add (реплики одного прогона — не независимые источники)
const newRunId = () => 'stage-' + Date.now().toString(36) + '-' + Math.floor(Math.random() * 1e6).toString(36);
S.runId = newRunId();
function resetSession() {
  if (S.judge) { stopMic(true); S.judge.apToken++; if (S.judge.timer) clearInterval(S.judge.timer); }
  if (S.call && S.call.poll) clearInterval(S.call.poll);
  S.runId = newRunId();
  if (roiInst && typeof roiInst.reset === 'function') { try { roiInst.reset(); } catch (e) { console.error('[stage] roi reset', e); } }
  S.maxStep = 0;
  S.ran = {}; S.call = freshCall(); S.judge = freshJudge(); S.iocs = []; S.metrics = freshMetrics();
  S.lastCase = null; S.ato = freshAto(); S.anchor = freshAnchor(); S.bankFocus = null; S.push = null; S.second = null; S.used = false; S.state = null;
  S.manip = freshManip(); S.trust = freshTrust(); S.fusion = freshFusion(); S.chain = null; S.vcall = freshVcall();
  if (NX.StagePhone) { try { NX.StagePhone.reset(); } catch (e) { /* ignore */ } }
  if (NX.StageMore) NX.StageMore.reset();
  if (S.manipPoll) { clearInterval(S.manipPoll); S.manipPoll = null; }
  S.judge.voice = !!S.ruVoice;
  const log = $('#judgeLog'); if (log) log.innerHTML = '';
  const inp = $('#judgeInput'); if (inp) inp.value = '';
  ['#pushCard', '#resultCard', '#judgeCard'].forEach((id) => { const el = $(id); if (el) { el.classList.add('hidden'); if (id !== '#judgeCard') el.innerHTML = ''; } });
  setRibbon(null);
  updateJudgeUi();
  renderMetrics();
}


export { SHORT, STEPS, LAST, MORE, isMore, BEATS, isSkip, stepFrom, keyStep, S, freshCall, freshManip, freshTrust,
  freshAnchor, freshAto, resetSession };
