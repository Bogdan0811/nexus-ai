// Разделы «Счета», «Инциденты», «Аналитика» и входящие от клиента.

import { $, $$, B, CHANNELS, F, NX, PAL, ROLES, S, SYNTH_NOTE, THREATS, THREAT_COLORS, accKey, audit, cnt, dispAcc,
  esc, roleOf, saveB, signer } from './state.js';
import { active, dispIoc, effSt, factorText, go, iocForAccount, iocList, render, srcText, stChip, strong } from './ioc.js';
import { riskW, threatIndex } from './overview.js';
import { artRowHTML, attachCons, consEventsFor, consFor, consIco, consWhyHTML } from './constitution.js';
import { mBtn, sec, stdModal } from './monitor.js';
import { auditLine, confirmIocStep, modalRefresh, openAfc, openStr, setModalRefresh } from './intel.js';
import { holdAccount, holdNodeById, nodePanel, roleB } from './graph.js';
import { BANK_CALL_TTL, KIND_ICON, KIND_RU, MX, dnaHTML, dnaOf, dnaTierLabel, incActions, incExtraHTML, isLeakKind,
  kindSummaryHTML, logCycle, srToStopList, srUpdate } from './live.js';
import { renderXbank } from './chain.js';

/* ================= ACCOUNTS ================= */
function renderAccounts() {
  const body = $('#accBody'); if (!body || !NX.Graph) return;
  const res = NX.Graph.analyzeOnly();
  // мерчант Leak Radar — не счёт и не получатель переводов: в «Подозрительные счета» не входит
  const list = res.nodes.filter((x) => !x.n.merchant && (x.flagged || x.n.iocValue)).sort((a, b) => (b.risk || 0) - (a.risk || 0));
  const sum = list.reduce((a, x) => a + x.n.inSum, 0);
  const k = $('#accKpis');
  if (k) k.innerHTML = [['Подозрительных счетов', list.length], ['Дропов', list.filter((x) => x.role === 'mule').length], ['Сетей', res.rings.length], ['Оборот через сети (синтетика)', NX.fmt(sum)]].map((x) => '<div class="card kpi"><div class="label">' + x[0] + '</div><div class="value">' + x[1] + '</div></div>').join('');
  body.innerHTML = list.map((x) => {
    const n = x.n, m = x.metrics || { senders: 0, ratio: 0 };
    const sig = accSignals(x);
    // колонка «Статус» объединена с действием: hold — бейдж, на проверке — статус + кнопка
    const act = n.blocked ? '<span class="badge high">hold 72 ч</span>' : (n.iocValue ? stChip(n.iocStatus) + ' ' : '') + '<button type="button" class="btn sm danger" data-hold="' + esc(n.id) + '">Hold</button>';
    return '<tr class="' + ((x.risk || 0) >= 60 ? 'row-high' : 'row-med') + '" data-acc="' + esc(n.id) + '" tabindex="0" style="cursor:pointer"><td class="mono small" data-l="Счёт">' + esc(NX.Graph.disp(n)) + '</td><td class="acc-own" data-l="Владелец" title="' + esc(n.label) + '">' + esc(n.label) + '</td><td data-l="Роль">' + roleB(x.role) + '</td><td class="num" data-l="Отправителей">' + m.senders + '</td><td class="num" data-l="Оборот 48 ч">' + NX.fmt(n.inSum) + '</td><td class="small acc-sig" data-l="Сигналы" title="' + esc(sig.join(' · ')) + '">' + sig.slice(0, 2).map((s) => '<span class="tag">' + esc(s) + '</span>').join(' ') + (sig.length > 2 ? ' <span class="tiny muted">+' + (sig.length - 2) + '</span>' : '') + '</td><td data-l="Риск">' + riskW(x.risk || 0) + '</td><td data-l="Действие" class="acc-act">' + act + '</td></tr>';
  }).join('') || '<tr><td colspan="8" class="muted">Подозрительных счетов нет</td></tr>';
}
function accSignals(x) {
  const n = x.n, m = x.metrics || { senders: 0, ratio: 0 };
  const sig = [];
  if (m.senders >= 3) sig.push('веер входящих: ' + cnt(m.senders, F.sender));
  if (m.ratio >= 0.85) sig.push('быстрый транзит: дальше ушло ' + Math.round(m.ratio * 100) + '%');
  if (x.role === 'cashout') sig.push('вывод в обнал или криптовалюту');
  let mule = null; try { mule = NX.findMule(n.account); } catch (e) { mule = null; }
  if (mule) sig.push('в базе дропов банка');
  if (n.iocValue) sig.push('реквизит назвал мошенник (стоп-лист)');
  return sig;
}
// карточка счёта: почему отмечен, «Показать в графе», история
function openAccount(id) {
  if (!NX.Graph) return;
  const n = NX.Graph.node(id); if (!n) return;
  const res = NX.Graph.analyzeOnly();
  const x = res.nodes.find((y) => y.n === n) || { n, role: n.role, risk: n.risk, metrics: n.metrics };
  const sig = accSignals(x);
  const nb = NX.Graph.neighbors(n);
  const hist = nb.in.concat(nb.out).slice(0, 12).map((e) => { const other = e.s === n ? e.t : e.s; return '<div class="li"><span class="small">' + (e.s === n ? '→ ' : '← ') + esc(other.label) + (e.synthetic ? ' <span class="tag">синтет.</span>' : '') + (e.held ? ' <span class="badge med">удержан</span>' : '') + '</span><span class="grow"></span><span class="small mono">' + NX.fmt(e.amount) + '</span></div>'; }).join('');
  const key = accKey(n.account);
  const aud = B.audit.filter((a) => a.ref === 'acc:' + n.account || (a.ref && a.ref.indexOf('acc:') === 0 && accKey(a.ref.slice(4)) === key)).slice(-5).reverse().map(auditLine).join('');
  const box = stdModal({
    title: n.label, type: (NX.Graph.ROLE_RU[x.role] || 'счёт'), riskHtml: riskW(x.risk || 0), statusHtml: n.blocked ? '<span class="badge high">hold 72 ч</span>' : n.iocValue ? stChip(n.iocStatus) : '',
    body: '<div class="mono small muted">' + esc(NX.Graph.disp(n)) + '</div>' +
      sec('Почему счёт отмечен', sig.length ? '<ul class="bm-why">' + sig.slice(0, 3).map((s) => '<li>' + esc(s) + '</li>').join('') + '</ul>' : '<p class="small muted">Счёт связан с найденной схемой.</p>') +
      sec('История', (hist ? '<div class="list small">' + hist + '</div>' : '<p class="small muted">Операций в графе нет.</p>') + (aud ? '<h4 class="mt-s">Решения аналитиков</h4><div class="list">' + aud + '</div>' : '')) +
      NX.ui.details('<dl class="kv"><dt>Оценка риска</dt><dd>' + Math.round(x.risk || 0) + ' из 100</dd><dt>Входящие</dt><dd>' + NX.fmt(n.inSum) + ' (' + nb.in.length + ')</dd><dt>Исходящие</dt><dd>' + NX.fmt(n.outSum) + ' (' + nb.out.length + ')</dd>' + (sig.length > 3 ? '<dt>Ещё сигналы</dt><dd>' + esc(sig.slice(3).join(', ')) + '</dd>' : '') + '</dl>' + (n.synthHistory ? '<p class="tiny muted mt-s">' + esc(SYNTH_NOTE) + '.</p>' : '')),
    primary: n.blocked ? mBtn('accHeld', 'Операции приостановлены', '', { dis: true }) : mBtn('accHold', 'Hold 72 ч', 'danger', { icon: 'lock' }),
    secondary: mBtn('accGraph', 'Показать в графе', '', { icon: 'graph' }),
  });
  const bg = $('#accGraph', box); if (bg) bg.onclick = () => { NX.closeModal(); go('graph'); try { NX.Graph.select(n); NX.Graph.focus(n, { ms: 4000, k: 1.1 }); } catch (e) { /* ignore */ } nodePanel(n); };
  const bh = $('#accHold', box); if (bh) bh.onclick = () => holdNodeById(n.id);
}

/* ================= INCIDENTS ================= */
const STATUS = { new: ['Новый', 'high'], progress: ['В работе', 'med'], resolved: ['Решён', 'ok'], false_positive: ['Ложное срабатывание', 'info'], blocked: ['Операции получателя приостановлены', 'ok'] };
const stInfo = (s) => STATUS[s] || [String(s || 'Новый'), 'info'];
let incFilter = '';
function setStatus(inc, status, note) {
  inc.status = status === 'blocked' ? 'resolved' : status;
  inc.notes = inc.notes || [];
  const text = note || stInfo(status)[0];
  inc.notes.push({ ts: Date.now(), t: text, by: signer() });
  audit('incident_status', 'inc:' + inc.id, inc.title, text, { dup: true });
  if (inc.fromClient && !inc.kind) NX.bus.emit('incident_update', { id: inc.id, status, title: inc.title, note: text });
  if (inc.fromClient || inc.stage) logCycle('investigate', 'Инцидент «' + String(inc.title || '').slice(0, 70) + '»: ' + text, { inc: inc.id });
  render();
}
let incKind = '';
function renderIncidents() {
  const box = $('#incList'); if (!box) return;
  const kindOk = (i) => !incKind || (incKind === 'leak' ? isLeakKind(i) : i.kind === incKind);
  const list = B.incidents.filter((i) => (!incFilter || i.status === incFilter) && kindOk(i));
  const c = $('#incCount'); if (c) c.textContent = cnt(list.length, F.inc);
  const EMPTY = {
    safe_return: 'Обращений о возврате денег пока нет. Когда клиент нажмёт «Меня обманули» и отправит заявление, кейс появится здесь с хронологией и доказательствами.',
    emergency: 'Обращений «Заблокировать всё» пока нет. Когда клиент нажмёт эту кнопку, здесь появится кейс с выбранными действиями.',
    mule_exit: 'Пока ни один клиент не сообщил о вербовке в дропы.',
    credit_lock: 'Попыток оформить заём на чужое имя пока нет.',
  };
  // строка: заголовок, клиент и время; справа — сумма, слово риска (или тип обращения) и статус
  box.innerHTML = list.map((i) => {
    const si = stInfo(i.status);
    const cf = consFor(i);
    const riskHtml = i.kind && !(Number(i.score) > 0) ? '<span class="small muted">' + esc(KIND_RU[i.kind] || 'обращение') + '</span>' : riskW(i.score);
    return '<div class="card pad-s inc-card' + ((i.fromClient || i.stage) && i.status === 'new' ? ' inc-live' : '') + '" style="cursor:pointer" data-inc="' + esc(i.id) + '" role="button" tabindex="0"><div class="row wrap between"><div class="row gap-s grow" style="min-width:min(240px,100%)"><div class="ic" style="width:40px;height:40px;border-radius:12px;display:grid;place-items:center;background:var(--panel3);flex:none">' + (cf ? consIco(18) : NX.icon(KIND_ICON[i.kind] || (i.fromClient ? 'brain' : 'folder'), '', 18)) + '</div><div class="grow" style="min-width:0"><b>' + esc(i.title) + '</b><div class="small muted">' + esc(i.client) + ' · ' + esc(i.type) + ' · ' + esc(NX.ago(i.ts)) + '</div></div></div><div class="row wrap gap-s">' + (i.amount ? '<b class="tnum inc-amt">' + NX.fmt(i.amount) + '</b>' : '') + riskHtml + '<span class="badge ' + si[1] + '">' + esc(si[0]) + '</span></div></div></div>';
  }).join('') || '<div class="empty card">' + esc(EMPTY[incKind] || 'Инцидентов нет') + '</div>';
}
function setIncFilter(st, kind) {
  if (st != null) incFilter = st;
  if (kind != null) incKind = kind;
  $$('#incTabs [data-st]').forEach((b) => { const on = (b.dataset.st || '') === incFilter; b.classList.toggle('on', on); b.setAttribute('aria-selected', on ? 'true' : 'false'); });
  const sel = $('#incKind'); if (sel && sel.value !== incKind) sel.value = incKind;
  renderIncidents();
}
function openIncident(id) {
  const i = B.incidents.find((x) => x.id === id);
  if (!i) return;
  const si = stInfo(i.status);
  const hit = iocForAccount(i.account);
  const hst = hit ? effSt(hit) : null;
  const hasAcc = i.account && i.account !== '—';
  const score = Number(i.score) || 0;
  // финансовая конституция клиента: какие статьи сработали и что происходило с правилами вокруг инцидента
  const cf = consFor(i);
  const cev = consEventsFor(i);
  const tl = (i.chain || []).map((c, k) => ({ t: c.t, ts: c.ts, cls: k === i.chain.length - 1 ? 'high' : 'med' }))
    .concat(cev.map((e) => ({ t: 'Конституция клиента: ' + e.title, ts: e.ts, cls: (e.tone === 'high' ? 'high' : e.tone === 'ok' ? 'ok' : 'med') + ' tl-cons' })))
    .sort((a, b) => (a.ts || 0) - (b.ts || 0));
  const consHTML = cf
    ? '<h4 class="mt-s">' + consIco(16) + ' Сработавшие правила клиента</h4><div class="col" style="gap:6px">' + cf.hits.map(artRowHTML).join('') + '</div><p class="tiny muted mt-s">Эти правила клиент установил сам заранее, в спокойной обстановке. Удержание по правилу — исполнение воли клиента, а не решение банка.</p>'
    : cev.length ? '<p class="small muted mt-s">Правила клиента на этот перевод не срабатывали; события с правилами в это время — в цепочке событий.</p>' : '';
  const factors = (i.factors || []).map(factorText).filter(Boolean);
  const whyTitle = i.kind === 'safe_return' ? 'Связи с данными банка' : i.kind === 'emergency' ? 'Контекст в момент обращения' : 'Почему NEXUS так решил';
  const d = dnaOf(i);
  const what = '<p class="small">' + esc(i.title) + '</p>' +
    '<dl class="kv mt-s"><dt>Клиент</dt><dd>' + esc(i.client) + '</dd><dt>Сумма</dt><dd>' + (i.amount ? NX.fmt(i.amount) : '—') + '</dd><dt>Получатель</dt><dd class="mono small" style="word-break:break-all">' + esc(dispAcc(i.account)) + '</dd><dt>Источник</dt><dd>' + esc(i.source) + '</dd><dt>Создан</dt><dd>' + esc(NX.dateTime(i.ts)) + '</dd>' + (hit ? '<dt>Стоп-лист</dt><dd><span data-ioc="' + esc(hit.id) + '" role="button" tabindex="0" style="cursor:pointer">' + stChip(hst) + '</span></dd>' : '') + '</dl>' +
    (i.kind ? kindSummaryHTML(i) : '') + incExtraHTML(i) +
    (i.details ? '<div class="notice mt-s" style="word-break:break-word">' + esc(i.details) + '</div>' : '');
  const why = (factors.length ? '<ul class="bm-why">' + factors.slice(0, 3).map((f) => '<li>' + esc(f) + '</li>').join('') + '</ul>' : '<p class="small muted">Причины не указаны.</p>') + consHTML;
  const journal = '<div class="list small">' + ((i.notes || []).map((n) => '<div class="li"><span class="mono tiny muted">' + NX.time(n.ts) + '</span><div class="grow"><div>' + esc(n.t) + '</div>' + (n.by ? '<div class="tiny muted">' + esc(n.by) + '</div>' : '') + '</div></div>').join('') || '<span class="muted">Пока пусто</span>') + '</div>' +
    '<div class="field mt-s"><input class="input" id="incNote" placeholder="Комментарий аналитика…" aria-label="Комментарий аналитика"></div>';
  // «Подробнее»: число риска, остальные причины, цепочка событий, «ваш обычный перевод», кто действует
  const more = NX.ui.details(
    (score ? '<dl class="kv"><dt>Оценка риска</dt><dd>' + score + ' из 100</dd></dl>' : '') +
    (factors.length > 3 ? '<h4 class="mt-s">Ещё причины</h4><div class="row wrap gap-s">' + factors.slice(3).map((f) => '<span class="tag">' + esc(f) + '</span>').join('') + '</div>' : '') +
    (tl.length ? '<h4 class="mt-s">' + (i.kind === 'safe_return' ? 'Хронология · из событий кабинета за 24 ч, отмечена клиентом' : 'Цепочка событий') + '</h4><div class="timeline">' + tl.map((c) => '<div class="tl-item ' + c.cls + '"><div class="t">' + esc(c.t) + '</div><div class="s">' + (c.ts ? NX.time(c.ts) : '') + '</div></div>').join('') + '</div>' : '') +
    (d ? '<h4 class="mt-s">' + NX.icon('dna', '', 16) + ' Ваш обычный перевод · сравнение</h4>' + dnaHTML(d) : '') +
    '<p class="tiny muted mt-s">Действует: ' + esc(signer()) + '. Приостановление операций по одному счёту — решение аналитика; по сети и подтверждение реквизита в стоп-листе — две подписи. Кейс ' + esc(i.id) + (i.synthetic ? ' · синтетический' : '') + '.</p>');
  const acts = incActions(i, hasAcc);
  const box = stdModal({
    title: i.type || 'Инцидент', type: i.kind ? (KIND_RU[i.kind] || 'обращение') : i.fromClient ? 'живое демо' : i.synthetic ? 'синтетика' : '',
    riskHtml: score ? riskW(score) : '', statusHtml: '<span class="badge ' + si[1] + '">' + esc(si[0]) + '</span>',
    body: sec('Что произошло', what) + sec(whyTitle, why) + sec('Журнал', journal) + more,
    primary: acts.primary, secondary: acts.secondary, ghost: acts.ghost, more: acts.more,
    onClose: () => { setModalRefresh(null); },
  });
  setModalRefresh(() => openIncident(id));
  const note = () => { const el = $('#incNote', box); return el ? el.value.trim() : ''; };
  const on = (sel, fn) => { const el = $(sel, box); if (el) el.onclick = fn; };
  on('#iProg', () => { setStatus(i, 'progress', note() || 'Взят в работу'); saveB(); openIncident(id); });
  on('#iFp', () => { setStatus(i, 'false_positive', note() || 'Признан ложным срабатыванием'); saveB(); if (MX()) MX().bankVerdict(i, 'fp'); NX.closeModal(); NX.toast('Инцидент закрыт', 'Ложное срабатывание · кейс сохранён в обучающую выборку', 'info', 'check'); });
  on('#iFraud', () => {
    const why = note() || 'Мошенничество подтверждено';
    setStatus(i, 'resolved', why + (hasAcc ? ' · операции по счёту получателя приостановлены (hold 72 ч)' : ''));
    if (hasAcc) holdAccount(i.account, why, { silent: true });
    const hit2 = iocForAccount(i.account) || hit;
    const hst2 = hit2 ? effSt(hit2) : null;
    if (hit2 && active(hst2) && hst2 !== 'confirmed') confirmIocStep(hit2, 'Мошенничество подтверждено в инциденте');
    if (MX()) MX().bankVerdict(i, 'fraud');
    saveB();
    NX.closeModal();
    NX.toast('Мошенничество подтверждено', hasAcc ? 'Операции получателя приостановлены (hold 72 ч)' + (i.fromClient ? ', клиент уведомлён' : '') : 'Инцидент решён', 'ok', 'lock');
  });
  on('#iContact', () => {
    const msgText = i.kind === 'credit_lock'
      ? 'Антифрод-центр банка: заявки на заём от вашего имени отклонены. Никому не называйте коды из SMS — по ним мошенник подаёт заявки. Мы перезвоним с номера, указанного на обороте карты.'
      : i.kind === 'mule_exit'
      ? 'Антифрод-центр банка: спасибо, что сообщили сами. Не пересылайте чужие деньги и не передавайте данные карты. Если «куратор» пишет или звонит — не отвечайте. Мы перезвоним с номера, указанного на обороте карты.'
      : i.kind === 'safe_return'
      ? 'Антифрод-центр банка: ваше обращение «Меня обманули» получено и проверяется. Не переводите деньги «для возврата» и не сообщайте коды — банк никогда их не просит. Мы свяжемся с вами с номера, указанного на обороте карты.'
      : i.kind === 'emergency'
        ? 'Антифрод-центр банка: «Заблокировать всё» включён, новые переводы и добавление получателей приостановлены. Положите трубку, если вам звонят «из банка» или «из полиции». Мы перезвоним с номера, указанного на обороте карты.'
        : 'Антифрод-центр банка: мы удержали подозрительную операцию для проверки. Никому не сообщайте коды из SMS. Если вам звонят «из банка» — положите трубку: мы перезвоним с номера, указанного на обороте карты.';
    if (i.fromClient) NX.bus.emit('bank_message', { text: msgText });
    i.notes = i.notes || [];
    i.notes.push({ ts: Date.now(), t: i.fromClient ? 'Отправлено уведомление в кабинет клиента' : 'Звонок клиенту поставлен в очередь (официальный номер)', by: signer() });
    saveB();
    NX.toast('Клиент уведомлён', i.fromClient ? 'Сообщение доставлено в кабинет клиента' : 'Звонок поставлен в очередь колл-центра', 'ok', 'phone');
    openIncident(id);
  });
  // «Звонит настоящий банк»: шаг «обратный звонок» — звонок с официального номера + отметка в приложении клиента на TTL
  on('#iBankCall', () => {
    const ttl = BANK_CALL_TTL;
    const r = ROLES[roleOf()];
    // тема — по типу инцидента: «удержанная операция» только там, где перевод действительно удержан
    const KIND_TOPIC = {
      safe_return: 'ваше обращение «Меня обманули»', emergency: 'обращение «Заблокировать всё»',
      credit_lock: 'проверка заявок на заём' + (i.amount ? ' на ' + NX.fmt(i.amount) : ''),
      sd_dispute: 'спор по безопасной сделке' + (i.amount ? ' на ' + NX.fmt(i.amount) : ''),
      mule_exit: 'ваше сообщение о переводах от незнакомых людей',
    };
    const topic = KIND_TOPIC[i.kind] || (i.amount && i.heldTransfer !== false ? 'проверка удержанной операции на ' + NX.fmt(i.amount) : i.amount ? 'проверка операции на ' + NX.fmt(i.amount) : 'проверка инцидента');
    const callId = NX.uid('bcall');
    const ts = Date.now();
    NX.bus.emit('bank_call', { client: i.client, callId, employeeId: r.no, topic, ts, ttl });
    i.bankCall = { callId, until: ts + ttl * 1000, employeeId: r.no };
    i.notes = i.notes || [];
    i.notes.push({ ts, t: 'Обратный звонок с официального номера · отметка «Сейчас вам действительно звонит банк» отправлена в приложение клиента на ' + Math.round(ttl / 60) + ' мин (сотрудник №' + r.no + ', тема: ' + topic + ')', by: signer() });
    saveB();
    NX.toast('Отметка о звонке отправлена', (i.fromClient ? 'Клиент ' + i.client + ' видит в приложении: звонит банк, сотрудник №' + r.no + ' · ' + Math.round(ttl / 60) + ' мин'
      : 'Клиент ' + i.client + ' синтетический: кабинет этого демо показывает отметку только своему владельцу') + ' · симуляция', 'ok', 'phone');
    openIncident(id);
  });
  on('#iBankCallEnd', () => {
    if (i.bankCall) NX.bus.emit('bank_call_end', { client: i.client, callId: i.bankCall.callId, ts: Date.now() });
    i.notes = i.notes || [];
    i.notes.push({ ts: Date.now(), t: 'Обратный звонок завершён · отметка в приложении клиента снята', by: signer() });
    delete i.bankCall;
    saveB();
    openIncident(id);
  });
  on('#iStr', () => openStr(i));
  on('#iAfc', () => openAfc(hit, i));
  // Возврат денег: статусы для клиента (bus safe_return_update), реквизиты из заявления — в стоп-лист
  on('#srChecking', () => { srUpdate(i, 'checking', note()); openIncident(id); });
  on('#srNeed', () => { srUpdate(i, 'need_info', note()); openIncident(id); });
  on('#srResult', () => { srUpdate(i, 'result', note()); openIncident(id); });
  on('#srIoc', () => { srToStopList(i); openIncident(id); });
  // «Заблокировать всё»
  on('#emDone', () => { setStatus(i, 'resolved', note() || 'Обращение «Заблокировать всё» закрыто: клиент проинструктирован, подозрительных операций нет'); saveB(); openIncident(id); });
}

/* ================= ANALYTICS ================= */
function renderAnalytics() {
  const cw = $('#consWhy');
  if (cw) cw.innerHTML = consWhyHTML();
  const hb = $('#hourBars');
  if (hb) {
    const hr = S.hours, mh = Math.max.apply(null, hr.concat([1]));
    hb.innerHTML = '<svg viewBox="0 0 480 170" style="width:100%;height:auto" role="img" aria-label="Подозрительные операции по часам суток">' + hr.map((v, h) => { const bh = (v / mh) * 130; return '<rect x="' + (h * 20 + 2) + '" y="' + (140 - bh) + '" width="16" height="' + bh + '" rx="3" fill="' + (h >= 18 && h <= 21 ? PAL.danger : PAL.violet) + '" opacity=".85"><title>' + h + ':00 — ' + v + '</title></rect>' + (h % 3 === 0 ? '<text x="' + (h * 20 + 10) + '" y="160" text-anchor="middle" fill="' + PAL.muted + '" font-size="10">' + h + '</text>' : ''); }).join('') + '</svg><p class="small muted">Синтетический профиль для демонстрации визуализации. На пилоте строится по истории операций и подтверждённых инцидентов банка.</p>';
  }
  const cc = $('#channelChart');
  if (cc) {
    const tot = S.channels.reduce((a, b) => a + b, 0);
    cc.innerHTML = tot ? CHANNELS.map((c, i) => '<div class="bar-row"><span class="muted">' + esc(c) + '</span><div class="bar"><i style="width:' + (S.channels[i] / tot) * 100 + '%;background:' + THREAT_COLORS[i] + '"></i></div><span class="v">' + Math.round((S.channels[i] / tot) * 100) + '%</span></div>').join('') + '<p class="tiny muted mt-s">Удержанные операции синтетического потока по каналам.</p>' : '<p class="small muted">В синтетическом потоке пока нет удержанных операций.</p>';
  }
  const mq = $('#modelQuality');
  if (mq) {
    mq.innerHTML = '<div class="notice warn">Синтетическая разметка потока — демонстрация пайплайна, не оценка качества. Метки и признаки создаёт один и тот же симулятор (доля мошенничества 0,4%), поэтому точность и полнота на нём ничего не говорят о модели.</div>' +
      '<div class="grid g2 mt" style="gap:8px;font-size:12px"><div class="card pad-s"><div class="muted">Удержано · мошенничество (метка симулятора)</div><b>' + NX.num(S.tp) + '</b></div><div class="card pad-s"><div class="muted">Удержано · легитимные</div><b>' + NX.num(S.fp) + '</b></div><div class="card pad-s"><div class="muted">Пропущено · мошенничество</div><b>' + NX.num(S.fn) + '</b></div><div class="card pad-s"><div class="muted">Пропущено · легитимные</div><b>' + NX.num(S.tn) + '</b></div></div>' +
      '<h4 class="mt mb" style="font-size:13px">План валидации на данных банка</h4><ol class="small" style="margin:0;padding-left:18px;line-height:1.6">' +
        '<li>Бэктест на 6 месяцах истории операций и подтверждённых инцидентов (out-of-time).</li>' +
        '<li title="PR-AUC и recall при FPR 0,1%">Метрики: сколько мошенничества ловим при очень редких ложных удержаниях; доля ложных удержаний у клиентов 60+.</li>' +
        '<li>Теневой режим: решения записываются и сверяются, клиентов не затрагивают.</li>' +
        '<li>Калибровка индекса риска (Platt / isotonic) и пороги по сегментам.</li>' +
        '<li>Сравнение с действующими правилами антифрода и наблюдение, не «поплыла» ли модель со временем.</li>' +
      '</ol><p class="tiny muted mt-s">Честный бенчмарк текстового детектора на размеченном командой корпусе RU+KZ: <a href="bench.html">bench.html</a>.</p>';
  }
  const pv = $('#prevented');
  if (pv) {
    const s = B.stats;
    const live = s.livePrevented + s.iocPrevented;
    pv.innerHTML = '<div class="kpi"><div class="label">Удержано до списания</div><div class="value grad-text" style="font-size:34px">' + NX.fmt(S.prevented + live) + '</div><div class="delta muted">синтетический поток: ' + NX.fmt(S.prevented) + ' · живые операции демо: ' + NX.fmt(live) + '</div></div>' +
      '<dl class="kv mt"><dt>Удержано на реквизиты из стоп-листа</dt><dd>' + esc(cnt(s.iocHeld, F.tr)) + ' · ' + NX.fmt(s.iocPrevented) + '</dd><dt>Удержано по сигналам Core из кабинета</dt><dd>' + esc(cnt(s.liveHeld, F.tr)) + ' · ' + NX.fmt(s.livePrevented) + '</dd>' +
      (s.attempts ? '<dt>Предотвращённые попытки (перевода не было)</dt><dd>' + NX.num(s.attempts) + ' · планировалось ' + NX.fmt(s.attemptsSum) + ' — не входит в «удержано»</dd>' : '') +
      (s.falseHeld ? '<dt>Сняты как ложные удержания</dt><dd>' + esc(cnt(s.falseHeld, F.tr)) + ' · ' + NX.fmt(s.falseHeldSum) + ' — не входит в «удержано»</dd>' : '') + '</dl><div class="divider"></div>' +
      B.incidents.slice(0, 5).map((i) => '<div class="li"><div class="grow"><div class="t">' + esc(i.type) + '</div><div class="s">' + esc(i.client) + '</div></div><span class="small">' + (i.amount ? NX.fmt(i.amount) : '—') + '</span></div>').join('');
  }
  renderSummary();
  renderXbank();
}
function renderSummary() {
  const box = $('#aiSummary'); if (!box) return;
  const c = THREATS.map(() => 0);
  // те же данные, что в карточке «Типы угроз»: инциденты в очереди + синтетический поток
  B.incidents.forEach((i) => { c[threatIndex(i.type)]++; });
  S.threat.forEach((v, k) => (c[k] += v));
  const tot = c.reduce((a, b) => a + b, 0) || 1;
  const mxc = Math.max.apply(null, c);
  const ti = c.indexOf(mxc);
  const tied = c.filter((x) => x === mxc).length;
  const rings = NX.Graph ? (NX.Graph.detected ? NX.Graph.rings : NX.Graph.analyzeOnly().rings) : [];
  const list = iocList(), sts = list.map(effSt);
  const nAct = sts.filter(active).length;
  const liveInc = B.incidents.filter((i) => i.fromClient).length;
  const s = B.stats;
  const ic = (n) => '<span style="display:inline-flex;width:16px;height:16px;vertical-align:-3px;margin-right:6px;color:var(--accent)">' + NX.icon(n, '', 16) + '</span>';
  const lines = [
    ic('chart') + 'Синтетический поток (выборка 1:1000): обработано <b>' + esc(cnt(S.processed, F.op)) + '</b>, удержано для проверки <b>' + NX.num(S.blocked) + '</b>, удержано до списания <b>' + NX.fmt(S.prevented) + '</b>.',
    ic('target') + (!mxc ? 'Инцидентов по типам угроз пока нет.' : tied > 1
      ? 'Явного основного вектора нет: поровну (по ' + mxc + ') — ' + esc(THREATS.filter((t, k) => c[k] === mxc).join(', ')) + ' (инциденты в очереди и синтетический поток).'
      : 'Основной вектор по инцидентам в очереди и синтетическому потоку — <b>' + esc(THREATS[ti]) + '</b> (' + Math.round((c[ti] / tot) * 100) + '% случаев, как в карточке «Типы угроз»).'),
    ic('graph') + 'В графе связей: <b>' + esc(cnt(rings.length, ['мошенническая сеть', 'мошеннические сети', 'мошеннических сетей'])) + '</b>' + (rings[0] ? ', крупнейшая — ' + esc(cnt(rings[0].nodes.length, F.acc)) + ' и ' + esc(cnt(rings[0].victims.length, F.victim)) + ' на ' + NX.fmt(rings[0].stolen) : '') + ' (синтетические данные).',
    list.length ? ic('dna') + 'Активная защита: в стоп-листе <b>' + esc(cnt(nAct, F.ioc)) + '</b> (на проверке — ' + sts.filter((x) => x === 'suspected').length + ', подтверждено корреляцией — ' + sts.filter((x) => x === 'corroborated').length + ', аналитиком — ' + sts.filter((x) => x === 'confirmed').length + '); удержано <b>' + esc(cnt(s.iocHeld, F.tr)) + '</b> на эти реквизиты.' : null,
    liveInc ? ic('brain') + 'Инциденты из клиентских модулей: <b>' + NX.num(liveInc) + '</b> — сигналы с устройства (звонок, сообщение, ссылка), которых нет в транзакционном мониторинге.' : null,
    B.cons.stats.fired || B.cons.stats.refused ? '<span style="display:inline-flex;width:16px;height:16px;vertical-align:-3px;margin-right:6px;color:var(--accent)">' + consIco(16) + '</span>Финансовая конституция клиента: сработало статей — <b>' + NX.num(B.cons.stats.fired) + '</b>, удержано переводов — <b>' + NX.num(B.cons.stats.stopped) + '</b>' + (B.cons.stats.stoppedSum ? ' на ' + NX.fmt(B.cons.stats.stoppedSum) : '') + ', отклонено попыток ослабить защиту — <b>' + NX.num(B.cons.stats.refused) + '</b>.' : null,
  ].filter(Boolean);
  const recs = [
    'Приостановить операции по счетам сети «Безопасный счёт» (hold 72 ч, две подписи) и подготовить сообщение в АФМ',
    'Проверить счета, связанные с цепочкой дропов: связь ≠ вина — решение аналитика, снятое подозрение фиксируется в журнале',
    'Передать подтверждённые реквизиты из стоп-листа в Антифрод-центр НБРК',
    'Предложить клиентам 60+ свои правила защиты с близким человеком и правилом 24 часов',
    tied > 1 || !mxc ? 'Отправить push-предупреждение о самых частых схемах клиентам из группы риска' : 'Отправить push-предупреждение о схеме «' + THREATS[ti].toLowerCase() + '» клиентам из группы риска',
  ];
  box.innerHTML = '<div class="col gap-s">' + lines.map((l) => '<div>' + l + '</div>').join('') + '</div><p class="tiny muted mt-s">Сводка собрана по данным панели (шаблон, без LLM).</p><h4 class="mt mb" style="font-size:13px">Рекомендации</h4><div class="grid g2" style="gap:8px">' + recs.map((r) => '<div class="feat" style="padding:10px 12px;background:var(--bg2);border-radius:10px;border:1px solid var(--line)">' + esc(r) + '</div>').join('') + '</div>';
}

/* ================= ВХОДЯЩИЕ ОТ КЛИЕНТА ================= */
function recordHold(o) {
  const r = o.rec;
  B.holds.unshift({ id: NX.uid('hold'), ts: Date.now(), client: String(o.client || ''), amount: Number(o.amount) || 0, kind: r.kind, value: r.value, raw: dispIoc(r), status: effSt(r), source: srcText(r), firstSeen: r.firstSeen || r.ts || null, via: o.via || 'client', incidentId: o.incidentId || null });
  B.holds = B.holds.slice(0, 50);
  B.stats.iocHeld++;
  B.stats.iocPrevented += Number(o.amount) || 0;
}
// Инцидент о переводе клиента: 'held' — перевод был и удержан; 'attempt' — перевода не было
// (ATO-демо: удержана смена лимита, сумма — лишь планировавшийся перевод); null — не про перевод.
function transferKind(i) {
  if (!i || !(Number(i.amount) > 0)) return null;
  const type = String(i.type || ''), title = String(i.title || '');
  if (!/дроп|ATO|Захват|Перевод|Вишинг|Социальн/i.test(type + ' ' + title)) return null;
  if (i.heldTransfer === true) return 'held';
  if (i.heldTransfer === false || i.demo === true) return 'attempt';
  if (/ATO|Захват/i.test(type) && !/перевод/i.test(title)) return 'attempt';
  return 'held';
}
function importInbox(silent, extraItems) {
  let inbox = [];
  try { inbox = NX.inbox.all(); } catch (e) { inbox = []; }
  (extraItems || []).forEach((it) => { if (it && it.id && !inbox.some((x) => x && x.id === it.id)) inbox.unshift(it); });
  let added = 0;
  inbox.slice().reverse().forEach((item) => {
    if (!item || !item.id || B.imported.indexOf(item.id) >= 0) return;
    B.imported.push(item.id);
    const inc = Object.assign({ notes: [], factors: [], chain: [] }, item, { fromClient: true });
    if (!Array.isArray(inc.notes)) inc.notes = [];
    if (!Array.isArray(inc.factors)) inc.factors = [];
    if (!Array.isArray(inc.chain)) inc.chain = [];
    if (!inc.ts) inc.ts = Date.now();
    B.incidents.unshift(inc);
    try { attachCons(inc); } catch (e) { console.error(e); }
    added++;
    const amount = Number(item.amount) || 0;
    const tk = transferKind(item);
    if (tk === 'held' && NX.Graph) NX.Graph.addVictim(String(item.client || 'Клиент').split(' (')[0], amount, item.account);
    if (tk === 'attempt' && (Number(item.score) || 0) >= 60) { B.stats.attempts++; B.stats.attemptsSum += amount; }
    else if (tk === 'held' && (Number(item.score) || 0) >= 60) {
      const hit = iocForAccount(item.account);
      if (hit && strong(effSt(hit))) recordHold({ client: item.client, amount, rec: hit, via: 'client', incidentId: item.id });
      else { B.stats.liveHeld++; B.stats.livePrevented += amount; }
    }
    if (!silent) {
      const d = dnaOf(inc);
      if (d) logCycle('understand', 'Сравнение с обычным переводом · индекс ' + Math.round(Number(d.index) || 0) + ' — ' + dnaTierLabel(d) + ': ' + String(item.client || 'клиент'), { inc: inc.id });
      else logCycle('detect', 'Инцидент от клиента: ' + String(item.title || ''), { inc: inc.id });
      NX.toast('Новый инцидент от клиента', String(item.title || ''), 'high', 'brain');
    }
  });
  if (B.imported.length > 500) B.imported = B.imported.slice(-500);
  if (B.incidents.length > 120) B.incidents = B.incidents.slice(0, 120);
  if (added) { saveB(); render(); }
}

export { STATUS, importInbox, openAccount, openIncident, recordHold, renderAccounts, renderAnalytics, renderIncidents,
  renderSummary, setIncFilter, setStatus, transferKind };
