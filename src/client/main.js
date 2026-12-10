/* =====================================================================
   NEXUS AI — клиентский кабинет
   - навигация 3.0: Обзор · Защита (звонок, Проверить, Перевод, Конституция,
     Семья · «Близкие», Безопасность) · Помощь («Меня обманули», rescue.js) ·
     Дополнительные модули (NEXUS Decoy, AI-банкир, VoiceGuard — эксперимент);
     «Финансы» — только с ?full=1
   - «Ваш обычный перевод» и «Почему именно сейчас» в переводе, охлаждение 60 с,
     «Близкие» (запрос на проверку без реквизитов), «Защищённость N/100»
   - «Почему?»: объяснение каждого удержанного перевода и тревоги из факторов
   - согласие на анализ звонка, псевдонимизированный контекст для LLM
   - NX.Stage — API для stage.html (iframe.contentWindow.NX.Stage)
   Все данные синтетические. Инновации в банкинге и кибербезопасность · концепт команды, не продукт банка-организатора.
   ===================================================================== */
'use strict'; // модули и так строгие; директива сохраняет строгий режим в собранном IIFE
import { EXTRA_ICONS, NX, S } from './base.js';
import { Consent, persona, personaBase, setPersona } from './persona.js';
import { current, go, refreshAll, shown } from './nav.js';
import './home.js';
import { LLM, openWhy } from './banker.js';
import './scam.js';
import { callActive, setCallActive } from './transfer.js';
import { protection } from './security.js';
import { guardianPush, tcAddressee, tcDecide, tcExternal, tcIsTransfer, tcList, tcPending, tcRound, tcSimulate, tcText, tcWard } from './family.js';
import { emergencyActivate, emergencyActive, lastManip } from './dna.js';
import { GUARD_WAIT, anchorCardHtml, cxGet, cxPending, cxProtective, cxResolveGuardian } from './constitution.js';
import { constitutionAttack, cxRunCrash } from './constitution-view.js';
import { demoRunning, runDemo, secondClient } from './demos.js';
import { BC_SIM, bankCallActive, clearBankCall } from './bank-call.js';
import { init, inited, whenReady } from './boot.js';

// без NX (core.js не загрузился) кабинет не запускается — как `if (!NX) return;` в прежнем IIFE
if (NX) {
  NX.page = 'client';
  (function extendIcons() {
    const base = NX.icon;
    if (typeof base !== 'function' || base._cx) return;
    const known = new Set(NX.ICONS || []);
    const f = function (name, cls, size) {
      if (known.has(name) || !EXTRA_ICONS[name]) return base(name, cls, size);
      return '<svg class="' + (cls || '') + '"' + (size ? ' width="' + size + '" height="' + size + '"' : '') + ' viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + EXTRA_ICONS[name] + '</svg>';
    };
    f._cx = true;
    NX.icon = f;
    NX.ICONS = (NX.ICONS || []).concat(Object.keys(EXTRA_ICONS).filter((k) => !known.has(k)));
  })();
  NX.go = go;
  // safe-deal.js: перерисовать текущий вид после возврата из конверта;
  // statusProviders — строки статуса «Главной» от модулей (P4 «Не стань дропом», P5 «Кредитный замок»):
  // функция → { kind: 'calm'|'warn'|'danger', text, link: { text, goto } } или null
  NX.ClientUI = { refresh: () => refreshAll(), statusProviders: [], go: (v) => go(v), current: () => current, shown: (v) => shown(v) };
  // персона живёт только в памяти: в хранилище всегда пишется исходный владелец
  const coreSave = NX.save;
  NX.save = function () {
    const u = NX.state && NX.state.user;
    if (persona !== 'mom' || !personaBase || !u) return coreSave.apply(NX, arguments);
    const cur = { name: u.name, short: u.short };
    u.name = personaBase.name; u.short = personaBase.short;
    try { return coreSave.apply(NX, arguments); } finally { u.name = cur.name; u.short = cur.short; }
  };
  NX.Consent = Consent;
  NX.openWhy = openWhy;
  NX.protection = protection;
  NX.cxAnchorCard = anchorCardHtml;
  document.addEventListener('click', (e) => { const t = e.target; if (t && t.closest && t.closest('[data-bc-end]')) { e.preventDefault(); clearBankCall('Вы отметили, что звонок закончился', true); } });
  NX.BankCall = {
    active: () => { const b = bankCallActive(); return b ? Object.assign({}, b) : null; },
    clear: () => clearBankCall('', true),
    SIM: BC_SIM,
  };

  // API для stage.html (вызывается через iframe.contentWindow.NX.Stage)
  // для client-phone.js: запросы «Близкие» на настоящий телефон (QR)
  NX.ClientTC = {
    list: () => tcList().map((it) => ({ id: it.id, status: it.status, self: !!tcAddressee(it).self, amountText: tcRound(it.amount) || '', isTx: tcIsTransfer(it), ward: (tcWard(it) || {}).short || '' })),
    decide: (id, v) => tcDecide(id, v),
    persona: () => persona,
  };
  NX.Stage = {
    version: 1,
    runDemoCore: whenReady(() => runDemo()),
    secondClient: whenReady((ioc, opts) => secondClient(ioc, opts)),
    openWhy: whenReady((ref) => openWhy(ref)),
    setPersona: whenReady((p) => setPersona(p)),
    goto: whenReady((view) => go(view)),
    setCallActive: whenReady((on) => setCallActive(on, 'stage')),
    guardianPush: whenReady((p) => guardianPush(p || {})),
    consent: (granted) => (granted === false ? Consent.revoke() : Consent.grant('stage')),
    // мошенник по телефону уговаривает ослабить статью 1 → Правило 24 часов отказывает, всплывает «Голос из спокойного времени», опекуну уходит запрос
    constitutionAttack: (opts) => (inited ? constitutionAttack(opts) : { refused: false, articleN: 1, anchorShown: false, error: 'not_ready' }),
    // ответить за доверенное лицо (пульт сцены): verdict 'approve' | 'reject'; без id — на последний открытый запрос
    guardianRespond: (verdict, id) => {
      const key = id || Object.keys(GUARD_WAIT).pop();
      if (!key) return false;
      cxResolveGuardian(key, verdict === 'approve' ? 'approve' : 'reject', 'stage');
      return true;
    },
    crashTest: whenReady(() => cxRunCrash()),
    // «Заблокировать всё» в кабинете (все меры по умолчанию) → {actions, at}
    emergency: (actions) => {
      if (!inited) return { actions: null, error: 'not_ready' };
      go('overview');
      const r = emergencyActivate(actions);
      return { actions: (r && r.actions) || (S().emergency && S().emergency.actions) || null, at: (r && r.at) || (S().emergency && S().emergency.at) || Date.now(), active: emergencyActive() };
    },
    // последний результат NX.Manip по текущему/последнему звонку (shield.js) или null
    manip: () => lastManip(),
    // «Близкие»: запрос доверенному лицу. Без opts — демо для текущей персоны; с opts.ward — входящий запрос
    // другого клиента (например, { ward: 'Сауле Д., 67', wardDat: 'Сауле', guardian: 'Ерлан', relation: 'сын', amount: 380000 })
    trustCircle: (opts) => {
      if (!inited) return null;
      const o = opts || {};
      const id = o.ward ? tcExternal(Object.assign({ simulated: true }, o), true) : tcSimulate(o);
      if (o.show !== false && !shown('family')) go('family');
      const it = id ? tcList().find((x) => x.id === id) : null;
      return it ? { id, text: tcText(it), status: it.status } : null;
    },
    trustCircleRespond: (verdict, id) => {
      const key = id || ((tcList().find((x) => x.status === 'pending') || {}).id);
      return key ? tcDecide(key, verdict === 'approve' ? 'approve' : 'reject') : false;
    },
    status: () => {
      const s = cxGet();
      return { page: 'client', ready: inited, view: current, persona, demoRunning, consent: Consent.has(), llm: LLM.ok, callActive,
        emergency: emergencyActive(), trustCircle: { pending: tcPending() }, protection: (() => { try { return protection().score; } catch (e) { return null; } })(),
        constitution: s ? { version: s.version, articles: (s.articles || []).length, protective: !!cxProtective(s), pending: cxPending(s).length } : null };
    },
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
}
