// Шина, хранилище, привязка шапки и инициализация init(); готовность для NX.Stage (whenReady).
import { clientState } from './state.js';
import { $, $$, FLAGS, NX, S } from './base.js';
import { Consent, applyPersona, consentBox, consentGate, consentPending, persona, personaBase, renderPersonaChrome, setPersona } from './persona.js';
import { VIEWS, VIEW_ALIAS, applyLayout, current, go, initAssistant, onSecNav, refreshAll, shown, wrapSafeDeal } from './nav.js';
import { renderCorePill, renderOverview } from './home.js';
import { initChat, loadLastWhy, openWhy } from './banker.js';
import { initScam } from './scam.js';
import { initTransfer, renderTransfer, setCallActive, updateRisk } from './transfer.js';
import { initSecurity, killOtherSessions, runDeviceCheck } from './security.js';
import { TC, guardianPush, initFamily, renderFamily, renderTcBadge, tcExternal } from './family.js';
import { mountEmergency, renderEmergencyChrome } from './dna.js';
import { GUARD_WAIT, cxPlayAnchor } from './constitution.js';
import { cxSchedule, initConstitution } from './constitution-view.js';
import { clearDemoTimers } from './demos.js';
import { clearBankCall, onBankCall, renderBankCall } from './bank-call.js';

export let inited = false;

/* ================= ШИНА, ХРАНИЛИЩЕ, ИНИЦИАЛИЗАЦИЯ ================= */
let reloading = false;
function onBus(msg, local) {
  if (!msg) return;
  const p = msg.payload || {};
  if (msg.type === 'reset') {
    if (local) { reloading = true; return; } // свою перезагрузку планирует NX.resetAll
    if (reloading) return;
    reloading = true;
    clearDemoTimers();
    ['Decoy', 'Shield'].forEach((k) => { try { if (NX[k] && typeof NX[k].stop === 'function') NX[k].stop(); } catch (e) { /* ignore */ } });
    try { NX.closeModal(); } catch (e) { /* ignore */ }
    // NX.resetAll чистит sessionStorage только своей вкладки — убираем наши ключи (последнее «Почему?», «согласие уже спрашивали»)
    clientState.lastHeld = null;
    try {
      const ss = window.sessionStorage, ks = [];
      for (let i = 0; i < ss.length; i++) { const k = ss.key(i); if (k && k.indexOf('nexus_ai_') === 0) ks.push(k); }
      ks.forEach((k) => ss.removeItem(k));
    } catch (e) { /* ignore */ }
    setTimeout(() => { try { window.location.reload(); } catch (e) { /* ignore */ } }, 60);
    return;
  }
  // конституция: ответ доверенного лица (из демо-кнопки, со сцены или из другой вкладки) и изменения из других вкладок
  if (msg.type === 'guardian_response' && p.id && GUARD_WAIT[p.id]) GUARD_WAIT[p.id](p.verdict === 'approve' ? 'approve' : 'reject');
  if (!local && /^(constitution_change|protective_mode|guardian_request|guardian_response)$/.test(msg.type)) cxSchedule();
  // «Близкие»: запросы и ответы (свои — из конституции, чужие — из другой вкладки или со сцены)
  if (msg.type === 'guardian_request' || msg.type === 'guardian_response' || msg.type === 'trust_circle_request') {
    // запрос второго клиента (Сауле Д. → сын Ерлан) из банка/сцены относится к другому кабинету — здесь не показываем
    if (!local && !p.secondClient && (msg.type === 'trust_circle_request' || (msg.type === 'guardian_request' && p.ward))) {
      const me = String((personaBase || S().user || {}).name || '').split(' ')[0];
      tcExternal(p, !!(me && String(p.guardian || '').split(' ')[0] === me));
    }
    if (msg.type === 'guardian_response' && !local && p.id) { const x = TC.ext.find((y) => y.id === p.id) || TC.local.find((y) => y.id === p.id); if (x && x.status === 'pending') { x.status = p.verdict === 'approve' ? 'approve' : 'reject'; x.resolvedAt = Date.now(); } }
    setTimeout(() => { if (shown('family')) renderFamily(); renderTcBadge(); }, 90);
  }
  if (msg.type === 'emergency_shield' || msg.type === 'safe_return_case') setTimeout(() => safe('emergency refresh', () => { renderEmergencyChrome(); if (shown('transfer')) updateRisk(); else if (shown('overview')) renderOverview(); }), 60);
  if (local) {
    if (msg.type === 'shield_alert') {
      setCallActive(true, 'shield');
      renderCorePill();
      if (persona === 'mom') guardianPush({ score: p.score, category: p.category, quote: p.quote });
    }
    if (msg.type === 'shield_end' || msg.type === 'shield_stop' || msg.type === 'call_end') setCallActive(false, 'shield');
    return;
  }
  if (msg.type === 'incident_update') {
    const txt = { progress: 'взят в работу аналитиком', resolved: 'подтверждено мошенничество — меры приняты', false_positive: 'признан ложным срабатыванием', blocked: 'получатель удержан для проверки банком' }[p.status] || p.status;
    NX.toast('Банк: инцидент ' + txt, p.note || p.title || '', p.status === 'false_positive' ? 'info' : 'ok', 'building');
    NX.addEvent({ type: 'bank_update', source: 'Антифрод-центр банка', severity: 'low', title: 'Обновление по инциденту', details: txt });
    refreshAll();
  }
  if (msg.type === 'bank_message') NX.toast('Сообщение от банка', p.text || '', 'info', 'building');
  if (msg.type === 'bank_call') safe('bank_call', () => onBankCall(p));
  if (msg.type === 'bank_call_end') safe('bank_call_end', () => { const b = S().bankCall; if (b && (!p.callId || p.callId === b.callId)) clearBankCall('Банк завершил звонок'); });
  // согласие дали в другой вкладке/на сцене — закрываем своё открытое окно согласия (ask() вернёт true)
  if (msg.type === 'consent' && p.granted && consentPending && consentBox && consentBox.isConnected && Consent.has()) { try { NX.closeModal(); } catch (e) { /* ignore */ } }
  if (msg.type === 'call_state') setCallActive(!!p.active, 'bus');
  if (msg.type === 'ioc' || msg.type === 'ioc_update') { if (shown('transfer')) renderTransfer(); }
}
function onStorage(e) {
  if (!e || e.key !== ((NX.KEYS && NX.KEYS.state) || 'nexus_ai_state_v1')) return;
  if (reloading || (NX.isResetting && NX.isResetting())) return;
  NX.reloadState();
  applyPersona();
  refreshAll();
  safe('bank call', () => renderBankCall(true));
}
function onDocClick(e) {
  const t = e.target;
  if (!t || !t.closest) return;
  const pl = t.closest('[data-cx-play]');
  if (pl) { e.preventDefault(); cxPlayAnchor(pl); return; }
  const w = t.closest('[data-why]');
  if (w) { e.preventDefault(); openWhy(w.getAttribute('data-why') || 'last'); return; }
  const g = t.closest('[data-goto]');
  if (g) go(g.getAttribute('data-goto'));
}
function bindChrome() {
  const rb = $('#resetBtn');
  if (rb) rb.onclick = () => { if (window.confirm('Сбросить все демо-данные к исходному состоянию?')) NX.resetAll(); };
  const dc = $('#devCheckBtn'); if (dc) dc.onclick = () => runDeviceCheck(false);
  const ks = $('#killSessions'); if (ks) ks.onclick = () => { const n = killOtherSessions(); NX.toast('Готово', n ? 'Завершено: ' + NX.countOf(n, ['сеанс', 'сеанса', 'сеансов']) : 'Других недоверенных сеансов нет', 'ok'); };
}
export function safe(name, fn) { try { fn(); } catch (e) { console.error('[client] ' + name, e); } }
const pending = [];
export const whenReady = (fn) => function () { const args = arguments; if (inited) return fn.apply(null, args); pending.push(() => fn.apply(null, args)); return undefined; };

export function init() {
  loadLastWhy();
  safe('shell', () => NX.initShell());
  safe('nav', () => $$('.nav-btn[data-view]').forEach((b) => (b.onclick = () => go(b.dataset.view))));
  document.addEventListener('click', consentGate, true);
  document.addEventListener('click', onDocClick);
  document.addEventListener('click', onSecNav);
  safe('safe deal', wrapSafeDeal);
  safe('layout', applyLayout);
  safe('persona', () => { if (FLAGS.persona === 'mom') setPersona('mom', true); else renderPersonaChrome(); });
  safe('chrome', bindChrome);
  safe('chat', initChat);
  safe('scam', initScam);
  safe('transfer', initTransfer);
  safe('family', initFamily);
  safe('security', initSecurity);
  safe('constitution', initConstitution);
  safe('assistant', initAssistant);
  NX.bus.on(onBus);
  window.addEventListener('storage', onStorage);
  safe('emergency', mountEmergency);
  safe('bank call', () => renderBankCall(true));
  const h = window.location.hash.slice(1);
  safe('go', () => go(VIEWS[h] || VIEW_ALIAS[h] ? h : 'overview'));
  window.addEventListener('hashchange', () => { const v = window.location.hash.slice(1); if ((VIEWS[v] || VIEW_ALIAS[v]) && v !== current) go(v); });
  setInterval(() => { safe('tick', () => { if (shown('overview')) renderOverview(); renderCorePill(); }); }, 15000);
  NX.save();
  inited = true;
  pending.splice(0).forEach((f) => safe('stage', f));
}
