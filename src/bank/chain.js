// Scam Chain (цепочки счетов, распространение риска) и CrossBank Intelligence (симуляция).

import { $, B, F, NX, SYNTH_NOTE, accKey, audit, cnt, esc, roleOf, saveB, signer } from './state.js';
import { active, brief, current, dispIoc, effSt, findIoc, go, iocKey, iocList, sortIocs, stChip, stLabel, strong } from './ioc.js';
import { bmodal } from './monitor.js';
import { renderRings, runDetect } from './graph.js';
import { logCycle } from './live.js';
import { focusGraphOnIoc } from './stage-api.js';

/* ---------- Scam Chain: цепочки счетов и распространение риска ---------- */
let chainSel = null; // id стартового узла выбранной цепочки
function chainsNow() {
  if (!NX.Graph || typeof NX.Graph.chains !== 'function' || !NX.Graph.detected) return [];
  try { return NX.Graph.chains(); } catch (e) { console.error(e); return []; }
}
function chainForAccount(acc) {
  if (!NX.Graph || !acc || acc === '—' || !NX.Graph.detected) return null;
  const n = NX.Graph.byAccount(acc);
  if (!n) return null;
  return chainsNow().find((c) => c.path.indexOf(n) >= 0) || null;
}
function chainConfirmed(ch) {
  const ns = ch.path;
  if (ns.some((n) => n.iocValue && n.iocStatus === 'confirmed')) return { level: 'confirmed', label: 'подтверждён аналитиком', cls: 'high' };
  if (ns.some((n) => n.iocValue && n.iocStatus === 'corroborated')) return { level: 'corroborated', label: 'подтверждён корреляцией', cls: 'high' };
  if (ns.some((n) => n.knownDrop)) return { level: 'known', label: 'счета из базы дропов банка', cls: 'high' };
  return { level: 'suspected', label: 'на проверке', cls: 'warn' };
}
const LINK_W = { device: 0.45, from_chain: 0.3, to_chain: 0.22 };
function propagate(ch) {
  if (!ch || !NX.Graph || typeof NX.Graph.linked !== 'function') return [];
  const conf = chainConfirmed(ch);
  const mult = conf.level === 'suspected' ? 0.6 : 1;
  return NX.Graph.linked(ch).map((l) => {
    const n = l.node;
    const base = NX.clamp(Math.round(n.risk || 5), 1, 29);
    let keep = 1 - base / 100;
    l.via.forEach((v) => { let w = LINK_W[v.type] || 0.15; if ((v.count || 1) >= 2) w += 0.08 * Math.min(2, v.count - 1); keep *= 1 - w * mult; });
    const raised = Math.min(74, Math.round((1 - keep) * 100)); // ниже порога удержания: связь ≠ вина
    const rv = B.chainRev[accKey(n.account)] || null;
    const why = l.via.map((v) => v.type === 'device' ? 'общее устройство ' + v.device + ' со счётом «' + v.with.label + '»'
      : v.type === 'from_chain' ? 'получал переводы со счёта «' + v.with.label + '» · ' + NX.fmt(v.amount) + ((v.count || 1) > 1 ? ' × ' + v.count : '')
      : 'переводил на счёт «' + v.with.label + '» · ' + NX.fmt(v.amount));
    const status = rv ? rv.status : 'raised';
    return { node: n, label: n.label, account: NX.Graph.disp(n), key: accKey(n.account), base, raised, index: status === 'cleared' ? base : raised, why, status, review: rv };
  }).sort((a, b) => b.raised - a.raised);
}
function highlightChain(ch) {
  if (!ch || !NX.Graph) return;
  NX.Graph.setHighlight({ seed: ch.start, nodes: ch.path.slice(), path: { nodes: ch.path.slice(), edges: ch.edges.slice() } });
}
const PROP_ST = { raised: ['риск повышен', 'warn'], review: ['на проверке аналитиком', 'info'], cleared: ['подозрение снято', 'ok'] };
function chainNodeHTML(x, sel) {
  const n = x.node;
  const badges = [];
  if (n.iocValue) badges.push(stChip(n.iocStatus || 'suspected'));
  if (n.blocked) badges.push('<span class="badge high">hold</span>');
  if (n.knownDrop) badges.push('<span class="tag">база дропов</span>');
  if (n.device) badges.push('<span class="tag">' + esc(n.device) + '</span>');
  const dw = n.role === 'cashout' ? 'конечная точка: вывод из системы' : x.dwellMin != null ? 'на счёте ' + x.dwellMin + ' мин до перевода дальше' : 'время на счёте неизвестно';
  return '<button type="button" class="ch-node r-' + esc(n.role) + (sel ? ' sel' : '') + '" data-chain-node="' + esc(n.id) + '" aria-label="' + esc(x.step + ': ' + n.label + ' — показать в графе') + '"><span class="ch-step">' + esc(x.step) + '</span><span class="ch-name">' + esc(n.label) + '</span><span class="ch-acc">' + esc(NX.Graph.disp(n)) + '</span><span class="ch-sum">' + NX.fmt(x.amountIn) + '</span>' + (x.amountOther ? '<span class="ch-dw">из них ' + esc(NX.fmt(x.amountPath)) + ' по этой цепочке, ещё ' + esc(NX.fmt(x.amountOther)) + ' с других счетов схемы</span>' : '') + '<span class="ch-dw">' + esc(dw) + '</span>' + (badges.length ? '<span class="ch-badges">' + badges.join('') + '</span>' : '') + '</button>';
}
function chainArrowHTML(amount, time, syn) {
  return '<div class="ch-arrow" aria-hidden="true"><span class="am">' + NX.fmt(amount) + '</span><span class="ln' + (syn ? ' syn' : '') + '"></span><span class="tm' + (time ? '' : ' muted') + '">' + esc(time || '—') + '</span></div>';
}
let chainHtml = '';
function renderChainPanel() {
  const box = $('#chainPanel'); if (!box) return;
  const head = (extra) => '<div class="ch-head"><div style="min-width:0;flex:1 1 320px"><h3>Путь денег</h3><div class="small muted mt-s">Пострадавшие → первый дроп (много входящих) → транзитные счета → обнал. Куда деньги уйдут дальше и какие счета связаны со схемой.</div></div><div class="row gap-s wrap">' + (extra || '') + '</div></div>';
  if (!NX.Graph) { box.innerHTML = head() + '<p class="small muted mt">Граф связей недоступен.</p>'; chainHtml = ''; return; }
  if (!NX.Graph.detected) {
    const html = head() + '<p class="small muted mt">Нажмите «Найти схемы» над графом: NEXUS ищет веерные поступления, быстрое перемещение денег (минуты между входом и выходом), повторяющиеся связи и общие устройства.</p>';
    if (html !== chainHtml) { box.innerHTML = html; chainHtml = html; }
    return;
  }
  const list = chainsNow();
  if (!list.length) { const html = head() + '<p class="small muted mt">Цепочек не найдено.</p>'; if (html !== chainHtml) { box.innerHTML = html; chainHtml = html; } return; }
  let ch = list.find((c) => c.start.id === chainSel) || list[0];
  chainSel = ch.start.id;
  const conf = chainConfirmed(ch);
  const tabs = '<div class="ch-tabs" role="tablist" aria-label="Обнаруженные цепочки">' + list.map((c) => '<button type="button" role="tab" class="ch-tab' + (c === ch ? ' active' : '') + '" aria-selected="' + (c === ch) + '" data-chain="' + esc(c.start.id) + '">' + esc(c.id) + ' · ' + esc(c.start.label) + ' · ' + esc(cnt(c.hops, ['переход', 'перехода', 'переходов'])) + '</button>').join('') + '</div>';
  // путь: жертвы → узлы
  const vSum = ch.victimEdges.reduce((a, e) => a + e.amount, 0);
  const vNames = ch.victims.slice(0, 2).map((v) => v.label).join(', ') + (ch.victims.length > 2 ? ' и ещё ' + (ch.victims.length - 2) : '');
  const heldSum = (ch.heldEdges || []).reduce((a, e) => a + e.amount, 0);
  let path = '<div class="ch-node r-victim" role="group" aria-label="Жертвы"><span class="ch-step">Жертвы</span><span class="ch-name">' + esc(cnt(ch.victims.length, F.victim)) + '</span><span class="ch-acc">' + esc(vNames || '—') + '</span><span class="ch-sum">' + NX.fmt(vSum) + '</span><span class="ch-dw">' + (ch.lastIn ? 'последний приём в ' + NX.hm(ch.lastIn) : 'время приёма неизвестно') + '</span>' + (heldSum ? '<span class="ch-badges"><span class="badge ok">удержано до списания: ' + NX.fmt(heldSum) + '</span></span>' : '') + (ch.syntheticAmount ? '<span class="ch-badges"><span class="tag">синтет. история</span></span>' : '') + '</div>';
  ch.nodes.forEach((x, k) => {
    const prev = k === 0 ? null : ch.nodes[k - 1];
    const syn = k === 0 ? ch.victimEdges.some((e) => e.synthetic) : !!(x.inEdge && x.inEdge.synthetic);
    const time = k === 0 ? (ch.lastIn ? 'вход ' + NX.hm(ch.lastIn) : '') : prev && prev.dwellMin != null ? 'через ' + prev.dwellMin + ' мин' : '';
    path += chainArrowHTML(k === 0 ? vSum : x.inEdge.amount, time, syn) + chainNodeHTML(x, NX.Graph.selected === x.node);
  });
  const sig = [];
  sig.push('<span class="ch-chip' + (ch.senders >= 3 ? ' hot' : '') + '">' + NX.icon('users', '', 14) + 'Веерные поступления: ' + esc(cnt(ch.senders, F.sender)) + ' на один счёт</span>');
  const fast = ch.nodes.filter((x) => x.dwellMin != null && x.dwellMin <= 30).length;
  sig.push('<span class="ch-chip' + (fast ? ' hot' : '') + '">' + NX.icon('clock', '', 14) + 'Быстрое перемещение: ' + (ch.minutesToCashout != null ? ch.minutesToCashout + ' мин от последнего приёма до обнала' : 'время не определено') + '</span>');
  if (ch.repeated) sig.push('<span class="ch-chip">' + NX.icon('reset', '', 14) + 'Повторяющиеся связи: ' + ch.repeated + '</span>');
  ch.shared.forEach((s) => sig.push('<span class="ch-chip hot">' + NX.icon('devices', '', 14) + 'Общее устройство ' + esc(s.device) + ': ' + esc(s.nodes.map((n) => n.label).join(', ')) + '</span>'));
  if (ch.synthetic) sig.push('<span class="ch-chip">' + NX.icon('info', '', 14) + 'Часть рёбер — синтетическая история реквизита из разведки</span>');
  const kpis = '<div class="ch-sum-row"><div class="ch-kpi"><div class="l">Переходов до обнала</div><div class="v">' + ch.hops + (ch.reachesCashout ? '' : ' <span class="tiny muted">обнал не найден</span>') + '</div></div><div class="ch-kpi"><div class="l">От приёма до обнала</div><div class="v">' + (ch.minutesToCashout != null ? ch.minutesToCashout + ' мин' : '—') + '</div></div><div class="ch-kpi"><div class="l">Вход цепочки</div><div class="v">' + NX.fmt(ch.amount + ch.syntheticAmount) + '</div></div><div class="ch-kpi"><div class="l">Статус схемы</div><div class="v" style="font-size:13px;font-family:var(--font)"><span class="badge ' + conf.cls + '">' + esc(conf.label) + '</span></div></div></div>';
  // распространение риска
  const prop = propagate(ch);
  const propHTML = '<div class="prop"><div class="prop-h"><b>Распространение риска на связанные счета</b><span class="row gap-s wrap"><span class="nguilt">' + NX.icon('info', '', 12) + 'связь ≠ вина</span><button type="button" class="btn sm ghost" data-chain-log="1">Журнал проверок</button></span></div>' +
    '<p class="small muted mt-s">Счёт, связанный с подтверждённой схемой, получает повышенный индекс риска ещё до жалоб новых жертв: его следующие операции проходят усиленную проверку. Это не блокировка и не обвинение — решение принимает аналитик.</p>' +
    (prop.length ? prop.map((p) => {
      const st = PROP_ST[p.status] || PROP_ST.raised;
      const btns = p.status === 'raised'
        ? '<button type="button" class="btn sm" data-prop-check="' + esc(p.key) + '">' + NX.icon('search') + 'Проверить</button><button type="button" class="btn sm ok" data-prop-clear="' + esc(p.key) + '">Снять подозрение</button>'
        : p.status === 'review'
          ? '<button type="button" class="btn sm ok" data-prop-clear="' + esc(p.key) + '">Снять подозрение</button><button type="button" class="btn sm danger" data-hold="' + esc(p.node.id) + '"' + (p.node.blocked ? ' disabled' : '') + '>' + NX.icon('lock') + (p.node.blocked ? 'hold' : 'Hold 72 ч') + '</button>'
          : '<button type="button" class="btn sm ghost" data-prop-restore="' + esc(p.key) + '">Вернуть в мониторинг</button>';
      return '<div class="prop-row' + (p.status === 'cleared' ? ' cleared' : '') + '"><div><div class="nm">' + esc(p.label) + '</div><div class="ac">' + esc(p.account) + '</div><span class="badge ' + st[1] + ' mt-s">' + esc(st[0]) + '</span></div><div class="why">' + p.why.map(esc).join('<br>') + (p.review && p.review.note ? '<br><span class="tiny">' + esc(p.review.by) + ': ' + esc(p.review.note) + '</span>' : '') + '</div><div class="prop-idx"><span class="nums">' + (p.status === 'cleared' ? p.base + ' <span class="muted">было ' + p.raised + '</span>' : '<s>' + p.base + '</s> → <b>' + p.raised + '</b>') + ' / 100</span><span class="prop-bar"><i style="width:' + p.index + '%"></i></span></div><div class="prop-act">' + btns + '</div></div>';
    }).join('') : '<p class="small muted">Связанных счетов вне цепочки не найдено.</p>') + '</div>';
  const ring = ch.ringId && NX.Graph.rings ? NX.Graph.rings.find((r) => r.id === ch.ringId) : null;
  const allHeld = ring && ring.nodes.length && ring.nodes.every((n) => n.blocked);
  const pend = ring ? B.pending.find((x) => x.kind === 'ring_hold' && x.ref === 'ring:' + ring.id) : null;
  const ringBtn = ring ? (allHeld ? '<button type="button" class="btn sm" disabled>Операции сети ' + esc(ring.id) + ' приостановлены</button>' : pend && pend.role === roleOf() ? '<button type="button" class="btn sm" disabled>Приостановление сети ждёт второй подписи</button>' : '<button type="button" class="btn sm danger" data-ring="' + esc(ring.id) + '">' + NX.icon('lock') + 'Приостановить операции сети ' + esc(ring.id) + (pend ? ' · подпись 2 из 2' : ' · подпись 1 из 2') + '</button>') : '';
  const html = head('<span class="badge ' + conf.cls + ' plain">схема: ' + esc(conf.label) + '</span>') + tabs +
    '<div class="ch-path" aria-label="Путь денег по цепочке ' + esc(ch.id) + '">' + path + '</div>' + kpis + '<div class="ch-sig">' + sig.join('') + '</div>' +
    '<div class="row wrap gap-s mt">' + ringBtn + '<button type="button" class="btn sm" data-chain-focus="' + esc(ch.start.id) + '">' + NX.icon('graph') + 'Подсветить в графе</button>' + (ch.start.iocValue ? '<button type="button" class="btn sm" data-ioc="' + esc((findIoc({ kind: ch.start.iocKind, value: ch.start.iocValue }) || {}).id || '') + '">' + NX.icon('dna') + 'Карточка реквизита</button>' : '') + '</div>' +
    propHTML +
    '<p class="tiny muted mt-s">Синтетические счета и суммы; id устройств синтетические. ' + (ch.synthetic ? 'Для нового реквизита из разведки ' + esc(SYNTH_NOTE) + '. ' : '') + 'В продукте цепочки строятся по реальным операциям банка; обмен с другими банками — через АФЦ НБРК.</p>';
  if (html !== chainHtml) { box.innerHTML = html; chainHtml = html; }
}
function chainLogAdd(p, action, note) {
  const e = { id: NX.uid('cl'), ts: Date.now(), key: p.key, label: p.label, account: p.account, action, note, by: signer() };
  B.chainLog.unshift(e);
  if (B.chainLog.length > 100) B.chainLog.length = 100;
  return e;
}
function findProp(key) {
  const ch = chainsNow().find((c) => c.start.id === chainSel) || chainsNow()[0];
  return ch ? propagate(ch).find((p) => p.key === key) || null : null;
}
const PROP_RU = { review: 'Взят на проверку', clear: 'Подозрение снято', restore: 'Возвращён в мониторинг' };
function propAction(key, action) {
  const p = findProp(key);
  if (!p) { NX.toast('Счёт не найден', 'Цепочка изменилась — обновите анализ графа', 'info', 'graph'); return; }
  const note = action === 'review' ? 'Связь со схемой проверяется: история операций, владелец, устройство'
    : action === 'clear' ? 'Связь проверена: признаков участия в схеме нет, индекс риска возвращён к обычному'
      : 'Подозрение восстановлено для мониторинга';
  if (action === 'restore') delete B.chainRev[key];
  else B.chainRev[key] = { status: action === 'review' ? 'review' : 'cleared', ts: Date.now(), by: signer(), note };
  chainLogAdd(p, action, note);
  audit('link_' + action, 'acc:' + p.account, p.label, note, { dup: true });
  saveB();
  logCycle('investigate', 'Цепочка дропов · ' + p.label + ': ' + PROP_RU[action].toLowerCase() + ' (связь ≠ вина)');
  NX.toast(PROP_RU[action], p.label + ' · ' + note, action === 'clear' ? 'ok' : 'info', action === 'clear' ? 'check' : 'search');
  renderChainPanel();
}
function openChainLog() {
  const rows = B.chainLog.map((e) => '<div class="li"><span class="mono tiny muted">' + NX.time(e.ts) + '</span><div class="grow"><div class="small" style="white-space:normal"><b>' + esc(PROP_RU[e.action] || e.action) + '</b> · ' + esc(e.label) + ' <span class="mono tiny muted">' + esc(e.account) + '</span></div><div class="tiny muted">' + esc(e.by) + ' · ' + esc(e.note) + '</div></div></div>').join('') || '<div class="empty">Записей пока нет. Решения «Проверить» и «Снять подозрение» по связанным счетам появятся здесь.</div>';
  bmodal('<div class="row between wrap"><h3>Журнал проверок связанных счетов</h3><span class="nguilt">связь ≠ вина</span></div><p class="small muted">Кто, когда и почему проверил счёт, связанный со Scam Chain, или снял с него подозрение. Записи только добавляются.</p><div class="list mt" style="max-height:56vh;overflow:auto">' + rows + '</div><div class="row mt" style="justify-content:flex-end"><button type="button" class="btn" data-close>Закрыть</button></div>', { wide: true });
}
function selectChain(startId, focus) {
  chainSel = startId;
  const ch = chainsNow().find((c) => c.start.id === startId);
  if (ch) { highlightChain(ch); if (focus && NX.Graph) NX.Graph.focus(ch.start, { ms: 4000, k: 1 }); }
  renderChainPanel();
}
function chainNodeClick(id) {
  const n = NX.Graph ? NX.Graph.node(id) : null;
  if (!n) return;
  NX.Graph.select(n);
  const ch = chainsNow().find((c) => c.start.id === chainSel);
  if (ch) NX.Graph.setHighlight({ seed: n, nodes: ch.path.slice(), path: { nodes: ch.path.slice(), edges: ch.edges.slice() } });
  NX.Graph.focus(n, { ms: 4000, k: 1.1 });
  renderChainPanel();
  const gw = $('#graphWrap');
  if (gw && gw.scrollIntoView) { try { gw.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } catch (e) { /* ignore */ } }
}
function chainResult(ch, extra) {
  const prop = propagate(ch);
  return Object.assign({
    ok: true, chainId: ch.id, ringId: ch.ringId, ringName: ch.ringName,
    nodes: ch.nodes.map((x) => ({ id: x.node.id, label: x.node.label, account: NX.Graph.disp(x.node), role: x.role, step: x.step, amountIn: x.amountIn, dwellMin: x.dwellMin, ioc: x.node.iocValue ? x.node.iocStatus || 'suspected' : null, blocked: !!x.node.blocked, device: x.node.device || null })),
    hops: ch.hops, minutesToCashout: ch.minutesToCashout, victims: ch.victims.length, heldAmount: (ch.heldEdges || []).reduce((a, e) => a + e.amount, 0),
    signals: { fanIn: ch.senders, repeated: ch.repeated, sharedDevices: ch.shared.map((s) => s.device) },
    status: chainConfirmed(ch).label,
    linkedAccounts: prop.length,
    propagated: prop.map((p) => ({ label: p.label, account: p.account, base: p.base, index: p.index, raised: p.raised, status: p.status, why: p.why, note: 'связь ≠ вина' })),
    synthetic: ch.synthetic, graphNote: ch.synthetic ? SYNTH_NOTE : '',
  }, extra || {});
}
// NX.BankStage.showChain(value?) — реквизит (или счёт) → его цепочка; без аргумента — цепочка свежего реквизита
// из стоп-листа или главная цепочка сети
function showChain(value, opts) {
  const o = opts || {};
  if (!NX.Graph || typeof NX.Graph.chains !== 'function') return { ok: false, reason: 'no_graph' };
  if (!o.stay) go('graph');
  let rec = null, focus = null;
  if (value != null || iocList().length) rec = findIoc(value == null ? null : value);
  if (rec && rec.kind !== 'domain') focus = focusGraphOnIoc(rec, { stay: true });
  if (!NX.Graph.detected) runDetect(true); else renderRings(NX.Graph.detect());
  const list = chainsNow();
  let ch = null;
  if (rec) { const node = NX.Graph.findIoc(rec.kind, rec.value); if (node) ch = list.find((c) => c.path.indexOf(node) >= 0) || null; }
  if (!ch && value != null && typeof value === 'string') { const node = NX.Graph.byAccount(value); if (node) ch = list.find((c) => c.path.indexOf(node) >= 0) || null; }
  if (!ch) ch = list[0] || null;
  if (!ch) { renderChainPanel(); return { ok: false, reason: 'no_chain' }; }
  chainSel = ch.start.id;
  highlightChain(ch);
  NX.Graph.focus(ch.start, { ms: 5000, k: 1 });
  renderChainPanel();
  const card = $('#chainCard');
  if (card && 'open' in card) card.open = true;
  if (card && card.scrollIntoView && current === 'graph') { try { card.scrollIntoView({ block: 'start', behavior: 'smooth' }); } catch (e) { /* ignore */ } }
  const res = chainResult(ch, { ioc: focus && focus.ioc ? focus.ioc : rec ? brief(rec) : null, iocStatus: focus ? focus.status : null });
  logCycle('predict', 'Цепочка дропов ' + ch.id + ': ' + cnt(ch.hops, ['переход', 'перехода', 'переходов']) + ' до обнала' + (ch.minutesToCashout != null ? ' за ' + ch.minutesToCashout + ' мин' : '') + (res.linkedAccounts ? ' · связанных счетов с повышенным риском: ' + res.linkedAccounts + ' (связь ≠ вина)' : ''));
  return res;
}

/* ---------- CrossBank Intelligence: обмен обезличенными индикаторами (симуляция) ---------- */
// Отпечаток реквизита: демо-хеш FNV-1a (2 × 32 бит) от нормализованного вида; в проде — HMAC-SHA-256 с общим ключом обмена.
function fnv(s, seed) {
  let h = seed >>> 0;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return ('0000000' + (h >>> 0).toString(16)).slice(-8);
}
const xhash = (key) => { const s = String(key || ''); const h = fnv(s, 2166136261) + fnv(s, 0x811c9dc5 ^ 0x5bd1e995); return h.slice(0, 4) + ' ' + h.slice(4, 8) + ' ' + h.slice(8, 12) + ' ' + h.slice(12, 16); };
function xbIncoming() {
  const M = NX.MULE_ACCOUNTS || [];
  const t0 = B.xb.t0;
  return [
    { id: 'xin1', bank: 'Банк A', key: M[0] ? accKey(M[0].account) : 'iban:demo-a', scheme: 'Fake Bank Support · дроп-счёт', status: 'подтверждён аналитиком', ts: t0 - 18 * 60000 },
    { id: 'xin2', bank: 'АФЦ НБРК', key: accKey('gift-bonus-kz.test'), scheme: 'Фишинг · сайт-двойник', status: 'подтверждён корреляцией', ts: t0 - 52 * 60000 },
    { id: 'xin3', bank: 'Банк B', key: 'phone:77019990417', scheme: 'Инвестиционный скам · номер звонящего', status: 'на проверке', ts: t0 - 2.4 * 3600000 },
  ];
}
function localKeys() {
  const m = new Map();
  iocList().forEach((r) => { if (active(effSt(r))) m.set(iocKey(r), 'реквизит в стоп-листе: ' + dispIoc(r) + ' · ' + stLabel(effSt(r))); });
  if (NX.Graph) NX.Graph.nodes.forEach((n) => { if (n.knownDrop || n.flagged || n.iocValue) { const k = accKey(n.account); if (k && !m.has(k)) m.set(k, 'узел графа «' + n.label + '»' + (n.knownDrop ? ' · база дропов банка' : '')); } });
  B.incidents.forEach((i) => { if (i.account && i.account !== '—') { const k = accKey(i.account); if (k && !m.has(k)) m.set(k, 'получатель в инциденте «' + String(i.title || '').slice(0, 60) + '»'); } });
  return m;
}
function xbOutgoing() {
  return sortIocs(iocList()).filter((r) => strong(effSt(r)) && r.kind !== 'domain').slice(0, 5).map((r) => {
    const node = NX.Graph ? NX.Graph.findIoc(r.kind, r.value) : null;
    const ch = node ? chainsNow().find((c) => c.path.indexOf(node) >= 0) : null;
    const kind = { iban: 'счёт', phone: 'номер', card: 'карта', crypto: 'кошелёк' }[r.kind] || 'реквизит';
    return { key: iocKey(r), hash: xhash(iocKey(r)), scheme: (ch ? 'Цепочка дропов ' + ch.id + ' · ' : '') + 'социальная инженерия · ' + kind, status: stLabel(effSt(r)), shared: B.xb.shared[iocKey(r)] || null };
  });
}
function renderXbank() {
  const box = $('#xbank'); if (!box) return;
  const inc = xbIncoming(), out = xbOutgoing();
  box.innerHTML = '<p class="small muted">Обезличенные индикаторы: отпечаток реквизита, тип схемы, статус и источник. ФИО, суммы и данные клиентов не передаются. Входящий индикатор сверяется с данными банка только по отпечатку.</p>' +
    '<div class="xb-grid mt"><div><div class="xb-h"><b>Входящие</b><span class="tiny muted">от банков-участников и АФЦ</span></div>' +
    inc.map((x) => {
      const c = B.xb.checked[x.id];
      return '<div class="xb-row"><div style="min-width:0"><div class="xb-hash">' + esc(xhash(x.key)) + '</div><div class="xb-sub">' + esc(x.scheme) + ' · ' + esc(x.status) + ' · источник: ' + esc(x.bank) + ' · ' + esc(NX.ago(x.ts)) + '</div>' + (c ? '<div class="xb-sub" style="color:' + (c.match ? 'var(--danger-ink)' : 'var(--ok-ink)') + '">' + esc(c.match ? 'Совпадение: ' + c.match : 'Совпадений в данных банка нет') + '</div>' : '') + '</div>' +
        (c ? '<span class="badge ' + (c.match ? 'high' : 'ok') + '">' + (c.match ? 'совпадение' : 'нет совпадений') + '</span>' : '<button type="button" class="btn sm" data-xb-check="' + esc(x.id) + '">Сверить</button>') + '</div>';
    }).join('') + '</div>' +
    '<div><div class="xb-h"><b>Исходящие</b><span class="tiny muted">подтверждённые реквизиты стоп-листа</span></div>' +
    (out.length ? out.map((x) => '<div class="xb-row"><div style="min-width:0"><div class="xb-hash">' + esc(x.hash) + '</div><div class="xb-sub">' + esc(x.scheme) + ' · ' + esc(x.status) + ' · источник: банк-участник (концепт)' + (x.shared ? ' · передан ' + esc(NX.ago(x.shared)) : '') + '</div></div>' + (x.shared ? '<span class="badge ok">передан</span>' : '<button type="button" class="btn sm" data-xb-share="' + esc(x.key) + '">' + NX.icon('send') + 'Передать</button>') + '</div>').join('')
      : '<p class="small muted">Пока нечего передавать: исходящими становятся реквизиты, подтверждённые корреляцией или аналитиком.</p>') + '</div></div>' +
    '<div class="notice warn mt">Симуляция · требует правовой основы и согласованного формата обмена (АФЦ НБРК, банки-участники). Отпечаток в демо — FNV-1a; в продукте — HMAC-SHA-256 с общим ключом, без возможности восстановить реквизит.</div>';
}
function xbCheck(id) {
  const x = xbIncoming().find((y) => y.id === id); if (!x) return;
  const m = localKeys().get(x.key) || null;
  B.xb.checked[id] = { ts: Date.now(), match: m };
  audit('xbank_check', 'xb:' + id, xhash(x.key), m ? 'совпадение: ' + m : 'совпадений нет', { dup: true });
  saveB();
  if (m) logCycle('investigate', 'CrossBank: индикатор от «' + x.bank + '» совпал — ' + m);
  NX.toast(m ? 'CrossBank: совпадение' : 'CrossBank: совпадений нет', m ? x.bank + ' · ' + m : x.bank + ' · отпечаток не найден в данных банка', m ? 'high' : 'ok', 'search');
  renderXbank();
}
function xbShare(key) {
  const x = xbOutgoing().find((y) => y.key === key); if (!x) return;
  B.xb.shared[key] = Date.now();
  audit('xbank_share', key, x.hash, 'обезличенный индикатор передан (симуляция)', { dup: true });
  saveB();
  logCycle('investigate', 'CrossBank: обезличенный индикатор ' + x.hash + ' передан участникам обмена (симуляция)');
  NX.toast('Индикатор передан (симуляция)', x.hash + ' · ' + x.scheme, 'info', 'send');
  renderXbank();
}

// импорт ESM только для чтения: другие модули меняют эти переменные через сеттеры
function setChainSel(v) { chainSel = v; }

export { chainForAccount, chainNodeClick, chainResult, chainSel, chainsNow, highlightChain, openChainLog, propAction,
  renderChainPanel, renderXbank, selectChain, setChainSel, showChain, xbCheck, xbShare };
