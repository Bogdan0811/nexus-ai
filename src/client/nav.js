// Навигация: 5 разделов поверх старых видов, go()/render(), переключатель «Перевод | Покупка», плавающий ассистент.
import { $, $$, DEMO, EMBED, FULL, NX, esc, setText } from './base.js';
import { maybeAskConsentOnEntry } from './persona.js';
import { renderCorePill, renderFinance, renderOverview } from './home.js';
import { renderTransfer } from './transfer.js';
import { renderSecurity } from './security.js';
import { renderFamily } from './family.js';
import { mountEmergency, renderRecover } from './dna.js';
import { renderCxChrome } from './constitution.js';
import { renderConstitution } from './constitution-view.js';
import { runDemo } from './demos.js';
import { safe } from './boot.js';


/* ================= НАВИГАЦИЯ: 5 разделов поверх старых видов =================
   Разделы: Главная · Звонок · Платежи · Правила · Помощь. Каждый режим (старый id вида) показывает
   один или несколько блоков #view-*. Старые адреса (#transfer, #deal, #leak …) и Stage.goto(...)
   идут через ту же таблицу MODES, поэтому RPC сцены не меняются. */
const SECTIONS = {
  home: { t: 'Главная', sub: 'Счёт и защита в одном месте' },
  call: { t: 'Звонок', sub: 'NEXUS слушает звонящего и предупреждает до просьбы кода' },
  pay: { t: 'Платежи', sub: 'Перевод, покупка у частного лица и проверка сообщений' },
  rules: { t: 'Правила', sub: 'Ваши правила действуют, даже когда вас торопят по телефону' },
  help: { t: 'Помощь', sub: 'Если что-то пошло не так — действуйте отсюда' },
};
const HELP_VIEWS = ['helpsos', 'recover', 'security', 'helpmore'];
const MODES = {
  overview: { sec: 'home', views: ['overview'] },
  finance: { sec: 'home', views: ['finance'], t: 'Финансы', sub: 'Аналитика расходов (вне основного демо)' },
  shield: { sec: 'call', views: ['shield'] },
  decoy: { sec: 'call', views: ['decoy'], t: 'Робот-приманка', sub: 'Мошенник говорит с роботом банка, а не с вами' },
  transfer: { sec: 'pay', views: ['transfer'], tab: 'transfer' },
  deal: { sec: 'pay', views: ['transfer'], tab: 'deal' },
  scam: { sec: 'pay', views: ['scam'], tab: 'scam' },
  constitution: { sec: 'rules', views: ['constitution'], tab: 'constitution' },
  credit: { sec: 'rules', views: ['credit'], tab: 'credit' },
  family: { sec: 'rules', views: ['family'], tab: 'family' },
  leak: { sec: 'rules', views: ['leak'], tab: 'leak' },
  recover: { sec: 'help', views: HELP_VIEWS },
  security: { sec: 'help', views: HELP_VIEWS, focus: 'view-security' },
  banker: { sec: 'help', views: ['banker'], t: 'Спросить NEXUS', sub: 'Почему NEXUS так решил и что делать дальше' },
  voice: { sec: 'help', views: ['voice'], t: 'Голос: эксперимент', sub: 'Признаки синтеза речи — не доказательство мошенничества' },
};
const SEC_TABS = {
  pay: [['transfer', 'Перевод'], ['deal', 'Покупка у частного лица'], ['scam', 'Проверить сообщение']],
  rules: [['constitution', 'Правила'], ['credit', 'Кредиты'], ['family', 'Близкие'], ['leak', 'Карты']],
};
// finance и голос — только с ?full=1
const FULL_ONLY = { finance: 'overview', voice: 'recover' };
// старые и короткие адреса → режим
export const VIEW_ALIAS = { home: 'overview', call: 'shield', pay: 'transfer', payments: 'transfer', rules: 'constitution', credits: 'credit', cards: 'leak', help: 'recover', sos: 'recover', score: 'security', ask: 'banker' };
export const VIEWS = MODES; // совместимость: проверки «есть ли такой вид»
export let current = 'overview';
let shownViews = ['overview'];
export const shown = (v) => shownViews.indexOf(v) >= 0 || current === v;
function modeOf(view) {
  let v = VIEW_ALIAS[view] || view;
  if (!MODES[v]) v = 'overview';
  if (FULL_ONLY[v] && !FULL) v = FULL_ONLY[v];
  return v;
}
function renderSecNav() {
  const el = $('#secNav'); if (!el) return;
  const m = MODES[current];
  let tabs = SEC_TABS[m.sec];
  // на сцене (?embed=1) «Покупка у частного лица» видна только когда сцена её включила
  if (tabs && m.sec === 'pay' && EMBED && m.tab !== 'deal') tabs = tabs.filter((t) => t[0] !== 'deal');
  if (!tabs) { el.classList.add('hidden'); el.innerHTML = ''; return; }
  el.classList.remove('hidden');
  const active = m.sec === 'pay' && m.tab !== 'scam' ? (NX.SafeDeal && NX.SafeDeal.mode && NX.SafeDeal.mode() === 'deal' ? 'deal' : 'transfer') : m.tab;
  if (m.sec === 'pay' && current !== 'scam') current = active;
  const html = NX.ui && NX.ui.seg ? NX.ui.seg(tabs.map((t) => ({ id: t[0], label: t[1] })), active, { label: SECTIONS[m.sec].t })
    : '<div class="seg">' + tabs.map((t) => '<button type="button" data-seg="' + t[0] + '"' + (t[0] === active ? ' class="on"' : '') + '>' + esc(t[1]) + '</button>').join('') + '</div>';
  if (el.innerHTML !== html) el.innerHTML = html;
}
export function go(view) {
  const mode = modeOf(view);
  const m = MODES[mode];
  current = mode;
  shownViews = m.views.slice();
  $$('.view').forEach((v) => v.classList.toggle('active', shownViews.indexOf(v.id.replace(/^view-/, '')) >= 0));
  document.body.setAttribute('data-sec', m.sec);
  $$('.nav-btn[data-sec]').forEach((b) => { const on = b.dataset.sec === m.sec; b.classList.toggle('active', on); if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
  setText('#viewTitle', m.t || SECTIONS[m.sec].t);
  setText('#viewSub', m.sub || SECTIONS[m.sec].sub);
  // «Платежи → Перевод» — обычный перевод; «Покупка» — безопасная сделка (safe-deal.js)
  if (NX.SafeDeal && typeof NX.SafeDeal.setMode === 'function' && (mode === 'transfer' || mode === 'deal')) {
    try { sdSetMode(mode === 'deal' ? 'deal' : 'normal'); } catch (e) { console.error('[client] SafeDeal.setMode', e); }
  }
  renderSecNav();
  setTimeout(() => safe('secnav', renderSecNav), 0); // safe-deal.js может сразу после go() включить «Покупку»
  const hash = view === 'deal' ? 'deal' : mode;
  try { if (window.location.hash !== '#' + hash) window.history.replaceState(null, '', '#' + hash); } catch (e) { /* ignore */ }
  if (NX.closeSidebar) NX.closeSidebar();
  try { window.scrollTo(0, 0); } catch (e) { /* ignore */ }
  render(mode);
  updateFab();
  if (m.focus) setTimeout(() => { const f = document.getElementById(m.focus); if (f && f.scrollIntoView) { try { f.scrollIntoView({ block: 'start' }); } catch (e) { /* ignore */ } } }, 30);
  if (mode === 'banker' && !EMBED) setTimeout(() => { const ci = $('#chatInput'); if (ci) ci.focus(); }, 50);
  if (mode === 'shield') maybeAskConsentOnEntry();
  return mode;
}
// обёртка над NX.SafeDeal.setMode: переключатель «Перевод | Покупка» в #secNav остаётся в согласии с модулем
let sdRawSetMode = null;
function sdSetMode(m) { const f = sdRawSetMode || (NX.SafeDeal && NX.SafeDeal.setMode); return f ? f(m) : 'normal'; }
export function wrapSafeDeal() {
  const SD = NX.SafeDeal;
  if (!SD || typeof SD.setMode !== 'function' || SD.setMode._nx) return;
  sdRawSetMode = SD.setMode;
  const w = function (m) {
    const r = sdRawSetMode(m);
    if (MODES[current] && MODES[current].sec === 'pay' && current !== 'scam') {
      current = r === 'deal' ? 'deal' : 'transfer'; renderSecNav();
      // адрес следует за режимом: после перезагрузки #deal снова откроет «Покупку»
      try { if (window.location.hash !== '#' + current) window.history.replaceState(null, '', '#' + current); } catch (e) { /* ignore */ }
    }
    return r;
  };
  w._nx = true;
  SD.setMode = w;
}
export function onSecNav(e) {
  const b = e.target && e.target.closest ? e.target.closest('#secNav [data-seg]') : null;
  if (!b) return;
  e.preventDefault();
  go(b.getAttribute('data-seg'));
}

function render(mode) {
  const map = { overview: renderOverview, transfer: renderTransfer, security: renderSecurity, family: renderFamily, constitution: renderConstitution, recover: renderRecover,
    leak: () => { if (NX.LeakRadar) NX.LeakRadar.renderClient($('#view-leak')); }, helpsos: mountEmergency,
    credit: () => { if (NX.CreditLock) NX.CreditLock.renderClient($('#view-credit')); } };
  if (FULL) map.finance = renderFinance;
  const views = (MODES[mode] && MODES[mode].views) || [mode];
  views.forEach((v) => { try { if (map[v]) map[v](); } catch (e) { console.error('[client] render ' + v, e); } });
  renderCorePill();
  try { renderCxChrome(); } catch (e) { console.error('[client] constitution chrome', e); }
}
export function refreshAll() { render(current); }

export function applyLayout() {
  // одна вкладка банка вместо новой на каждый клик
  $$('a[href^="bank.html"]').forEach((a) => { if (!a.target || a.target === '_blank') a.target = 'nexus_bank'; });
  // демо-кнопки — только с ?demo=1 (сцена вызывает NX.Stage.runDemoCore)
  const demoBtn = $('#demoBtn');
  if (demoBtn) {
    if (DEMO) demoBtn.onclick = () => { if (NX.closeSidebar) NX.closeSidebar(); runDemo(); };
    else demoBtn.classList.add('hidden');
  }
  $$('[data-demo-run]').forEach((b) => { if (DEMO) b.onclick = () => runDemo(); else b.classList.add('hidden'); });
  // шапка: «демо-данные» (поповер «Что работает в прототипе») и SOS
  const ht = $('#honestyTagMount');
  if (ht && NX.ui && typeof NX.ui.honestyTag === 'function') ht.innerHTML = NX.ui.honestyTag('демо-данные');
  const sos = $('#sosBtn');
  if (sos) sos.onclick = () => {
    go('recover');
    setTimeout(() => { const m = $('#emergencyMount'); const b = m && m.querySelector('button'); if (m && m.scrollIntoView) { try { m.scrollIntoView({ block: 'start' }); } catch (e) { /* ignore */ } } if (b) { try { b.focus({ preventScroll: true }); } catch (e) { /* ignore */ } } }, 40);
  };
}

/* ---------- плавающий ассистент (AI-банкир) ---------- */
// AI-банкир вынесен из главного сценария в «Дополнительные модули»: плавающей кнопки больше нет
// (если её вернут в разметку — она продолжит работать)
export function initAssistant() {
  const fab = $('#assistantFab');
  if (!fab) return;
  fab.onclick = () => go('banker');
  updateFab();
}
function updateFab() { const f = $('#assistantFab'); if (f) f.classList.toggle('hidden', shown('banker')); }
