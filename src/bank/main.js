/* =====================================================================
   NEXUS AI — Fraud Fusion Center · кибер + антифрод
   Устройство, звонок, сообщение и перевод в одном инциденте.
   Жизненный цикл IOC (подозрение → корреляция → решение аналитика
   в четыре глаза), граф связей с PPR, честные метрики.
   Поток операций синтетический (выборка 1:1000). Концепт команды
   NEXUS AI, не является продуктом банка-организатора.
   v4 (spec 2.4): разделы Сейчас · Мониторинг · Граф · Счета · Инциденты · Аналитика,
   стандартное окно банка (stdModal), подтверждение hold с основанием.
   ===================================================================== */

'use strict';

import { $, $$, B, INBOX_KEY, NX, PAGE_T0, PAL, ROLES, SYNTH_NOTE, VIEWS, VIEW_ALIAS, audit, dead, esc, noSynth,
  rgbaOf, roleOf, saveB, setDead, signer } from './state.js';
import { active, brief, current, dispIoc, effSt, factorText, findIoc, go, iocKey, mmss, quoteOf, render, srcText,
  stChip, stLabel, strong } from './ioc.js';
import { catchUp, clientTxRow, hoverPause, ingest, nextTxId, paused, setPaused, streamTick, streamTimer, updateTps,
  warmUp } from './stream.js';
import { closeBtn, closeLive, drawFlow, handleBankCallCleared, handleDecoyStart, handleShieldAlert, handleShieldEnd,
  handleShieldLead, liveState, openTile, renderAlerts, renderKpis, renderLive, renderMiniStream, runAttack } from './overview.js';
import { CONS_KEY, CONS_WINDOW, consClick, consWhyHTML, gName, onConsChange, onConsHit, onGuardianReq, onGuardianResp,
  onProtective, openConsLog, protNow, renderConsPanel, str } from './constitution.js';
import { bmodal, openTx, renderMonitor, setMonFilter } from './monitor.js';
import { approve, corroborateFromGraph, handleIocUpdate, handleIocs, handleSeen, modalRefresh, openAudit, openIoc,
  renderImmunity, roleSwitchHTML, scheduleReplayCorrelation } from './intel.js';
import { holdNodeById, initGraph, lastPpr, pickPpr, renderRings, ringHoldStep, runDetect } from './graph.js';
import { STATUS, importInbox, openAccount, openIncident, recordHold, renderSummary, setIncFilter } from './incidents.js';
import { SR_INC, SR_ST, TC_ST, dnaExplain, dnaHTML, dnaTierLabel, emRelease, handleEmergency, handleManip,
  handleSafeReturn, logCycle, openCycle, renderCycle, renderTc, tcAdd, tcInlineHTML, tcResolve, tcRespond } from './live.js';
import { chainNodeClick, chainResult, chainsNow, openChainLog, propAction, selectChain, showChain, xbCheck, xbShare } from './chain.js';

/* ================= API ДЛЯ СЦЕНЫ (stage.html) ================= */
// Граф: автофокус на реквизите, корреляция с дроп-сетью, PPR и объясняющий путь.
function focusGraphOnIoc(value, opts) {
  const o = opts || {};
  if (!o.stay) go('graph');
  const rec = findIoc(value == null ? null : value);
  if (!rec) { NX.toast('Нет реквизитов для фокуса', 'Стоп-лист пока пуст', 'info', 'graph'); return { ok: false, reason: 'no_ioc' }; }
  if (!NX.Graph) return { ok: false, reason: 'no_graph', ioc: brief(rec) };
  const res = NX.Graph.addIoc(rec, { status: effSt(rec), history: !noSynth(rec) });
  if (!res || !res.node) {
    renderImmunity(false);
    return { ok: false, reason: (res && res.reason) || 'not_in_graph', ioc: brief(rec), status: effSt(rec), label: stLabel(effSt(rec)) };
  }
  if (!NX.Graph.detected) runDetect(true);
  const upd = corroborateFromGraph(rec, res, 0) || rec;
  const node = res.node;
  NX.Graph.select(node); // nodePanel: PPR + подсветка пути
  NX.Graph.focus(node, { ms: 5000, k: o.k || 1.1 });
  const path = NX.Graph.explainPath(node, NX.Graph.hub);
  const st = effSt(upd);
  const synth = NX.Graph.isSynthetic ? NX.Graph.isSynthetic(node) : !!node.synthHistory;
  return {
    ok: true, ioc: brief(upd), status: st, label: stLabel(st), corroborated: strong(st), path: path ? path.text : null,
    // корреляция по графу держится на сгенерированной истории счёта (демо) — сцена должна это сказать
    graphSynthetic: synth, graphNote: synth ? SYNTH_NOTE : '',
    ppr: lastPpr.map((x) => ({ label: x.node.label, account: NX.Graph.disp(x.node), role: x.node.role, score: Math.round(x.score * 10000) / 10000, rel: x.rel })),
  };
}
function holdCardHTML(h) {
  const held = h.decision === 'hold' && !h.released;
  const tone = held ? [rgbaOf(PAL.ok, 0.4), 'var(--ok)'] : h.decision === 'stepup' ? [rgbaOf(PAL.warn, 0.42), 'var(--warn)'] : ['var(--line2)', 'var(--line3)'];
  const title = h.released ? 'Удержание снято' : held ? 'Удержан до потери' : h.decision === 'stepup' ? 'Усиленная проверка перевода' : 'Перевод не удержан';
  const sub = h.released ? 'Реквизит снят как ложное срабатывание: удержание перевода снято, в «предотвращено» он больше не входит.' : held ? 'Перевод удержан для проверки (hold до 72 ч), клиенту — звонок с официального номера банка.' : h.decision === 'stepup' ? 'Реквизит на проверке (один источник): перевод не удерживается — пауза, подтверждение и звонок клиенту.' : 'Реквизит не в активном стоп-листе — действует обычный скоринг.';
  return '<div class="live-banner mb" id="holdCard" style="border-color:' + tone[0] + ';border-left-color:' + tone[1] + ';background:var(--panel)">' +
    '<div class="row between wrap"><div class="row gap-s">' + NX.icon(held ? 'shieldCheck' : 'alert', '', 20) + '<b>' + esc(title) + '</b>' + stChip(h.status) + '</div><div class="row gap-s"><span class="tiny muted">' + NX.time(h.ts) + '</span>' + closeBtn('hold') + '</div></div>' +
    '<div class="row wrap gap-l mt-s" style="align-items:flex-end"><div><div class="cons-amt">' + NX.fmt(h.amount) + '</div><div class="small">' + esc(h.client) + ' → <span class="mono">' + esc(h.raw) + '</span></div></div>' +
    '<div class="small muted grow" style="min-width:220px">Реквизит получен <b>' + esc(mmss(h.ageMs)) + '</b> назад' + (h.fromDecoy ? ' из звонка-ловушки' : '') + ' (' + esc(h.source) + ')' + (h.latencyMs != null ? ' · реквизит доставлен в банк за <b>' + h.latencyMs + ' мс</b>' : '') + ' · индекс риска ' + h.score + '</div></div>' +
    (h.quote ? '<div class="small mt-s">«' + esc(h.quote) + '» <span class="tiny muted">— фраза мошенника из звонка-ловушки</span></div>' : '') +
    '<p class="small mt-s">' + esc(sub) + '</p>' +
    (h.dna ? dnaHTML(h.dna) : '') +
    (h.tcId ? tcInlineHTML(h.tcId) : '') +
    '<p class="tiny muted mt-s">Второй клиент синтетический (демо). Решение вычислено, а не задано сценарием: берётся самое строгое из статуса реквизита в стоп-листе и Transaction DNA; индекс риска — тем же скорингом, что и в кабинете клиента.' + (h.dna && h.dna.callAssumed ? ' Сигнал «идёт звонок» в демо задан сценарием сцены; в продукте его даёт мобильный SDK.' : '') +
      (h.graphSynthetic ? ' Статус «подтверждён корреляцией» получен по графу связей, а ' + esc(SYNTH_NOTE) + '.' : '') + '</p>' +
    '<div class="row wrap gap-s mt-s">' + (h.incidentId ? '<button type="button" class="btn sm" data-inc="' + esc(h.incidentId) + '">Открыть инцидент</button>' : '') + (h.iocId ? '<button type="button" class="btn sm" data-ioc="' + esc(h.iocId) + '">Карточка реквизита</button>' : '') + '</div></div>';
}
// Индекс риска перевода синтетического клиента — тем же NX.scoreTransfer и тем же профилем,
// что client.js secondClient (баланс 1 450 000 ₸, три перевода 25–35 тыс. ₸, без сигналов Core).
function stageProfileState() {
  const now = Date.now(), DAY = 86400000;
  return {
    version: 2,
    user: { name: 'Сауле Д.', short: 'Сауле', balance: 1450000, savings: 0, card: '', cardBlocked: false },
    transactions: [25000, 30000, 35000].map((a, i) => ({ id: 'syn' + i, ts: now - (9 + i * 14) * DAY, type: 'transfer', category: 'Переводы', merchant: 'Перевод', amount: -a })),
    events: [], devices: [], family: [], subsCancelled: [], scoreHistory: [], goal: { name: '', target: 1, saved: 0 },
    settings: { twoFA: true, pushAlerts: true, biometrics: false, nightLimit: false, geoLock: false, remoteAccessBlock: true, transferLimit: 1000000, scamCallProtect: false, coolingPeriod: true },
  };
}
// Transaction DNA второго клиента: NX.DNA.assess на том же синтетическом профиле (если dna.js загружен),
// иначе — r.dna из NX.scoreTransfer. ctx.callActive по умолчанию true: в сюжете сцены Сауле Д. говорит с мошенником.
function stageDna(account, amount, o, sc) {
  if (NX.DNA && typeof NX.DNA.assess === 'function') {
    const tmp = stageProfileState(), saved = NX.state;
    try {
      NX.state = tmp;
      let prof = null;
      try { prof = typeof NX.DNA.profile === 'function' ? NX.DNA.profile(tmp) : null; } catch (e) { prof = null; }
      const callActive = o.callActive !== false;
      // реквизит из стоп-листа — тот же фактор, что в NX.scoreTransfer (flagged_recipient)
      const iocSt = sc && sc.ioc && typeof sc.ioc === 'object' ? String(sc.ioc.status || '') : '';
      const recipientFlag = sc && sc.mule ? 'mule' : /^(confirmed|corroborated|suspected)$/.test(iocSt) ? iocSt : null;
      const flagBasis = sc && sc.ioc && typeof sc.ioc === 'object' && !sc.mule ? String(sc.ioc.basis || '') : '';
      const d = NX.DNA.assess({ amount, newRecipient: true, recipient: account, hour: new Date().getHours(), recipientFlag, recipientFlagBasis: flagBasis, recipientFlagSynthetic: !!(sc && sc.ioc && sc.ioc.syntheticGraph) },{ callActive, scamSignal: false, weakenAttempt: false, emergency: false });
      if (d && typeof d === 'object') return Object.assign({}, d, { profileSummary: prof && prof.summary ? String(prof.summary) : '', callAssumed: callActive });
    } catch (e) { /* модуль DNA другого пакета — не роняем панель */ } finally { NX.state = saved; }
  }
  return sc && sc.dna && typeof sc.dna === 'object' ? sc.dna : null;
}
function stageScore(account, amount) {
  if (typeof NX.scoreTransfer !== 'function') return null;
  const tmp = stageProfileState();
  const saved = NX.state;
  try {
    NX.state = tmp;
    const r = NX.scoreTransfer({ amount, account, recipientId: null, purpose: '' });
    return r && typeof r.score === 'number' ? r : null;
  } catch (e) { return null; } finally { NX.state = saved; }
}
// «Второй клиент» переводит на тот же реквизит: решение — по статусу IOC в стоп-листе.
function secondClientTransfer(ioc, opts) {
  const o = opts || {};
  let rec = findIoc(ioc == null ? null : ioc);
  if (!rec) { NX.toast('Нет реквизита в стоп-листе', 'Сначала мошенник должен назвать реквизит в звонке-ловушке', 'info', 'info'); return { ok: false, reason: 'no_ioc' }; }
  const amount = Number(o.amount) || 380000;
  const client = String(o.client || 'Сауле Д., 67 · Шымкент');
  const city = String(o.city || 'Шымкент');
  let st = effSt(rec);
  // проверка по графу в момент решения (как в проде: корреляция до списания)
  if (st === 'suspected' && rec.kind !== 'domain') { const u = corroborateFromGraph(rec, null, 3); if (u) { rec = u; st = effSt(u); } }
  // индекс риска — тем же NX.scoreTransfer, что и в кабинете (client.js secondClient), на синтетическом профиле
  const sc = stageScore(dispIoc(rec), amount);
  const dna = stageDna(dispIoc(rec), amount, o, sc);
  const dTier = dna ? String(dna.tier || '') : '';
  // самое строгое из статуса реквизита в стоп-листе и уровня Transaction DNA
  const decision = strong(st) || dTier === 'hold' ? 'hold' : st === 'suspected' || dTier === 'cooling' || dTier === 'check' ? 'stepup' : 'pass';
  const now = Date.now();
  const m = B.iocMeta[iocKey(rec)] || {};
  const firstSeen = rec.firstSeen || rec.ts || now;
  const fromDecoy = /decoy|ловушк|приман/i.test(srcText(rec));
  const gnode = NX.Graph ? NX.Graph.findIoc(rec.kind, rec.value) : null;
  const graphSynthetic = strong(st) && (rec.signals || []).indexOf('graph') >= 0 && !!(gnode && NX.Graph.isSynthetic && NX.Graph.isSynthetic(gnode));
  const score = sc ? sc.score : NX.combine([decision === 'hold' ? 80 : decision === 'stepup' ? 40 : 0, 18].filter((x) => x > 0));
  const scoreFacts = sc ? sc.factors.filter((f) => f && !f.rule && f.key !== 'ioc' && f.key !== 'ioc_suspected').slice(0, 3).map(factorText) : ['Новый получатель'];
  const dnaFacts = dna ? ['Отклонение от обычного перевода: индекс ' + Math.round(Number(dna.index) || 0) + ' — ' + dnaTierLabel(dna)].concat((dna.factors || []).filter(Boolean).slice(0, 4).map((f) => 'Обычный перевод · ' + (str(f.label) || str(f.key)) + (str(f.detail) ? ': ' + str(f.detail) : ''))) : [];
  const facts = [active(st) ? 'реквизит в стоп-листе: ' + stLabel(st) : 'реквизит: ' + stLabel(st), 'источник: ' + srcText(rec)].concat(graphSynthetic ? ['корреляция по графу: ' + SYNTH_NOTE] : [], dnaFacts.length ? dnaFacts : scoreFacts);
  const tx = { id: nextTxId(), ts: now, client: client + ' (синтет.)', to: dispIoc(rec), amount, score, channel: 'Мобильное приложение', city, device: 'известное', facts, fraud: false, threat: -1, live: true, iocHit: true, decision: decision === 'hold' ? 'block' : decision === 'stepup' ? 'stepup' : 'pass' };
  ingest(tx);
  const inc = {
    id: NX.uid('inc'), ts: now, client: client + ' (синтетический клиент)', type: 'Социальная инженерия',
    title: (decision === 'hold' ? 'Удержан до потери: ' : decision === 'stepup' ? 'Усиленная проверка: ' : 'Перевод: ') + NX.fmt(amount) + ' → реквизит ' + (fromDecoy ? 'из звонка-ловушки' : 'из стоп-листа'),
    score, amount, account: dispIoc(rec), source: 'Стоп-лист NEXUS · ' + srcText(rec), status: decision === 'pass' ? 'resolved' : 'new',
    factors: facts, details: quoteOf(rec) ? 'Фраза мошенника: «' + quoteOf(rec) + '»' : '',
    chain: [
      { t: 'Реквизит назван мошенником (' + srcText(rec) + ')', ts: firstSeen },
      m.lat != null ? { t: 'реквизит доставлен в банк за ' + m.lat + ' мс', ts: firstSeen + m.lat } : null,
      strong(st) ? { t: 'Статус реквизита: ' + stLabel(st) + (graphSynthetic ? ' (граф связей: ' + SYNTH_NOTE + ')' : ''), ts: rec.lastChange || now } : null,
      dna ? { t: 'Отклонение от обычного перевода: индекс ' + Math.round(Number(dna.index) || 0) + ' — ' + dnaTierLabel(dna), ts: now - 1 } : null,
      { t: 'Попытка перевода ' + NX.fmt(amount) + ' — ' + (decision === 'hold' ? 'удержан для проверки' : decision === 'stepup' ? 'усиленная проверка' : 'пропущен'), ts: now },
    ].filter(Boolean),
    notes: [], synthetic: true, stage: true, victimLabel: 'Сауле Д., 67', victimAccount: 'KZ•• •••• •••• 7731 (синтет.)',
    dna: dna || undefined,
  };
  B.incidents.unshift(inc);
  // Trust Circle второго клиента: сын Ерлан получает запрос на проверку без реквизитов и без доступа к деньгам
  let tc = null;
  if (decision !== 'pass' && o.trustCircle !== false) {
    tc = tcAdd({ id: NX.uid('tc'), client: 'Сауле Д., 67', guardian: { name: 'Ерлан', relation: 'сын' }, amount, reason: 'перевод новому получателю удержан для проверки', source: 'second_client', incId: inc.id, call: !dna || dna.callAssumed !== false });
    inc.tcId = tc.id;
    inc.chain.push({ t: 'Близкие: запрос на проверку отправлен доверенному лицу — Ерлан (сын)', ts: now + 1 });
    NX.bus.emit('trust_circle_request', { id: tc.id, client: tc.client, guardian: 'Ерлан', relation: 'сын', message: tc.msg, masked: { amount: tc.amountText, recipient: 'новый получатель' }, incidentId: inc.id, secondClient: true });
  }
  if (decision === 'hold') recordHold({ client, amount, rec, via: 'second_client', incidentId: inc.id });
  audit('second_client_hold', iocKey(rec), dispIoc(rec), NX.fmt(amount) + ' · ' + (decision === 'hold' ? 'удержан' : decision === 'stepup' ? 'усиленная проверка' : 'пропущен'), { who: 'NEXUS · стоп-лист', role: 'система' });
  if (NX.Graph && decision === 'hold') {
    const node = NX.Graph.findIoc(rec.kind, rec.value);
    NX.Graph.addVictim('Сауле Д., 67', amount, node || dispIoc(rec), inc.victimAccount);
  }
  saveB();
  const info = { ok: true, decision, held: decision === 'hold', amount, client, city, score, ioc: brief(rec), status: st, label: stLabel(st), ageMs: now - firstSeen, latencyMs: m.lat != null ? m.lat : null, quote: quoteOf(rec), incidentId: inc.id, ts: now, graphSynthetic, graphNote: graphSynthetic ? SYNTH_NOTE : '',
    dna: dna ? { index: Math.round(Number(dna.index) || 0), tier: dTier || null, tierLabel: dnaTierLabel(dna), explain: dnaExplain(dna), factors: (dna.factors || []).filter(Boolean).map((f) => ({ key: str(f.key), label: str(f.label), points: Number(f.points) || 0, detail: str(f.detail) })), profile: dna.profileSummary || '', callAssumed: !!dna.callAssumed } : null,
    trustCircle: tc ? { id: tc.id, guardian: 'Ерлан (сын)', status: tc.status, message: tc.msg } : null };
  liveState.hold = { ts: now, decision, amount, client, raw: dispIoc(rec), status: st, source: rec.source || srcText(rec), fromDecoy, ageMs: info.ageMs, latencyMs: info.latencyMs, quote: info.quote, score, incidentId: inc.id, iocId: rec.id, graphSynthetic, dna: dna || null, tcId: tc ? tc.id : null };
  if (dna) logCycle('understand', 'Отклонение от обычного перевода второго клиента: индекс ' + info.dna.index + ' — ' + info.dna.tierLabel, { inc: inc.id });
  logCycle('protect', (decision === 'hold' ? 'Удержан до потери: ' : decision === 'stepup' ? 'Усиленная проверка: ' : 'Пропущен: ') + NX.fmt(amount) + ' · Сауле Д., 67 → реквизит из стоп-листа', { inc: inc.id });
  if (tc) logCycle('protect', 'Близкие: запрос на проверку — Ерлан (сын)', { inc: inc.id });
  if (!o.stay) go('overview'); else render();
  renderLive();
  const card = $('#holdCard');
  if (card && card.scrollIntoView) { try { card.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } catch (e) { /* ignore */ } }
  NX.toast(decision === 'hold' ? 'Удержан до потери' : decision === 'stepup' ? 'Усиленная проверка перевода' : 'Перевод пропущен', NX.fmt(amount) + ' · ' + client + ' → ' + dispIoc(rec) + ' · реквизит получен ' + mmss(info.ageMs) + ' назад', decision === 'hold' ? 'ok' : 'warn', decision === 'hold' ? 'shieldCheck' : 'alert');
  NX.bus.emit('second_client_tx', info);
  return info;
}
NX.BankStage = {
  focusGraphOnIoc,
  secondClientTransfer,
  openIoc: (v) => openIoc(v),
  latestIoc: () => brief(findIoc(null)),
  lastLatency: () => (B.lastIoc && B.lastIoc.lat != null ? B.lastIoc.lat : null),
  go: (v) => go(v),
  // 3-минутный показ (stage ?short=1): открыть свежий инцидент клиента (по имени) — в окне кнопка «Позвонить клиенту с официального номера»
  openIncidentFor: (client) => {
    const first = String(client || '').trim().split(/\s+/)[0] || '';
    const list = B.incidents.filter((i) => !first || String(i.client || '').indexOf(first) >= 0).sort((a, b) => (Number(b.ts) || 0) - (Number(a.ts) || 0));
    const i = list.find((x) => x.fromClient) || list[0];
    if (!i) return { ok: false, reason: 'no_incident' };
    go('incidents');
    openIncident(i.id);
    return { ok: true, id: i.id, client: i.client, live: !!(i.bankCall && i.bankCall.until > Date.now()) };
  },
  // финансовая конституция клиента глазами банка (только чтение): счётчики и последнее событие
  constitutionStats: () => {
    const s = B.cons.stats, last = B.cons.log[0] || null, prot = protNow();
    return { fired: s.fired, stopped: s.stopped, stoppedSum: s.stoppedSum, confirms: s.confirms, refused: s.refused, guardianRequests: s.guardianReq, guardianRejects: s.guardianReject, protective: !!prot, byArticle: Object.assign({}, s.byN), last: last ? { type: last.type, title: last.title, ts: last.ts, incidentId: last.incId || null } : null };
  },
  openConstitution: () => { go('overview'); openConsLog(); },
  // 3.0: Scam Chain (PREDICT + INVESTIGATE) → {chainId, nodes, hops, minutesToCashout, linkedAccounts, propagated, …}
  showChain: (v, opts) => showChain(v, opts),
  chains: () => chainsNow().map((c) => chainResult(c)),
  // Trust Circle второго клиента: ответ сына Ерлана в демо ('hold' — «Нужна проверка — удержать», 'ok' — «Всё в порядке — я рядом»)
  trustCircleRespond: (verdict, id) => tcRespond(id || null, verdict),
  trustCircle: () => B.tc.slice(0, 10).map((e) => ({ id: e.id, client: e.client, guardian: gName(e.guardian), message: e.msg, status: e.status, source: e.source, incidentId: e.incId })),
  // цикл DETECT → RECOVER: последние живые события по стадиям
  cycle: () => B.cycle.slice(0, 30).map((e) => ({ stage: e.st, text: e.t, ts: e.ts })),
  safeReturnCases: () => B.incidents.filter((i) => i.kind === 'safe_return').map((i) => ({ caseId: i.caseId, status: i.srStatus, incidentId: i.id, amount: i.amount, client: i.client })),
};

/* Расширения панели (leak-radar.js): инцидент по внешнему ключу, IOC из этой же вкладки, цикл защиты.
   make(copy|null) → поля инцидента; статус и журнал аналитика не перезаписываются, заметки — только новые (по key). */
NX.BankExt = {
  upsertIncident(extKey, make) {
    if (dead || !extKey || typeof make !== 'function') return null;
    let inc = B.incidents.find((i) => i.extKey === extKey);
    const isNew = !inc;
    const patch = make(inc ? JSON.parse(JSON.stringify(inc)) : null) || {};
    const addNotes = Array.isArray(patch.addNotes) ? patch.addNotes : [];
    delete patch.addNotes;
    // setStatus: решение расширения (например, конверт закрыт) переводит открытый инцидент в этот статус
    const setSt = STATUS[patch.setStatus] ? patch.setStatus : null;
    delete patch.setStatus;
    if (!inc) {
      inc = Object.assign({ id: NX.uid('inc'), ts: Date.now(), status: 'new', chain: [], factors: [], notes: [] }, patch, { extKey });
      B.incidents.unshift(inc);
      if (B.incidents.length > 120) B.incidents.length = 120;
    } else {
      Object.keys(patch).forEach((k) => { if (['id', 'extKey', 'status', 'notes', 'ts'].indexOf(k) < 0) inc[k] = patch[k]; });
      if (patch.reopen && (inc.status === 'resolved' || inc.status === 'false_positive')) inc.status = 'progress';
    }
    if (setSt && inc.status !== setSt && (inc.status === 'new' || inc.status === 'progress')) inc.status = setSt;
    if (!Array.isArray(inc.notes)) inc.notes = [];
    addNotes.forEach((n) => { if (n && n.key && !inc.notes.some((x) => x.key === n.key)) inc.notes.push({ ts: Number(n.ts) || Date.now(), t: String(n.t || ''), by: String(n.by || 'NEXUS · Карты для магазинов'), key: n.key }); });
    saveB();
    render();
    if (modalRefresh && NX.isModalOpen()) modalRefresh();
    return { id: inc.id, isNew };
  },
  incidentId: (extKey) => { const i = B.incidents.find((x) => x.extKey === extKey); return i ? i.id : null; },
  openIncident: (id) => { if (B.incidents.some((x) => x.id === id)) { go('incidents'); openIncident(id); return true; } return false; },
  // NX.iocs.add в этой же вкладке: шина не доставляет себе 'ioc' — узел графа и иммунитет обновляем напрямую
  ingestIocs: (p) => handleIocs(p || {}, null),
  logCycle: (st, t, ref) => logCycle(st, t, ref),
  go: (v) => go(v),
  current: () => current,
  signer: () => signer(),
};

/* ================= РОЛЬ ================= */
function renderRoleSidebar() {
  let host = $('#roleSwitch');
  if (!host) {
    const card = $('.sidebar-foot .card');
    if (card) { host = document.createElement('div'); host.id = 'roleSwitch'; host.className = 'mt-s'; card.appendChild(host); }
  }
  if (host) host.innerHTML = roleSwitchHTML();
  const nm = $('#analystName') || $('.sidebar-foot .card b');
  if (nm) nm.textContent = 'Смена №2 · ' + ROLES[roleOf()].name;
  const rl = $('#analystRole') || $('.sidebar-foot .card .small.muted');
  if (rl) rl.textContent = ROLES[roleOf()].title;
}
function setRole(k) {
  if (!ROLES[k] || k === roleOf()) return;
  B.role = k;
  audit('role_switch', 'role', ROLES[k].title, signer(k));
  renderRoleSidebar();
  renderImmunity(false);
  if (NX.Graph && NX.Graph.detected) renderRings(NX.Graph.rings);
  if (modalRefresh && NX.isModalOpen()) modalRefresh();
  NX.toast('Роль: ' + ROLES[k].title, signer(k), 'info', 'users');
}

/* ================= СБРОС ================= */
function askReset() {
  const box = bmodal('<h3>Сбросить демо?</h3><p class="small muted mt-s">Все демо-данные вернутся к исходному состоянию — и здесь, в панели банка (инциденты, стоп-лист реквизитов, журнал), и в кабинете клиента во всех открытых вкладках. Согласие на анализ звонка сохраняется.</p><div class="row wrap mt" style="justify-content:flex-end"><button type="button" class="btn" data-close>Отмена</button><button type="button" class="btn danger" id="rstGo">' + NX.icon('reset') + 'Сбросить</button></div>');
  const b = $('#rstGo', box);
  if (b) b.onclick = () => { setDead(true); clearTimeout(streamTimer); NX.resetAll(); };
}
function onRemoteReset(p) {
  if (p && p.t0 && p.t0 < PAGE_T0) return; // этот сброс уже учтён: страница загружена после него
  setDead(true);
  clearTimeout(streamTimer);
  setTimeout(() => { try { window.location.reload(); } catch (e) { /* ignore */ } }, 60);
}

/* ================= ШИНА ================= */
function onBus(msg, local) {
  if (!msg || dead) return;
  const p = msg.payload || {};
  if (msg.type === 'ioc_update') { handleIocUpdate(p, local); return; } // свои изменения тоже перерисовываем
  if (local) return;
  switch (msg.type) {
    case 'attack_start':
      liveState.attack = { client: p.client, steps: [], risk: 0, incidentId: null };
      renderLive();
      logCycle('detect', 'NEXUS Core: начата атака на клиента ' + String(p.client || ''));
      NX.toast('Начата атака на клиента', String(p.client || '') + ' · NEXUS Core отслеживает цепочку', 'high', 'alert');
      break;
    case 'attack_step':
      if (!liveState.attack) liveState.attack = { client: p.client, steps: [], risk: 0, incidentId: null };
      liveState.attack.steps.push({ i: Number(p.i) || 0, t: String(p.t || ''), amount: p.amount, score: p.score, ts: Date.now() });
      liveState.attack.risk = Math.max(liveState.attack.risk, Math.round(Number(p.risk) || 0), Math.round(Number(p.score) || 0));
      renderLive();
      if (current !== 'overview') NX.toast('Шаг атаки ' + ((Number(p.i) || 0) + 1), String(p.t || ''), (Number(p.i) || 0) >= 3 ? 'high' : 'warn');
      break;
    case 'incident':
      importInbox(false, [p]);
      if (p.demo) { if (!liveState.attack) liveState.attack = { client: p.client, steps: [], risk: Number(p.score) || 0, incidentId: null }; liveState.attack.incidentId = p.id; renderLive(); }
      break;
    case 'client_tx': ingest(clientTxRow(p)); if (current === 'overview') { renderMiniStream(false); renderKpis(false); renderAlerts(false); } break;
    case 'ioc': handleIocs(p, msg); break;
    case 'ioc_seen': handleSeen(p); break;
    case 'shield_alert': handleShieldAlert(p); break;
    case 'shield_lead': handleShieldLead(p); break;
    case 'shield_end': handleShieldEnd(p); break;
    case 'bank_call_cleared': handleBankCallCleared(p); break;
    case 'decoy_start': handleDecoyStart(p); break;
    case 'decoy_end':
    case 'decoy_stop':
      if (liveState.call) { liveState.call.decoyEnd = true; renderLive(); }
      break;
    case 'card': if (p.blocked) NX.toast('Клиент заблокировал карту', String(p.client || ''), 'warn', 'lock'); break;
    // финансовая конституция клиента (NX.Constitution в кабинете)
    case 'constitution_hit': onConsHit(p); break;
    case 'constitution_change': onConsChange(p); break;
    case 'protective_mode': onProtective(p); break;
    case 'guardian_request': onGuardianReq(p); break;
    case 'guardian_response': onGuardianResp(p); break;
    // 3.0: детектор манипуляций, «Заблокировать всё», Возврат денег, Trust Circle второго клиента
    case 'manip_update': handleManip(p); break;
    case 'emergency_shield': handleEmergency(p); break;
    case 'safe_return_case': handleSafeReturn(p); break;
    case 'safe_return_update': { // ответ из другой вкладки банка
      const inc = B.incidents.find((i) => i.kind === 'safe_return' && i.caseId === str(p.caseId));
      if (inc && SR_ST[p.status] && inc.srStatus !== p.status) { inc.srStatus = p.status; inc.status = SR_INC[p.status]; (inc.srHist = inc.srHist || []).push({ ts: Date.now(), status: p.status, by: 'другая вкладка панели', note: str(p.note) }); saveB(); render(); }
      break;
    }
    case 'trust_circle_response': {
      const e = tcResolve(str(p.id), p.verdict === 'ok' || p.verdict === 'approve' ? 'ok' : 'hold', str(p.by) || 'guardian');
      if (e) { saveB(); logCycle('protect', 'Близкие: ' + gName(e.guardian) + ' — ' + TC_ST[e.status][0], e.incId ? { inc: e.incId } : null); render(); renderLive(); }
      break;
    }
    case 'reset': onRemoteReset(p); break;
    default: break;
  }
}

/* ================= INIT ================= */
function onDocClick(e) {
  const t = e.target;
  if (!t || !t.closest) return;
  let el;
  if ((el = t.closest('[data-goto]'))) { go(el.dataset.goto); return; }
  if ((el = t.closest('[data-run-attack]'))) { runAttack(); return; }
  if ((el = t.closest('[data-tile]'))) { openTile(el.dataset.tile); return; }
  if ((el = t.closest('[data-role]'))) { setRole(el.dataset.role); return; }
  if ((el = t.closest('[data-approve]'))) { approve(el.dataset.approve); return; }
  if ((el = t.closest('[data-live-close]'))) { closeLive(el.dataset.liveClose); return; }
  if ((el = t.closest('[data-live-graph]'))) { go('graph'); if (NX.Graph && !NX.Graph.detected) runDetect(false); return; }
  if ((el = t.closest('[data-audit]'))) { openAudit(); return; }
  if ((el = t.closest('[data-cons-log]'))) { openConsLog(); return; }
  if ((el = t.closest('[data-cons]'))) { consClick(el.dataset.cons); return; }
  if ((el = t.closest('[data-cycle]'))) { openCycle(el.dataset.cycle); return; }
  if ((el = t.closest('[data-chain-detect]'))) { runDetect(false); return; }
  if ((el = t.closest('[data-chain]'))) { selectChain(el.dataset.chain, true); return; }
  if ((el = t.closest('[data-chain-node]'))) { chainNodeClick(el.dataset.chainNode); return; }
  if ((el = t.closest('[data-chain-focus]'))) { selectChain(el.dataset.chainFocus, true); const gw = $('#graphWrap'); if (gw && gw.scrollIntoView) { try { gw.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } catch (er) { /* ignore */ } } return; }
  if ((el = t.closest('[data-chain-log]'))) { openChainLog(); return; }
  if ((el = t.closest('[data-prop-check]'))) { propAction(el.dataset.propCheck, 'review'); return; }
  if ((el = t.closest('[data-prop-clear]'))) { propAction(el.dataset.propClear, 'clear'); return; }
  if ((el = t.closest('[data-prop-restore]'))) { propAction(el.dataset.propRestore, 'restore'); return; }
  if ((el = t.closest('[data-show-chain]'))) { NX.closeModal(); showChain(el.dataset.showChain); return; }
  if ((el = t.closest('[data-tc]'))) { tcRespond(el.dataset.tc, el.dataset.tcV); return; }
  if ((el = t.closest('[data-em-release]'))) { emRelease(); return; }
  if ((el = t.closest('[data-xb-check]'))) { xbCheck(el.dataset.xbCheck); return; }
  if ((el = t.closest('[data-xb-share]'))) { xbShare(el.dataset.xbShare); return; }
  if ((el = t.closest('[data-gzoom]'))) {
    if (NX.Graph) { const z = el.dataset.gzoom; if (z === 'in') NX.Graph.zoom(1.25); else if (z === 'out') NX.Graph.zoom(0.8); else NX.Graph.fit(); }
    return;
  }
  if ((el = t.closest('[data-ppr]'))) { pickPpr(Number(el.dataset.ppr)); return; }
  if ((el = t.closest('[data-ring]'))) { ringHoldStep(el.dataset.ring); return; }
  if ((el = t.closest('[data-hold]'))) { holdNodeById(el.dataset.hold); return; }
  if ((el = t.closest('[data-acc]'))) { openAccount(el.dataset.acc); return; }
  if ((el = t.closest('[data-ioc]'))) { openIoc(el.dataset.ioc); return; }
  if ((el = t.closest('[data-inc]'))) { openIncident(el.dataset.inc); return; }
  if ((el = t.closest('[data-tx]'))) { openTx(el.dataset.tx); return; }
}
function onDocKey(e) {
  if (e.key === 'Escape') { const sb = $('.sidebar'); if (sb && sb.classList.contains('open') && NX.closeSidebar) NX.closeSidebar(); return; }
  if (e.key !== 'Enter' && e.key !== ' ') return;
  const t = e.target;
  if (!t || !t.closest || t.tagName === 'BUTTON' || t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT') return;
  if (t.closest('[data-inc],[data-tx],[data-acc],[data-ioc],[data-cons],[data-cons-log]')) { e.preventDefault(); onDocClick(e); }
}
function initHoverPause() {
  [['#alerts', 'alerts'], ['#miniStream', 'mini'], ['#monBody', 'mon']].forEach((x) => {
    const el = $(x[0]); if (!el) return;
    const host = el.closest('.table-wrap') || el;
    host.addEventListener('mouseenter', () => { hoverPause[x[1]] = true; });
    // строка в фокусе с клавиатуры: поток не перерисовывается, чтобы фокус не пропал
    host.addEventListener('focusin', () => { hoverPause[x[1]] = true; });
    host.addEventListener('focusout', (ev) => { if (!host.contains(ev.relatedTarget)) hoverPause[x[1]] = false; });
    host.addEventListener('mouseleave', () => {
      hoverPause[x[1]] = false;
      if (x[1] === 'alerts' && current === 'overview') renderAlerts(true);
      else if (x[1] === 'mini' && current === 'overview') renderMiniStream(true);
      else if (x[1] === 'mon' && current === 'monitor') renderMonitor(false);
    });
  });
}
function init() {
  NX.initShell();
  $$('.nav-btn[data-view]').forEach((b) => (b.onclick = () => go(b.dataset.view)));
  document.addEventListener('click', onDocClick);
  document.addEventListener('keydown', onDocKey);
  $$('#incTabs [data-st]').forEach((b) => (b.onclick = () => setIncFilter(b.dataset.st || '', null)));
  const ik = $('#incKind'); if (ik) ik.addEventListener('change', () => setIncFilter(null, ik.value || ''));
  $$('#monChips [data-mf]').forEach((b) => (b.onclick = () => setMonFilter(b.dataset.mf)));
  const ms = $('#monSearch'); if (ms) ms.addEventListener('input', () => renderMonitor(false));
  // пилюля «опер./с» — пауза и продолжение синтетического потока
  const stg = $('#tpsPill');
  if (stg) stg.onclick = () => { setPaused(!paused); stg.setAttribute('aria-pressed', paused ? 'true' : 'false'); updateTps(); };
  const ra = $('#runAttack'); if (ra) ra.onclick = runAttack;
  const rs = $('#regenSummary'); if (rs) rs.onclick = renderSummary;
  ['#bankReset', '#bankResetM'].forEach((id) => { const br = $(id); if (br) br.onclick = askReset; });
  // на сцене (?embed=1) блок «Ещё» на «Сейчас» раскрыт: сцена прокручивает к картам для магазинов и сделкам
  if (document.documentElement.classList.contains('nx-embed')) { const nm = $('#nowMore'); if (nm) nm.open = true; }
  else if (window.innerWidth <= 900) { const cc = $('#chainCard'); if (cc) cc.open = false; }
  renderRoleSidebar();
  initHoverPause();
  initGraph();
  warmUp();
  importInbox(true);
  NX.bus.on(onBus);
  window.addEventListener('storage', (e) => {
    if (dead) return;
    if (e.key === INBOX_KEY) importInbox(false);
    // кабинет подписал новую редакцию конституции / включил защитный режим
    else if (e.key === CONS_KEY) { if (current === 'overview') { renderConsPanel(); renderKpis(true); if (liveState.cons) renderLive(); const cw = $('#consWhy'); if (cw) cw.innerHTML = consWhyHTML(); } }
  });
  { const last = B.cons.log[0]; if (last && Date.now() - last.ts <= CONS_WINDOW) liveState.cons = { client: last.client, ts: last.ts }; }
  window.addEventListener('resize', drawFlow);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) catchUp(); });
  setInterval(drawFlow, 3000);
  setInterval(() => { updateTps(); saveB(); }, 2000);
  setInterval(() => { if (!dead && current === 'overview' && !hoverPause.alerts) renderAlerts(true); }, 30000);
  const h = location.hash.slice(1);
  go(VIEWS[h] || VIEW_ALIAS[h] ? h : 'overview');
  window.addEventListener('hashchange', () => { const v = location.hash.slice(1); if ((VIEWS[v] && v !== current) || VIEW_ALIAS[v]) go(v); });
  // время «N мин назад» в Trust Circle и полосе цикла обновляется без мигания (одинаковая разметка не пишется)
  setInterval(() => { if (!dead && current === 'overview') { renderCycle(); renderTc(); } }, 30000);
  scheduleReplayCorrelation();
  updateTps();
  streamTick();
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
else init();

export { focusGraphOnIoc, holdCardHTML };
