// Transaction DNA, «Почему именно сейчас» и «Меня обманули — заблокировать всё» (rescue.js).
import { $, NX, S, esc, wDot } from './base.js';
import { refreshAll } from './nav.js';
import { callActive } from './transfer.js';
import { killOtherSessions, setCardBlocked } from './security.js';
import { CX, cxGet, cxGuardian, cxTry, nameAcc } from './constitution.js';
import { cxSetStable } from './constitution-view.js';


/* ================= TRANSACTION DNA + «ПОЧЕМУ ИМЕННО СЕЙЧАС» ================= */
const DNA_TIERS = [
  { id: 'normal', from: 0, to: 29, label: 'обычная операция' },
  { id: 'check', from: 30, to: 59, label: 'доп. проверка' },
  { id: 'cooling', from: 60, to: 79, label: 'охлаждение 60 с' },
  { id: 'hold', from: 80, to: 100, label: 'удержание банком' },
];
const DNA = () => (NX.DNA && typeof NX.DNA.assess === 'function' ? NX.DNA : null);
export function emergencyActive() {
  try { if (NX.Emergency && typeof NX.Emergency.isActive === 'function') return !!NX.Emergency.isActive(); } catch (e) { /* ignore */ }
  return !!(S().emergency && S().emergency.active);
}
function weakenRecent() {
  const s = cxGet(); if (!s) return false;
  const since = Date.now() - 3600000;
  return (s.history || []).some((h) => h && (h.ts || 0) >= since && (h.kind === 'refused' || h.kind === 'weaken_requested'));
}
export function lastManip() {
  try { return NX.Shield && typeof NX.Shield.manip === 'function' ? NX.Shield.manip() : null; } catch (e) { return null; }
}
function dnaCtx(inp) {
  let scam = false;
  try { scam = NX.Core.assess().level.key === 'high'; } catch (e) { scam = false; }
  return { callActive: !!(inp ? inp.onCall : callActive), scamSignal: scam, weakenAttempt: weakenRecent(), emergency: emergencyActive() };
}
function dnaTx(inp) {
  return { amount: inp.amount, newRecipient: !inp.recipientId, recipient: inp.recipientId || inp.account || '', recipientName: inp.name || '', hour: new Date().getHours(), onCall: !!inp.onCall, thirdParty: !!inp.thirdParty };
}
export function dnaFor(inp, r) {
  if (r && r.dna && typeof r.dna === 'object') return r.dna;
  const D = DNA(); if (!D || !inp || !inp.amount) return null;
  try { return D.assess(dnaTx(inp), dnaCtx(inp)); } catch (e) { console.error('[client] DNA.assess', e); return null; }
}
export function dnaProfile() {
  if (!NX.DNA || typeof NX.DNA.profile !== 'function') return null;
  try { return NX.DNA.profile(); } catch (e) { console.error('[client] DNA.profile', e); return null; }
}
export const hh = (h) => NX.pad(((Number(h) % 24) + 24) % 24) + ':00';
function dnaTierOf(d) { return DNA_TIERS.find((t) => t.id === (d && d.tier)) || DNA_TIERS.find((t) => (d ? d.index : 0) <= t.to) || DNA_TIERS[0]; }
function dnaSafeWay(tier, g) {
  const gTxt = g && g.enabled ? 'или попросите ' + nameAcc(g.short) + ' (' + g.relation + ') подтвердить в «Близких» — тогда ждать не нужно' : 'или подключите доверенное лицо в «Правила → Близкие», чтобы оно могло подтвердить сразу';
  if (tier === 'hold') return ['Перевод будет удержан и проверен банком — деньги останутся на счёте.', 'Если перевод ваш: сотрудник перезвонит с номера на обороте карты, подтвердите операцию в этом разговоре.', 'На звонки с других номеров не отвечайте — банк не просит переводить деньги «на безопасный счёт».'];
  if (tier === 'cooling') return ['Ответьте на контрольный вопрос: кто попросил сделать перевод.', 'Подождите 60 секунд охлаждения — таймер покажет обратный отсчёт.', gTxt.charAt(0).toUpperCase() + gTxt.slice(1) + '.'];
  if (tier === 'check') return ['Перед отправкой NEXUS задаст один контрольный вопрос.', 'Если вас торопят по телефону — положите трубку и перезвоните сами.'];
  return ['Операция похожа на ваши обычные — дополнительных шагов не нужно.'];
}
function renderDna(inp, r) {
  const el = $('#trDna'); if (!el) return null;
  const D = DNA();
  const prof = dnaProfile();
  if (!D && !prof && !(r && r.dna)) { el.classList.add('hidden'); cxSetStable(el, ''); return null; }
  el.classList.remove('hidden');
  const profHtml = prof ? '<div class="dna-prof"><span class="dna-prof-l">' + NX.icon('dna', '', 16) + 'Ваш профиль</span><b>' + esc(prof.summary || '') + '</b>' +
    (prof.txCount ? '<span class="tiny muted">по ' + NX.countOf(prof.txCount, ['переводу', 'переводам', 'переводам']) + ' за последние месяцы</span>' : '') + '</div>' : '';
  const head = '<div class="card-h"><h3>«Ваш обычный перевод»</h3><span class="badge info plain">на симулированных данных</span></div>';
  if (!inp || !inp.amount) {
    cxSetStable(el, head + profHtml + '<p class="small muted mt-s">Введите сумму: NEXUS сравнит перевод с вашим обычным поведением — сумма, получатель, время, звонок — и объяснит, чем он отличается.</p>');
    return null;
  }
  const d = dnaFor(inp, r);
  if (!d) { cxSetStable(el, head + profHtml); return null; }
  const tier = dnaTierOf(d);
  const now = new Date();
  const typ = prof && prof.typical ? prof.typical : null;
  const usual = prof && Array.isArray(prof.usualHours) ? prof.usualHours : null;
  const inHours = usual ? (usual[0] <= usual[1] ? now.getHours() >= usual[0] && now.getHours() < usual[1] : now.getHours() >= usual[0] || now.getHours() < usual[1]) : true;
  const rows = [
    ['Сумма', typ ? 'обычно ' + NX.fmt(typ.p25) + ' – ' + NX.fmt(typ.p75) + ' (медиана ' + NX.fmt(typ.median) + ')' : '—', NX.fmt(inp.amount), typ ? inp.amount > typ.p75 * 1.5 : false],
    ['Получатель', prof && prof.knownRecipients != null ? NX.countOf(prof.knownRecipients, ['знакомый', 'знакомых', 'знакомых']) + ' получателя' : 'знакомые получатели', inp.recipientId ? 'знакомый: ' + (inp.name || '') : 'новый получатель', !inp.recipientId],
    ['Время', usual ? 'обычно ' + hh(usual[0]) + '–' + hh(usual[1]) : 'днём', NX.hm(Date.now()), !inHours],
    ['Звонок', 'переводы без звонка', inp.onCall ? 'идёт звонок' : 'звонка нет', !!inp.onCall],
  ];
  const cmp = '<div class="dna-cmp"><div class="dna-cmp-h"><span></span><span>Ваш профиль</span><span>Эта операция</span></div>' +
    rows.map((x) => '<div class="dna-row' + (x[3] ? ' off' : '') + '"><span class="dna-k">' + esc(x[0]) + '</span><span class="dna-p">' + esc(x[1]) + '</span><span class="dna-v">' + (x[3] ? NX.icon('alert', '', 13) : NX.icon('check', '', 13)) + esc(x[2]) + '</span></div>').join('') + '</div>';
  const fac = (d.factors || []).length ? '<ul class="reasons dna-fac">' + d.factors.map((f) => '<li><span class="ri">' + wDot(f.points || 0) + '</span><span><b>' + esc(f.label || f.key) + '</b>' + (f.detail ? '<div class="tiny muted">' + esc(f.detail) + '</div>' : '') + '</span><span class="w">+' + esc(f.points || 0) + '</span></li>').join('') + '</ul>'
    : '<p class="small muted mt-s">Отличий от вашего обычного поведения нет.</p>';
  const scale = '<div class="dna-scale" role="img" aria-label="Уровень: ' + esc(d.tierLabel || tier.label) + '">' + DNA_TIERS.map((t) => '<div class="dna-seg ' + t.id + (t.id === tier.id ? ' on' : '') + '"><span>' + t.from + '–' + t.to + '</span><b>' + esc(t.label) + '</b></div>').join('') + '</div>';
  const g = cxGuardian(cxGet());
  const safe = dnaSafeWay(tier.id, g);
  const safeHtml = tier.id === 'normal' ? '' : '<div class="dna-safe"><b>' + NX.icon('shieldCheck', '', 15) + 'Если перевод действительно ваш</b><ol>' + safe.map((x) => '<li>' + esc(x) + '</li>').join('') + '</ol></div>';
  cxSetStable(el, head + profHtml +
    '<div class="dna-top"><div><div class="small muted">Индекс отклонения от профиля</div><div class="risk-big" style="color:' + NX.riskColor(d.index || 0) + '">' + esc(d.index || 0) + '<span class="small muted" style="font-size:14px"> / 100</span></div></div><span class="cx-chip ' + (tier.id === 'hold' ? 'hold' : tier.id === 'cooling' ? 'protect' : tier.id === 'check' ? 'confirm' : 'ok') + '">' + esc(d.tierLabel || tier.label) + '</span></div>' +
    scale + cmp +
    '<h4 class="mt mb-s" style="font-size:13px">Факторы</h4>' + fac +
    '<p class="tiny muted mt-s">Итог — не простая сумма очков: сочетание «звонок + новый получатель + крупная сумма» усиливает риск сильнее, чем каждый признак по отдельности. Это индекс 0–100, а не вероятность мошенничества.</p>' + safeHtml);
  return d;
}
export function whyNowFor(inp, r, d) {
  const ctx = { amount: inp.amount, newRecipient: !inp.recipientId, recipient: inp.recipientId ? inp.name : '', callActive: !!inp.onCall, onCall: !!inp.onCall, dna: d || undefined, manip: lastManip() || undefined, weakenAttempt: weakenRecent(), emergency: emergencyActive(), tx: dnaTx(inp) };
  if (NX.Why && typeof NX.Why.explain === 'function') {
    try { const w = NX.Why.explain(ctx); if (w && Array.isArray(w.bullets)) return w; } catch (e) { console.error('[client] Why.explain', e); }
  }
  // запасной вариант без rescue.js — из тех же сигналов
  const b = [];
  const m = ctx.manip;
  if (ctx.callActive) b.push('Сейчас идёт звонок — мошенники ведут человека по телефону, пока он сам переводит деньги.');
  if (m && m.attackType && m.attackType.label && m.scenario && m.scenario.of) b.push('Разговор похож на сценарий «' + m.attackType.label + '»: совпадение ' + m.scenario.matched + ' из ' + m.scenario.of + ' стадий.');
  if (ctx.newRecipient) b.push('Получатель новый: вы ещё ни разу не переводили на этот счёт.');
  (d && d.factors || []).filter((f) => /amount|sum|hour|time/.test(String(f.key || ''))).forEach((f) => b.push((f.label || '') + (f.detail ? ': ' + f.detail : '') + '.'));
  if (ctx.weakenAttempt) b.push('За последний час была попытка ослабить защиту — так часто делают по подсказке звонящего.');
  if (ctx.emergency) b.push('Включено «Заблокировать всё»: новые переводы и получатели удерживаются.');
  return { title: 'Почему именно сейчас', bullets: b, items: null, empty: !b.length, advice: b.length ? 'Если это действительно вы — подтвердите спокойно: контрольный вопрос, пауза и при необходимости доверенное лицо. Мошенники торопят — мы нет.' : '' };
}
function renderWhyNow(inp, r, d) {
  const el = $('#trWhy'); if (!el) return;
  const risky = r && (r.decision === 'confirm' || r.decision === 'block' || (d && d.tier && d.tier !== 'normal'));
  const w = risky ? whyNowFor(inp, r, d) : null;
  if (!w || !w.bullets || !w.bullets.length) { el.classList.add('hidden'); cxSetStable(el, ''); return; }
  el.classList.remove('hidden');
  const lvlIc = { high: 'alert', med: 'info', low: 'clock' };
  const items = Array.isArray(w.items) && w.items.length ? w.items : w.bullets.map((t) => ({ text: typeof t === 'string' ? t : (t && (t.text || t.t)) || '', level: 'med', icon: 'info' }));
  cxSetStable(el, '<div class="card-h"><h3>' + NX.icon('info', '', 18) + esc(w.title || 'Почему именно сейчас') + '</h3><span class="hint">простыми словами</span></div>' +
    (w.summary ? '<p class="small">' + esc(w.summary) + '</p>' : '') +
    '<ul class="why-list">' + items.filter((i) => i.text).map((i) => '<li class="' + esc(i.level || 'med') + '">' + NX.icon(i.icon || lvlIc[i.level] || 'info', '', 15) + '<span>' + esc(i.text) + '</span></li>').join('') + '</ul>' +
    (w.advice ? '<p class="small muted mt-s">' + esc(w.advice) + '</p>' : ''));
}

/* ================= МЕНЯ ОБМАНУЛИ — ЗАБЛОКИРОВАТЬ ВСЁ + «МЕНЯ ОБМАНУЛИ» (rescue.js) ================= */
// rescue.js сам монтирует #emergencyMount, [data-emergency-mount] и #view-recover; здесь — страховка порядка
// загрузки и честное поведение, если модуль не загрузился
export function mountEmergency() {
  const E = NX.Emergency && typeof NX.Emergency.mount === 'function' ? NX.Emergency : null;
  ['#emergencyMount', '#emergencyTop'].forEach((sel) => {
    const el = $(sel); if (!el) return;
    if (!E) { el.classList.add('hidden'); return; }
    el.classList.remove('hidden');
    if (!el.firstElementChild) { try { E.mount(el, { compact: sel === '#emergencyTop' }); } catch (e) { console.error('[client] Emergency.mount', e); } }
  });
}
export function renderEmergencyChrome() {
  document.body.classList.toggle('nx-emergency', emergencyActive());
}
export function emergencyActivate(actions) {
  const E = NX.Emergency;
  if (E && typeof E.activate === 'function') {
    try { const r = E.activate(actions); refreshAll(); return r || { actions: (E.get && E.get() || {}).actions || null }; } catch (e) { console.error('[client] Emergency.activate', e); }
  }
  // без rescue.js: то же состояние, защитный режим конституции и событие шины
  const a = Object.assign({ blockNewTransfers: true, pauseRecipients: true, endSessions: true, notify: true }, actions && typeof actions === 'object' && !Array.isArray(actions) ? actions : {});
  const at = Date.now();
  S().emergency = { active: true, at, actions: a };
  const c = CX(); if (c && typeof c.enterProtective === 'function') cxTry('enterProtective', () => c.enterProtective('«Заблокировать всё»', 0));
  if (a.endSessions) killOtherSessions();
  NX.addEvent({ type: 'emergency_shield', source: 'Emergency Shield', severity: 'high', title: '«Заблокировать всё» включено', details: 'Новые переводы и получатели удерживаются · в прототипе — симуляция' });
  NX.save();
  NX.bus.emit('emergency_shield', { client: S().user.name, actions: a, at, active: true });
  refreshAll();
  return { actions: a, at };
}
export function renderRecover() {
  const el = $('#view-recover'); if (!el) return;
  const SR = NX.SafeReturn;
  if (SR && typeof SR.render === 'function') {
    if (el.firstElementChild && !el.querySelector('[data-recover-fallback]')) return; // мастер уже на месте и хранит свой шаг
    try { SR.render(el); return; } catch (e) { console.error('[client] SafeReturn.render', e); }
  }
  cxSetStable(el, '<div class="card" data-recover-fallback><div class="card-h"><h3>Если деньги уже ушли — действуйте в первые минуты</h3><span class="badge warn plain">памятка</span></div>' +
    '<ol class="memo"><li>Позвоните в банк по номеру на обороте карты и сообщите о мошеннической операции.</li><li>Заблокируйте карту — кнопка ниже.</li><li>Сохраните SMS, номера телефонов, ссылки и скриншоты переписки.</li><li>Обратитесь в полицию с заявлением.</li></ol>' +
    '<div class="row wrap mt"><button class="btn danger" type="button" data-recover-card>Заблокировать карту</button><button class="btn" type="button" data-goto="security">Безопасность</button></div>' +
    '<p class="small muted mt">Мастер заявления Safe Return не загрузился — обновите страницу. Safe Return не обещает возврат денег: он помогает быстро запустить процедуру.</p></div>');
  const b = el.querySelector('[data-recover-card]'); if (b) b.onclick = () => setCardBlocked(true);
}
