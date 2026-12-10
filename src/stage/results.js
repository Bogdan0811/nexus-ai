/* NEXUS AI · сцена — карточка результата шага и живые замеры. */
import { NX, $, esc, secTxt, msTxt, mmss, ic, isMobile, GUARDIAN, SECOND, ROLE_RU } from './helpers.js';
import { SHORT, STEPS, LAST, isMore, S } from './state.js';
import { manipHtml, renderPush } from './call.js';
import { stBadge } from './decoy.js';
import { chainHtml, dnaHtml } from './bank.js';
import { anchorHtml, atoHtml } from './ato.js';
import { verifiedHtml, fusionHtml } from './fusion.js';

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


export { renderResult, renderMetrics };
