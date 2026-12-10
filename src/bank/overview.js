// Раздел «Сейчас» (overview) и живые сигналы от клиентской части.

import { $, B, F, NX, PAL, S, THREATS, THREAT_COLORS, cnt, dead, esc, rgbaOf, saveB } from './state.js';
import { active, current, effSt, go, iocList, mmss } from './ioc.js';
import { advanceBuckets, alerts, buckets, hoverPause, stream } from './stream.js';
import { consLiveHTML, consPinned, consRowHTML, renderConsPanel } from './constitution.js';
import { immForce, renderImmunity } from './intel.js';
import { openIncident, renderAnalytics, setIncFilter } from './incidents.js';
import { KIND_ICON, KIND_RU, emHTML, isLeakKind, logCycle, manipHTML, renderCycle, renderTc, scoreBadge } from './live.js';
import { holdCardHTML } from './stage-api.js';

/* ================= OVERVIEW ================= */
let kpiHtml = '';
function responseTime() {
  const d = [];
  // только реальные действия в этой панели: заготовленные заметки демо-кейсов (seed) не считаются
  B.incidents.forEach((i) => { const n = (i.notes || []).filter((x) => x && !x.seed && x.ts > i.ts)[0]; if (n) d.push(n.ts - i.ts); });
  if (!d.length) return null;
  const avg = d.reduce((a, b) => a + b, 0) / d.length, min = avg / 60000;
  return { n: d.length, text: min < 1 ? Math.max(1, Math.round(avg / 1000)) + ' с' : (min < 10 ? String(Math.round(min * 10) / 10).replace('.', ',') : String(Math.round(min))) + ' мин' };
}
function renderKpis(force) {
  const el = $('#kpis'); if (!el) return;
  const s = B.stats;
  const open = B.incidents.filter((i) => i.status === 'new' || i.status === 'progress').length;
  const rt = responseTime();
  const live = s.livePrevented + s.iocPrevented;
  // 4 KPI «Сейчас»: число + одна строка; порог удержания — во всплывающей подсказке
  const html = [
    ['Проверено операций', NX.num(S.processed) + ' ' + NX.ui.tagDemo('демо'), 'синтетический поток, выборка 1:1000', 'list', 'Поток операций сгенерирован симулятором: 1 операция в демо ≈ 1000 настоящих'],
    ['Удержано подозрительных', NX.num(S.blocked + s.liveHeld + s.iocHeld), 'переводы ждут проверки аналитика', 'shield', 'Перевод удерживается, если оценка риска 60 из 100 и выше или получатель в стоп-листе с подтверждением'],
    ['Сохранено денег клиентов, ₸', NX.fmt(S.prevented + live), live ? 'из них в живом демо: ' + NX.fmt(live) : 'по синтетическому потоку', 'shieldCheck', 'Сумма удержанных переводов, которые симулятор пометил как мошеннические, плюс удержанные переводы живого демо. Попытки без перевода и снятые ложные удержания не входят'],
    ['Открытых инцидентов', NX.num(open), rt ? 'первая реакция в среднем ' + rt.text : 'ждут решения аналитика', 'folder', 'Новые и взятые в работу кейсы. Время реакции — по журналу этой панели, заготовленные заметки демо-кейсов не учитываются'],
  ].map((k) => '<div class="card kpi" title="' + esc(k[4]) + '"><div class="label"><span style="width:16px;height:16px;display:inline-flex">' + NX.icon(k[3], '', 16) + '</span>' + esc(k[0]) + '</div><div class="value">' + k[1] + '</div><div class="delta muted">' + esc(k[2]) + '</div></div>').join('');
  if (!force && html === kpiHtml) return;
  kpiHtml = html; el.innerHTML = html;
}
// «Сейчас» · C слева: очередь кейсов, которым нужен ответ аналитика (топ-5)
const riskW = (score) => { const r = NX.ui.riskWord(score); return '<span class="risk-word ' + r.level + '" title="' + esc('оценка риска ' + Math.round(Number(score) || 0) + ' из 100') + '">' + esc(r.word) + '</span>'; };
let queueHtml = '';
function renderQueue() {
  const box = $('#queue'); if (!box) return;
  const open = B.incidents.filter((i) => i.status === 'new' || i.status === 'progress');
  const live = (i) => (i.fromClient || i.stage ? 1 : 0);
  const top = open.slice().sort((a, b) => live(b) - live(a) || (b.ts || 0) - (a.ts || 0)).slice(0, 5);
  const html = top.map((i) => '<div class="li q-row" data-inc="' + esc(i.id) + '" role="button" tabindex="0"><div class="ic">' + NX.icon(KIND_ICON[i.kind] || (i.fromClient ? 'brain' : 'folder'), '', 18) + '</div><div class="grow" style="min-width:0"><div class="t">' + esc(i.title) + '</div><div class="s">' + esc(i.client) + ' · ' + esc(NX.ago(i.ts)) + '</div></div>' + (i.kind && !(Number(i.score) > 0) ? '<span class="badge info plain">' + esc(KIND_RU[i.kind] || 'обращение') + '</span>' : riskW(i.score)) + '</div>').join('') ||
    '<div class="empty">Очередь пуста: все кейсы разобраны</div>';
  if (html !== queueHtml) { box.innerHTML = html; queueHtml = html; }
  const nt = $('#queueNote');
  if (nt) nt.textContent = open.length > 5 ? 'и ещё ' + cnt(open.length - 5, F.inc) : '';
}
// «Сейчас» · C справа: 4 плитки «Новые функции» — 1 число и 1 ссылка
const TILES = [
  { id: 'leak', name: 'Карты для магазинов', count: () => B.incidents.filter(isLeakKind).length, unit: ['сигнал утечки', 'сигнала утечки', 'сигналов утечки'], go: 'mount:leakRadarMount', icon: 'card' },
  { id: 'deal', name: 'Безопасная сделка', count: () => B.incidents.filter((i) => i.kind === 'sd_dispute').length, unit: ['спор', 'спора', 'споров'], go: 'mount:sdBankMount', icon: 'shieldCheck' },
  { id: 'mule_exit', name: 'Не стань дропом', count: () => B.incidents.filter((i) => i.kind === 'mule_exit' && !i.mxDispute).length, unit: ['клиент вышел из схемы', 'клиента вышли из схемы', 'клиентов вышли из схемы'], go: 'kind:mule_exit', icon: 'users' },
  // заявки на кредит: credit-lock.js пишет в инцидент поле frozen (сколько заявок заморожено замком; 0 — замок был выключен)
  { id: 'credit_lock', name: 'Кредитный замок', count: () => B.incidents.filter((i) => i.kind === 'credit_lock').reduce((a, i) => a + (i.frozen != null ? Number(i.frozen) || 0 : 1), 0), unit: ['заявка заморожена', 'заявки заморожены', 'заявок заморожено'], go: 'kind:credit_lock', icon: 'lock' },
];
let tilesHtml = '';
function renderTiles() {
  const box = $('#featTiles'); if (!box) return;
  const feats = (NX.ui && NX.ui.FEATURES) || [];
  const html = TILES.map((t) => {
    const f = feats.find((x) => x.id === t.id);
    const ready = !f || f.ready !== false;
    const n = t.count();
    return '<button type="button" class="ft" data-tile="' + esc(t.go) + '"><span class="ft-h">' + NX.icon(t.icon, '', 16) + esc(t.name) + '</span><span class="ft-n">' + NX.num(n) + '</span><span class="ft-s">' + esc(NX.plural(n, t.unit)) + (ready ? '' : ' · готовится') + '</span><span class="ft-go">' + esc(t.go.indexOf('kind:') === 0 ? 'Инциденты →' : 'Открыть →') + '</span></button>';
  }).join('');
  if (html !== tilesHtml) { box.innerHTML = html; tilesHtml = html; }
}
function openTile(target) {
  const g = String(target || '');
  if (g.indexOf('kind:') === 0) { go('incidents'); setIncFilter(null, g.slice(5)); return; }
  if (g.indexOf('mount:') === 0) {
    const d = $('#nowMore'); if (d) d.open = true;
    const el = document.getElementById(g.slice(6));
    if (el && el.scrollIntoView) setTimeout(() => { try { el.scrollIntoView({ block: 'start', behavior: 'smooth' }); } catch (e) { /* ignore */ } }, 40);
  }
}
// «Сейчас» · A: тихое состояние героя — «Атак нет · N операций проверено» + «Запустить атаку»
function quietHeroHTML() {
  // стоп-лист без атаки — ссылкой в этой же строке (на «Сейчас» нет места под отдельную карточку)
  let nIoc = 0; try { nIoc = iocList().map(effSt).filter(active).length; } catch (e) { nIoc = 0; }
  const imm = nIoc || B.pending.length ? ' <button type="button" class="link-btn small" data-imm-open="1">стоп-лист: ' + esc(cnt(nIoc, F.ioc)) + (B.pending.length ? ' · ждут подписи: ' + B.pending.length : '') + '</button>' : '';
  return '<div class="now-hero quiet mb"><div class="grow" style="min-width:0"><b>Атак нет</b><span class="muted"> · <span id="heroCount">' + esc(cnt(S.processed, F.op)) + '</span> проверено</span> ' + NX.ui.tagDemo('синтетика') + imm + '</div><button type="button" class="btn primary bank-act" data-run-attack="1">' + NX.icon('play', { size: 16 }) + 'Запустить атаку</button></div>';
}
// «▶ Запустить атаку»: существующий сценарий захвата аккаунта из кабинета клиента (NX.Stage.runDemoCore)
function runAttack() {
  let w = null;
  try { w = window.open('', 'nexus_client'); } catch (e) { w = null; }
  if (!w) { NX.toast('Не удалось открыть кабинет клиента', 'Разрешите всплывающие окна для этой страницы или откройте «Кабинет клиента» вручную', 'warn', 'info'); return; }
  let fresh = false;
  try { fresh = !w.NX || !w.NX.Stage || !/client\.html/.test(String(w.location.pathname)); } catch (e) { fresh = true; }
  if (fresh) { try { w.location.href = 'client.html?demo=1'; } catch (e) { /* ignore */ } }
  NX.toast('Атака запущена в кабинете клиента', 'Соседняя вкладка: SMS, ссылка, вход с нового устройства, попытка поднять лимит · синтетические данные', 'info', 'alert');
  let tries = 0;
  const tick = () => {
    tries++;
    let ok = false;
    try { if (w.NX && w.NX.Stage && typeof w.NX.Stage.runDemoCore === 'function' && w.document.readyState === 'complete') { w.NX.Stage.runDemoCore(); ok = true; } } catch (e) { ok = false; }
    if (!ok && tries < 40) setTimeout(tick, 300);
    else if (!ok) NX.toast('Кабинет клиента не ответил', 'Откройте кабинет клиента и запустите демо там', 'warn', 'info');
  };
  setTimeout(tick, fresh ? 700 : 50);
  try { window.focus(); } catch (e) { /* ignore */ }
}
const decBadge = (d) => ({ block: '<span class="badge high">удержан</span>', hold: '<span class="badge med">пауза · звонок</span>', stepup: '<span class="badge info">доп. подтверждение</span>', pass: '<span class="badge ok">пропущен</span>' }[d] || '<span class="badge info">—</span>');
const rowCls = (t) => (t.score >= 60 ? 'row-high' : t.score >= 30 ? 'row-med' : '');
const miniRow = (t, fresh) => '<tr class="' + (fresh ? 'stream-row-new ' : '') + rowCls(t) + '" data-tx="' + esc(t.id) + '" tabindex="0" style="cursor:pointer"><td class="mono small">' + NX.time(t.ts) + '</td><td>' + esc(t.client) + '</td><td>' + NX.fmt(t.amount) + '</td><td class="hide-m muted">' + esc(t.channel) + '</td><td>' + NX.badge(t.score) + '</td></tr>';
let miniTop = null;
function renderMiniStream(full) {
  const tb = $('#miniStream'); if (!tb) return;
  if (!full && hoverPause.mini) return;
  if (full || !miniTop || !tb.children.length) {
    tb.innerHTML = stream.slice(0, 9).map((t) => miniRow(t, false)).join('');
    miniTop = stream[0] ? stream[0].id : null;
    return;
  }
  const fresh = [];
  for (let i = 0; i < stream.length && fresh.length < 9; i++) { if (stream[i].id === miniTop) break; fresh.push(stream[i]); }
  if (!fresh.length) return;
  tb.insertAdjacentHTML('afterbegin', fresh.map((t) => miniRow(t, true)).join(''));
  while (tb.children.length > 9) tb.removeChild(tb.lastElementChild);
  miniTop = stream[0].id;
}
let alertKey = '';
function renderAlerts(force) {
  const box = $('#alerts'); if (!box) return;
  const live = B.incidents.filter((i) => i.status === 'new' && (i.fromClient || i.stage));
  const top = alerts.slice(0, 12);
  // события конституции клиента за последние 30 минут закреплены над синтетическим потоком
  const cons = consPinned();
  const key = cons.map((e) => e.id + ':' + e.title).join(',') + '|' + live.map((i) => i.id).join(',') + '|' + top.map((a) => a.id).join(',');
  if (!force && (key === alertKey || hoverPause.alerts)) return;
  alertKey = key;
  box.innerHTML = cons.map(consRowHTML).join('') +
    live.map((i) => '<div class="li" style="cursor:pointer" data-inc="' + esc(i.id) + '" role="button" tabindex="0"><div class="ic" style="background:var(--danger-soft);color:var(--danger-ink)">' + NX.icon(KIND_ICON[i.kind] || 'brain', '', 18) + '</div><div class="grow"><div class="t">' + esc(i.title) + '</div><div class="s">' + esc(i.client) + ' · ' + esc(i.type) + ' · ' + esc(NX.ago(i.ts)) + '</div></div>' + scoreBadge(i) + '</div>').join('') +
    top.map((a) => '<div class="li"' + (a.tx ? ' style="cursor:pointer" data-tx="' + esc(a.tx.id) + '" role="button" tabindex="0"' : '') + '><div class="ic" style="background:var(--danger-soft);color:var(--danger-ink)">' + NX.icon(a.call ? 'phone' : 'alert', '', 18) + '</div><div class="grow"><div class="t">' + esc(a.title) + '</div><div class="s">' + esc(a.sub) + ' · ' + esc((a.facts || []).slice(0, 2).join(', ')) + '</div></div><span class="tiny muted">' + NX.hm(a.ts) + '</span></div>').join('') ||
    '<div class="empty">Нет алертов</div>';
}
function threatIndex(type) {
  const t = String(type || '');
  if (/ATO|Захват/i.test(t)) return 2;
  if (/дроп/i.test(t)) return 3;
  if (/фишинг/i.test(t)) return 1;
  if (/инвест/i.test(t)) return 4;
  if (/deepfake|синтез|голос/i.test(t)) return 5;
  return 0;
}
function renderThreatBars(el) {
  if (!el) return;
  const c = THREATS.map(() => 0);
  B.incidents.forEach((i) => { c[threatIndex(i.type)]++; });
  S.threat.forEach((v, k) => (c[k] += v));
  const mx = Math.max.apply(null, c.concat([1]));
  el.innerHTML = THREATS.map((t, i) => '<div class="bar-row"><span class="muted" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">' + esc(t) + '</span><div class="bar"><i style="width:' + (c[i] / mx) * 100 + '%;background:' + THREAT_COLORS[i] + '"></i></div><span class="v">' + c[i] + '</span></div>').join('') +
    '<p class="tiny muted mt-s">По инцидентам в очереди и синтетическому потоку.</p>';
}
function drawFlow() {
  const cv = $('#flowChart'); if (!cv || current !== 'analytics' || dead) return;
  const r = cv.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
  if (!r.width) return;
  advanceBuckets(Date.now());
  cv.width = r.width * dpr; cv.height = r.height * dpr;
  const g = cv.getContext('2d'); g.scale(dpr, dpr);
  const W = r.width, H = r.height, pad = 24;
  const mx = Math.max.apply(null, buckets.map((b) => b.all).concat([10]));
  const mh = Math.max.apply(null, buckets.map((b) => b.high).concat([4]));
  g.clearRect(0, 0, W, H);
  g.strokeStyle = PAL.grid; g.lineWidth = 1;
  for (let i = 0; i <= 4; i++) { const y = pad / 2 + ((H - pad * 1.5) * i) / 4; g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); }
  const X = (i) => (i / Math.max(1, buckets.length - 1)) * W;
  const Y = (v) => H - pad - (v / mx) * (H - pad * 1.6);
  const grad = g.createLinearGradient(0, 0, 0, H); grad.addColorStop(0, rgbaOf(PAL.accent, 0.3)); grad.addColorStop(1, rgbaOf(PAL.accent, 0));
  g.beginPath(); g.moveTo(0, H - pad); buckets.forEach((b, i) => g.lineTo(X(i), Y(b.all))); g.lineTo(W, H - pad); g.closePath(); g.fillStyle = grad; g.fill();
  g.beginPath(); buckets.forEach((b, i) => (i ? g.lineTo(X(i), Y(b.all)) : g.moveTo(0, Y(b.all)))); g.strokeStyle = PAL.accent; g.lineWidth = 2; g.stroke();
  const bw = Math.max(2, W / buckets.length - 3);
  buckets.forEach((b, i) => { if (!b.high) return; const h = (b.high / mh) * (H - pad * 1.6) * 0.55; g.fillStyle = PAL.danger; g.fillRect(X(i) - bw / 2, H - pad - h, bw, h); });
  g.fillStyle = PAL.muted; g.font = '12px Inter, sans-serif';
  g.textAlign = 'left'; g.fillText('−30 мин', 2, H - 6); if (W >= 300) g.fillText('синтетический поток · выборка 1:1000', 2, 12);
  g.textAlign = 'right'; g.fillText('сейчас', W - 2, H - 6);
}
function renderOverview() {
  renderLive(); renderCycle(); renderImmunity(false); renderKpis(true); renderQueue(); renderTiles(); renderAlerts(true); renderConsPanel(); renderTc();
  const cc = $('#consCount'); if (cc) cc.textContent = B.cons.stats.fired ? 'сработало правил: ' + NX.num(B.cons.stats.fired) : '';
}
function renderAnalyticsView() { drawFlow(); renderThreatBars($('#threatBars')); renderAnalytics(); }

/* ---------- живые сигналы от клиентской части ---------- */
const liveState = { call: null, attack: null, hold: null, cons: null, manip: null, em: true };
const closeBtn = (k) => '<button type="button" class="btn sm ghost" data-live-close="' + k + '" aria-label="Скрыть" title="Скрыть">' + NX.icon('x') + '</button>';
// Баннеры перерисовываются целиком на каждое событие; анимация появления (.live-in) —
// только у баннера, которого не было в прошлой отрисовке, идентичная разметка не пишется вовсе.
let liveHtmlPrev = null, liveKeysPrev = new Set();
function renderLive() {
  const box = $('#liveAttack'); if (!box) return;
  renderCycle(); // индикатор стадий гаснет вместе с атакой
  const ib = $('#immunity'); if (ib) ib.classList.toggle('hidden', !(immForce || isAttackLive()));
  const segs = [];
  const em = emHTML();
  if (em) segs.push(['em:' + (B.em && B.em.at), em]);
  if (liveState.cons) segs.push(['cons', consLiveHTML()]);
  if (liveState.hold) segs.push(['hold:' + (liveState.hold.ts || ''), holdCardHTML(liveState.hold)]);
  let html = '';
  const c = liveState.call;
  if (c) {
    const head = c.ended
      ? '<span class="dot" style="background:var(--muted);color:var(--muted)"></span><b>Защита звонка: звонок клиенту ' + esc(c.client || '') + ' завершён</b>'
      : '<span class="dot pulse" style="background:var(--danger);color:var(--danger)"></span><b>LIVE · Защита звонка: ' + (c.score != null ? 'мошеннический звонок' : 'идёт звонок') + ' клиенту ' + esc(c.client || '') + '</b>';
    const meta = [];
    if (c.score != null) meta.push(esc(c.category || 'вишинг'));
    if (c.lead != null) meta.push('предупредили за ' + c.lead + ' с до просьбы кода');
    if (c.ended) meta.push('звонок завершён' + (c.durationMs ? ' · длительность ' + esc(mmss(c.durationMs)) : '') + (c.alerted === false ? ' · тревога не поднималась' : ''));
    if (c.ts) meta.push(NX.hm(c.ts));
    html += '<div class="live-banner mb"' + (c.ended ? ' style="border-color:var(--line2);background:var(--bg2)"' : '') + '><div class="row between wrap"><div class="row gap-s">' + head + '</div><div class="row gap-s">' + (c.score != null ? '<span class="badge ' + (c.ended ? 'plain' : 'high') + '">индекс риска ' + c.score + '</span>' : '') + closeBtn('call') + '</div></div>' +
      (meta.length ? '<div class="small muted mt-s">' + meta.join(' · ') + '</div>' : '') +
      (c.quote ? '<div class="small mt-s">«' + esc(String(c.quote).slice(0, 200)) + '»</div>' : '') +
      (liveState.manip ? manipHTML(liveState.manip) : '') +
      (c.decoy ? '<div class="notice mt-s">Звонок переадресован на номер-ловушку банка (' + NX.hm(c.decoyTs) + '): робот-приманка NEXUS ведёт разговор, приманка не знает данных клиента и не совершает операций. Реквизиты, названные мошенником, поступят в стоп-лист со статусом «на проверке».' + (c.decoyEnd ? ' Сессия ловушки завершена.' : '') + '</div>' : '') + '</div>';
  }
  if (c) { segs.push(['call', html]); html = ''; }
  else if (liveState.manip) {
    const m = liveState.manip;
    segs.push(['manip', '<div class="live-banner mb"><div class="row between wrap"><div class="row gap-s"><span class="dot pulse" style="background:var(--danger);color:var(--danger)"></span><b>LIVE · Детектор манипуляций: звонок клиенту ' + esc(m.client || '') + '</b></div><div class="row gap-s"><span class="badge high">индекс риска ' + m.riskIndex + '</span>' + closeBtn('manip') + '</div></div>' + manipHTML(m) + '</div>']);
  }
  const a = liveState.attack;
  if (a) {
    html += '<div class="live-banner mb"><div class="row between wrap"><div class="row gap-s"><span class="dot pulse" style="background:var(--danger);color:var(--danger)"></span><b>LIVE · NEXUS Core отслеживает цепочку атаки на клиента ' + esc(a.client || '') + '</b></div><div class="row gap-s"><span class="badge high">индекс риска ' + a.risk + '</span>' + closeBtn('attack') + '</div></div>' +
      '<div class="step-list mt">' + a.steps.map((s) => '<div class="step ' + (s.i >= 3 ? 'alert' : 'done') + '"><div class="n">' + (s.i + 1) + '</div><div class="grow"><b>' + esc(s.t) + '</b><div class="small muted">' + NX.time(s.ts) + (s.amount ? ' · ' + NX.fmt(s.amount) : '') + '</div></div>' + (s.score ? NX.badge(s.score) : '') + '</div>').join('') + '</div>' +
      (a.incidentId ? '<div class="row wrap mt"><button type="button" class="btn danger" data-inc="' + esc(a.incidentId) + '">Открыть инцидент</button><button type="button" class="btn" data-live-graph="1">Показать в графе связей</button></div>' : '') + '</div>';
    segs.push(['attack', html]);
  }
  // герой «Сейчас»: заголовок «Атака прямо сейчас», пока идёт звонок/атака/удержание; без событий — тихое состояние
  // нет идущей атаки (звонок завершён, «Заблокировать всё» снято, журнал правил без атаки) — тихое состояние:
  // закрытые случаи живут в «Инцидентах», а не в герое «Сейчас» (2.4-A)
  if (!isAttackLive()) { segs.length = 0; segs.push(['quiet', quietHeroHTML()]); }
  else segs.unshift(['hdr', '<div class="now-hero-h"><span class="dot pulse" style="background:var(--danger);color:var(--danger)"></span><b>Атака прямо сейчас</b><span class="tiny muted">живое демо · синтетические данные</span></div>']);
  const raw = segs.map((s) => s[1]).join('');
  const keys = new Set(segs.map((s) => s[0]));
  if (raw === liveHtmlPrev && box.childElementCount === segs.length) { liveKeysPrev = keys; return; }
  const out = segs.map((s) => liveKeysPrev.has(s[0]) ? s[1] : s[1].replace('class="live-banner', 'class="live-banner live-in')).join('');
  liveHtmlPrev = raw; liveKeysPrev = keys;
  box.innerHTML = out;
}
// идёт ли атака прямо сейчас: активный звонок, цепочка атаки, удержанный перевод, детектор манипуляций или включённое «Заблокировать всё»
function isAttackLive() {
  const c = liveState.call;
  return !!((c && !c.ended) || liveState.attack || liveState.hold || (liveState.manip && !(c && c.ended)) || (B.em && B.em.active && liveState.em !== null));
}
// начало текущей атаки: самое раннее время среди живых сигналов (минус минута на события, записанные чуть раньше)
function attackSince() {
  const ts = [];
  const c = liveState.call;
  if (c && !c.ended && c.ts) ts.push(c.ts);
  if (liveState.hold && liveState.hold.ts) ts.push(liveState.hold.ts);
  if (liveState.attack && liveState.attack.steps && liveState.attack.steps.length) ts.push(Math.min.apply(null, liveState.attack.steps.map((s) => s.ts || Date.now())));
  if (B.em && B.em.active && B.em.at) ts.push(B.em.at);
  return ts.length ? Math.min.apply(null, ts) - 60000 : 0;
}
function closeLive(k) { if (k in liveState) liveState[k] = null; renderLive(); renderCycle(); }
function leadOf(p) {
  const v = [p.leadSec, p.lead, p.secondsBeforeCode, p.beforeCodeSec, p.leadS].find((x) => typeof x === 'number' && isFinite(x));
  return v == null ? null : Math.max(0, Math.round(v));
}
function handleShieldAlert(p) {
  const score = Math.round(Number(p.score) || 0);
  alerts.unshift({ id: NX.uid('sh'), ts: Date.now(), title: 'Защита звонка: звонок мошенника · индекс риска ' + score, sub: String(p.client || 'Клиент') + ' · ' + String(p.category || 'вишинг'), score, facts: ['распознано в речи'], tx: null, call: true });
  if (alerts.length > 40) alerts.pop();
  const prev = liveState.call && !liveState.call.ended ? liveState.call : null;
  const lead = leadOf(p);
  liveState.call = Object.assign(prev || {}, { client: p.client, score, category: p.category, quote: p.quote, lead: lead != null ? lead : prev ? prev.lead : null, ts: Date.now(), ended: false });
  renderLive();
  if (current === 'overview') renderAlerts(true);
  if (!prev) logCycle('detect', 'Защита звонка: мошеннический звонок клиенту ' + String(p.client || '') + ' · индекс риска ' + score);
  NX.toast('Защита звонка', String(p.client || 'Клиент') + ': мошеннический звонок распознан во время разговора', 'high', 'phone');
}
// shield_lead {client, leadSec}: за сколько секунд до просьбы кода клиента предупредили
function handleShieldLead(p) {
  const lead = leadOf(p);
  if (lead == null) return;
  if (liveState.call && !liveState.call.ended) liveState.call.lead = lead;
  else liveState.call = { client: p.client, lead, ts: Date.now() };
  renderLive();
}
// shield_end {client, alerted, durationMs}: звонок завершён — баннер больше не «LIVE»
function handleShieldEnd(p) {
  const c = liveState.call;
  if (!c) return; // звонок без тревоги — в панели его не было
  c.ended = true;
  c.endTs = Date.now();
  if (typeof p.durationMs === 'number' && isFinite(p.durationMs)) c.durationMs = Math.max(0, p.durationMs);
  if (typeof p.alerted === 'boolean') c.alerted = p.alerted;
  renderLive();
}
// bank_call_cleared {client, callId, reason}: клиент снял отметку «звонит банк» в приложении (или истёк её срок)
function handleBankCallCleared(p) {
  const cid = String(p.callId || '');
  if (!cid) return;
  const i = (B.incidents || []).find((x) => x.bankCall && x.bankCall.callId === cid);
  if (!i) return;
  const wasOpen = !!document.getElementById('iBankCallEnd');
  delete i.bankCall;
  i.notes = i.notes || [];
  i.notes.push({ ts: Date.now(), t: p.reason === 'ttl' ? 'Срок отметки «звонит банк» в приложении клиента истёк' : 'Клиент отметил в приложении, что звонок закончился · отметка снята', by: 'приложение клиента' });
  saveB();
  if (wasOpen) openIncident(i.id);
}
function handleDecoyStart(p) {
  liveState.call = Object.assign(liveState.call || { client: p.client, ts: Date.now() }, { decoy: true, decoyTs: Date.now(), decoyEnd: false });
  renderLive();
  logCycle('investigate', 'Робот-приманка: мошенник передан номеру-ловушке, идёт сбор реквизитов');
  NX.toast('Робот-приманка: звонок на номере-ловушке', String(p.client || 'Клиент') + ' — мошенник передан приманке, идёт сбор реквизитов', 'warn', 'target');
}

export { attackSince, closeBtn, closeLive, decBadge, drawFlow, handleBankCallCleared, handleDecoyStart,
  handleShieldAlert, handleShieldEnd, handleShieldLead, isAttackLive, liveState, openTile, renderAlerts,
  renderAnalyticsView, renderKpis, renderLive, renderMiniStream, renderOverview, riskW, rowCls, runAttack, threatIndex };
