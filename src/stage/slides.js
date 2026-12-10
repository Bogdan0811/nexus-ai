/* NEXUS AI · сцена — слайды шагов 0 и 8, ROI-калькулятор (только ?full=1). */
import { NX, $, esc, perf, secTxt, msTxt, mmss, ic, toast, SECOND } from './helpers.js';
import { SHORT, STEPS, S } from './state.js';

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


export { roiInst, loadBench, buildSlides, refreshDynamicSlides, renderSlides };
