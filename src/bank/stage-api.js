// Функции API для сцены (stage.html); сами NX.BankStage и NX.BankExt устанавливает main.js.

import { $, B, NX, PAL, SYNTH_NOTE, audit, esc, noSynth, rgbaOf, saveB } from './state.js';
import { active, brief, dispIoc, effSt, factorText, findIoc, go, iocKey, mmss, quoteOf, render, srcText, stChip,
  stLabel, strong } from './ioc.js';
import { ingest, nextTxId } from './stream.js';
import { closeBtn, liveState, renderLive } from './overview.js';
import { str } from './constitution.js';
import { corroborateFromGraph, renderImmunity } from './intel.js';
import { lastPpr, runDetect } from './graph.js';
import { recordHold } from './incidents.js';
import { dnaExplain, dnaHTML, dnaTierLabel, logCycle, tcAdd, tcInlineHTML } from './live.js';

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

export { focusGraphOnIoc, holdCardHTML, secondClientTransfer };
