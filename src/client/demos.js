// Демо: захват аккаунта (ATO) и сцена «второй клиент».
import { EMBED, NX, S, esc, factorList, levelIcon, maskAcc, safeIocs, sinceClock, srcLabel } from './base.js';
import { refreshAll } from './nav.js';
import { renderCorePill } from './home.js';
import { rememberWhy, whySnapshot } from './banker.js';
import { killOtherSessions } from './security.js';
import { syntheticClient, withState } from './family.js';
import { CX, cxArt, cxCtx, cxGet, cxHits, cxTry } from './constitution.js';
import { cxUndoWeakening } from './constitution-view.js';


/* ================= ДЕМО: ЗАХВАТ АККАУНТА (ATO) ================= */
export let demoRunning = false;
let demoTimers = [];
let demoFail = null;
export function clearDemoTimers() { demoTimers.forEach((id) => clearTimeout(id)); demoTimers = []; }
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
export function secondClient(ioc, opts) {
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
