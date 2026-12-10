/* NEXUS AI · сцена — навигация по шагам, степпер и карточка шага. */
import { NX, $, esc, clamp, ic, isMobile, toast } from './helpers.js';
import { SHORT, STEPS, LAST, MORE, isMore, BEATS, isSkip, stepFrom, S } from './state.js';
import { call, bothReady, fitAll } from './frames.js';
import { runCall, renderPush, trustAnswer } from './call.js';
import { setRibbon, openDecoy, closeDecoy, startJudgeAuto } from './decoy.js';
import { runBank, runSecond } from './bank.js';
import { runAnchor } from './ato.js';
import { runFusion, showRecover, runVerified } from './fusion.js';
import { renderResult, renderMetrics } from './results.js';
import { refreshDynamicSlides, renderSlides } from './slides.js';

/* ---------------- навигация по шагам ---------------- */
function goStep(n, sub, o) {
  const opts = o || {};
  n = clamp(Number(n) || 0, 0, STEPS.length - 1);
  if (isSkip(n)) n = stepFrom(n, n >= S.step ? 1 : -1);
  const prev = S.step;
  const changed = prev !== n;
  if (changed) leaveStep(prev, n);
  S.step = n;
  S.maxStep = Math.max(S.maxStep || 0, n);
  const sl = STEPS[n].slides;
  S.sub = sl ? clamp(sub == null ? 0 : sub, 0, sl.length - 1) : 0;
  applyLayout();
  renderStepper();
  renderStepCard();
  renderSlides();
  if ((changed || opts.force) && !opts.noEnter) enterStep(n);
  renderResult();
  renderMetrics();
  // мобильный: новый шаг или слайд — к началу страницы, к карточке шага
  if (isMobile() && (changed || (sl && sub != null))) { try { window.scrollTo({ top: 0, behavior: 'smooth' }); } catch (e) { window.scrollTo(0, 0); } }
  try { window.history.replaceState(null, '', window.location.pathname + window.location.search + '#s=' + n + (sl ? '.' + S.sub : '')); } catch (e) { /* ignore */ }
}
function next() {
  const sl = STEPS[S.step].slides;
  if (sl && S.sub < sl.length - 1) return goStep(S.step, S.sub + 1);
  if (S.step < STEPS.length - 1) return goStep(stepFrom(S.step + 1, 1), 0);
  return undefined;
}
function prev() {
  const sl = STEPS[S.step].slides;
  if (sl && S.sub > 0) return goStep(S.step, S.sub - 1);
  if (S.step > 0) { const pi = stepFrom(S.step - 1, -1); const p = STEPS[pi]; return goStep(pi, p.slides ? p.slides.length - 1 : 0); }
  return undefined;
}
function primary() {
  const st = S.step;
  if (STEPS[st].slides) return next();
  if (st === 1) { if (!S.call.started || (S.call.ended && !S.call.alertAt)) return runCall(); return next(); }
  if (st === 2) {
    if (!S.judge.open) return openDecoy();
    if (!S.iocs.length && !S.judge.apRunning) return startJudgeAuto('space');
    // автопилот уже идёт, реквизита ещё нет: не уходим к банку без IOC
    if (!S.iocs.length && S.judge.apRunning) { toast('Автопилот мошенника уже идёт', 'Реквизит прозвучит в 3-й реплике. → — пропустить шаг без реквизита', 'info', 'play'); return undefined; }
    return next();
  }
  if (st === 4 && S.ran[4] && S.second && S.second.ok && !S.trust.answer) return trustAnswer('check', 'ведущий');
  if (st === 5) return primary5();
  if (st === 6 && SHORT) return S.vcall.started ? next() : runVerified();
  if (st === 6) return primary6();
  if (isMore(st)) return NX.StageMore.primary();
  if (!S.ran[st]) return runStep(st);
  return next();
}
// шаг 5: якорь (мошенник уговаривает ослабить конституцию), затем дальше; ATO — отдельной кнопкой
function primary5() {
  const A = S.anchor;
  if (!A.started) return runAnchor();
  if (!A.done) { toast('Правило 24 часов проверяет изменение', 'Результат появится через пару секунд', 'info', 'clock'); return undefined; }
  if (S.ato.requested && !S.ato.done) { toast('Захват аккаунта идёт в телефоне', '→ — перейти дальше, не дожидаясь конца', 'info', 'play'); return undefined; }
  return next();
}
// шаг 6: «Заблокировать всё» → «Меня обманули» → дальше
function primary6() {
  const F = S.fusion;
  if (!F.shield) return runFusion();
  if (!F.recoverShown) return showRecover();
  return next();
}
function runStep(n) {
  if (n === 1) return runCall();
  if (n === 2) return openDecoy();
  if (n === 3) return runBank();
  if (n === 4) return runSecond();
  if (n === 5) return primary5();
  if (n === 6) return SHORT ? runVerified() : primary6();
  return undefined;
}
function leaveStep(p, n) {
  if (p === 1 && S.manipPoll) { clearInterval(S.manipPoll); S.manipPoll = null; }
  if (p === 2 && n !== 2) closeDecoy(false);
  if (p === 5 && n !== 5 && ((S.ato && S.ato.done) || (S.anchor.done && !S.ato.requested))) call('client', 'closeModal', [], { quiet: true });
  // уходим с шага 5: «звонок» из сцены якоря (5а) не должен жить дальше (отказы «во время звонка», галка SDK в переводе)
  if (p === 5 && n !== 5 && (S.anchor.started || S.ato.requested)) call('client', 'Stage.setCallActive', [false], { quiet: true });
  if (isMore(p) && n !== p) NX.StageMore.leave();
  // короткий показ: окно инцидента в банке не остаётся открытым после бита 5
  if (SHORT && p === 6 && n !== 6 && S.vcall.started) call('bank', 'closeModal', [], { quiet: true });
}
function enterStep(n) {
  if (!S.framesUp || !bothReady()) { S.pendingEnter = true; return; }
  renderPush();
  if (n === 1) {
    call('client', 'Stage.setPersona', ['mom'], { quiet: true });
    call('client', 'Stage.goto', ['shield']);
    call('bank', 'BankStage.go', ['overview'], { quiet: true });
  } else if (n === 2) {
    call('bank', 'BankStage.go', ['overview'], { quiet: true });
    if (!S.judge.open) openDecoy();
  } else if (n === 3) {
    if (!S.ran[3]) call('bank', 'BankStage.go', ['graph'], { quiet: true });
  } else if (n === 4) {
    if (!S.ran[4]) call('bank', 'BankStage.go', ['overview'], { quiet: true });
  } else if (n === 5) {
    if (!S.ran[5]) call('client', 'Stage.goto', ['overview'], { quiet: true });
  } else if (n === 6 && SHORT) {
    if (!S.ran[6]) { call('client', 'Stage.goto', ['overview'], { quiet: true }); call('bank', 'BankStage.go', ['incidents'], { quiet: true }); }
  } else if (n === 6) {
    if (!S.ran[6]) { call('client', 'Stage.goto', ['overview'], { quiet: true }); call('bank', 'BankStage.go', ['overview'], { quiet: true }); }
  } else if (isMore(n)) {
    call('client', 'closeModal', [], { quiet: true }); call('bank', 'closeModal', [], { quiet: true });
    NX.StageMore.enter();
  } else if (n === LAST) {
    refreshDynamicSlides();
  }
  setRibbon(n >= 2 && n <= 4 && S.judge.open ? 'decoy' : null);
}
function applyLayout() {
  const b = document.body;
  const lay = STEPS[S.step].layout;
  ['lay-slides', 'lay-client', 'lay-decoy', 'lay-bank'].forEach((c) => b.classList.toggle(c, c === 'lay-' + lay));
  $('#judgeCard').classList.toggle('hidden', !(S.step === 2 && S.judge.open && S.judge.mode === 'console'));
  // мобильная вкладка по умолчанию — экран, где сейчас главное; выбор ведущего держится до смены шага
  if (S.mTabUserStep !== S.step) setMTab(lay === 'bank' ? 'bank' : 'phone', false);
  setTimeout(fitAll, 30); setTimeout(fitAll, 420);
}
function setMTab(t, user) {
  const tab = t === 'bank' ? 'bank' : 'phone';
  S.mTab = tab;
  if (user) S.mTabUserStep = S.step;
  const b = document.body;
  b.classList.toggle('m-tab-phone', tab === 'phone');
  b.classList.toggle('m-tab-bank', tab === 'bank');
  const tp = $('#mTabPhone'), tb = $('#mTabBank');
  if (tp) tp.setAttribute('aria-selected', String(tab === 'phone'));
  if (tb) tb.setAttribute('aria-selected', String(tab === 'bank'));
  setTimeout(fitAll, 30);
}

/* ---------------- верх: степпер ---------------- */
function renderStepper() {
  const nav = $('#stepper');
  if (!nav) return;
  // короткий показ: в степпере 5 битов, кнопка ведёт на первый шаг бита
  if (BEATS) nav.innerHTML = BEATS.map((b) => {
    const on = STEPS[S.step].beat === b.n;
    const done = !on && STEPS.some((s, k) => s.beat === b.n && S.ran[k]);
    return '<button type="button" class="st-step' + (on ? ' active' : '') + (done ? ' done' : '') + '" data-step="' + b.first + '" title="' + esc('Бит ' + b.n + '. ' + b.short) + '"' + (on ? ' aria-current="step"' : '') + '><span class="n">' + b.n + '</span><span class="lbl">' + esc(b.short) + '</span></button>';
  }).join('');
  else nav.innerHTML = STEPS.map((s, i) => {
    const gated = isGated(i);
    const cls = 'st-step' + (i === S.step ? ' active' : '') + (S.ran[i] && i !== S.step ? ' done' : '') + (gated ? ' gated' : '') + (i === 0 || i === LAST ? ' ico' : '');
    const lbl = s.short;
    // вступление и финал — значки, шаги демо — 1–7
    const n = i === 0 ? ic('play', 14) : i === LAST ? ic('flag', 14) : String(i);
    const tip = gated ? 'сначала завершите шаг' : (i === 0 ? 'Вступление' : i === LAST ? 'Финал' : 'Шаг ' + i + ' из ' + (LAST - 1)) + '. ' + s.title;
    return '<button type="button" class="' + cls + '" data-step="' + i + '" title="' + esc(tip) + '"' + (gated ? ' aria-disabled="true"' : '') + (i === S.step ? ' aria-current="step"' : '') + '><span class="n" aria-hidden="true">' + n + '</span><span class="lbl">' + esc(lbl) + '</span></button>';
  }).join('');
  if (isMobile()) {
    const act = nav.querySelector('.st-step.active');
    const x = act ? Math.max(0, act.getBoundingClientRect().left - nav.getBoundingClientRect().left + nav.scrollLeft - 16) : 0;
    if (act) { try { nav.scrollTo({ left: x, behavior: 'smooth' }); } catch (e) { nav.scrollLeft = x; } }
  }
}

/* ---------------- центр: карточка шага ---------------- */
function renderStepCard() {
  const box = $('#stepCard');
  if (!box) return;
  const s = STEPS[S.step];
  const kicker = SHORT ? '3 минуты · бит ' + s.beat + ' из ' + BEATS.length
    : S.step === 0 ? 'Вступление' : S.step === LAST ? 'Финал' : 'Шаг ' + S.step + ' из ' + (LAST - 1);
  // пуш с действием заменяет карточку шага (не стоит под ней): остаётся одна строка «на что смотреть»
  box.classList.toggle('st-collapsed', pushActive());
  let actions = '';
  const mob = isMobile();
  const key = mob ? '' : ' · Space';
  if (s.slides) actions = '<button type="button" class="btn primary sm" data-act="primary">' + (S.step === 0 ? 'Начать демо →' : 'Дальше →') + '</button>';
  else {
    actions = '<button type="button" class="btn primary sm" data-act="primary">' + esc(primaryLabel()) + key + '</button>';
    if (S.step === 2 && mob) actions += '<button type="button" class="btn sm" data-act="judgeAuto">' + (S.judge.apRunning ? 'Остановить автопилот' : 'Автопилот мошенника') + '</button>';
    // «Почему?» — только после завершения цепочки захвата аккаунта: во время прогона закрытие окна в телефоне прервёт атаку
    if (S.step === 5 && S.ato && S.ato.done) actions += '<button type="button" class="btn sm" data-act="why">Почему?</button>';
    if (S.step === 5 && S.anchor.done && !S.anchor.skipped && !S.ato.requested) actions += '<button type="button" class="btn sm" data-act="ato">Если клиент поддался</button>';
    if (S.step === 3 && S.ran[3]) actions += '<button type="button" class="btn sm" data-act="openIoc">Карточка реквизита</button>';
    if (S.step === 6 && S.fusion.shield) actions += '<button type="button" class="btn sm" data-act="bankInc">Инциденты банка</button>';
  }
  const capSlides = SHORT ? (mob ? 'Слайды листаются кнопками внизу. 3-минутный показ — 5 битов.' : 'Слайды: ← → или Space. 3-минутный показ — 5 битов, A — автопилот на 3:00.')
    : mob ? 'Слайды листаются кнопками внизу. Демо — 7 шагов + финал.' : 'Слайды: ← → или Space. Демо — 7 шагов + финал.';
  box.innerHTML = '<div class="st-kicker">' + esc(kicker) + '</div><h2>' + esc(s.title) + '</h2>' +
    (s.cap ? '<p class="st-cap">' + esc(s.cap) + '</p>' : '<p class="st-cap">' + esc(capSlides) + '</p>') +
    '<div class="st-actions">' + actions + '</div><div class="st-state hidden" id="stepState"></div>';
  if (S.state && S.state.step === S.step) paintState();
  renderMBar();
}
// мобильная нижняя панель: ← действие шага →
function renderMBar() {
  const bar = $('#mBar');
  if (!bar) return;
  const s = STEPS[S.step];
  const main = $('#mBarMain');
  let lbl;
  if (s.slides) lbl = S.step === 0 ? (S.sub < s.slides.length - 1 ? 'Дальше' : 'Начать демо') : (S.sub < s.slides.length - 1 ? 'Дальше' : 'Финал');
  else lbl = primaryLabel();
  if (main) { main.textContent = lbl; main.title = lbl; main.disabled = !!(s.slides && S.step === STEPS.length - 1 && S.sub >= s.slides.length - 1); }
  const pv = bar.querySelector('[data-act="prev"]'), nx = bar.querySelector('[data-act="next"]');
  if (pv) pv.disabled = S.step === 0 && S.sub === 0;
  if (nx) nx.disabled = S.step === STEPS.length - 1 && (!s.slides || S.sub >= s.slides.length - 1);
  // на телефоне степпер живёт здесь: «Шаг 3/7»
  const ms = $('#mStep');
  if (ms) ms.textContent = SHORT ? 'Бит ' + s.beat + '/' + BEATS.length : S.step === 0 ? 'Начало' : S.step === LAST ? 'Финал' : 'Шаг ' + S.step + '/' + (LAST - 1);
}
// вперёд можно на следующий шаг; дальше — только после него («сначала завершите шаг»)
function isGated(i) { return !SHORT && i > (S.maxStep || 0) + 1; }
// пуш с действием (опекун во время звонка, запрос сыну Сауле Д.) заменяет карточку шага
function pushActive() {
  if (S.step === 1) return !!S.push;
  if (S.step === 4) return !!(S.second && S.second.ok && S.trust && S.trust.at && !S.trust.answer);
  return false;
}
function primaryLabel() {
  const st = S.step;
  if (st === 1) return S.call.started && !(S.call.ended && !S.call.alertAt) ? 'Дальше: номер-ловушка' : STEPS[1].action;
  if (st === 2) return !S.judge.open ? STEPS[2].action : (S.iocs.length ? 'Дальше: банк' : S.judge.apRunning ? 'Автопилот идёт…' : 'Автопилот сейчас');
  if (st === 4 && S.ran[4] && S.second && S.second.ok && !S.trust.answer) return 'Ерлан: нужна проверка';
  if (st === 4 && S.ran[4]) return SHORT ? 'Дальше: панель банка' : 'Дальше: правило 24 часов';
  if (st === 6 && SHORT) return S.vcall.started ? 'Дальше: финал' : STEPS[6].action;
  if (st === 5) {
    const A = S.anchor;
    if (!A.started) return STEPS[5].action;
    if (!A.done) return 'Правило проверяет…';
    if (S.ato.requested && !S.ato.done) return 'Захват аккаунта идёт…';
    return 'Дальше: схема целиком';
  }
  if (st === 6) {
    if (!S.fusion.shield) return STEPS[6].action;
    if (!S.fusion.recoverShown) return '«Меня обманули»: если деньги ушли';
    return MORE > 0 ? 'Дальше: не только звонки' : 'Дальше: финал';
  }
  if (isMore(st)) return NX.StageMore.label();
  if (S.ran[st]) return 'Дальше';
  return STEPS[st].action || 'Дальше';
}
// html — уже экранированный текст (только литералы сцены и esc(...))
function setState(html, kind, step) {
  S.state = { step: step == null ? S.step : step, html, kind: kind || '' };
  if (S.state.step === S.step) paintState();
}
function paintState() {
  const el = $('#stepState');
  const st = S.state;
  if (!el || !st) return;
  el.className = 'st-state' + (st.kind ? ' ' + st.kind : '');
  const icon = st.kind === 'ok' ? 'check' : st.kind === 'bad' || st.kind === 'warn' ? 'alert' : 'clock';
  el.innerHTML = ic(icon, 16) + '<span>' + st.html + '</span>';
}


export { goStep, next, prev, primary, enterStep, applyLayout, setMTab, renderStepCard, isGated, pushActive, setState };
