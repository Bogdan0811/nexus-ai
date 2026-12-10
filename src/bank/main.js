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

import { $, $$, B, INBOX_KEY, NX, PAGE_T0, ROLES, VIEWS, VIEW_ALIAS, audit, dead, roleOf, saveB, setDead, signer } from './state.js';
import { brief, current, findIoc, go, render } from './ioc.js';
import { catchUp, clientTxRow, hoverPause, ingest, paused, setPaused, streamTick, streamTimer, updateTps, warmUp } from './stream.js';
import { closeLive, drawFlow, handleBankCallCleared, handleDecoyStart, handleShieldAlert, handleShieldEnd,
  handleShieldLead, liveState, openTile, renderAlerts, renderKpis, renderLive, renderMiniStream, runAttack } from './overview.js';
import { CONS_KEY, CONS_WINDOW, consClick, consWhyHTML, gName, onConsChange, onConsHit, onGuardianReq, onGuardianResp,
  onProtective, openConsLog, protNow, renderConsPanel, str } from './constitution.js';
import { bmodal, openTx, renderMonitor, setMonFilter } from './monitor.js';
import { approve, handleIocUpdate, handleIocs, handleSeen, modalRefresh, openAudit, openIoc, renderImmunity,
  roleSwitchHTML, scheduleReplayCorrelation } from './intel.js';
import { holdNodeById, initGraph, pickPpr, renderRings, ringHoldStep, runDetect } from './graph.js';
import { STATUS, importInbox, openAccount, openIncident, renderSummary, setIncFilter } from './incidents.js';
import { SR_INC, SR_ST, TC_ST, emRelease, handleEmergency, handleManip, handleSafeReturn, logCycle, openCycle,
  renderCycle, renderTc, tcResolve, tcRespond } from './live.js';
import { chainNodeClick, chainResult, chainsNow, openChainLog, propAction, selectChain, showChain, xbCheck, xbShare } from './chain.js';
import { focusGraphOnIoc, secondClientTransfer } from './stage-api.js';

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
