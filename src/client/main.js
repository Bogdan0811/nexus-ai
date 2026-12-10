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
import { clientState } from './state.js';
import { $, $$, EMBED, EXTRA_ICONS, FLAGS, NX, S, esc, factorList, levelIcon, maskAcc, safeIocs, sinceClock, srcLabel } from './base.js';
import { Consent, applyPersona, consentBox, consentGate, consentPending, persona, personaBase, renderPersonaChrome, setPersona } from './persona.js';
import { VIEWS, VIEW_ALIAS, applyLayout, current, go, initAssistant, onSecNav, refreshAll, shown, wrapSafeDeal } from './nav.js';
import { renderCorePill, renderOverview } from './home.js';
import { LLM, initChat, loadLastWhy, openWhy, rememberWhy, whySnapshot } from './banker.js';
import { initScam } from './scam.js';
import { callActive, initTransfer, renderTransfer, setCallActive, updateRisk } from './transfer.js';
import { initSecurity, killOtherSessions, protection, runDeviceCheck } from './security.js';
import { TC, guardianPush, initFamily, renderFamily, renderTcBadge, syntheticClient, tcAddressee, tcDecide, tcExternal, tcIsTransfer, tcList, tcPending, tcRound, tcSimulate, tcText, tcWard, withState } from './family.js';
import { emergencyActivate, emergencyActive, lastManip, mountEmergency, renderEmergencyChrome } from './dna.js';
import { CX, GUARD_WAIT, anchorCardHtml, cxArt, cxCtx, cxGet, cxHits, cxPending, cxPlayAnchor, cxProtective, cxResolveGuardian, cxTry } from './constitution.js';
import { constitutionAttack, cxRunCrash, cxSchedule, cxUndoWeakening, initConstitution } from './constitution-view.js';

export let inited = false;

/* ================= ДЕМО: ЗАХВАТ АККАУНТА (ATO) ================= */
let demoRunning = false;
let demoTimers = [];
let demoFail = null;
function clearDemoTimers() { demoTimers.forEach((id) => clearTimeout(id)); demoTimers = []; }
function demoLater(fn, ms) {
  const id = setTimeout(() => {
    demoTimers = demoTimers.filter((x) => x !== id);
    try { fn(); } catch (e) { if (demoFail) demoFail(e); else console.error(e); }
  }, ms);
  demoTimers.push(id);
  return id;
}
function onDemoClose() {
  clearDemoTimers();
  demoRunning = false;
  demoFail = null;
  try { NX.Core.resolveAll('demo_closed'); } catch (e) { console.error(e); }
  try { refreshAll(); } catch (e) { console.error(e); }
}
function smsPopup(text, from) {
  const el = document.createElement('div'); el.className = 'sms-pop';
  el.innerHTML = '<div class="h"><span>' + NX.icon('chat', '', 14) + ' Сообщения · ' + esc(from) + '</span><span>сейчас</span></div><div style="font-size:13px">' + esc(text) + '</div>';
  document.body.appendChild(el);
  setTimeout(() => { el.style.transition = '0.4s'; el.style.opacity = '0'; setTimeout(() => { if (el.parentNode) el.parentNode.removeChild(el); }, 400); }, 5200);
}
// Реалистичная ATO: SMS → ссылка → новое устройство → перевод со сбережений на карту → попытка поднять лимит → удержание до перевода
export function runDemo() {
  if (demoRunning && NX.isModalOpen && NX.isModalOpen()) return false;
  clearDemoTimers();
  demoRunning = true;
  try {
    const st = S();
    NX.Core.resolveAll('demo_restart'); // события прошлого прогона не участвуют в новой корреляции
    st.devices = st.devices.filter((d) => d.id !== 'd_att');
    const mule = NX.MULE_ACCOUNTS[0];
    const LINK = 'secure-bank-kz.test/cancel';
    const SMS = 'Служба безопасности банка: по вашей карте зафиксирована подозрительная операция на 249 990 ₸. Если это не вы, срочно отмените её: ' + LINK;
    const moveAmt = Math.min(1200000, Math.floor((st.user.savings || 0) / 1000) * 1000);
    const oldLimit = st.settings.transferLimit || 1000000;
    const askLimit = oldLimit < 3000000 ? 3000000 : oldLimit + 2000000;
    const planned = 1150000;
    let moveTs = 0;
    let atoAnchor = null; // настоящий результат движка на шаге смены лимита
    const steps = [
      { t: 'SMS от «службы безопасности банка»', d: 'Проверка сообщения…' },
      { t: 'Клиент перешёл по ссылке', d: 'Анализ домена…' },
      { t: 'Вход с нового устройства', d: 'Android 11 · Шымкент · признаки эмулятора' },
      { t: moveAmt ? 'Перевод ' + NX.fmt(moveAmt) + ' со сбережений на карту' : 'Перевод со сбережений на карту', d: 'Внутренний перевод между своими счетами' },
      { t: 'Попытка поднять лимит: ' + NX.fmt(oldLimit) + ' → ' + NX.fmt(askLimit), d: 'Изменение настроек безопасности' },
      { t: 'NEXUS Core: решение', d: 'Корреляция сигналов с устройства…' },
    ];
    const box = NX.modal('<div class="row between wrap gap-s"><h3>Демо: захват аккаунта в реальном времени</h3><span class="badge violet plain">синтетические данные</span></div>' +
      (EMBED ? '' : '<p class="small muted mb">Откройте <a href="bank.html" target="nexus_bank">панель банка</a> в соседней вкладке — инцидент появится там автоматически.</p>') +
      '<div class="step-list">' + steps.map((s, i) => '<div class="step" data-i="' + i + '"><div class="n">' + (i + 1) + '</div><div class="grow"><b>' + esc(s.t) + '</b><div class="small muted sd">' + esc(s.d) + '</div></div><div class="sr"></div></div>').join('') + '</div>' +
      '<div class="mt" data-demo-risk></div><div data-demo-result></div><div class="row mt" style="justify-content:flex-end"><button class="btn" type="button" data-demo-close disabled>Закрыть</button></div>',
      { locked: true, wide: true, onClose: onDemoClose });
    const alive = () => !!box && box.isConnected;
    const q = (sel) => (alive() ? box.querySelector(sel) : null);
    const setStep = (i, cls, d, right) => {
      const el = q('[data-i="' + i + '"]'); if (!el) return;
      el.className = 'step ' + cls;
      const sd = el.querySelector('.sd'); if (d && sd) sd.innerHTML = d;
      const sr = el.querySelector('.sr'); if (right != null && sr) sr.innerHTML = right;
    };
    const riskBar = () => {
      const a = NX.Core.assess();
      const el = q('[data-demo-risk]');
      if (el) el.innerHTML = '<div class="row between small"><span>Индекс риска по оценке NEXUS Core</span><b style="color:' + NX.riskColor(a.score) + '">' + a.score + '/100</b></div><div class="mt-s">' + NX.meter(a.score) + '</div>';
      renderCorePill();
      return a;
    };
    const emit = (i, extra) => NX.bus.emit('attack_step', Object.assign({ i, t: steps[i].t, client: st.user.name, risk: NX.Core.assess().score, total: steps.length }, extra || {}));
    const enableClose = () => { const c = q('[data-demo-close]'); if (c) { c.disabled = false; c.onclick = () => NX.closeModal(); } };
    demoFail = (e) => { console.error(e); enableClose(); demoRunning = false; };
    NX.bus.emit('attack_start', { client: st.user.name, scenario: 'ato_limit_change', steps: steps.length });
    riskBar();
    const T = [600, 3000, 5400, 7800, 10200, 12400];
    demoLater(() => {
      if (!alive()) return;
      setStep(0, 'on'); smsPopup(SMS, 'BANK-INFO');
      demoLater(() => {
        if (!alive()) return;
        const r = NX.scanText(SMS);
        // входящее SMS — настоящий сигнал Core (не ручная проверка)
        NX.addEvent({ type: 'sms', source: 'Проверка SMS', severity: r.level === 'low' ? 'low' : r.level, title: 'Входящее SMS: мошенничество', details: r.category + ' · индекс ' + r.score });
        setStep(0, 'done', 'Проверка SMS: <b class="danger-text">' + esc(r.category) + '</b>, индекс риска ' + r.score + '. Клиент предупреждён.', NX.badge(r.score));
        riskBar(); emit(0, { score: r.score });
      }, 1200);
    }, T[0]);
    demoLater(() => {
      if (!alive()) return;
      setStep(1, 'on');
      const u = NX.analyzeUrl(LINK);
      NX.addEvent({ type: 'link_click', source: 'Проверка ссылок', severity: 'high', title: 'Переход по фишинговой ссылке', details: u.domain + ' · индекс ' + u.score });
      demoLater(() => { setStep(1, 'done', esc(u.domain) + ': ' + u.flags.filter((f) => !f.good).slice(0, 2).map((f) => esc(f.why)).join(' · '), NX.badge(u.score)); riskBar(); emit(1, { score: u.score }); }, 700);
    }, T[1]);
    demoLater(() => {
      if (!alive()) return;
      setStep(2, 'on');
      st.devices.push({ id: 'd_att', name: 'Android 11 · Chrome (эмулятор)', kind: 'mobile', location: 'Шымкент, KZ · IP 91.***.**.12', lastSeen: Date.now(), trusted: false, attacker: true });
      NX.addEvent({ type: 'new_device', source: 'Безопасность', severity: 'high', title: 'Вход с нового устройства', details: 'Android 11 · Шымкент · 700 км от обычной геолокации' });
      demoLater(() => { const a = riskBar(); setStep(2, 'done', 'Новое устройство, другой город, признаки эмулятора; вход через 2 минуты после фишинга.', NX.badge(a.score)); emit(2, { score: a.score }); }, 700);
    }, T[2]);
    demoLater(() => {
      if (!alive()) return;
      setStep(3, 'on');
      demoLater(() => {
        if (moveAmt > 0) {
          st.user.savings -= moveAmt; st.user.balance += moveAmt; moveTs = Date.now();
          st.transactions.unshift({ id: NX.uid('tx'), ts: moveTs, category: 'Переводы', merchant: 'С накопительного счёта на карту', amount: moveAmt, type: 'internal' });
          NX.addEvent({ type: 'internal_transfer', source: 'Smart Anti-Fraud', severity: 'med', title: 'Перевод со сбережений на карту', details: NX.fmt(moveAmt) + ' · с нового устройства' });
          setStep(3, 'done', 'Перевод между своими счетами: транзакционные правила его пропускают. NEXUS отмечает подготовку к выводу денег.', '<span class="badge warn">свои счета</span>');
        } else setStep(3, 'done', 'На накопительном счёте нет средств — шаг пропущен.', '');
        riskBar(); emit(3, { amount: moveAmt, stage: 'done' });
      }, 800);
    }, T[3]);
    demoLater(() => {
      if (!alive()) return;
      setStep(4, 'on');
      NX.addEvent({ type: 'limit_change_attempt', source: 'Безопасность', severity: 'high', title: 'Попытка изменить лимит переводов', details: NX.fmt(oldLimit) + ' → ' + NX.fmt(askLimit) + ' · с нового устройства' });
      demoLater(() => {
        const a = riskBar();
        // смена лимита злоумышленником тоже проходит через Правило 24 часов (статья 7): во время атаки ослабление запрещено
        let anchor = null;
        const c = CX();
        const art = c ? cxArt(cxGet(), 'a_new_limit') || cxArt(cxGet(), 'new_recipient_limit') : null;
        if (c && art) {
          const res = cxTry('requestChange', () => c.requestChange(art.id, { params: Object.assign({}, art.params, { amount: askLimit }) }, cxCtx({ underAttack: true, by: 'new_device' })), null);
          const refused = res && (res.refused === 'call' || res.refused === 'attack') ? res.refused : null;
          // якорь выключен (применено сразу) или ушло в очередь — откатываем: возврат порога — это усиление, действует сразу
          const reverted = !refused && res && !res.refused ? cxUndoWeakening(c, art, res) : false;
          anchor = { refused: refused || false, articleN: art.n, applied: !!(res && res.applied), reverted, anchorOff: !!(res && res.applied) };
        }
        const anchorTxt = !anchor ? '<b class="danger-text">удержана для проверки</b>. '
          : anchor.refused ? '<b class="danger-text">отклонена правилом 24 часов</b> (ваше правило: во время ' + (anchor.refused === 'call' ? 'звонка' : 'атаки') + ' ослабить защиту нельзя). '
            : anchor.anchorOff ? '<b class="danger-text">Правило 24 часов выключено</b> — ослабление правила не было отклонено' + (anchor.reverted ? '; NEXUS сразу вернул прежний порог' : '; верните порог в разделе «Правила»') + '. Смену лимита удержал NEXUS Core. '
              : '<b class="danger-text">удержана для проверки</b> NEXUS Core' + (anchor.reverted ? ' (запрос на ослабление правила отменён)' : '') + '. ';
        atoAnchor = anchor;
        setStep(4, 'alert', 'Смена лимита с нового устройства через несколько минут после фишинга — ' + anchorTxt +
          'Лимит остался ' + NX.fmt(oldLimit) + '.', NX.badge(a.score));
        emit(4, { score: a.score, stage: 'alert', anchor });
      }, 900);
    }, T[4]);
    demoLater(() => {
      if (!alive()) return;
      setStep(5, 'on');
      // оценка перевода, к которому готовился злоумышленник (кратность — из факторов скоринга)
      const inp = { recipientId: null, account: mule.account, name: mule.name, amount: planned, purpose: 'Перевод на безопасный счёт' };
      const r = NX.scoreTransfer(inp);
      const a = NX.Core.assess();
      const score = Math.max(a.score, r.score);
      const ratioF = (r.factors || []).find((f) => f.key === 'amount_ratio');
      const ratioTxt = ratioF ? 'в ' + String(ratioF.ratio).replace('.', ',') + '× больше среднего перевода клиента (' + NX.fmt(ratioF.avg) + ')' : 'выше лимита ' + NX.fmt(oldLimit);
      const chain = a.parts.map((p) => ({ t: p.t, ts: p.ev.ts })).concat(
        moveTs ? [{ t: 'Перевод ' + NX.fmt(moveAmt) + ' со сбережений на карту', ts: moveTs }] : [],
        [{ t: 'Попытка поднять лимит до ' + NX.fmt(askLimit) + ' — удержана', ts: Date.now() }]);
      const inc = { id: NX.uid('inc'), ts: Date.now(), client: st.user.name, type: 'Захват аккаунта', title: 'Фишинг → новое устройство → смена лимита удержана', score, amount: planned, account: mule.account, source: 'NEXUS AI Core', status: 'new', factors: a.parts.map((p) => p.t).concat(r.factors.slice(0, 4).map((f) => f.t)), chain, demo: true };
      // явное поле для Fraud Fusion Center: какие статьи конституции сработали (без сопоставления по времени)
      const atoHits = cxHits(r).map((h) => ({ n: h.n, title: h.title || '', decision: h.decision }));
      if (atoAnchor && atoAnchor.refused && !atoHits.some((h) => h.n === 7)) atoHits.push({ n: 7, title: 'Правило 24 часов: ослабление во время атаки отклонено', decision: 'hold' });
      if (atoHits.length) inc.constitution = { hits: atoHits, decision: (r.constitution && r.constitution.decision) || 'hold' };
      NX.inbox.push(inc);
      NX.addEvent({ type: 'limit_change_held', source: 'NEXUS AI Core', severity: 'high', title: 'Атака остановлена: смена лимита удержана', details: 'Готовился перевод ' + NX.fmt(planned) + ' на дроп-счёт · индекс ' + score });
      rememberWhy(whySnapshot('demo', inp, Object.assign({}, r, { score, decision: 'block' }), {
        note: 'Удержана смена лимита ' + NX.fmt(oldLimit) + ' → ' + NX.fmt(askLimit) + ' — до перевода. Ниже — оценка перевода ' + NX.fmt(planned) + ', к которому готовился злоумышленник.',
        coreParts: a.parts.map((p) => ({ t: p.t, w: p.w })),
      }));
      setStep(5, 'alert', '<b class="danger-text">Цепочка атаки подтверждена: захват аккаунта.</b> Смена лимита удержана' + (atoAnchor && atoAnchor.refused ? ' и отклонена правилами клиента' : '') + ', инцидент передан в банк.', NX.badge(score));
      emit(5, { score, incident: inc.id, amount: planned, stage: 'alert' });
      riskBar();
      const res = q('[data-demo-result]');
      if (res) {
        res.innerHTML = '<div class="verdict high mt"><div class="vi">' + levelIcon('high', 24) + '</div><div class="grow"><h4>Остановлено на шаге смены лимита — до перевода</h4><div class="small muted">Злоумышленник готовил перевод ' + NX.fmt(planned) + ' на дроп-счёт: сумма ' + esc(ratioTxt) + '. Перевод не состоялся: NEXUS Core связал SMS, переход по ссылке и вход с нового устройства.</div></div></div>' +
          '<div class="notice mt"><b>Что добавляет NEXUS к антифроду банка:</b> сигналы с устройства клиента (SMS, клик, звонок), которых нет в транзакционном мониторинге, — и решение на 2 шага раньше, до попытки перевода.</div>' +
          '<div class="row wrap mt"><button class="btn danger" type="button" data-demo-kill>Завершить сеанс злоумышленника</button><button class="btn" type="button" data-why="last">Почему?</button>' +
          (EMBED ? '' : '<a class="btn" href="bank.html" target="nexus_bank">Инцидент в панели банка ' + NX.icon('external', { size: 14, cls: 'nx-ext' }) + '</a>') + '</div>';
        const kill = res.querySelector('[data-demo-kill]');
        if (kill) kill.onclick = () => { killOtherSessions(); NX.toast('Сеанс злоумышленника завершён', 'Устройство Android 11 отключено', 'ok'); kill.disabled = true; riskBar(); };
      }
      enableClose();
      NX.toast('Атака остановлена', 'Смена лимита удержана: ' + NX.fmt(planned) + ' не ушли на дроп-счёт', 'high', 'shield');
      refreshAll();
    }, T[5]);
    return true;
  } catch (e) {
    console.error(e);
    demoRunning = false;
    clearDemoTimers();
    try { NX.toast('Демо не запустилось', 'Ошибка перехвачена, подробности — в консоли', 'warn'); } catch (er) { /* ignore */ }
    return false;
  }
}

/* ================= СЦЕНА: ВТОРОЙ КЛИЕНТ ================= */
function pickIoc(ioc) {
  if (ioc && typeof ioc === 'object' && ioc.kind) {
    const rec = NX.iocs.find(ioc.kind, ioc.value || ioc.raw);
    return rec || { kind: ioc.kind, value: NX.normIoc(ioc.kind, ioc.value || ioc.raw), raw: ioc.raw || ioc.value };
  }
  if (typeof ioc === 'string' && ioc.trim()) {
    const p = NX.parseAccount(ioc);
    const rec = (p && NX.iocs.find(p.kind, p.value)) || NX.iocs.find(ioc);
    return rec || p || null;
  }
  const list = safeIocs().filter((r) => r.kind === 'iban' || r.kind === 'phone' || r.kind === 'card');
  const decoy = list.find((r) => (r.sources || [r.source]).some((s) => /Decoy/i.test(String(s || ''))));
  if (decoy || list[0]) return decoy || list[0];
  const m = NX.MULE_ACCOUNTS[1] || NX.MULE_ACCOUNTS[0];
  const p = m ? NX.parseAccount(m.account) : null;
  return p ? Object.assign(p, { raw: m.account, fallbackMule: true }) : null;
}
// Синтетический клиент «Сауле Д., 67, Шымкент» переводит на тот же нормализованный реквизит
function secondClient(ioc, opts) {
  const o = opts || {};
  const target = pickIoc(ioc);
  if (!target) { NX.toast('Нет реквизитов для проверки', 'Сначала получите реквизит из звонка-ловушки', 'warn'); return null; }
  const profile = { name: o.name || 'Сауле Д.', short: 'Сауле', age: o.age || 67, city: o.city || 'Шымкент', balance: 1450000 };
  const amount = o.amount || 380000;
  const account = target.raw || target.value;
  const perf = (typeof performance !== 'undefined' && performance.now) ? () => performance.now() : () => Date.now();
  const t0 = perf();
  const r = withState(syntheticClient(profile), () => NX.scoreTransfer({ amount, account, recipientId: null, purpose: '' }));
  const ms = Math.round((perf() - t0) * 10) / 10;
  const rec = target.kind && target.value ? NX.iocs.find(target.kind, target.value) : null;
  const status = rec ? NX.iocs.status(rec.kind, rec.value) : r.mule ? 'confirmed' : null;
  const firstSeen = rec ? (rec.firstSeen || rec.ts) : 0;
  const sources = rec ? (rec.sources || [rec.source]) : r.mule ? ['База дропов банка'] : [];
  const clientLabel = profile.name + ', ' + profile.age + ', ' + profile.city;
  const result = { client: clientLabel, amount, account, kind: target.kind, value: target.value, decision: r.decision, score: r.score, iocStatus: status, iocLabel: status ? NX.iocs.label(status) : '', iocSources: sources, iocFirstSeen: firstSeen || null, decisionMs: ms, synthetic: true, t0: Date.now() };
  NX.bus.emit('second_client_tx', result);
  if (o.report) {
    NX.inbox.push({ id: NX.uid('inc'), ts: Date.now(), client: clientLabel + ' (синтетический клиент)', type: 'Перевод на реквизит из стоп-листа', title: (r.decision === 'block' ? 'Удержан' : 'На проверке') + ' перевод ' + NX.fmt(amount) + ' → ' + account, score: r.score, amount, account, source: 'Smart Anti-Fraud · коллективный иммунитет', status: 'new', factors: r.factors.slice(0, 5).map((f) => f.t), chain: firstSeen ? [{ t: 'Реквизит получен: ' + sources.join(', '), ts: firstSeen }, { t: 'Попытка перевода ' + NX.fmt(amount), ts: Date.now() }] : [] });
  }
  if (o.silent) return result;
  const head = r.decision === 'block' ? 'Перевод другого клиента удержан до потери' : r.decision === 'confirm' ? 'Перевод другого клиента отправлен на усиленную проверку' : 'Перевод прошёл: реквизит не в стоп-листе';
  const lvl = r.decision === 'block' ? 'high' : r.decision === 'confirm' ? 'med' : 'low';
  NX.modal('<div class="row between wrap gap-s"><h3>' + esc(head) + '</h3><span class="badge violet plain">синтетический клиент</span></div>' +
    '<p class="small muted mt-s">' + esc(clientLabel) + ' · перевод ' + NX.fmt(amount) + ' → <span class="mono">' + esc(maskAcc(account)) + '</span></p>' +
    '<div class="verdict ' + lvl + ' mt"><div class="vi">' + levelIcon(lvl, 24) + '</div><div class="grow"><h4>Индекс риска ' + r.score + '/100</h4><div class="small muted">' +
    (status ? 'Реквизит в стоп-листе: «' + esc(NX.iocs.label(status)) + '» · источник: ' + esc(sources.map(srcLabel).join(', ')) + (firstSeen ? ' · получен ' + esc(sinceClock(firstSeen)) : '') : 'Реквизита нет в стоп-листе') +
    '</div></div></div>' +
    '<p class="small mt">Решение проверки перевода за ' + String(ms).replace('.', ',') + ' мс (замер в браузере).' + (target.fallbackMule ? ' В стоп-листе нет реквизитов из ловушки — для показа взят счёт из базы дропов.' : '') + '</p>' +
    factorList(r.factors, 4) +
    '<div class="row mt" style="justify-content:flex-end"><button class="btn primary" type="button" data-close>Понятно</button></div>', { wide: true });
  return result;
}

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

/* ================= «ЗВОНИТ НАСТОЯЩИЙ БАНК» =================
   bank.js → bus 'bank_call' {client, callId, employeeId, topic, ts, ttl}. Отметка хранится в состоянии кабинета
   (NX.state.bankCall) до ts + ttl. Защита звонка (shield.js) читает её через NX.BankCall.active():
   уровень «проверенный звонок», но просьба кода или перевода всё равно поднимает тревогу.
   Симуляция: в продукте отметка приходит с сервера банка в приложение, номер звонящего не учитывается. */
const BC_TTL_MAX = 3600; // с, верхняя граница TTL из сообщения
const BC_SIM = 'Симуляция: в продукте отметка приходит с сервера банка в приложение, номер звонящего не учитывается';
let bcTimer = null;
const firstWord = (s) => String(s || '').trim().split(/\s+/)[0].toLowerCase();
function bankCallActive() {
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
function onBankCall(p) {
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
function clearBankCall(reason, fromClient) {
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
function renderBankCall(force) {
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
const pending = [];
const whenReady = (fn) => function () { const args = arguments; if (inited) return fn.apply(null, args); pending.push(() => fn.apply(null, args)); return undefined; };

function init() {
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
