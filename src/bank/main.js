/* =====================================================================
   NEXUS AI — Fraud Fusion Center · кибер + антифрод
   Устройство, звонок, сообщение и перевод в одном инциденте.
   Жизненный цикл IOC (подозрение → корреляция → решение аналитика
   в четыре глаза), граф связей с PPR, честные метрики.
   Поток операций синтетический (выборка 1:1000). Концепт команды
   NEXUS AI, не является продуктом банка-организатора.
   v4 (spec 2.4): разделы Сейчас · Мониторинг · Граф · Счета · Инциденты · Аналитика,
   стандартное окно банка (stdModal), подтверждение hold с основанием.
   ===================================================================== */

'use strict';

import { $, $$, B, F, INBOX_KEY, NX, PAGE_T0, PAL, ROLES, SYNTH_NOTE, VIEWS, VIEW_ALIAS, accKey, audit, cnt, dead,
  esc, noSynth, rgbaOf, roleOf, saveB, setDead, signer } from './state.js';
import { active, brief, current, dispIoc, effSt, factorText, findIoc, go, iocKey, iocList, mmss, quoteOf, render,
  sortIocs, srcText, stChip, stLabel, strong } from './ioc.js';
import { catchUp, clientTxRow, hoverPause, ingest, nextTxId, paused, setPaused, streamTick, streamTimer, updateTps,
  warmUp } from './stream.js';
import { closeBtn, closeLive, drawFlow, handleBankCallCleared, handleDecoyStart, handleShieldAlert, handleShieldEnd,
  handleShieldLead, liveState, openTile, renderAlerts, renderKpis, renderLive, renderMiniStream, runAttack } from './overview.js';
import { CONS_KEY, CONS_WINDOW, consClick, consWhyHTML, gName, onConsChange, onConsHit, onGuardianReq, onGuardianResp,
  onProtective, openConsLog, protNow, renderConsPanel, str } from './constitution.js';
import { bmodal, openTx, renderMonitor, setMonFilter } from './monitor.js';
import { approve, corroborateFromGraph, handleIocUpdate, handleIocs, handleSeen, modalRefresh, openAudit, openIoc,
  renderImmunity, roleSwitchHTML, scheduleReplayCorrelation } from './intel.js';
import { holdNodeById, initGraph, lastPpr, pickPpr, renderRings, ringHoldStep, runDetect } from './graph.js';
import { STATUS, importInbox, openAccount, openIncident, recordHold, renderSummary, setIncFilter } from './incidents.js';
import { SR_INC, SR_ST, TC_ST, dnaExplain, dnaHTML, dnaTierLabel, emRelease, handleEmergency, handleManip,
  handleSafeReturn, logCycle, openCycle, renderCycle, renderTc, tcAdd, tcInlineHTML, tcResolve, tcRespond } from './live.js';

/* ---------- Scam Chain: цепочки счетов и распространение риска ---------- */
let chainSel = null; // id стартового узла выбранной цепочки
function chainsNow() {
  if (!NX.Graph || typeof NX.Graph.chains !== 'function' || !NX.Graph.detected) return [];
  try { return NX.Graph.chains(); } catch (e) { console.error(e); return []; }
}
function chainForAccount(acc) {
  if (!NX.Graph || !acc || acc === '—' || !NX.Graph.detected) return null;
  const n = NX.Graph.byAccount(acc);
  if (!n) return null;
  return chainsNow().find((c) => c.path.indexOf(n) >= 0) || null;
}
function chainConfirmed(ch) {
  const ns = ch.path;
  if (ns.some((n) => n.iocValue && n.iocStatus === 'confirmed')) return { level: 'confirmed', label: 'подтверждён аналитиком', cls: 'high' };
  if (ns.some((n) => n.iocValue && n.iocStatus === 'corroborated')) return { level: 'corroborated', label: 'подтверждён корреляцией', cls: 'high' };
  if (ns.some((n) => n.knownDrop)) return { level: 'known', label: 'счета из базы дропов банка', cls: 'high' };
  return { level: 'suspected', label: 'на проверке', cls: 'warn' };
}
const LINK_W = { device: 0.45, from_chain: 0.3, to_chain: 0.22 };
function propagate(ch) {
  if (!ch || !NX.Graph || typeof NX.Graph.linked !== 'function') return [];
  const conf = chainConfirmed(ch);
  const mult = conf.level === 'suspected' ? 0.6 : 1;
  return NX.Graph.linked(ch).map((l) => {
    const n = l.node;
    const base = NX.clamp(Math.round(n.risk || 5), 1, 29);
    let keep = 1 - base / 100;
    l.via.forEach((v) => { let w = LINK_W[v.type] || 0.15; if ((v.count || 1) >= 2) w += 0.08 * Math.min(2, v.count - 1); keep *= 1 - w * mult; });
    const raised = Math.min(74, Math.round((1 - keep) * 100)); // ниже порога удержания: связь ≠ вина
    const rv = B.chainRev[accKey(n.account)] || null;
    const why = l.via.map((v) => v.type === 'device' ? 'общее устройство ' + v.device + ' со счётом «' + v.with.label + '»'
      : v.type === 'from_chain' ? 'получал переводы со счёта «' + v.with.label + '» · ' + NX.fmt(v.amount) + ((v.count || 1) > 1 ? ' × ' + v.count : '')
      : 'переводил на счёт «' + v.with.label + '» · ' + NX.fmt(v.amount));
    const status = rv ? rv.status : 'raised';
    return { node: n, label: n.label, account: NX.Graph.disp(n), key: accKey(n.account), base, raised, index: status === 'cleared' ? base : raised, why, status, review: rv };
  }).sort((a, b) => b.raised - a.raised);
}
function highlightChain(ch) {
  if (!ch || !NX.Graph) return;
  NX.Graph.setHighlight({ seed: ch.start, nodes: ch.path.slice(), path: { nodes: ch.path.slice(), edges: ch.edges.slice() } });
}
const PROP_ST = { raised: ['риск повышен', 'warn'], review: ['на проверке аналитиком', 'info'], cleared: ['подозрение снято', 'ok'] };
function chainNodeHTML(x, sel) {
  const n = x.node;
  const badges = [];
  if (n.iocValue) badges.push(stChip(n.iocStatus || 'suspected'));
  if (n.blocked) badges.push('<span class="badge high">hold</span>');
  if (n.knownDrop) badges.push('<span class="tag">база дропов</span>');
  if (n.device) badges.push('<span class="tag">' + esc(n.device) + '</span>');
  const dw = n.role === 'cashout' ? 'конечная точка: вывод из системы' : x.dwellMin != null ? 'на счёте ' + x.dwellMin + ' мин до перевода дальше' : 'время на счёте неизвестно';
  return '<button type="button" class="ch-node r-' + esc(n.role) + (sel ? ' sel' : '') + '" data-chain-node="' + esc(n.id) + '" aria-label="' + esc(x.step + ': ' + n.label + ' — показать в графе') + '"><span class="ch-step">' + esc(x.step) + '</span><span class="ch-name">' + esc(n.label) + '</span><span class="ch-acc">' + esc(NX.Graph.disp(n)) + '</span><span class="ch-sum">' + NX.fmt(x.amountIn) + '</span>' + (x.amountOther ? '<span class="ch-dw">из них ' + esc(NX.fmt(x.amountPath)) + ' по этой цепочке, ещё ' + esc(NX.fmt(x.amountOther)) + ' с других счетов схемы</span>' : '') + '<span class="ch-dw">' + esc(dw) + '</span>' + (badges.length ? '<span class="ch-badges">' + badges.join('') + '</span>' : '') + '</button>';
}
function chainArrowHTML(amount, time, syn) {
  return '<div class="ch-arrow" aria-hidden="true"><span class="am">' + NX.fmt(amount) + '</span><span class="ln' + (syn ? ' syn' : '') + '"></span><span class="tm' + (time ? '' : ' muted') + '">' + esc(time || '—') + '</span></div>';
}
let chainHtml = '';
function renderChainPanel() {
  const box = $('#chainPanel'); if (!box) return;
  const head = (extra) => '<div class="ch-head"><div style="min-width:0;flex:1 1 320px"><h3>Путь денег</h3><div class="small muted mt-s">Пострадавшие → первый дроп (много входящих) → транзитные счета → обнал. Куда деньги уйдут дальше и какие счета связаны со схемой.</div></div><div class="row gap-s wrap">' + (extra || '') + '</div></div>';
  if (!NX.Graph) { box.innerHTML = head() + '<p class="small muted mt">Граф связей недоступен.</p>'; chainHtml = ''; return; }
  if (!NX.Graph.detected) {
    const html = head() + '<p class="small muted mt">Нажмите «Найти схемы» над графом: NEXUS ищет веерные поступления, быстрое перемещение денег (минуты между входом и выходом), повторяющиеся связи и общие устройства.</p>';
    if (html !== chainHtml) { box.innerHTML = html; chainHtml = html; }
    return;
  }
  const list = chainsNow();
  if (!list.length) { const html = head() + '<p class="small muted mt">Цепочек не найдено.</p>'; if (html !== chainHtml) { box.innerHTML = html; chainHtml = html; } return; }
  let ch = list.find((c) => c.start.id === chainSel) || list[0];
  chainSel = ch.start.id;
  const conf = chainConfirmed(ch);
  const tabs = '<div class="ch-tabs" role="tablist" aria-label="Обнаруженные цепочки">' + list.map((c) => '<button type="button" role="tab" class="ch-tab' + (c === ch ? ' active' : '') + '" aria-selected="' + (c === ch) + '" data-chain="' + esc(c.start.id) + '">' + esc(c.id) + ' · ' + esc(c.start.label) + ' · ' + esc(cnt(c.hops, ['переход', 'перехода', 'переходов'])) + '</button>').join('') + '</div>';
  // путь: жертвы → узлы
  const vSum = ch.victimEdges.reduce((a, e) => a + e.amount, 0);
  const vNames = ch.victims.slice(0, 2).map((v) => v.label).join(', ') + (ch.victims.length > 2 ? ' и ещё ' + (ch.victims.length - 2) : '');
  const heldSum = (ch.heldEdges || []).reduce((a, e) => a + e.amount, 0);
  let path = '<div class="ch-node r-victim" role="group" aria-label="Жертвы"><span class="ch-step">Жертвы</span><span class="ch-name">' + esc(cnt(ch.victims.length, F.victim)) + '</span><span class="ch-acc">' + esc(vNames || '—') + '</span><span class="ch-sum">' + NX.fmt(vSum) + '</span><span class="ch-dw">' + (ch.lastIn ? 'последний приём в ' + NX.hm(ch.lastIn) : 'время приёма неизвестно') + '</span>' + (heldSum ? '<span class="ch-badges"><span class="badge ok">удержано до списания: ' + NX.fmt(heldSum) + '</span></span>' : '') + (ch.syntheticAmount ? '<span class="ch-badges"><span class="tag">синтет. история</span></span>' : '') + '</div>';
  ch.nodes.forEach((x, k) => {
    const prev = k === 0 ? null : ch.nodes[k - 1];
    const syn = k === 0 ? ch.victimEdges.some((e) => e.synthetic) : !!(x.inEdge && x.inEdge.synthetic);
    const time = k === 0 ? (ch.lastIn ? 'вход ' + NX.hm(ch.lastIn) : '') : prev && prev.dwellMin != null ? 'через ' + prev.dwellMin + ' мин' : '';
    path += chainArrowHTML(k === 0 ? vSum : x.inEdge.amount, time, syn) + chainNodeHTML(x, NX.Graph.selected === x.node);
  });
  const sig = [];
  sig.push('<span class="ch-chip' + (ch.senders >= 3 ? ' hot' : '') + '">' + NX.icon('users', '', 14) + 'Веерные поступления: ' + esc(cnt(ch.senders, F.sender)) + ' на один счёт</span>');
  const fast = ch.nodes.filter((x) => x.dwellMin != null && x.dwellMin <= 30).length;
  sig.push('<span class="ch-chip' + (fast ? ' hot' : '') + '">' + NX.icon('clock', '', 14) + 'Быстрое перемещение: ' + (ch.minutesToCashout != null ? ch.minutesToCashout + ' мин от последнего приёма до обнала' : 'время не определено') + '</span>');
  if (ch.repeated) sig.push('<span class="ch-chip">' + NX.icon('reset', '', 14) + 'Повторяющиеся связи: ' + ch.repeated + '</span>');
  ch.shared.forEach((s) => sig.push('<span class="ch-chip hot">' + NX.icon('devices', '', 14) + 'Общее устройство ' + esc(s.device) + ': ' + esc(s.nodes.map((n) => n.label).join(', ')) + '</span>'));
  if (ch.synthetic) sig.push('<span class="ch-chip">' + NX.icon('info', '', 14) + 'Часть рёбер — синтетическая история реквизита из разведки</span>');
  const kpis = '<div class="ch-sum-row"><div class="ch-kpi"><div class="l">Переходов до обнала</div><div class="v">' + ch.hops + (ch.reachesCashout ? '' : ' <span class="tiny muted">обнал не найден</span>') + '</div></div><div class="ch-kpi"><div class="l">От приёма до обнала</div><div class="v">' + (ch.minutesToCashout != null ? ch.minutesToCashout + ' мин' : '—') + '</div></div><div class="ch-kpi"><div class="l">Вход цепочки</div><div class="v">' + NX.fmt(ch.amount + ch.syntheticAmount) + '</div></div><div class="ch-kpi"><div class="l">Статус схемы</div><div class="v" style="font-size:13px;font-family:var(--font)"><span class="badge ' + conf.cls + '">' + esc(conf.label) + '</span></div></div></div>';
  // распространение риска
  const prop = propagate(ch);
  const propHTML = '<div class="prop"><div class="prop-h"><b>Распространение риска на связанные счета</b><span class="row gap-s wrap"><span class="nguilt">' + NX.icon('info', '', 12) + 'связь ≠ вина</span><button type="button" class="btn sm ghost" data-chain-log="1">Журнал проверок</button></span></div>' +
    '<p class="small muted mt-s">Счёт, связанный с подтверждённой схемой, получает повышенный индекс риска ещё до жалоб новых жертв: его следующие операции проходят усиленную проверку. Это не блокировка и не обвинение — решение принимает аналитик.</p>' +
    (prop.length ? prop.map((p) => {
      const st = PROP_ST[p.status] || PROP_ST.raised;
      const btns = p.status === 'raised'
        ? '<button type="button" class="btn sm" data-prop-check="' + esc(p.key) + '">' + NX.icon('search') + 'Проверить</button><button type="button" class="btn sm ok" data-prop-clear="' + esc(p.key) + '">Снять подозрение</button>'
        : p.status === 'review'
          ? '<button type="button" class="btn sm ok" data-prop-clear="' + esc(p.key) + '">Снять подозрение</button><button type="button" class="btn sm danger" data-hold="' + esc(p.node.id) + '"' + (p.node.blocked ? ' disabled' : '') + '>' + NX.icon('lock') + (p.node.blocked ? 'hold' : 'Hold 72 ч') + '</button>'
          : '<button type="button" class="btn sm ghost" data-prop-restore="' + esc(p.key) + '">Вернуть в мониторинг</button>';
      return '<div class="prop-row' + (p.status === 'cleared' ? ' cleared' : '') + '"><div><div class="nm">' + esc(p.label) + '</div><div class="ac">' + esc(p.account) + '</div><span class="badge ' + st[1] + ' mt-s">' + esc(st[0]) + '</span></div><div class="why">' + p.why.map(esc).join('<br>') + (p.review && p.review.note ? '<br><span class="tiny">' + esc(p.review.by) + ': ' + esc(p.review.note) + '</span>' : '') + '</div><div class="prop-idx"><span class="nums">' + (p.status === 'cleared' ? p.base + ' <span class="muted">было ' + p.raised + '</span>' : '<s>' + p.base + '</s> → <b>' + p.raised + '</b>') + ' / 100</span><span class="prop-bar"><i style="width:' + p.index + '%"></i></span></div><div class="prop-act">' + btns + '</div></div>';
    }).join('') : '<p class="small muted">Связанных счетов вне цепочки не найдено.</p>') + '</div>';
  const ring = ch.ringId && NX.Graph.rings ? NX.Graph.rings.find((r) => r.id === ch.ringId) : null;
  const allHeld = ring && ring.nodes.length && ring.nodes.every((n) => n.blocked);
  const pend = ring ? B.pending.find((x) => x.kind === 'ring_hold' && x.ref === 'ring:' + ring.id) : null;
  const ringBtn = ring ? (allHeld ? '<button type="button" class="btn sm" disabled>Операции сети ' + esc(ring.id) + ' приостановлены</button>' : pend && pend.role === roleOf() ? '<button type="button" class="btn sm" disabled>Приостановление сети ждёт второй подписи</button>' : '<button type="button" class="btn sm danger" data-ring="' + esc(ring.id) + '">' + NX.icon('lock') + 'Приостановить операции сети ' + esc(ring.id) + (pend ? ' · подпись 2 из 2' : ' · подпись 1 из 2') + '</button>') : '';
  const html = head('<span class="badge ' + conf.cls + ' plain">схема: ' + esc(conf.label) + '</span>') + tabs +
    '<div class="ch-path" aria-label="Путь денег по цепочке ' + esc(ch.id) + '">' + path + '</div>' + kpis + '<div class="ch-sig">' + sig.join('') + '</div>' +
    '<div class="row wrap gap-s mt">' + ringBtn + '<button type="button" class="btn sm" data-chain-focus="' + esc(ch.start.id) + '">' + NX.icon('graph') + 'Подсветить в графе</button>' + (ch.start.iocValue ? '<button type="button" class="btn sm" data-ioc="' + esc((findIoc({ kind: ch.start.iocKind, value: ch.start.iocValue }) || {}).id || '') + '">' + NX.icon('dna') + 'Карточка реквизита</button>' : '') + '</div>' +
    propHTML +
    '<p class="tiny muted mt-s">Синтетические счета и суммы; id устройств синтетические. ' + (ch.synthetic ? 'Для нового реквизита из разведки ' + esc(SYNTH_NOTE) + '. ' : '') + 'В продукте цепочки строятся по реальным операциям банка; обмен с другими банками — через АФЦ НБРК.</p>';
  if (html !== chainHtml) { box.innerHTML = html; chainHtml = html; }
}
function chainLogAdd(p, action, note) {
  const e = { id: NX.uid('cl'), ts: Date.now(), key: p.key, label: p.label, account: p.account, action, note, by: signer() };
  B.chainLog.unshift(e);
  if (B.chainLog.length > 100) B.chainLog.length = 100;
  return e;
}
function findProp(key) {
  const ch = chainsNow().find((c) => c.start.id === chainSel) || chainsNow()[0];
  return ch ? propagate(ch).find((p) => p.key === key) || null : null;
}
const PROP_RU = { review: 'Взят на проверку', clear: 'Подозрение снято', restore: 'Возвращён в мониторинг' };
function propAction(key, action) {
  const p = findProp(key);
  if (!p) { NX.toast('Счёт не найден', 'Цепочка изменилась — обновите анализ графа', 'info', 'graph'); return; }
  const note = action === 'review' ? 'Связь со схемой проверяется: история операций, владелец, устройство'
    : action === 'clear' ? 'Связь проверена: признаков участия в схеме нет, индекс риска возвращён к обычному'
      : 'Подозрение восстановлено для мониторинга';
  if (action === 'restore') delete B.chainRev[key];
  else B.chainRev[key] = { status: action === 'review' ? 'review' : 'cleared', ts: Date.now(), by: signer(), note };
  chainLogAdd(p, action, note);
  audit('link_' + action, 'acc:' + p.account, p.label, note, { dup: true });
  saveB();
  logCycle('investigate', 'Цепочка дропов · ' + p.label + ': ' + PROP_RU[action].toLowerCase() + ' (связь ≠ вина)');
  NX.toast(PROP_RU[action], p.label + ' · ' + note, action === 'clear' ? 'ok' : 'info', action === 'clear' ? 'check' : 'search');
  renderChainPanel();
}
function openChainLog() {
  const rows = B.chainLog.map((e) => '<div class="li"><span class="mono tiny muted">' + NX.time(e.ts) + '</span><div class="grow"><div class="small" style="white-space:normal"><b>' + esc(PROP_RU[e.action] || e.action) + '</b> · ' + esc(e.label) + ' <span class="mono tiny muted">' + esc(e.account) + '</span></div><div class="tiny muted">' + esc(e.by) + ' · ' + esc(e.note) + '</div></div></div>').join('') || '<div class="empty">Записей пока нет. Решения «Проверить» и «Снять подозрение» по связанным счетам появятся здесь.</div>';
  bmodal('<div class="row between wrap"><h3>Журнал проверок связанных счетов</h3><span class="nguilt">связь ≠ вина</span></div><p class="small muted">Кто, когда и почему проверил счёт, связанный со Scam Chain, или снял с него подозрение. Записи только добавляются.</p><div class="list mt" style="max-height:56vh;overflow:auto">' + rows + '</div><div class="row mt" style="justify-content:flex-end"><button type="button" class="btn" data-close>Закрыть</button></div>', { wide: true });
}
function selectChain(startId, focus) {
  chainSel = startId;
  const ch = chainsNow().find((c) => c.start.id === startId);
  if (ch) { highlightChain(ch); if (focus && NX.Graph) NX.Graph.focus(ch.start, { ms: 4000, k: 1 }); }
  renderChainPanel();
}
function chainNodeClick(id) {
  const n = NX.Graph ? NX.Graph.node(id) : null;
  if (!n) return;
  NX.Graph.select(n);
  const ch = chainsNow().find((c) => c.start.id === chainSel);
  if (ch) NX.Graph.setHighlight({ seed: n, nodes: ch.path.slice(), path: { nodes: ch.path.slice(), edges: ch.edges.slice() } });
  NX.Graph.focus(n, { ms: 4000, k: 1.1 });
  renderChainPanel();
  const gw = $('#graphWrap');
  if (gw && gw.scrollIntoView) { try { gw.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } catch (e) { /* ignore */ } }
}
function chainResult(ch, extra) {
  const prop = propagate(ch);
  return Object.assign({
    ok: true, chainId: ch.id, ringId: ch.ringId, ringName: ch.ringName,
    nodes: ch.nodes.map((x) => ({ id: x.node.id, label: x.node.label, account: NX.Graph.disp(x.node), role: x.role, step: x.step, amountIn: x.amountIn, dwellMin: x.dwellMin, ioc: x.node.iocValue ? x.node.iocStatus || 'suspected' : null, blocked: !!x.node.blocked, device: x.node.device || null })),
    hops: ch.hops, minutesToCashout: ch.minutesToCashout, victims: ch.victims.length, heldAmount: (ch.heldEdges || []).reduce((a, e) => a + e.amount, 0),
    signals: { fanIn: ch.senders, repeated: ch.repeated, sharedDevices: ch.shared.map((s) => s.device) },
    status: chainConfirmed(ch).label,
    linkedAccounts: prop.length,
    propagated: prop.map((p) => ({ label: p.label, account: p.account, base: p.base, index: p.index, raised: p.raised, status: p.status, why: p.why, note: 'связь ≠ вина' })),
    synthetic: ch.synthetic, graphNote: ch.synthetic ? SYNTH_NOTE : '',
  }, extra || {});
}
// NX.BankStage.showChain(value?) — реквизит (или счёт) → его цепочка; без аргумента — цепочка свежего реквизита
// из стоп-листа или главная цепочка сети
function showChain(value, opts) {
  const o = opts || {};
  if (!NX.Graph || typeof NX.Graph.chains !== 'function') return { ok: false, reason: 'no_graph' };
  if (!o.stay) go('graph');
  let rec = null, focus = null;
  if (value != null || iocList().length) rec = findIoc(value == null ? null : value);
  if (rec && rec.kind !== 'domain') focus = focusGraphOnIoc(rec, { stay: true });
  if (!NX.Graph.detected) runDetect(true); else renderRings(NX.Graph.detect());
  const list = chainsNow();
  let ch = null;
  if (rec) { const node = NX.Graph.findIoc(rec.kind, rec.value); if (node) ch = list.find((c) => c.path.indexOf(node) >= 0) || null; }
  if (!ch && value != null && typeof value === 'string') { const node = NX.Graph.byAccount(value); if (node) ch = list.find((c) => c.path.indexOf(node) >= 0) || null; }
  if (!ch) ch = list[0] || null;
  if (!ch) { renderChainPanel(); return { ok: false, reason: 'no_chain' }; }
  chainSel = ch.start.id;
  highlightChain(ch);
  NX.Graph.focus(ch.start, { ms: 5000, k: 1 });
  renderChainPanel();
  const card = $('#chainCard');
  if (card && 'open' in card) card.open = true;
  if (card && card.scrollIntoView && current === 'graph') { try { card.scrollIntoView({ block: 'start', behavior: 'smooth' }); } catch (e) { /* ignore */ } }
  const res = chainResult(ch, { ioc: focus && focus.ioc ? focus.ioc : rec ? brief(rec) : null, iocStatus: focus ? focus.status : null });
  logCycle('predict', 'Цепочка дропов ' + ch.id + ': ' + cnt(ch.hops, ['переход', 'перехода', 'переходов']) + ' до обнала' + (ch.minutesToCashout != null ? ' за ' + ch.minutesToCashout + ' мин' : '') + (res.linkedAccounts ? ' · связанных счетов с повышенным риском: ' + res.linkedAccounts + ' (связь ≠ вина)' : ''));
  return res;
}

/* ---------- CrossBank Intelligence: обмен обезличенными индикаторами (симуляция) ---------- */
// Отпечаток реквизита: демо-хеш FNV-1a (2 × 32 бит) от нормализованного вида; в проде — HMAC-SHA-256 с общим ключом обмена.
function fnv(s, seed) {
  let h = seed >>> 0;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return ('0000000' + (h >>> 0).toString(16)).slice(-8);
}
const xhash = (key) => { const s = String(key || ''); const h = fnv(s, 2166136261) + fnv(s, 0x811c9dc5 ^ 0x5bd1e995); return h.slice(0, 4) + ' ' + h.slice(4, 8) + ' ' + h.slice(8, 12) + ' ' + h.slice(12, 16); };
function xbIncoming() {
  const M = NX.MULE_ACCOUNTS || [];
  const t0 = B.xb.t0;
  return [
    { id: 'xin1', bank: 'Банк A', key: M[0] ? accKey(M[0].account) : 'iban:demo-a', scheme: 'Fake Bank Support · дроп-счёт', status: 'подтверждён аналитиком', ts: t0 - 18 * 60000 },
    { id: 'xin2', bank: 'АФЦ НБРК', key: accKey('gift-bonus-kz.test'), scheme: 'Фишинг · сайт-двойник', status: 'подтверждён корреляцией', ts: t0 - 52 * 60000 },
    { id: 'xin3', bank: 'Банк B', key: 'phone:77019990417', scheme: 'Инвестиционный скам · номер звонящего', status: 'на проверке', ts: t0 - 2.4 * 3600000 },
  ];
}
function localKeys() {
  const m = new Map();
  iocList().forEach((r) => { if (active(effSt(r))) m.set(iocKey(r), 'реквизит в стоп-листе: ' + dispIoc(r) + ' · ' + stLabel(effSt(r))); });
  if (NX.Graph) NX.Graph.nodes.forEach((n) => { if (n.knownDrop || n.flagged || n.iocValue) { const k = accKey(n.account); if (k && !m.has(k)) m.set(k, 'узел графа «' + n.label + '»' + (n.knownDrop ? ' · база дропов банка' : '')); } });
  B.incidents.forEach((i) => { if (i.account && i.account !== '—') { const k = accKey(i.account); if (k && !m.has(k)) m.set(k, 'получатель в инциденте «' + String(i.title || '').slice(0, 60) + '»'); } });
  return m;
}
function xbOutgoing() {
  return sortIocs(iocList()).filter((r) => strong(effSt(r)) && r.kind !== 'domain').slice(0, 5).map((r) => {
    const node = NX.Graph ? NX.Graph.findIoc(r.kind, r.value) : null;
    const ch = node ? chainsNow().find((c) => c.path.indexOf(node) >= 0) : null;
    const kind = { iban: 'счёт', phone: 'номер', card: 'карта', crypto: 'кошелёк' }[r.kind] || 'реквизит';
    return { key: iocKey(r), hash: xhash(iocKey(r)), scheme: (ch ? 'Цепочка дропов ' + ch.id + ' · ' : '') + 'социальная инженерия · ' + kind, status: stLabel(effSt(r)), shared: B.xb.shared[iocKey(r)] || null };
  });
}
function renderXbank() {
  const box = $('#xbank'); if (!box) return;
  const inc = xbIncoming(), out = xbOutgoing();
  box.innerHTML = '<p class="small muted">Обезличенные индикаторы: отпечаток реквизита, тип схемы, статус и источник. ФИО, суммы и данные клиентов не передаются. Входящий индикатор сверяется с данными банка только по отпечатку.</p>' +
    '<div class="xb-grid mt"><div><div class="xb-h"><b>Входящие</b><span class="tiny muted">от банков-участников и АФЦ</span></div>' +
    inc.map((x) => {
      const c = B.xb.checked[x.id];
      return '<div class="xb-row"><div style="min-width:0"><div class="xb-hash">' + esc(xhash(x.key)) + '</div><div class="xb-sub">' + esc(x.scheme) + ' · ' + esc(x.status) + ' · источник: ' + esc(x.bank) + ' · ' + esc(NX.ago(x.ts)) + '</div>' + (c ? '<div class="xb-sub" style="color:' + (c.match ? 'var(--danger-ink)' : 'var(--ok-ink)') + '">' + esc(c.match ? 'Совпадение: ' + c.match : 'Совпадений в данных банка нет') + '</div>' : '') + '</div>' +
        (c ? '<span class="badge ' + (c.match ? 'high' : 'ok') + '">' + (c.match ? 'совпадение' : 'нет совпадений') + '</span>' : '<button type="button" class="btn sm" data-xb-check="' + esc(x.id) + '">Сверить</button>') + '</div>';
    }).join('') + '</div>' +
    '<div><div class="xb-h"><b>Исходящие</b><span class="tiny muted">подтверждённые реквизиты стоп-листа</span></div>' +
    (out.length ? out.map((x) => '<div class="xb-row"><div style="min-width:0"><div class="xb-hash">' + esc(x.hash) + '</div><div class="xb-sub">' + esc(x.scheme) + ' · ' + esc(x.status) + ' · источник: банк-участник (концепт)' + (x.shared ? ' · передан ' + esc(NX.ago(x.shared)) : '') + '</div></div>' + (x.shared ? '<span class="badge ok">передан</span>' : '<button type="button" class="btn sm" data-xb-share="' + esc(x.key) + '">' + NX.icon('send') + 'Передать</button>') + '</div>').join('')
      : '<p class="small muted">Пока нечего передавать: исходящими становятся реквизиты, подтверждённые корреляцией или аналитиком.</p>') + '</div></div>' +
    '<div class="notice warn mt">Симуляция · требует правовой основы и согласованного формата обмена (АФЦ НБРК, банки-участники). Отпечаток в демо — FNV-1a; в продукте — HMAC-SHA-256 с общим ключом, без возможности восстановить реквизит.</div>';
}
function xbCheck(id) {
  const x = xbIncoming().find((y) => y.id === id); if (!x) return;
  const m = localKeys().get(x.key) || null;
  B.xb.checked[id] = { ts: Date.now(), match: m };
  audit('xbank_check', 'xb:' + id, xhash(x.key), m ? 'совпадение: ' + m : 'совпадений нет', { dup: true });
  saveB();
  if (m) logCycle('investigate', 'CrossBank: индикатор от «' + x.bank + '» совпал — ' + m);
  NX.toast(m ? 'CrossBank: совпадение' : 'CrossBank: совпадений нет', m ? x.bank + ' · ' + m : x.bank + ' · отпечаток не найден в данных банка', m ? 'high' : 'ok', 'search');
  renderXbank();
}
function xbShare(key) {
  const x = xbOutgoing().find((y) => y.key === key); if (!x) return;
  B.xb.shared[key] = Date.now();
  audit('xbank_share', key, x.hash, 'обезличенный индикатор передан (симуляция)', { dup: true });
  saveB();
  logCycle('investigate', 'CrossBank: обезличенный индикатор ' + x.hash + ' передан участникам обмена (симуляция)');
  NX.toast('Индикатор передан (симуляция)', x.hash + ' · ' + x.scheme, 'info', 'send');
  renderXbank();
}

/* ================= API ДЛЯ СЦЕНЫ (stage.html) ================= */
// Граф: автофокус на реквизите, корреляция с дроп-сетью, PPR и объясняющий путь.
function focusGraphOnIoc(value, opts) {
  const o = opts || {};
  if (!o.stay) go('graph');
  const rec = findIoc(value == null ? null : value);
  if (!rec) { NX.toast('Нет реквизитов для фокуса', 'Стоп-лист пока пуст', 'info', 'graph'); return { ok: false, reason: 'no_ioc' }; }
  if (!NX.Graph) return { ok: false, reason: 'no_graph', ioc: brief(rec) };
  const res = NX.Graph.addIoc(rec, { status: effSt(rec), history: !noSynth(rec) });
  if (!res || !res.node) {
    renderImmunity(false);
    return { ok: false, reason: (res && res.reason) || 'not_in_graph', ioc: brief(rec), status: effSt(rec), label: stLabel(effSt(rec)) };
  }
  if (!NX.Graph.detected) runDetect(true);
  const upd = corroborateFromGraph(rec, res, 0) || rec;
  const node = res.node;
  NX.Graph.select(node); // nodePanel: PPR + подсветка пути
  NX.Graph.focus(node, { ms: 5000, k: o.k || 1.1 });
  const path = NX.Graph.explainPath(node, NX.Graph.hub);
  const st = effSt(upd);
  const synth = NX.Graph.isSynthetic ? NX.Graph.isSynthetic(node) : !!node.synthHistory;
  return {
    ok: true, ioc: brief(upd), status: st, label: stLabel(st), corroborated: strong(st), path: path ? path.text : null,
    // корреляция по графу держится на сгенерированной истории счёта (демо) — сцена должна это сказать
    graphSynthetic: synth, graphNote: synth ? SYNTH_NOTE : '',
    ppr: lastPpr.map((x) => ({ label: x.node.label, account: NX.Graph.disp(x.node), role: x.node.role, score: Math.round(x.score * 10000) / 10000, rel: x.rel })),
  };
}
function holdCardHTML(h) {
  const held = h.decision === 'hold' && !h.released;
  const tone = held ? [rgbaOf(PAL.ok, 0.4), 'var(--ok)'] : h.decision === 'stepup' ? [rgbaOf(PAL.warn, 0.42), 'var(--warn)'] : ['var(--line2)', 'var(--line3)'];
  const title = h.released ? 'Удержание снято' : held ? 'Удержан до потери' : h.decision === 'stepup' ? 'Усиленная проверка перевода' : 'Перевод не удержан';
  const sub = h.released ? 'Реквизит снят как ложное срабатывание: удержание перевода снято, в «предотвращено» он больше не входит.' : held ? 'Перевод удержан для проверки (hold до 72 ч), клиенту — звонок с официального номера банка.' : h.decision === 'stepup' ? 'Реквизит на проверке (один источник): перевод не удерживается — пауза, подтверждение и звонок клиенту.' : 'Реквизит не в активном стоп-листе — действует обычный скоринг.';
  return '<div class="live-banner mb" id="holdCard" style="border-color:' + tone[0] + ';border-left-color:' + tone[1] + ';background:var(--panel)">' +
    '<div class="row between wrap"><div class="row gap-s">' + NX.icon(held ? 'shieldCheck' : 'alert', '', 20) + '<b>' + esc(title) + '</b>' + stChip(h.status) + '</div><div class="row gap-s"><span class="tiny muted">' + NX.time(h.ts) + '</span>' + closeBtn('hold') + '</div></div>' +
    '<div class="row wrap gap-l mt-s" style="align-items:flex-end"><div><div class="cons-amt">' + NX.fmt(h.amount) + '</div><div class="small">' + esc(h.client) + ' → <span class="mono">' + esc(h.raw) + '</span></div></div>' +
    '<div class="small muted grow" style="min-width:220px">Реквизит получен <b>' + esc(mmss(h.ageMs)) + '</b> назад' + (h.fromDecoy ? ' из звонка-ловушки' : '') + ' (' + esc(h.source) + ')' + (h.latencyMs != null ? ' · реквизит доставлен в банк за <b>' + h.latencyMs + ' мс</b>' : '') + ' · индекс риска ' + h.score + '</div></div>' +
    (h.quote ? '<div class="small mt-s">«' + esc(h.quote) + '» <span class="tiny muted">— фраза мошенника из звонка-ловушки</span></div>' : '') +
    '<p class="small mt-s">' + esc(sub) + '</p>' +
    (h.dna ? dnaHTML(h.dna) : '') +
    (h.tcId ? tcInlineHTML(h.tcId) : '') +
    '<p class="tiny muted mt-s">Второй клиент синтетический (демо). Решение вычислено, а не задано сценарием: берётся самое строгое из статуса реквизита в стоп-листе и Transaction DNA; индекс риска — тем же скорингом, что и в кабинете клиента.' + (h.dna && h.dna.callAssumed ? ' Сигнал «идёт звонок» в демо задан сценарием сцены; в продукте его даёт мобильный SDK.' : '') +
      (h.graphSynthetic ? ' Статус «подтверждён корреляцией» получен по графу связей, а ' + esc(SYNTH_NOTE) + '.' : '') + '</p>' +
    '<div class="row wrap gap-s mt-s">' + (h.incidentId ? '<button type="button" class="btn sm" data-inc="' + esc(h.incidentId) + '">Открыть инцидент</button>' : '') + (h.iocId ? '<button type="button" class="btn sm" data-ioc="' + esc(h.iocId) + '">Карточка реквизита</button>' : '') + '</div></div>';
}
// Индекс риска перевода синтетического клиента — тем же NX.scoreTransfer и тем же профилем,
// что client.js secondClient (баланс 1 450 000 ₸, три перевода 25–35 тыс. ₸, без сигналов Core).
function stageProfileState() {
  const now = Date.now(), DAY = 86400000;
  return {
    version: 2,
    user: { name: 'Сауле Д.', short: 'Сауле', balance: 1450000, savings: 0, card: '', cardBlocked: false },
    transactions: [25000, 30000, 35000].map((a, i) => ({ id: 'syn' + i, ts: now - (9 + i * 14) * DAY, type: 'transfer', category: 'Переводы', merchant: 'Перевод', amount: -a })),
    events: [], devices: [], family: [], subsCancelled: [], scoreHistory: [], goal: { name: '', target: 1, saved: 0 },
    settings: { twoFA: true, pushAlerts: true, biometrics: false, nightLimit: false, geoLock: false, remoteAccessBlock: true, transferLimit: 1000000, scamCallProtect: false, coolingPeriod: true },
  };
}
// Transaction DNA второго клиента: NX.DNA.assess на том же синтетическом профиле (если dna.js загружен),
// иначе — r.dna из NX.scoreTransfer. ctx.callActive по умолчанию true: в сюжете сцены Сауле Д. говорит с мошенником.
function stageDna(account, amount, o, sc) {
  if (NX.DNA && typeof NX.DNA.assess === 'function') {
    const tmp = stageProfileState(), saved = NX.state;
    try {
      NX.state = tmp;
      let prof = null;
      try { prof = typeof NX.DNA.profile === 'function' ? NX.DNA.profile(tmp) : null; } catch (e) { prof = null; }
      const callActive = o.callActive !== false;
      // реквизит из стоп-листа — тот же фактор, что в NX.scoreTransfer (flagged_recipient)
      const iocSt = sc && sc.ioc && typeof sc.ioc === 'object' ? String(sc.ioc.status || '') : '';
      const recipientFlag = sc && sc.mule ? 'mule' : /^(confirmed|corroborated|suspected)$/.test(iocSt) ? iocSt : null;
      const flagBasis = sc && sc.ioc && typeof sc.ioc === 'object' && !sc.mule ? String(sc.ioc.basis || '') : '';
      const d = NX.DNA.assess({ amount, newRecipient: true, recipient: account, hour: new Date().getHours(), recipientFlag, recipientFlagBasis: flagBasis, recipientFlagSynthetic: !!(sc && sc.ioc && sc.ioc.syntheticGraph) },{ callActive, scamSignal: false, weakenAttempt: false, emergency: false });
      if (d && typeof d === 'object') return Object.assign({}, d, { profileSummary: prof && prof.summary ? String(prof.summary) : '', callAssumed: callActive });
    } catch (e) { /* модуль DNA другого пакета — не роняем панель */ } finally { NX.state = saved; }
  }
  return sc && sc.dna && typeof sc.dna === 'object' ? sc.dna : null;
}
function stageScore(account, amount) {
  if (typeof NX.scoreTransfer !== 'function') return null;
  const tmp = stageProfileState();
  const saved = NX.state;
  try {
    NX.state = tmp;
    const r = NX.scoreTransfer({ amount, account, recipientId: null, purpose: '' });
    return r && typeof r.score === 'number' ? r : null;
  } catch (e) { return null; } finally { NX.state = saved; }
}
// «Второй клиент» переводит на тот же реквизит: решение — по статусу IOC в стоп-листе.
function secondClientTransfer(ioc, opts) {
  const o = opts || {};
  let rec = findIoc(ioc == null ? null : ioc);
  if (!rec) { NX.toast('Нет реквизита в стоп-листе', 'Сначала мошенник должен назвать реквизит в звонке-ловушке', 'info', 'info'); return { ok: false, reason: 'no_ioc' }; }
  const amount = Number(o.amount) || 380000;
  const client = String(o.client || 'Сауле Д., 67 · Шымкент');
  const city = String(o.city || 'Шымкент');
  let st = effSt(rec);
  // проверка по графу в момент решения (как в проде: корреляция до списания)
  if (st === 'suspected' && rec.kind !== 'domain') { const u = corroborateFromGraph(rec, null, 3); if (u) { rec = u; st = effSt(u); } }
  // индекс риска — тем же NX.scoreTransfer, что и в кабинете (client.js secondClient), на синтетическом профиле
  const sc = stageScore(dispIoc(rec), amount);
  const dna = stageDna(dispIoc(rec), amount, o, sc);
  const dTier = dna ? String(dna.tier || '') : '';
  // самое строгое из статуса реквизита в стоп-листе и уровня Transaction DNA
  const decision = strong(st) || dTier === 'hold' ? 'hold' : st === 'suspected' || dTier === 'cooling' || dTier === 'check' ? 'stepup' : 'pass';
  const now = Date.now();
  const m = B.iocMeta[iocKey(rec)] || {};
  const firstSeen = rec.firstSeen || rec.ts || now;
  const fromDecoy = /decoy|ловушк|приман/i.test(srcText(rec));
  const gnode = NX.Graph ? NX.Graph.findIoc(rec.kind, rec.value) : null;
  const graphSynthetic = strong(st) && (rec.signals || []).indexOf('graph') >= 0 && !!(gnode && NX.Graph.isSynthetic && NX.Graph.isSynthetic(gnode));
  const score = sc ? sc.score : NX.combine([decision === 'hold' ? 80 : decision === 'stepup' ? 40 : 0, 18].filter((x) => x > 0));
  const scoreFacts = sc ? sc.factors.filter((f) => f && !f.rule && f.key !== 'ioc' && f.key !== 'ioc_suspected').slice(0, 3).map(factorText) : ['Новый получатель'];
  const dnaFacts = dna ? ['Отклонение от обычного перевода: индекс ' + Math.round(Number(dna.index) || 0) + ' — ' + dnaTierLabel(dna)].concat((dna.factors || []).filter(Boolean).slice(0, 4).map((f) => 'Обычный перевод · ' + (str(f.label) || str(f.key)) + (str(f.detail) ? ': ' + str(f.detail) : ''))) : [];
  const facts = [active(st) ? 'реквизит в стоп-листе: ' + stLabel(st) : 'реквизит: ' + stLabel(st), 'источник: ' + srcText(rec)].concat(graphSynthetic ? ['корреляция по графу: ' + SYNTH_NOTE] : [], dnaFacts.length ? dnaFacts : scoreFacts);
  const tx = { id: nextTxId(), ts: now, client: client + ' (синтет.)', to: dispIoc(rec), amount, score, channel: 'Мобильное приложение', city, device: 'известное', facts, fraud: false, threat: -1, live: true, iocHit: true, decision: decision === 'hold' ? 'block' : decision === 'stepup' ? 'stepup' : 'pass' };
  ingest(tx);
  const inc = {
    id: NX.uid('inc'), ts: now, client: client + ' (синтетический клиент)', type: 'Социальная инженерия',
    title: (decision === 'hold' ? 'Удержан до потери: ' : decision === 'stepup' ? 'Усиленная проверка: ' : 'Перевод: ') + NX.fmt(amount) + ' → реквизит ' + (fromDecoy ? 'из звонка-ловушки' : 'из стоп-листа'),
    score, amount, account: dispIoc(rec), source: 'Стоп-лист NEXUS · ' + srcText(rec), status: decision === 'pass' ? 'resolved' : 'new',
    factors: facts, details: quoteOf(rec) ? 'Фраза мошенника: «' + quoteOf(rec) + '»' : '',
    chain: [
      { t: 'Реквизит назван мошенником (' + srcText(rec) + ')', ts: firstSeen },
      m.lat != null ? { t: 'реквизит доставлен в банк за ' + m.lat + ' мс', ts: firstSeen + m.lat } : null,
      strong(st) ? { t: 'Статус реквизита: ' + stLabel(st) + (graphSynthetic ? ' (граф связей: ' + SYNTH_NOTE + ')' : ''), ts: rec.lastChange || now } : null,
      dna ? { t: 'Отклонение от обычного перевода: индекс ' + Math.round(Number(dna.index) || 0) + ' — ' + dnaTierLabel(dna), ts: now - 1 } : null,
      { t: 'Попытка перевода ' + NX.fmt(amount) + ' — ' + (decision === 'hold' ? 'удержан для проверки' : decision === 'stepup' ? 'усиленная проверка' : 'пропущен'), ts: now },
    ].filter(Boolean),
    notes: [], synthetic: true, stage: true, victimLabel: 'Сауле Д., 67', victimAccount: 'KZ•• •••• •••• 7731 (синтет.)',
    dna: dna || undefined,
  };
  B.incidents.unshift(inc);
  // Trust Circle второго клиента: сын Ерлан получает запрос на проверку без реквизитов и без доступа к деньгам
  let tc = null;
  if (decision !== 'pass' && o.trustCircle !== false) {
    tc = tcAdd({ id: NX.uid('tc'), client: 'Сауле Д., 67', guardian: { name: 'Ерлан', relation: 'сын' }, amount, reason: 'перевод новому получателю удержан для проверки', source: 'second_client', incId: inc.id, call: !dna || dna.callAssumed !== false });
    inc.tcId = tc.id;
    inc.chain.push({ t: 'Близкие: запрос на проверку отправлен доверенному лицу — Ерлан (сын)', ts: now + 1 });
    NX.bus.emit('trust_circle_request', { id: tc.id, client: tc.client, guardian: 'Ерлан', relation: 'сын', message: tc.msg, masked: { amount: tc.amountText, recipient: 'новый получатель' }, incidentId: inc.id, secondClient: true });
  }
  if (decision === 'hold') recordHold({ client, amount, rec, via: 'second_client', incidentId: inc.id });
  audit('second_client_hold', iocKey(rec), dispIoc(rec), NX.fmt(amount) + ' · ' + (decision === 'hold' ? 'удержан' : decision === 'stepup' ? 'усиленная проверка' : 'пропущен'), { who: 'NEXUS · стоп-лист', role: 'система' });
  if (NX.Graph && decision === 'hold') {
    const node = NX.Graph.findIoc(rec.kind, rec.value);
    NX.Graph.addVictim('Сауле Д., 67', amount, node || dispIoc(rec), inc.victimAccount);
  }
  saveB();
  const info = { ok: true, decision, held: decision === 'hold', amount, client, city, score, ioc: brief(rec), status: st, label: stLabel(st), ageMs: now - firstSeen, latencyMs: m.lat != null ? m.lat : null, quote: quoteOf(rec), incidentId: inc.id, ts: now, graphSynthetic, graphNote: graphSynthetic ? SYNTH_NOTE : '',
    dna: dna ? { index: Math.round(Number(dna.index) || 0), tier: dTier || null, tierLabel: dnaTierLabel(dna), explain: dnaExplain(dna), factors: (dna.factors || []).filter(Boolean).map((f) => ({ key: str(f.key), label: str(f.label), points: Number(f.points) || 0, detail: str(f.detail) })), profile: dna.profileSummary || '', callAssumed: !!dna.callAssumed } : null,
    trustCircle: tc ? { id: tc.id, guardian: 'Ерлан (сын)', status: tc.status, message: tc.msg } : null };
  liveState.hold = { ts: now, decision, amount, client, raw: dispIoc(rec), status: st, source: rec.source || srcText(rec), fromDecoy, ageMs: info.ageMs, latencyMs: info.latencyMs, quote: info.quote, score, incidentId: inc.id, iocId: rec.id, graphSynthetic, dna: dna || null, tcId: tc ? tc.id : null };
  if (dna) logCycle('understand', 'Отклонение от обычного перевода второго клиента: индекс ' + info.dna.index + ' — ' + info.dna.tierLabel, { inc: inc.id });
  logCycle('protect', (decision === 'hold' ? 'Удержан до потери: ' : decision === 'stepup' ? 'Усиленная проверка: ' : 'Пропущен: ') + NX.fmt(amount) + ' · Сауле Д., 67 → реквизит из стоп-листа', { inc: inc.id });
  if (tc) logCycle('protect', 'Близкие: запрос на проверку — Ерлан (сын)', { inc: inc.id });
  if (!o.stay) go('overview'); else render();
  renderLive();
  const card = $('#holdCard');
  if (card && card.scrollIntoView) { try { card.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } catch (e) { /* ignore */ } }
  NX.toast(decision === 'hold' ? 'Удержан до потери' : decision === 'stepup' ? 'Усиленная проверка перевода' : 'Перевод пропущен', NX.fmt(amount) + ' · ' + client + ' → ' + dispIoc(rec) + ' · реквизит получен ' + mmss(info.ageMs) + ' назад', decision === 'hold' ? 'ok' : 'warn', decision === 'hold' ? 'shieldCheck' : 'alert');
  NX.bus.emit('second_client_tx', info);
  return info;
}
NX.BankStage = {
  focusGraphOnIoc,
  secondClientTransfer,
  openIoc: (v) => openIoc(v),
  latestIoc: () => brief(findIoc(null)),
  lastLatency: () => (B.lastIoc && B.lastIoc.lat != null ? B.lastIoc.lat : null),
  go: (v) => go(v),
  // 3-минутный показ (stage ?short=1): открыть свежий инцидент клиента (по имени) — в окне кнопка «Позвонить клиенту с официального номера»
  openIncidentFor: (client) => {
    const first = String(client || '').trim().split(/\s+/)[0] || '';
    const list = B.incidents.filter((i) => !first || String(i.client || '').indexOf(first) >= 0).sort((a, b) => (Number(b.ts) || 0) - (Number(a.ts) || 0));
    const i = list.find((x) => x.fromClient) || list[0];
    if (!i) return { ok: false, reason: 'no_incident' };
    go('incidents');
    openIncident(i.id);
    return { ok: true, id: i.id, client: i.client, live: !!(i.bankCall && i.bankCall.until > Date.now()) };
  },
  // финансовая конституция клиента глазами банка (только чтение): счётчики и последнее событие
  constitutionStats: () => {
    const s = B.cons.stats, last = B.cons.log[0] || null, prot = protNow();
    return { fired: s.fired, stopped: s.stopped, stoppedSum: s.stoppedSum, confirms: s.confirms, refused: s.refused, guardianRequests: s.guardianReq, guardianRejects: s.guardianReject, protective: !!prot, byArticle: Object.assign({}, s.byN), last: last ? { type: last.type, title: last.title, ts: last.ts, incidentId: last.incId || null } : null };
  },
  openConstitution: () => { go('overview'); openConsLog(); },
  // 3.0: Scam Chain (PREDICT + INVESTIGATE) → {chainId, nodes, hops, minutesToCashout, linkedAccounts, propagated, …}
  showChain: (v, opts) => showChain(v, opts),
  chains: () => chainsNow().map((c) => chainResult(c)),
  // Trust Circle второго клиента: ответ сына Ерлана в демо ('hold' — «Нужна проверка — удержать», 'ok' — «Всё в порядке — я рядом»)
  trustCircleRespond: (verdict, id) => tcRespond(id || null, verdict),
  trustCircle: () => B.tc.slice(0, 10).map((e) => ({ id: e.id, client: e.client, guardian: gName(e.guardian), message: e.msg, status: e.status, source: e.source, incidentId: e.incId })),
  // цикл DETECT → RECOVER: последние живые события по стадиям
  cycle: () => B.cycle.slice(0, 30).map((e) => ({ stage: e.st, text: e.t, ts: e.ts })),
  safeReturnCases: () => B.incidents.filter((i) => i.kind === 'safe_return').map((i) => ({ caseId: i.caseId, status: i.srStatus, incidentId: i.id, amount: i.amount, client: i.client })),
};

/* Расширения панели (leak-radar.js): инцидент по внешнему ключу, IOC из этой же вкладки, цикл защиты.
   make(copy|null) → поля инцидента; статус и журнал аналитика не перезаписываются, заметки — только новые (по key). */
NX.BankExt = {
  upsertIncident(extKey, make) {
    if (dead || !extKey || typeof make !== 'function') return null;
    let inc = B.incidents.find((i) => i.extKey === extKey);
    const isNew = !inc;
    const patch = make(inc ? JSON.parse(JSON.stringify(inc)) : null) || {};
    const addNotes = Array.isArray(patch.addNotes) ? patch.addNotes : [];
    delete patch.addNotes;
    // setStatus: решение расширения (например, конверт закрыт) переводит открытый инцидент в этот статус
    const setSt = STATUS[patch.setStatus] ? patch.setStatus : null;
    delete patch.setStatus;
    if (!inc) {
      inc = Object.assign({ id: NX.uid('inc'), ts: Date.now(), status: 'new', chain: [], factors: [], notes: [] }, patch, { extKey });
      B.incidents.unshift(inc);
      if (B.incidents.length > 120) B.incidents.length = 120;
    } else {
      Object.keys(patch).forEach((k) => { if (['id', 'extKey', 'status', 'notes', 'ts'].indexOf(k) < 0) inc[k] = patch[k]; });
      if (patch.reopen && (inc.status === 'resolved' || inc.status === 'false_positive')) inc.status = 'progress';
    }
    if (setSt && inc.status !== setSt && (inc.status === 'new' || inc.status === 'progress')) inc.status = setSt;
    if (!Array.isArray(inc.notes)) inc.notes = [];
    addNotes.forEach((n) => { if (n && n.key && !inc.notes.some((x) => x.key === n.key)) inc.notes.push({ ts: Number(n.ts) || Date.now(), t: String(n.t || ''), by: String(n.by || 'NEXUS · Карты для магазинов'), key: n.key }); });
    saveB();
    render();
    if (modalRefresh && NX.isModalOpen()) modalRefresh();
    return { id: inc.id, isNew };
  },
  incidentId: (extKey) => { const i = B.incidents.find((x) => x.extKey === extKey); return i ? i.id : null; },
  openIncident: (id) => { if (B.incidents.some((x) => x.id === id)) { go('incidents'); openIncident(id); return true; } return false; },
  // NX.iocs.add в этой же вкладке: шина не доставляет себе 'ioc' — узел графа и иммунитет обновляем напрямую
  ingestIocs: (p) => handleIocs(p || {}, null),
  logCycle: (st, t, ref) => logCycle(st, t, ref),
  go: (v) => go(v),
  current: () => current,
  signer: () => signer(),
};

/* ================= РОЛЬ ================= */
function renderRoleSidebar() {
  let host = $('#roleSwitch');
  if (!host) {
    const card = $('.sidebar-foot .card');
    if (card) { host = document.createElement('div'); host.id = 'roleSwitch'; host.className = 'mt-s'; card.appendChild(host); }
  }
  if (host) host.innerHTML = roleSwitchHTML();
  const nm = $('#analystName') || $('.sidebar-foot .card b');
  if (nm) nm.textContent = 'Смена №2 · ' + ROLES[roleOf()].name;
  const rl = $('#analystRole') || $('.sidebar-foot .card .small.muted');
  if (rl) rl.textContent = ROLES[roleOf()].title;
}
function setRole(k) {
  if (!ROLES[k] || k === roleOf()) return;
  B.role = k;
  audit('role_switch', 'role', ROLES[k].title, signer(k));
  renderRoleSidebar();
  renderImmunity(false);
  if (NX.Graph && NX.Graph.detected) renderRings(NX.Graph.rings);
  if (modalRefresh && NX.isModalOpen()) modalRefresh();
  NX.toast('Роль: ' + ROLES[k].title, signer(k), 'info', 'users');
}

/* ================= СБРОС ================= */
function askReset() {
  const box = bmodal('<h3>Сбросить демо?</h3><p class="small muted mt-s">Все демо-данные вернутся к исходному состоянию — и здесь, в панели банка (инциденты, стоп-лист реквизитов, журнал), и в кабинете клиента во всех открытых вкладках. Согласие на анализ звонка сохраняется.</p><div class="row wrap mt" style="justify-content:flex-end"><button type="button" class="btn" data-close>Отмена</button><button type="button" class="btn danger" id="rstGo">' + NX.icon('reset') + 'Сбросить</button></div>');
  const b = $('#rstGo', box);
  if (b) b.onclick = () => { setDead(true); clearTimeout(streamTimer); NX.resetAll(); };
}
function onRemoteReset(p) {
  if (p && p.t0 && p.t0 < PAGE_T0) return; // этот сброс уже учтён: страница загружена после него
  setDead(true);
  clearTimeout(streamTimer);
  setTimeout(() => { try { window.location.reload(); } catch (e) { /* ignore */ } }, 60);
}

/* ================= ШИНА ================= */
function onBus(msg, local) {
  if (!msg || dead) return;
  const p = msg.payload || {};
  if (msg.type === 'ioc_update') { handleIocUpdate(p, local); return; } // свои изменения тоже перерисовываем
  if (local) return;
  switch (msg.type) {
    case 'attack_start':
      liveState.attack = { client: p.client, steps: [], risk: 0, incidentId: null };
      renderLive();
      logCycle('detect', 'NEXUS Core: начата атака на клиента ' + String(p.client || ''));
      NX.toast('Начата атака на клиента', String(p.client || '') + ' · NEXUS Core отслеживает цепочку', 'high', 'alert');
      break;
    case 'attack_step':
      if (!liveState.attack) liveState.attack = { client: p.client, steps: [], risk: 0, incidentId: null };
      liveState.attack.steps.push({ i: Number(p.i) || 0, t: String(p.t || ''), amount: p.amount, score: p.score, ts: Date.now() });
      liveState.attack.risk = Math.max(liveState.attack.risk, Math.round(Number(p.risk) || 0), Math.round(Number(p.score) || 0));
      renderLive();
      if (current !== 'overview') NX.toast('Шаг атаки ' + ((Number(p.i) || 0) + 1), String(p.t || ''), (Number(p.i) || 0) >= 3 ? 'high' : 'warn');
      break;
    case 'incident':
      importInbox(false, [p]);
      if (p.demo) { if (!liveState.attack) liveState.attack = { client: p.client, steps: [], risk: Number(p.score) || 0, incidentId: null }; liveState.attack.incidentId = p.id; renderLive(); }
      break;
    case 'client_tx': ingest(clientTxRow(p)); if (current === 'overview') { renderMiniStream(false); renderKpis(false); renderAlerts(false); } break;
    case 'ioc': handleIocs(p, msg); break;
    case 'ioc_seen': handleSeen(p); break;
    case 'shield_alert': handleShieldAlert(p); break;
    case 'shield_lead': handleShieldLead(p); break;
    case 'shield_end': handleShieldEnd(p); break;
    case 'bank_call_cleared': handleBankCallCleared(p); break;
    case 'decoy_start': handleDecoyStart(p); break;
    case 'decoy_end':
    case 'decoy_stop':
      if (liveState.call) { liveState.call.decoyEnd = true; renderLive(); }
      break;
    case 'card': if (p.blocked) NX.toast('Клиент заблокировал карту', String(p.client || ''), 'warn', 'lock'); break;
    // финансовая конституция клиента (NX.Constitution в кабинете)
    case 'constitution_hit': onConsHit(p); break;
    case 'constitution_change': onConsChange(p); break;
    case 'protective_mode': onProtective(p); break;
    case 'guardian_request': onGuardianReq(p); break;
    case 'guardian_response': onGuardianResp(p); break;
    // 3.0: детектор манипуляций, «Заблокировать всё», Возврат денег, Trust Circle второго клиента
    case 'manip_update': handleManip(p); break;
    case 'emergency_shield': handleEmergency(p); break;
    case 'safe_return_case': handleSafeReturn(p); break;
    case 'safe_return_update': { // ответ из другой вкладки банка
      const inc = B.incidents.find((i) => i.kind === 'safe_return' && i.caseId === str(p.caseId));
      if (inc && SR_ST[p.status] && inc.srStatus !== p.status) { inc.srStatus = p.status; inc.status = SR_INC[p.status]; (inc.srHist = inc.srHist || []).push({ ts: Date.now(), status: p.status, by: 'другая вкладка панели', note: str(p.note) }); saveB(); render(); }
      break;
    }
    case 'trust_circle_response': {
      const e = tcResolve(str(p.id), p.verdict === 'ok' || p.verdict === 'approve' ? 'ok' : 'hold', str(p.by) || 'guardian');
      if (e) { saveB(); logCycle('protect', 'Близкие: ' + gName(e.guardian) + ' — ' + TC_ST[e.status][0], e.incId ? { inc: e.incId } : null); render(); renderLive(); }
      break;
    }
    case 'reset': onRemoteReset(p); break;
    default: break;
  }
}

/* ================= INIT ================= */
function onDocClick(e) {
  const t = e.target;
  if (!t || !t.closest) return;
  let el;
  if ((el = t.closest('[data-goto]'))) { go(el.dataset.goto); return; }
  if ((el = t.closest('[data-run-attack]'))) { runAttack(); return; }
  if ((el = t.closest('[data-tile]'))) { openTile(el.dataset.tile); return; }
  if ((el = t.closest('[data-role]'))) { setRole(el.dataset.role); return; }
  if ((el = t.closest('[data-approve]'))) { approve(el.dataset.approve); return; }
  if ((el = t.closest('[data-live-close]'))) { closeLive(el.dataset.liveClose); return; }
  if ((el = t.closest('[data-live-graph]'))) { go('graph'); if (NX.Graph && !NX.Graph.detected) runDetect(false); return; }
  if ((el = t.closest('[data-audit]'))) { openAudit(); return; }
  if ((el = t.closest('[data-cons-log]'))) { openConsLog(); return; }
  if ((el = t.closest('[data-cons]'))) { consClick(el.dataset.cons); return; }
  if ((el = t.closest('[data-cycle]'))) { openCycle(el.dataset.cycle); return; }
  if ((el = t.closest('[data-chain-detect]'))) { runDetect(false); return; }
  if ((el = t.closest('[data-chain]'))) { selectChain(el.dataset.chain, true); return; }
  if ((el = t.closest('[data-chain-node]'))) { chainNodeClick(el.dataset.chainNode); return; }
  if ((el = t.closest('[data-chain-focus]'))) { selectChain(el.dataset.chainFocus, true); const gw = $('#graphWrap'); if (gw && gw.scrollIntoView) { try { gw.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } catch (er) { /* ignore */ } } return; }
  if ((el = t.closest('[data-chain-log]'))) { openChainLog(); return; }
  if ((el = t.closest('[data-prop-check]'))) { propAction(el.dataset.propCheck, 'review'); return; }
  if ((el = t.closest('[data-prop-clear]'))) { propAction(el.dataset.propClear, 'clear'); return; }
  if ((el = t.closest('[data-prop-restore]'))) { propAction(el.dataset.propRestore, 'restore'); return; }
  if ((el = t.closest('[data-show-chain]'))) { NX.closeModal(); showChain(el.dataset.showChain); return; }
  if ((el = t.closest('[data-tc]'))) { tcRespond(el.dataset.tc, el.dataset.tcV); return; }
  if ((el = t.closest('[data-em-release]'))) { emRelease(); return; }
  if ((el = t.closest('[data-xb-check]'))) { xbCheck(el.dataset.xbCheck); return; }
  if ((el = t.closest('[data-xb-share]'))) { xbShare(el.dataset.xbShare); return; }
  if ((el = t.closest('[data-gzoom]'))) {
    if (NX.Graph) { const z = el.dataset.gzoom; if (z === 'in') NX.Graph.zoom(1.25); else if (z === 'out') NX.Graph.zoom(0.8); else NX.Graph.fit(); }
    return;
  }
  if ((el = t.closest('[data-ppr]'))) { pickPpr(Number(el.dataset.ppr)); return; }
  if ((el = t.closest('[data-ring]'))) { ringHoldStep(el.dataset.ring); return; }
  if ((el = t.closest('[data-hold]'))) { holdNodeById(el.dataset.hold); return; }
  if ((el = t.closest('[data-acc]'))) { openAccount(el.dataset.acc); return; }
  if ((el = t.closest('[data-ioc]'))) { openIoc(el.dataset.ioc); return; }
  if ((el = t.closest('[data-inc]'))) { openIncident(el.dataset.inc); return; }
  if ((el = t.closest('[data-tx]'))) { openTx(el.dataset.tx); return; }
}
function onDocKey(e) {
  if (e.key === 'Escape') { const sb = $('.sidebar'); if (sb && sb.classList.contains('open') && NX.closeSidebar) NX.closeSidebar(); return; }
  if (e.key !== 'Enter' && e.key !== ' ') return;
  const t = e.target;
  if (!t || !t.closest || t.tagName === 'BUTTON' || t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT') return;
  if (t.closest('[data-inc],[data-tx],[data-acc],[data-ioc],[data-cons],[data-cons-log]')) { e.preventDefault(); onDocClick(e); }
}
function initHoverPause() {
  [['#alerts', 'alerts'], ['#miniStream', 'mini'], ['#monBody', 'mon']].forEach((x) => {
    const el = $(x[0]); if (!el) return;
    const host = el.closest('.table-wrap') || el;
    host.addEventListener('mouseenter', () => { hoverPause[x[1]] = true; });
    // строка в фокусе с клавиатуры: поток не перерисовывается, чтобы фокус не пропал
    host.addEventListener('focusin', () => { hoverPause[x[1]] = true; });
    host.addEventListener('focusout', (ev) => { if (!host.contains(ev.relatedTarget)) hoverPause[x[1]] = false; });
    host.addEventListener('mouseleave', () => {
      hoverPause[x[1]] = false;
      if (x[1] === 'alerts' && current === 'overview') renderAlerts(true);
      else if (x[1] === 'mini' && current === 'overview') renderMiniStream(true);
      else if (x[1] === 'mon' && current === 'monitor') renderMonitor(false);
    });
  });
}
function init() {
  NX.initShell();
  $$('.nav-btn[data-view]').forEach((b) => (b.onclick = () => go(b.dataset.view)));
  document.addEventListener('click', onDocClick);
  document.addEventListener('keydown', onDocKey);
  $$('#incTabs [data-st]').forEach((b) => (b.onclick = () => setIncFilter(b.dataset.st || '', null)));
  const ik = $('#incKind'); if (ik) ik.addEventListener('change', () => setIncFilter(null, ik.value || ''));
  $$('#monChips [data-mf]').forEach((b) => (b.onclick = () => setMonFilter(b.dataset.mf)));
  const ms = $('#monSearch'); if (ms) ms.addEventListener('input', () => renderMonitor(false));
  // пилюля «опер./с» — пауза и продолжение синтетического потока
  const stg = $('#tpsPill');
  if (stg) stg.onclick = () => { setPaused(!paused); stg.setAttribute('aria-pressed', paused ? 'true' : 'false'); updateTps(); };
  const ra = $('#runAttack'); if (ra) ra.onclick = runAttack;
  const rs = $('#regenSummary'); if (rs) rs.onclick = renderSummary;
  ['#bankReset', '#bankResetM'].forEach((id) => { const br = $(id); if (br) br.onclick = askReset; });
  // на сцене (?embed=1) блок «Ещё» на «Сейчас» раскрыт: сцена прокручивает к картам для магазинов и сделкам
  if (document.documentElement.classList.contains('nx-embed')) { const nm = $('#nowMore'); if (nm) nm.open = true; }
  else if (window.innerWidth <= 900) { const cc = $('#chainCard'); if (cc) cc.open = false; }
  renderRoleSidebar();
  initHoverPause();
  initGraph();
  warmUp();
  importInbox(true);
  NX.bus.on(onBus);
  window.addEventListener('storage', (e) => {
    if (dead) return;
    if (e.key === INBOX_KEY) importInbox(false);
    // кабинет подписал новую редакцию конституции / включил защитный режим
    else if (e.key === CONS_KEY) { if (current === 'overview') { renderConsPanel(); renderKpis(true); if (liveState.cons) renderLive(); const cw = $('#consWhy'); if (cw) cw.innerHTML = consWhyHTML(); } }
  });
  { const last = B.cons.log[0]; if (last && Date.now() - last.ts <= CONS_WINDOW) liveState.cons = { client: last.client, ts: last.ts }; }
  window.addEventListener('resize', drawFlow);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) catchUp(); });
  setInterval(drawFlow, 3000);
  setInterval(() => { updateTps(); saveB(); }, 2000);
  setInterval(() => { if (!dead && current === 'overview' && !hoverPause.alerts) renderAlerts(true); }, 30000);
  const h = location.hash.slice(1);
  go(VIEWS[h] || VIEW_ALIAS[h] ? h : 'overview');
  window.addEventListener('hashchange', () => { const v = location.hash.slice(1); if ((VIEWS[v] && v !== current) || VIEW_ALIAS[v]) go(v); });
  // время «N мин назад» в Trust Circle и полосе цикла обновляется без мигания (одинаковая разметка не пишется)
  setInterval(() => { if (!dead && current === 'overview') { renderCycle(); renderTc(); } }, 30000);
  scheduleReplayCorrelation();
  updateTps();
  streamTick();
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
else init();

// импорт ESM только для чтения: другие модули меняют эти переменные через сеттеры
function setChainSel(v) { chainSel = v; }

export { chainForAccount, chainSel, chainsNow, focusGraphOnIoc, highlightChain, holdCardHTML, renderChainPanel,
  renderXbank, setChainSel };
