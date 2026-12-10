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

import { NX, $, clamp, isMobile, toast, setupHelpers } from './helpers.js';
import { SHORT, STEPS, MORE, S, resetSession } from './state.js';
import { FR, fnx, fdoc, has, call, layoutScale, loadFrame, setupFrames } from './frames.js';
import { ping, updateLink, checkLlm, initVoices, markUsed, setupBus } from './bus.js';
import { goStep, next, setMTab, renderStepCard, setState } from './nav.js';
import { setupCall } from './call.js';
import { setupDecoy } from './decoy.js';
import { renderResult } from './results.js';
import { loadBench, buildSlides } from './slides.js';
import { setupInput } from './input.js';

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
