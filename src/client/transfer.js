// Перевод / Smart Anti-Fraud: единая панель результата (NX.scoreTransfer), охлаждение, удержанный перевод.
import { clientState } from './state.js';
import { $, $$, NX, S, esc, factorList, iocNotice, levelIcon, maskAcc, safeIocs, setText, srcLabel, toggleHidden } from './base.js';
import { shown } from './nav.js';
import { renderCorePill } from './home.js';
import { openWhy, rememberWhy, whySnapshot } from './banker.js';
import { TC, renderTc, tcRound, tcText, tcWard } from './family.js';
import { dnaFor, dnaProfile, emergencyActive, hh, whyNowFor } from './dna.js';
import { CX, anchorLineHtml, bankFactors, bindGuardianBlock, cxArt, cxGet, cxGuardian, cxHits, cxHitsHtml, cxIsProtHit, cxProtective, cxRequestGuardian, cxTry, guardianBlockHtml, nameAcc } from './constitution.js';
import { cxSchedule, cxSetStable, syncCxCall } from './constitution-view.js';


/* ================= ПЕРЕВОД / SMART ANTI-FRAUD ================= */
export let callActive = false; // «SDK: обнаружен активный звонок»
export function setCallActive(on, src, own) {
  if (!own) clientState.cxAttackCall = false; // звонок включил/выключил кто-то другой — он больше не «наш»
  callActive = !!on;
  const cb = $('#trCall');
  if (cb) { cb.checked = callActive; cb.dataset.sdk = callActive ? '1' : ''; }
  renderCallChip();
  syncCxCall(); // флаг «активный звонок» → правило 24 часов (статьи 6 и 7)
  if (shown('transfer')) updateRisk();
  if (src !== 'bus') NX.bus.emit('call_state', { active: callActive, source: src || 'sdk', client: S().user.name });
  return callActive;
}
// вместо флажка разработчика: автоматическая метка «Идёт звонок» + маленькая демо-ссылка
function renderCallChip() {
  const el = $('#trCallChip'); if (!el) return;
  cxSetStable(el, callActive
    ? '<span class="chip tr-call-on">' + NX.icon('phone', '', 14) + 'Идёт звонок</span><button type="button" class="link-btn tiny" data-tr-call="off">демо: звонок закончился</button>'
    : '<button type="button" class="link-btn tiny" data-tr-call="on">демо: отметить звонок</button>');
}
export function initTransfer() {
  const sel = $('#trRecipient'); if (!sel) return;
  sel.innerHTML = NX.KNOWN_RECIPIENTS.map((r) => '<option value="' + esc(r.id) + '">' + esc(r.name) + ' · ' + esc(r.account) + '</option>').join('') + '<option value="new">Новый получатель…</option>';
  renderCallChip();
  const chip = $('#trCallChip');
  if (chip) chip.addEventListener('click', (e) => { const b = e.target.closest ? e.target.closest('[data-tr-call]') : null; if (b) setCallActive(b.getAttribute('data-tr-call') === 'on', 'demo'); });
  // новая сумма или получатель — панель задержанного перевода уступает место новой оценке
  ['#trRecipient', '#trAccount', '#trAmount'].forEach((id) => { const el = $(id); if (el) el.addEventListener('input', () => { heldPanel = null; }); });
  ['#trRecipient', '#trAccount', '#trAmount', '#trPurpose', '#trCall', '#trThird'].forEach((id) => { const el = $(id); if (el) { el.addEventListener('input', updateRisk); el.addEventListener('change', updateRisk); } });
  const am = $('#trAmount'); if (am) am.addEventListener('input', (e) => { const d = e.target.value.replace(/\D/g, ''); e.target.value = d ? NX.num(+d) : ''; });
  const form = $('#trForm'); if (form) form.onsubmit = (e) => { e.preventDefault(); submitTransfer(); };
}
function renderHints() {
  const box = $('#trMuleHints'); if (!box) return;
  const chips = NX.MULE_ACCOUNTS.slice(0, 2).map((m) => ({ acc: m.account, label: maskAcc(m.account), title: 'База дропов банка (синтетические данные)' }));
  const act = safeIocs().filter((r) => r.kind === 'iban' || r.kind === 'phone' || r.kind === 'card')[0];
  if (act) {
    const stt = NX.iocs.status(act.kind, act.value) || act.status;
    chips.push({ acc: act.raw || act.value, label: maskAcc(act.raw || act.value) + ' · ' + NX.iocs.label(stt), title: 'Реквизит из стоп-листа: ' + (act.sources || [act.source]).map(srcLabel).join(', ') });
  }
  cxSetStable(box, '<span class="tiny muted">Тест (синтетические реквизиты):</span>' + chips.map((c) => '<button type="button" class="chip" data-acc="' + esc(c.acc) + '" title="' + esc(c.title) + '">' + esc(c.label) + '</button>').join(''));
  $$('.chip', box).forEach((c) => (c.onclick = () => { const a = $('#trAccount'); if (a) a.value = c.dataset.acc; heldPanel = null; updateRisk(); }));
}
export function prefillTransfer(rid, amount) {
  const sel = $('#trRecipient'); if (sel) sel.value = rid;
  const am = $('#trAmount'); if (am) am.value = NX.num(amount);
  heldPanel = null;
  if (NX.SafeDeal) NX.SafeDeal.setMode('normal');
  renderTransfer();
}
function trInput() {
  const sel = $('#trRecipient');
  const rid = sel ? sel.value : 'new';
  const rc = NX.KNOWN_RECIPIENTS.find((r) => r.id === rid);
  const acc = ($('#trAccount') || { value: '' }).value;
  const cb = $('#trCall'), th = $('#trThird');
  return {
    recipientId: rc ? rc.id : null, account: rc ? rc.account : acc, name: rc ? rc.name : acc,
    amount: +((($('#trAmount') || { value: '' }).value || '').replace(/\D/g, '') || 0),
    purpose: ($('#trPurpose') || { value: '' }).value, onCall: cb ? cb.checked : callActive, thirdParty: th ? th.checked : false,
  };
}
export function renderTransfer() {
  setText('#trBalance', NX.fmt(S().user.balance));
  renderHints();
  updateRisk();
  if (NX.SafeDeal) NX.SafeDeal.renderClient();
}
export const DEC_VIEW = {
  allow: { lvl: 'low', title: 'Перевод можно выполнить', sub: 'Перевод похож на ваши обычные.' },
  confirm: { lvl: 'med', title: 'Нужно короткое подтверждение', sub: 'NEXUS задаст один вопрос и сделает паузу.' },
  block: { lvl: 'high', title: 'Перевод будет задержан', sub: 'Деньги останутся на счёте, пока операцию не подтвердят в звонке с банком.' },
};
// пауза перед переводом «confirm»: 15 с с периодом охлаждения, иначе короткая 3 с (см. confirmTransfer)
function coolingSecs() { return S().settings && S().settings.coolingPeriod ? 15 : 3; }
function confirmSub() {
  return S().settings && S().settings.coolingPeriod
    ? 'NEXUS задаст один вопрос и сделает паузу (в демо — ' + coolingSecs() + ' с).'
    : 'NEXUS задаст один вопрос и сделает короткую паузу ' + coolingSecs() + ' с.';
}
/* ---------- одна панель результата: единственный индекс (NX.scoreTransfer) и единственное
   «обычный перевод» (медиана профиля dna.js). Блок профиля даёт только причины, своего индекса у него нет. ---------- */
function usualAmount() { const p = dnaProfile(); return p && p.typical && p.typical.median ? p.typical.median : null; }
function usualLine() { const u = usualAmount(); return u ? 'Ваш обычный перевод: ' + NX.fmt(u) : ''; }
// факторы в простых словах; сумму сравниваем только с медианой профиля (один источник)
function plainFactor(f) {
  if (f && (f.key === 'amount_ratio' || (/сумм/i.test(String(f.t || '')) && /обычн|₸|тыс/i.test(String(f.d || ''))))) { const u = usualAmount(); return { t: 'Сумма намного больше обычной', d: u ? 'Ваш обычный перевод — ' + NX.fmt(u) : '' }; }
  return { t: f.t, d: f.d || '' };
}
// один факт — одна строка: факторы индекса и факторы профиля dna.js об одном и том же (звонок, новый
// получатель, сумма, время, остаток) схлопываются; остаётся фактор индекса (NX.scoreTransfer), профиль — запасной
const FACTOR_TOPIC = {
  core_call: 'signal', core_scam: 'signal', dna_scam_signal: 'signal',
  on_call: 'on_call', dna_call: 'on_call',
  new_recipient: 'new', dna_new_recipient: 'new',
  amount_ratio: 'amount', dna_amount: 'amount',
  night: 'hour', dna_hour: 'hour',
  half_balance: 'balance', dna_balance_share: 'balance',
  emergency: 'emergency', emergency_confirm: 'emergency', dna_emergency: 'emergency',
};
function dedupeFactors(list) {
  const seen = {};
  const ordered = (list || []).slice().sort((a, b) => ((a.dna ? 1 : 0) - (b.dna ? 1 : 0)) || ((b.w || 0) - (a.w || 0)));
  const out = ordered.filter((f) => { const k = FACTOR_TOPIC[f && f.key]; if (!k) return true; if (seen[k]) return false; seen[k] = true; return true; });
  return out.sort((a, b) => (b.w || 0) - (a.w || 0));
}
function topReasons(r, inp, d, max) {
  const out = [];
  const push = (t) => { if (t && out.indexOf(t) < 0 && out.length < (max || 3)) out.push(t); };
  const kept = dedupeFactors(bankFactors(r.factors));
  kept.forEach((f) => push(plainFactor(f).t));
  const topics = kept.map((f) => FACTOR_TOPIC[f.key]).filter(Boolean);
  (d && d.factors || []).forEach((f) => { const k = FACTOR_TOPIC['dna_' + f.key]; if (!k || topics.indexOf(k) < 0) push(f.label || ''); });
  return out;
}
function ruleNames(hits) { const n = (hits || []).map((h) => (cxIsProtHit(h) ? 'Защитный режим' : h.title || '')).filter((x, i, a) => x && a.indexOf(x) === i); return n.length > 3 ? n.slice(0, 3).concat(['и ещё ' + (n.length - 3)]) : n; }
function dnaDetailsHtml(inp, d) {
  const prof = dnaProfile();
  const u = usualAmount();
  const usual = prof && Array.isArray(prof.usualHours) ? prof.usualHours : null;
  const now = new Date();
  const inHours = usual ? (usual[0] <= usual[1] ? now.getHours() >= usual[0] && now.getHours() < usual[1] : now.getHours() >= usual[0] || now.getHours() < usual[1]) : true;
  const rows = [
    ['Сумма', u ? 'обычно ' + NX.fmt(u) : '—', NX.fmt(inp.amount), u ? inp.amount > u * 2 : false],
    ['Получатель', 'знакомые', inp.recipientId ? 'знакомый: ' + (inp.name || '') : 'новый', !inp.recipientId],
    ['Время', usual ? hh(usual[0]) + '–' + hh(usual[1]) : 'днём', NX.hm(Date.now()), !inHours],
    ['Звонок', 'без звонка', inp.onCall ? 'идёт звонок' : 'звонка нет', !!inp.onCall],
  ];
  return '<h4 class="mt-s mb-s small">Сравнение с вашими обычными переводами</h4><div class="dna-cmp"><div class="dna-cmp-h"><span></span><span>Обычно</span><span>Сейчас</span></div>' +
    rows.map((x) => '<div class="dna-row' + (x[3] ? ' off' : '') + '"><span class="dna-k">' + esc(x[0]) + '</span><span class="dna-p">' + esc(x[1]) + '</span><span class="dna-v">' + (x[3] ? NX.icon('alert', '', 13) : NX.icon('check', '', 13)) + esc(x[2]) + '</span></div>').join('') + '</div>';
}
function riskDetailsHtml(inp, r, d, extra) {
  const fl = dedupeFactors(bankFactors(r.factors));
  // шкала — те же пороги, по которым решает NX.scoreTransfer (core.js byScore: от 30 — подтверждение, от 60 — задержка)
  const bands = [[0, 29, 'пропустить'], [30, 59, 'спросить подтверждение'], [60, 100, 'задержать']];
  const band = bands.find((b) => r.score <= b[1]) || bands[bands.length - 1];
  const byRule = r.decision === 'block' && r.score < 60;
  const scale = '<div class="dna-scale three" role="img" aria-label="Шкала риска">' + bands.map((b) => '<div class="dna-seg ' + (b[0] >= 60 ? 'hold' : b[0] >= 30 ? 'cooling' : 'normal') + (b === band ? ' on' : '') + '"><span>' + b[0] + '–' + b[1] + '</span><b>' + esc(b[2]) + '</b></div>').join('') + '</div>' +
    (byRule ? '<p class="tiny muted mt-s">' + esc('Перевод задержан вашим правилом, хотя индекс сам по себе задержки не требовал.') + '</p>' : '');
  const why = (() => { try { const w = whyNowFor(inp, r, d); const b = (w && w.bullets || [])[0]; return typeof b === 'string' ? b : b && (b.text || b.t) || ''; } catch (e) { return ''; } })();
  return (NX.ui && NX.ui.details ? NX.ui.details :
    (b) => '<details class="more"><summary>Подробнее</summary><div class="more-b">' + b + '</div></details>')(
    '<div class="row between small"><span>Индекс риска перевода</span><b class="mono">' + esc(r.score) + ' из 100</b></div>' + scale +
    dnaDetailsHtml(inp, d) +
    (fl.length ? '<h4 class="mt-s mb-s small">Факторы</h4>' + factorList(fl.map((f) => Object.assign({}, f, plainFactor(f))).filter((f, i, arr) => arr.findIndex((x) => x.t === f.t) === i)) : '') +
    (r.ioc ? iocNotice(r.ioc) : '') +
    (why ? '<p class="small mt-s"><b>Почему сейчас:</b> ' + esc(why) + '</p>' : '') +
    (extra || '') +
    '<p class="tiny muted mt-s">Индекс 0–100 — оценка NEXUS, а не вероятность мошенничества. Профиль переводов — на синтетических данных. <button type="button" class="link-btn" data-why="last">Почему NEXUS так решил</button></p>');
}
let heldPanel = null; // { html, gid } — панель задержанного перевода остаётся, пока клиент её не закрыл
/* общий стоп-лист на сервере (stoplist-remote.js): номер нового получателя проверяется и там.
   Ответ сервера кладётся в локальный кэш, после чего оценка перерисовывается; без сети — работаем по кэшу. */
let remoteAcc = '', remoteTimer = 0;
function remoteRecheck(acc) {
  if (!NX.remoteStop || !acc || acc === remoteAcc) return;
  remoteAcc = acc;
  clearTimeout(remoteTimer);
  remoteTimer = setTimeout(() => {
    NX.remoteStop.ensure(acc).then((res) => {
      const cur = ($('#trAccount') || { value: '' }).value.trim();
      if (cur === acc && res.some((x) => x.entry)) updateRisk();
    });
  }, 400);
}
export function updateRisk() {
  const sel = $('#trRecipient'); if (!sel) return;
  const isNew = sel.value === 'new';
  if (isNew) remoteRecheck(($('#trAccount') || { value: '' }).value.trim());
  toggleHidden('#trAccountWrap', !isNew);
  toggleHidden('#trMuleHints', !isNew);
  const box = $('#trRisk'); if (!box) return;
  const sub = $('#trForm [type="submit"]');
  if (sub) sub.classList.toggle('primary', !heldPanel); // одна главная кнопка: при задержанном переводе — «Отменить перевод»
  if (heldPanel) return; // панель задержанного перевода не перерисовываем — в ней кнопки доверенного лица
  const inp = trInput();
  const em = emergencyActive();
  const newOpt = sel.querySelector('option[value="new"]');
  if (newOpt) newOpt.textContent = em ? 'Новый получатель — приостановлено' : 'Новый получатель…';
  const emNote = em ? '<div class="notice warn mb">' + NX.icon('shield', '', 14) + ' <b>Включено «Заблокировать всё».</b> Новым получателям переводы задерживаются. Снять можно только с подтверждением близкого или банка.</div>' : '';
  if (!inp.amount) {
    const u = usualLine();
    cxSetStable(box, emNote + '<div class="empty"><div style="color:var(--muted)">' + NX.icon('send', '', 36) + '</div><b>Введите сумму</b><p class="small mt-s">До отправки NEXUS сравнит перевод с вашими обычными и проверит получателя.' + (u ? ' ' + esc(u) + '.' : '') + '</p></div>');
    return;
  }
  const r = NX.scoreTransfer(inp);
  const d = dnaFor(inp, r);
  const dec = DEC_VIEW[r.decision] || DEC_VIEW.allow;
  const hits = cxHits(r);
  const constHold = hits.some((x) => x.decision === 'hold' || x.decision === 'protect');
  const coolS = coolingFor(r, inp);
  const decTitle = r.decision === 'block' && constHold ? 'Перевод задержат ваши правила' : r.decision === 'confirm' && coolS >= 60 ? 'Пауза ' + coolS + ' секунд перед переводом' : dec.title;
  const decSub = dec === DEC_VIEW.confirm ? (coolS >= 60 ? 'Перевод сильно отличается от ваших обычных. Ответьте на вопрос и подождите ' + coolS + ' с — или попросите близкого подтвердить.' : confirmSub()) : r.decision === 'block' && constHold ? 'Это правило вы установили сами. Деньги не уйдут, пока ситуацию не проверят.' : dec.sub;
  const rw = NX.ui && NX.ui.riskWord ? NX.ui.riskWord(r.score) : { html: esc(NX.level(r.score).label) };
  const reasons = topReasons(r, inp, d, 3);
  const rules = ruleNames(hits);
  const prot = cxProtective(cxGet());
  let h = emNote + '<div class="row between"><h3>Проверка перевода</h3><span class="small">Риск: ' + rw.html + '</span></div>' +
    '<div class="verdict ' + dec.lvl + ' mt-s"><div class="vi">' + levelIcon(dec.lvl, 24) + '</div><div><h4>' + esc(decTitle) + '</h4><div class="small muted">' + esc(decSub) + '</div></div></div>';
  if (r.decision !== 'allow' && reasons.length) h += '<ul class="call-reasons mt-s">' + reasons.map((x) => '<li>' + esc(x) + '</li>').join('') + '</ul>';
  else h += '<p class="small muted mt-s">' + esc(usualLine() || 'Получатель известен, сумма обычная для вас.') + '</p>';
  if (rules.length) h += '<p class="small mt-s"><b>Сработали ваши правила:</b> ' + esc(rules.join(', ')) + '</p>';
  if (prot) h += '<div class="notice warn mt-s">' + NX.icon('shield', '', 14) + ' Включён защитный режим: новые получатели — только после проверки.</div>';
  h += riskDetailsHtml(inp, r, d);
  cxSetStable(box, h);
}
// пауза перед переводом: 60 с при уровне DNA «охлаждение» (r.cooling от core.js или собственная оценка DNA)
function coolingFor(r, inp) {
  if (r && r.cooling && Number(r.cooling.seconds) > 0) return Number(r.cooling.seconds);
  const d = (r && r.dna) || (inp ? dnaFor(inp, r) : null);
  if (d && d.tier === 'cooling') return 60;
  return coolingSecs();
}
let remoteBusy = false;
function submitTransfer(remoteDone) {
  const inp = trInput();
  if (!inp.amount) return NX.toast('Укажите сумму', '', 'warn');
  if (!inp.recipientId && String(inp.account).trim().length < 6) return NX.toast('Укажите получателя', 'Номер телефона, карты или IBAN', 'warn');
  // новый получатель: сначала общий стоп-лист на сервере (не дольше 2,5 с), затем прежняя проверка по кэшу
  if (!remoteDone && !inp.recipientId && NX.remoteStop) {
    if (remoteBusy) return;
    remoteBusy = true;
    const sub = $('#trForm [type="submit"]'); if (sub) sub.disabled = true;
    NX.remoteStop.ensure(inp.account).then((res) => {
      if (res.some((x) => x.entry === undefined)) NX.addEvent({ type: 'stoplist_offline', source: 'Общий стоп-лист', severity: 'low', title: 'Сервер стоп-листа недоступен', details: 'Получатель проверен по локальному кэшу этого устройства' });
    }).finally(() => { remoteBusy = false; if (sub) sub.disabled = false; submitTransfer(true); });
    return;
  }
  if (S().user.cardBlocked) return NX.toast('Карта заблокирована', 'Разблокируйте её в разделе «Помощь → Проверка защиты»', 'warn');
  if (inp.amount > S().user.balance) return NX.toast('Недостаточно средств', 'Баланс: ' + NX.fmt(S().user.balance), 'warn');
  // «Не стань дропом»: пересылка только что пришедших чужих денег — пауза и лист выхода из схемы (mule-exit.js)
  try { if (NX.MuleExit && NX.MuleExit.interceptTransfer(inp)) return; } catch (e) { console.error('[client] MuleExit', e); }
  const r = NX.scoreTransfer(inp);
  // «Заблокировать всё»: новым получателям — только удержание (если core.js этого ещё не сделал)
  if (emergencyActive() && !inp.recipientId && r.decision !== 'block') {
    r.decision = 'block';
    r.factors.unshift({ w: 0, rule: true, key: 'rule_emergency', t: 'Правило: включено «Заблокировать всё»', d: 'Переводы новым получателям удерживаются для проверки, пока защиту не снимут доверенное лицо или банк' });
  }
  // сработали статьи конституции: движок шлёт constitution_hit, включает защитный режим и отправляет запрос доверенному лицу
  const c = CX();
  const rep = c && typeof c.reportTransfer === 'function' && cxHits(r).length ? cxTry('reportTransfer', () => c.reportTransfer(r, inp), null) : null;
  if (r.decision === 'allow') return completeTransfer(inp, r);
  if (r.decision === 'confirm') return confirmTransfer(inp, r);
  blockTransfer(inp, r, null, rep);
}
function completeTransfer(inp, r) {
  const st = S();
  st.user.balance -= inp.amount;
  st.transactions.unshift({ id: NX.uid('tx'), ts: Date.now(), category: 'Переводы', merchant: inp.name || inp.account, amount: -inp.amount, type: 'transfer', recipient: inp.recipientId, risk: r.score, dnaTier: r.dna && r.dna.tier ? r.dna.tier : undefined });
  NX.addEvent({ type: 'transfer', source: 'Smart Anti-Fraud', severity: 'low', title: 'Перевод выполнен', details: NX.fmt(inp.amount) + ' → ' + (inp.name || inp.account) + ' · индекс ' + r.score });
  NX.bus.emit('client_tx', { amount: inp.amount, to: inp.name || inp.account, score: r.score, decision: r.decision, status: 'ok', client: st.user.name, t0: Date.now() });
  NX.toast('Перевод выполнен', NX.fmt(inp.amount) + ' → ' + (inp.name || inp.account), 'ok');
  ['#trAmount', '#trPurpose'].forEach((id) => { const el = $(id); if (el) el.value = ''; });
  const cb = $('#trCall'); if (cb) cb.checked = callActive;
  const th = $('#trThird'); if (th) th.checked = false;
  renderTransfer();
}
let confirmIv = null;
function confirmTransfer(inp, r) {
  clearInterval(confirmIv); confirmIv = null;
  const secs = coolingFor(r, inp);
  const dnaCool = secs >= 60;
  const cooling = dnaCool || !!(S().settings && S().settings.coolingPeriod);
  if (dnaCool) return coolingSheet(inp, r, secs);
  const hits = cxHits(r);
  const head = !hits.length ? 'Подтвердите перевод'
    : cxIsProtHit(hits[0]) ? 'Действует защитный режим'
      : 'Сработало ваше правило «' + (hits[0].title || 'правило') + '»';
  const intro = hits.length
    ? 'Вы сами решили, что такие переводы требуют дополнительной проверки. Ответьте честно — это защитит ваши деньги.'
    : 'NEXUS заметил необычное. Ответьте честно — это защитит ваши деньги.';
  const box = NX.modal('<h3>' + esc(head) + '</h3><p class="muted small">' + esc(intro) + '</p>' +
    cxHitsHtml(hits) + (hits.length ? '<div class="mt-s"></div>' : '') +
    factorList(bankFactors(r.factors), 3) +
    '<div class="field mt"><label for="cfWho">Кто попросил вас сделать этот перевод?</label><select class="input" id="cfWho"><option value="me">Никто, это моё решение</option><option value="friend">Знакомый / родственник лично</option><option value="bank">Звонил сотрудник банка / полиции</option><option value="online">Человек из интернета / мессенджера</option></select></div>' +
    '<div class="notice mt">' + (cooling ? 'Период охлаждения' : 'Короткая пауза (период охлаждения выключен)') + ': <b data-cf-timer>' + secs + '</b> сек (в демо). Мошенники торопят — мы нет. В продукте пауза зависит от риска, вплоть до удержания с обратным звонком банка.</div>' +
    '<div class="row mt" style="justify-content:flex-end"><button class="btn" type="button" data-close>Отменить</button><button class="btn" type="button" data-why-local>Почему?</button><button class="btn primary" type="button" data-cf-go disabled>Перевести</button></div>',
    { onClose: () => { clearInterval(confirmIv); confirmIv = null; } });
  if (!box) return;
  const timerEl = $('[data-cf-timer]', box), goEl = $('[data-cf-go]', box), whoEl = $('#cfWho', box), whyEl = $('[data-why-local]', box);
  let t = secs;
  const iv = setInterval(() => {
    if (!box.isConnected) { clearInterval(iv); if (confirmIv === iv) confirmIv = null; return; }
    t--;
    if (timerEl) timerEl.textContent = String(Math.max(t, 0));
    if (t <= 0) { clearInterval(iv); if (confirmIv === iv) confirmIv = null; if (goEl) goEl.disabled = false; }
  }, 1000);
  confirmIv = iv;
  if (whyEl) whyEl.onclick = () => openWhy(whySnapshot('transfer', inp, r));
  if (goEl) goEl.onclick = () => {
    if (t > 0) return;
    const who = whoEl ? whoEl.value : 'me';
    NX.closeModal();
    if (who === 'bank' || who === 'online') {
      r.factors.unshift({ w: 45, key: 'answer', t: 'Клиент сообщил: перевод по просьбе ' + (who === 'bank' ? '«сотрудника банка / полиции»' : 'человека из интернета'), d: 'Ответ на контрольный вопрос' });
      r.score = NX.combine([r.score, 45]);
      r.decision = 'block';
      return blockTransfer(inp, r);
    }
    completeTransfer(inp, r);
  };
}
// Уровень «Ваш обычный перевод» «охлаждение»: 60 с с обратным отсчётом + безопасный путь подтвердить легитимный перевод
// (контрольный вопрос, пауза или подтверждение доверенного лица в «Близких»)
function coolingSheet(inp, r, secs) {
  const d = dnaFor(inp, r);
  const g = cxGuardian(cxGet());
  const w = (() => { try { return whyNowFor(inp, r, d); } catch (e) { return null; } })();
  const bullets = (w && w.bullets ? w.bullets : []).map((b) => (typeof b === 'string' ? b : (b && (b.text || b.t)) || '')).filter(Boolean).slice(0, 3);
  const C = 2 * Math.PI * 34;
  const box = NX.modal('<div class="cool-sheet"><div class="cool-hero"><span class="cx-eyebrow">' + esc(usualLine() || 'Перевод необычный для вас') + '</span><h3>Пауза ' + secs + ' секунд</h3>' +
    '<p class="small muted">Этот перевод сильно отличается от ваших обычных' + (d && d.explain ? ': ' + esc(String(d.explain).replace(/\.\s*$/, '')) : '') + '. Мошенники торопят — мы даём минуту спокойно подумать.</p></div>' +
    '<div class="cool-ring" aria-live="off"><svg viewBox="0 0 80 80" aria-hidden="true"><circle cx="40" cy="40" r="34" class="cool-bg"/><circle cx="40" cy="40" r="34" class="cool-fg" data-cool-arc style="stroke-dasharray:' + C.toFixed(1) + ';stroke-dashoffset:0"/></svg><div class="cool-num"><b data-cool-left>' + secs + '</b><span>сек</span></div></div>' +
    (bullets.length ? '<div class="cool-why"><b>' + NX.icon('info', '', 14) + 'Почему пауза</b><ul>' + bullets.map((b) => '<li>' + esc(b) + '</li>').join('') + '</ul></div>' : '') +
    '<div class="field mt"><label for="cfWho">Контрольный вопрос: кто попросил вас сделать этот перевод?</label><select class="input" id="cfWho"><option value="me">Никто, это моё решение</option><option value="friend">Знакомый / родственник лично</option><option value="bank">Звонил сотрудник банка / полиции</option><option value="online">Человек из интернета / мессенджера</option></select></div>' +
    '<div class="cool-safe"><b>' + NX.icon('shieldCheck', '', 15) + 'Если перевод действительно ваш</b><ol><li>Ответьте на вопрос выше.</li><li>Дождитесь окончания паузы — кнопка «Перевести» станет активной.</li><li>' + (g.enabled ? 'Или попросите ' + esc(nameAcc(g.short)) + ' (' + esc(g.relation) + ') подтвердить в «Близких» — тогда ждать не нужно.' : 'Доверенное лицо выключено — подключите его в «Правила → Близкие», чтобы подтверждать без паузы.') + '</li></ol>' +
    (g.enabled ? '<button class="btn sm" type="button" data-cool-guard>' + NX.icon('users', '', 14) + 'Попросить ' + esc(nameAcc(g.short)) + ' подтвердить</button>' : '') + '<div data-cool-gbox></div></div>' +
    '<div class="row wrap mt" style="justify-content:flex-end"><button class="btn" type="button" data-close>Отменить перевод</button><button class="btn ghost" type="button" data-cool-ff><span class="cx-demo-tag">демо</span>Промотать паузу</button><button class="btn primary" type="button" data-cf-go disabled>Перевести</button></div></div>',
    { onClose: () => { clearInterval(confirmIv); confirmIv = null; } });
  if (!box) return;
  const leftEl = $('[data-cool-left]', box), arc = $('[data-cool-arc]', box), goEl = $('[data-cf-go]', box), whoEl = $('#cfWho', box);
  let t = secs, unlocked = false;
  const paint = () => {
    if (leftEl) leftEl.textContent = String(Math.max(t, 0));
    if (arc) arc.style.strokeDashoffset = (C * (1 - Math.max(t, 0) / secs)).toFixed(1);
  };
  const unlock = (why) => { unlocked = true; t = 0; paint(); clearInterval(iv); if (confirmIv === iv) confirmIv = null; if (goEl) { goEl.disabled = false; if (why) goEl.textContent = why; } };
  const iv = setInterval(() => {
    if (!box.isConnected) { clearInterval(iv); if (confirmIv === iv) confirmIv = null; return; }
    t--; paint();
    if (t <= 0) unlock();
  }, 1000);
  confirmIv = iv;
  const ff = $('[data-cool-ff]', box); if (ff) ff.onclick = () => unlock();
  const gb = $('[data-cool-guard]', box), gbox = $('[data-cool-gbox]', box);
  if (gb && gbox) gb.onclick = () => {
    gb.disabled = true;
    const gid = cxRequestGuardian({ purpose: 'check', reason: 'Подтвердить перевод ' + tcRound(inp.amount) + ' новому получателю (период охлаждения)', articleN: (cxArt(cxGet(), 'guardian_help') || {}).n || 5, amount: inp.amount, tx: { amount: inp.amount, recipient: 'новый получатель' } });
    TC.meta[gid] = { call: !!inp.onCall, amount: inp.amount, held: false, ward: tcWard({}) };
    gbox.innerHTML = guardianBlockHtml(gid, g, 'Доверенное лицо увидит: «' + tcText({ amount: inp.amount, call: !!inp.onCall, meta: TC.meta[gid] }) + '». Реквизиты и баланс ему не видны.');
    bindGuardianBlock(box, gid, (v, next) => {
      if (v === 'approve') { unlock('Перевести — подтверждено'); if (next) next.textContent = 'Доверенное лицо подтвердило: перевод можно выполнить без ожидания.'; }
      else {
        if (next) next.textContent = 'Доверенное лицо просит проверку: перевод удержан, деньги остаются на счёте.';
        setTimeout(() => {
          if (!box.isConnected) return;
          NX.closeModal();
          r.factors.unshift({ w: 0, rule: true, key: 'rule_guardian', t: 'Правило: доверенное лицо попросило проверку', d: 'Ответ в «Близких»: «Нужна проверка — удержать»' });
          r.decision = 'block';
          blockTransfer(inp, r);
        }, 1200);
      }
      cxSchedule();
    });
  };
  if (goEl) goEl.onclick = () => {
    if (!unlocked && t > 0) return;
    const who = whoEl ? whoEl.value : 'me';
    NX.closeModal();
    if (who === 'bank' || who === 'online') {
      r.factors.unshift({ w: 45, key: 'answer', t: 'Клиент сообщил: перевод по просьбе ' + (who === 'bank' ? '«сотрудника банка / полиции»' : 'человека из интернета'), d: 'Ответ на контрольный вопрос' });
      r.score = NX.combine([r.score, 45]);
      r.decision = 'block';
      return blockTransfer(inp, r);
    }
    completeTransfer(inp, r);
  };
}
function blockTransfer(inp, r, chainOverride, rep) {
  const st = S();
  const why = whySnapshot('transfer', inp, r);
  const tx = { id: NX.uid('tx'), ts: Date.now(), category: 'Переводы', merchant: inp.name || inp.account, amount: -inp.amount, type: 'transfer_blocked', status: 'blocked', risk: r.score, why };
  st.transactions.unshift(tx);
  rememberWhy(why);
  NX.save();
  const a = NX.Core.assess();
  const chain = chainOverride || a.parts.map((p) => ({ t: p.t, ts: p.ev.ts })).concat([{ t: 'Попытка перевода ' + NX.fmt(inp.amount), ts: Date.now() }]);
  const type = a.chain ? 'Захват аккаунта' : r.mule ? 'Перевод на дроп-счёт' : r.ioc ? 'Перевод на реквизит из стоп-листа' : 'Социальная инженерия';
  const incId = NX.uid('inc');
  NX.inbox.push({ id: incId, ts: Date.now(), client: st.user.name, type, title: 'Удержан перевод ' + NX.fmt(inp.amount) + ' → ' + (inp.name || inp.account), score: r.score, amount: inp.amount, account: inp.account || inp.name, source: 'NEXUS AI Core · Проверка перевода', status: 'new', factors: r.factors.slice(0, 6).map((f) => f.t), chain,
    constitution: cxHits(r).length ? { hits: cxHits(r).map((h) => ({ n: h.n, title: h.title || '', decision: h.decision })), decision: (r.constitution && r.constitution.decision) || 'hold' } : null,
    dna: r.dna ? { index: r.dna.index, tier: r.dna.tier, tierLabel: r.dna.tierLabel, explain: r.dna.explain, factors: (r.dna.factors || []).map((f) => ({ key: f.key, label: f.label, points: f.points, detail: f.detail })), profile: (r.dna.profile && r.dna.profile.summary) || '' } : null });
  NX.addEvent({ type: 'transfer_blocked', source: 'Smart Anti-Fraud', severity: 'high', title: 'Перевод удержан для проверки', details: NX.fmt(inp.amount) + ' → ' + (inp.name || inp.account) + ' · индекс ' + r.score });
  // статьи конституции: удержание / защитный режим → голос из спокойного времени и запрос доверенному лицу
  const c = CX();
  const hits = cxHits(r);
  const constHold = hits.filter((x) => x.decision === 'hold' || x.decision === 'protect');
  const protectHit = hits.find((x) => x.decision === 'protect') || null;
  // защитный режим и запрос доверенному лицу делает движок (reportTransfer); без него — сами
  let protNow = !!(rep && rep.protectiveEntered);
  if (!rep && c && protectHit && typeof c.enterProtective === 'function' && !cxProtective(cxGet())) {
    cxTry('enterProtective', () => c.enterProtective('Правило «' + (protectHit.title || 'Отклонение от плана') + '»: ' + (protectHit.why || 'перевод сильно отличается от плана'), protectHit.n));
    protNow = true;
  }
  const g = cxGuardian(cxGet());
  const gid = rep ? rep.guardianRequestId || null
    : c && constHold.length && g.enabled ? cxRequestGuardian({ reason: 'Перевод ' + tcRound(inp.amount) + ' новому получателю удержан ' + (constHold[0].title ? 'правилом «' + constHold[0].title + '»' : 'вашим правилом'), articleN: constHold[0].n, tx: { amount: inp.amount, recipient: inp.recipientId ? (inp.name || '') : 'новый получатель' } }) : null;
  if (gid) TC.meta[gid] = { call: !!inp.onCall || callActive, amount: inp.amount, ward: tcWard({}) };
  // что держит банк независимо от конституции (доверенное лицо это не отменяет)
  const bankHold = r.scoreDecision === 'block' || (r.factors || []).some((f) => f.key === 'answer' || f.key === 'rule_emergency') || (r.rules || []).some((x) => x.decision === 'block' && !x.constitution && !/^const/.test(String(x.key || '')));
  // одна панель вместо окна и страницы: «Перевод задержан. Деньги на вашем счёте»
  const d = dnaFor(inp, r);
  const rw = NX.ui && NX.ui.riskWord ? NX.ui.riskWord(r.score) : { html: esc(NX.level(r.score).label) };
  const reasons = topReasons(r, inp, d, 3);
  const rules = ruleNames(hits);
  const voice = constHold.length ? anchorLineHtml() : '';
  const next = bankHold || !constHold.length
    ? 'Банк проверит перевод. Сотрудник перезвонит с номера на обороте карты. Если вам сейчас звонят и просят перевести деньги — положите трубку.'
    : 'Перевод выполнится, только если близкий подтвердит, что всё в порядке.';
  const panel = '<div class="held" data-held="' + esc(tx.id) + '"><div class="held-h">' + NX.icon(constHold.length ? 'book' : 'shield', '', 26) + '<div class="grow"><h3>Перевод задержан. Деньги на вашем счёте</h3>' +
    '<div class="small muted">' + esc(NX.fmt(inp.amount) + ' → ' + (inp.name || inp.account)) + '</div></div></div>' +
    '<p class="small mt-s">Риск: ' + rw.html + '</p>' +
    (reasons.length ? '<ul class="call-reasons mt-s">' + reasons.map((x) => '<li>' + esc(x) + '</li>').join('') + '</ul>' : '') +
    (rules.length ? '<p class="small mt-s"><b>Сработали ваши правила:</b> ' + esc(rules.join(', ')) + '</p>' : '') +
    (protNow ? '<p class="small mt-s">Включён защитный режим на 24 часа: новые получатели — только после проверки.</p>' : '') +
    voice +
    (gid ? guardianBlockHtml(gid, g, '«' + tcText({ amount: inp.amount, call: !!inp.onCall, meta: TC.meta[gid] }) + '». Реквизиты, баланс и история близкому не видны, переводить за вас он не может.') : '') +
    '<p class="small mt-s"><b>Что дальше:</b> ' + esc(next) + '</p>' +
    '<div class="row wrap mt-s"><button class="btn primary" type="button" data-held-cancel>Отменить перевод</button><button class="link-btn" type="button" data-held-continue>Всё равно продолжить (через проверку)</button></div>' +
    riskDetailsHtml(inp, r, d, '<p class="tiny muted mt-s">Номер обращения в банке: <span class="mono">' + esc(incId) + '</span></p>') + '</div>';
  heldPanel = { id: tx.id };
  const box = $('#trRisk');
  if (box) {
    cxSetStable(box, panel);
    const sub = $('#trForm [type="submit"]'); if (sub) sub.classList.remove('primary');
    try { box.scrollIntoView({ block: 'nearest' }); } catch (e) { /* ignore */ }
    const cancel = box.querySelector('[data-held-cancel]');
    if (cancel) cancel.onclick = () => {
      const t = S().transactions.find((x) => x.id === tx.id);
      if (t && t.status === 'blocked') { t.status = 'cancelled'; t.type = 'transfer_cancelled'; NX.save(); }
      // запрос близкому по этому переводу больше не нужен — снимаем его, чтобы в «Близких» не висела старая проверка
      if (gid) {
        TC.meta[gid] = Object.assign({}, TC.meta[gid] || {}, { cancelled: true });
        const cc = CX();
        if (cc && typeof cc.withdrawRequest === 'function') cxTry('withdrawRequest', () => cc.withdrawRequest(gid, 'перевод отменён'), false);
        try { renderTc(); } catch (e) { /* ignore */ }
      }
      heldPanel = null;
      ['#trAmount', '#trPurpose'].forEach((id) => { const el = $(id); if (el) el.value = ''; });
      NX.toast('Перевод отменён', 'Деньги остались на вашем счёте', 'ok', 'shieldCheck');
      renderTransfer();
    };
    const cont = box.querySelector('[data-held-continue]');
    if (cont) cont.onclick = () => {
      cont.disabled = true;
      cont.textContent = 'Банк перезвонит, чтобы подтвердить перевод';
      NX.toast('Перевод ждёт проверки', 'Сотрудник банка перезвонит с номера на обороте карты. Сами никому не перезванивайте', 'info', 'phone');
    };
  }
  if (box && gid) bindGuardianBlock(box, gid, (verdict, nextEl) => {
    if (verdict === 'approve') {
      if (bankHold) { if (nextEl) nextEl.textContent = 'Банк всё равно проверит операцию. Сотрудник перезвонит с номера на обороте карты.'; return; }
      if (nextEl) {
        nextEl.innerHTML = 'Если перевод действительно ваш — его можно выполнить. <button class="btn sm" type="button" data-cx-release>Выполнить перевод</button>';
        const rb = nextEl.querySelector('[data-cx-release]');
        if (rb) rb.onclick = () => { heldPanel = null; releaseHeld(tx.id, inp, r); };
      }
    } else NX.toast('Защитный режим включён', 'Близкий попросил проверку — перевод задержан. Деньги остались у вас', 'high', 'shield');
    cxSchedule();
  });
  setText('#trBalance', NX.fmt(S().user.balance)); renderCorePill();
}
// перевод, удержанный конституцией, выполняется после «Подтвердить» доверенного лица
function releaseHeld(txId, inp, r) {
  const st = S();
  const t = st.transactions.find((x) => x.id === txId);
  if (!t || t.status !== 'blocked') return false;
  if (inp.amount > st.user.balance) { NX.toast('Недостаточно средств', 'Баланс: ' + NX.fmt(st.user.balance), 'warn'); return false; }
  st.user.balance -= inp.amount;
  t.status = 'released'; t.type = 'transfer'; t.guardianApproved = true; t.recipient = inp.recipientId;
  NX.addEvent({ type: 'transfer', source: 'Конституция', severity: 'low', title: 'Перевод выполнен после подтверждения доверенного лица', details: NX.fmt(inp.amount) + ' → ' + (inp.name || inp.account) });
  NX.bus.emit('client_tx', { amount: inp.amount, to: inp.name || inp.account, score: r.score, decision: 'confirm', status: 'ok', client: st.user.name, t0: Date.now(), guardianApproved: true });
  NX.save();
  NX.toast('Перевод выполнен', NX.fmt(inp.amount) + ' → ' + (inp.name || inp.account) + ' · подтверждено доверенным лицом', 'ok');
  renderTransfer(); renderCorePill();
  return true;
}
