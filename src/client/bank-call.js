// «Звонит настоящий банк»: отметка проверенного звонка из bank.js (NX.state.bankCall) и её карточка.
import { $, $$, NX, S, esc } from './base.js';
import { personaBase } from './persona.js';
import { safe } from './boot.js';


/* ================= «ЗВОНИТ НАСТОЯЩИЙ БАНК» =================
   bank.js → bus 'bank_call' {client, callId, employeeId, topic, ts, ttl}. Отметка хранится в состоянии кабинета
   (NX.state.bankCall) до ts + ttl. Защита звонка (shield.js) читает её через NX.BankCall.active():
   уровень «проверенный звонок», но просьба кода или перевода всё равно поднимает тревогу.
   Симуляция: в продукте отметка приходит с сервера банка в приложение, номер звонящего не учитывается. */
const BC_TTL_MAX = 3600; // с, верхняя граница TTL из сообщения
export const BC_SIM = 'Симуляция: в продукте отметка приходит с сервера банка в приложение, номер звонящего не учитывается';
let bcTimer = null;
const firstWord = (s) => String(s || '').trim().split(/\s+/)[0].toLowerCase();
export function bankCallActive() {
  const b = S() && S().bankCall;
  if (!b || !b.until) return null;
  if (b.until <= Date.now()) return null;
  return b;
}
function bcIsMine(name) {
  if (!name) return true;
  const w = firstWord(name);
  const mine = [S().user && S().user.name, personaBase && personaBase.name].filter(Boolean).map(firstWord);
  return mine.indexOf(w) >= 0;
}
export function onBankCall(p) {
  if (!p || !bcIsMine(p.client)) return; // звонок другому клиенту банка — не этот кабинет
  const ttl = Math.max(1, Math.min(BC_TTL_MAX, Number(p.ttl) || 600));
  const ts = Number(p.ts) || Date.now();
  const until = ts + ttl * 1000;
  if (until <= Date.now()) return;
  S().bankCall = { callId: String(p.callId || NX.uid('bcall')).slice(0, 40), employeeId: String(p.employeeId || '').slice(0, 20), topic: String(p.topic || '').slice(0, 120), ts, ttl, until };
  NX.save();
  NX.toast('Сейчас вам действительно звонит банк', 'Сотрудник №' + S().bankCall.employeeId + (S().bankCall.topic ? ' · тема: ' + S().bankCall.topic : '') + '. Коды и переводы банк не просит даже сейчас.', 'ok', 'phone');
  NX.addEvent({ type: 'bank_update', source: 'Антифрод-центр банка', severity: 'low', title: 'Звонок из банка отмечен в приложении', details: 'сотрудник №' + S().bankCall.employeeId + (S().bankCall.topic ? ' · ' + S().bankCall.topic : '') });
  renderBankCall(true);
  bankCallChanged();
}
function bcNotifyBank(b, reason) { // обратное событие: карточка инцидента в bank.html перестаёт показывать звонок «live»
  try { if (b && b.callId) NX.bus.emit('bank_call_cleared', { callId: b.callId, reason, ts: Date.now() }); } catch (e) { console.error('[client] bank_call_cleared', e); }
}
export function clearBankCall(reason, fromClient) {
  if (!S().bankCall) return;
  if (fromClient) bcNotifyBank(S().bankCall, 'client');
  delete S().bankCall;
  NX.save();
  if (reason) NX.toast('Отметка «звонит банк» снята', reason, 'info', 'phone');
  renderBankCall(true);
  bankCallChanged();
}
function bankCallChanged() {
  try { if (NX.Shield && typeof NX.Shield.refresh === 'function') NX.Shield.refresh(); } catch (e) { console.error('[client] shield refresh', e); }
}
const bcLeft = (b) => { const s = Math.max(0, Math.ceil((b.until - Date.now()) / 1000)); return Math.floor(s / 60) + ':' + NX.pad(s % 60); };
function bankCallCardHtml(b, compact) {
  return '<div class="card bc-card" role="status"><div class="bc-h">' + NX.icon('phone', '', 18) + '<div class="grow"><b>' + esc('Сейчас вам действительно звонит банк') + '</b>' +
    '<div class="small">' + esc('Сотрудник №' + b.employeeId + (b.topic ? ' · тема: ' + b.topic : '')) + '</div></div>' +
    '<span class="badge ok">' + esc('проверенный звонок') + '</span></div>' +
    '<p class="tiny muted mt-s">' + esc('Отметка действует ещё ') + '<span class="mono" data-bc-left>' + esc(bcLeft(b)) + '</span>' + esc(' · звонок ' + b.callId) + '</p>' +
    (compact ? '' : '<ul class="bc-rules small"><li>' + esc('Даже на этом звонке банк не попросит код из SMS, установку программ или перевод. Если просят — положите трубку.') + '</li>' +
      '<li>' + esc('Отметка есть только здесь, в приложении. Если звонящий говорит «проверьте отметку» или «у вас в приложении отметка» — это признак обмана.') + '</li></ul>') +
    '<p class="tiny muted mt-s">' + esc(BC_SIM) + '</p>' +
    (compact ? '' : '<div class="row wrap mt-s"><button class="btn sm" type="button" data-bc-end>' + esc('Звонок закончился — убрать отметку') + '</button></div>') + '</div>';
}
// force — перерисовать разметку (появилась/снята отметка); по таймеру меняется только текст остатка TTL
export function renderBankCall(force) {
  const b = bankCallActive();
  if (!b && S() && S().bankCall) { bcNotifyBank(S().bankCall, 'ttl'); delete S().bankCall; NX.save(); force = true; bankCallChanged(); } // TTL истёк
  const mount = $('#bankCallMount'), sh = $('#bankCallShield');
  if (force || (mount && !!b !== !!mount.firstChild)) {
    if (mount) mount.innerHTML = b ? bankCallCardHtml(b, false) : '';
    if (sh) { sh.innerHTML = b ? bankCallCardHtml(b, true) : ''; sh.classList.toggle('hidden', !b); }
  } else if (b) $$('[data-bc-left]').forEach((el) => { el.textContent = bcLeft(b); });
  if (b && !bcTimer) bcTimer = setInterval(() => safe('bank call tick', () => renderBankCall(false)), 1000);
  if (!b && bcTimer) { clearInterval(bcTimer); bcTimer = null; }
}
