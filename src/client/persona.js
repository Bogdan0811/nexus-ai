// Персона (mom — клиентка, которой звонят) и согласие на анализ звонка (NX.Consent).
import { $, EMBED, MOM, NX, S, initials } from './base.js';
import { refreshAll, shown } from './nav.js';
import { renderSecurity } from './security.js';
import { inited } from './main.js';

export let persona = 'self';
export let personaBase = null; // сохранённые имя/короткое имя владельца кабинета
export function applyPersona() {
  const u = S() && S().user;
  if (!u || persona !== 'mom') return;
  if (u.name !== MOM.name) { personaBase = { name: u.name, short: u.short }; u.name = MOM.name; u.short = MOM.short; }
}
function restorePersona() {
  const u = S() && S().user;
  if (u && personaBase && u.name === MOM.name) { u.name = personaBase.name; u.short = personaBase.short; }
  personaBase = null;
}
export function renderPersonaChrome() {
  const u = S().user;
  const av = $('#avatar');
  if (av) { av.textContent = initials(u.name); av.title = persona === 'mom' ? MOM.label : u.name; }
  const sub = $('.sidebar .brand-sub');
  if (sub) sub.textContent = persona === 'mom' ? 'Кабинет клиента · ' + MOM.label : 'Кабинет клиента';
  try { document.title = 'NEXUS AI — Кабинет клиента' + (persona === 'mom' ? ' · ' + MOM.short : ''); } catch (e) { /* ignore */ }
  if (document.body) document.body.classList.toggle('nx-persona-mom', persona === 'mom');
}
export function setPersona(p, silent) {
  const next = p === 'mom' ? 'mom' : 'self';
  if (next !== persona) {
    if (next === 'mom') { persona = 'mom'; applyPersona(); } else { restorePersona(); persona = 'self'; }
    if (!silent) NX.bus.emit('persona', { persona, client: S().user.name });
  }
  // доверенное лицо и сообщение по умолчанию в конституции зависят от персоны
  try { if (NX.Constitution && typeof NX.Constitution.setPersona === 'function') NX.Constitution.setPersona(persona); } catch (e) { console.error('[client] constitution.setPersona', e); }
  renderPersonaChrome();
  if (inited) refreshAll();
  return persona;
}

/* ================= СОГЛАСИЕ НА АНАЛИЗ ЗВОНКА ================= */
const CONSENT_KEY = (NX && NX.KEYS && NX.KEYS.consent) || 'nexus_ai_consent';
const CONSENT_ASKED = 'nexus_ai_consent_asked';
let memConsent = false;
export let consentPending = null;
export let consentBox = null; // открытое окно согласия (если есть)
export const Consent = {
  has() { let v = null; try { v = window.localStorage.getItem(CONSENT_KEY); } catch (e) { v = null; } return !!v || memConsent; },
  grant(by) {
    memConsent = true;
    try { window.localStorage.setItem(CONSENT_KEY, '1'); } catch (e) { /* ignore */ }
    NX.bus.emit('consent', { granted: true, by: by || 'client' });
    // согласие дано (сценой, автопилотом или кнопкой) — открытое окно согласия закрывается, ожидающий ask() получает true
    if (consentPending && consentBox && consentBox.isConnected) { try { NX.closeModal(); } catch (e) { /* ignore */ } }
    if (shown('security')) renderSecurity();
    return true;
  },
  revoke() {
    memConsent = false;
    try { window.localStorage.removeItem(CONSENT_KEY); } catch (e) { /* ignore */ }
    try { if (NX.Shield && typeof NX.Shield.stop === 'function') NX.Shield.stop('Анализ звонка выключен'); } catch (e) { /* ignore */ }
    NX.bus.emit('consent', { granted: false });
    if (shown('security')) renderSecurity();
    return false;
  },
  // Promise<boolean>: показывает экран согласия (один раз на запрос)
  ask() {
    if (Consent.has()) return Promise.resolve(true);
    if (consentPending) return consentPending;
    try { window.sessionStorage.setItem(CONSENT_ASKED, '1'); } catch (e) { /* ignore */ }
    consentPending = new Promise((resolve) => {
      let granted = false;
      const box = NX.modal('<div class="row gap-s"><span style="color:var(--accent-ink)">' + NX.icon('shieldCheck', '', 28) + '</span><h3>Защита звонка: согласие на анализ разговора</h3></div>' +
        '<p class="small muted mt-s">NEXUS распознаёт сценарий мошенника по речи звонящего и предупреждает до просьбы кода.</p>' +
        '<ul class="reasons mt">' +
        '<li><span class="ri">' + NX.icon('info', '', 14) + '</span><span>В прототипе речь распознаёт облачный сервис браузера (Web Speech API в Chrome / Edge). В продукте — распознавание на устройстве.</span></li>' +
        '<li><span class="ri">' + NX.icon('lock', '', 14) + '</span><span>Аудио не сохраняется, текст разговора не уходит в банк.</span></li>' +
        '<li><span class="ri">' + NX.icon('building', '', 14) + '</span><span>В банк передаются только индекс риска и реквизиты, которые назвал звонящий.</span></li>' +
        '<li><span class="ri">' + NX.icon('reset', '', 14) + '</span><span>Анализ можно выключить в любой момент в разделе «Помощь → Проверка защиты».</span></li>' +
        '</ul><div class="row wrap mt" style="justify-content:flex-end"><button class="btn" type="button" data-close>Не сейчас</button><button class="btn primary" type="button" data-consent-yes>Согласен, включить защиту</button></div>',
        { onClose: () => { consentPending = null; consentBox = null; resolve(granted || Consent.has()); } });
      consentBox = box || null;
      const yes = box && box.querySelector('[data-consent-yes]');
      if (yes) yes.onclick = () => {
        granted = true;
        Consent.grant('client'); // закрывает окно согласия
        NX.toast('Защита звонка включена', 'Анализ звонка разрешён — выключить можно в «Безопасности»', 'ok');
        if (box.isConnected) NX.closeModal();
      };
    });
    return consentPending;
  },
  require(fn) {
    if (Consent.has()) { if (typeof fn === 'function') fn(); return Promise.resolve(true); }
    return Consent.ask().then((ok) => { if (ok && typeof fn === 'function') fn(); return ok; });
  },
};
// кнопки микрофона без согласия сначала показывают экран согласия
const CONSENT_GATED = '#shieldMic, [data-needs-consent]';
export function consentGate(e) {
  const t = e.target;
  const b = t && t.closest ? t.closest(CONSENT_GATED) : null;
  if (!b || b.disabled || Consent.has()) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  Consent.ask().then((ok) => { if (ok && b.isConnected && !b.disabled) b.click(); });
}
export function maybeAskConsentOnEntry() {
  if (EMBED) return; // на сцене (?embed=1) согласие даёт ведущий или автопилот — окно не перекрывает телефон
  if (Consent.has()) return;
  let asked = false;
  try { asked = !!window.sessionStorage.getItem(CONSENT_ASKED); } catch (e) { asked = false; }
  if (asked) return;
  setTimeout(() => { if (shown('shield') && !Consent.has() && !(NX.isModalOpen && NX.isModalOpen())) Consent.ask(); }, 200);
}
