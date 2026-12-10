// Раздел «Граф»: граф связей, PPR, панель узла, поиск колец.

import { $, $$, B, F, HOLD_SRC, NX, ROLES, SYNTH_NOTE, accKey, audit, cnt, dispAcc, esc, isHoldRec, noSynth,
  otherRole, roleOf, saveB, signer } from './state.js';
import { current, effSt, findIoc, iocList, remember, safeParse, sortIocs, stChip, stLabel, strong } from './ioc.js';
import { lg } from './stream.js';
import { riskW } from './overview.js';
import { mBtn, stdModal } from './monitor.js';
import { renderImmunity } from './intel.js';
import { renderAccounts, setStatus, transferKind } from './incidents.js';
import { CL, MX, logCycle } from './live.js';
import { chainSel, chainsNow, highlightChain, renderChainPanel, setChainSel } from './chain.js';

/* ================= GRAPH ================= */
let lastPpr = [];
function nodePanel(n) {
  const box = $('#nodePanel'); if (!box || !NX.Graph) return;
  const Gr = NX.Graph;
  if (!n) { lastPpr = []; Gr.setHighlight(null); box.innerHTML = '<div class="empty">Выберите узел на графе, чтобы увидеть детали счёта</div>'; return; }
  const nb = Gr.neighbors(n);
  const det = Gr.detected;
  const rec = n.iocValue ? findIoc({ kind: n.iocKind, value: n.iocValue }) : null;
  const st = rec ? effSt(rec) : n.iocStatus || null;
  const showPpr = !!n.iocValue || n.knownDrop || (det && n.flagged);
  let path = null;
  if (showPpr) {
    lastPpr = Gr.ppr(n, { top: 10 });
    path = Gr.hub && n !== Gr.hub ? Gr.explainPath(n, Gr.hub) : null;
    Gr.setHighlight({ seed: n, nodes: lastPpr.map((x) => x.node), path });
  } else { lastPpr = []; Gr.setHighlight(null); }
  const roleBadge = det ? roleB(n.role) : '';
  const canHold = !n.merchant && ((det && n.flagged) || !!n.iocValue || n.knownDrop);
  box.innerHTML = '<div class="row between wrap"><h3>' + esc(n.label) + '</h3><div class="row gap-s">' + (n.iocValue ? stChip(st) : '') + roleBadge + '</div></div><div class="mono small muted mt-s">' + esc(Gr.disp(n)) + '</div>' +
    '<dl class="kv mt"><dt>Входящие</dt><dd>' + NX.fmt(n.inSum) + ' (' + nb.in.length + ')</dd><dt>Исходящие</dt><dd>' + NX.fmt(n.outSum) + ' (' + nb.out.length + ')</dd><dt>Уникальных отправителей</dt><dd>' + new Set(nb.in.map((e) => e.s)).size + '</dd><dt>Доля транзита</dt><dd>' + (n.inSum ? Math.round((n.outSum / n.inSum) * 100) + '%' : '—') + '</dd>' + (det ? '<dt>Риск</dt><dd>' + (n.merchant ? '<span class="small muted">нет: магазин оценивается по числу независимых клиентов</span>' : riskW(n.risk || 0)) + '</dd>' : '') + '</dl>' +
    (n.synthHistory ? '<p class="tiny muted mt-s">Связь с сетью и корреляция по графу: ' + esc(SYNTH_NOTE) + ' (рёбра «синтет.» не входят в суммы сетей).</p>' : '') +
    (n.recipient ? '<p class="tiny muted mt-s">Получатель удержанного перевода: в графе нет его истории и связи с известными сетями.</p>' : '') +
    (showPpr && lastPpr.length ? '<div class="divider"></div><div class="small"><b>Связанные счета</b></div><div class="tiny muted mb" style="margin-bottom:6px" title="Связанность считается по денежным потокам между счетами">чем выше в списке, тем теснее связь · нажмите, чтобы увидеть путь</div><div class="list" style="max-height:220px;overflow:auto">' +
      lastPpr.map((x, k) => '<div class="li" data-ppr="' + k + '" style="cursor:pointer;padding:7px 0"><span class="tag">#' + (k + 1) + '</span><div class="grow"><div class="t">' + esc(x.node.label) + '</div><div class="s">' + esc(Gr.disp(x.node)) + (det ? ' · ' + esc(Gr.ROLE_RU[x.node.role] || '') : '') + '</div></div><span class="small mono">' + x.rel + '</span></div>').join('') + '</div>' +
      '<div class="small mt-s" id="pprPath">' + (path ? '<span class="muted">Путь к хабу сети:</span> ' + esc(path.text) : '') + '</div>' : '') +
    '<div class="divider"></div><div class="small muted mb" style="margin-bottom:6px">Связи</div><div class="list" style="max-height:180px;overflow:auto">' + nb.in.concat(nb.out).slice(0, 14).map((e) => { const other = e.s === n ? e.t : e.s; return '<div class="li"><span class="small">' + (e.s === n ? '→ ' : '← ') + esc(other.label) + (e.held ? ' <span class="badge med">удержан</span>' : '') + (e.synthetic ? ' <span class="tag">синтет.</span>' : '') + '</span><span class="grow"></span><span class="small mono">' + NX.fmt(e.amount) + '</span></div>'; }).join('') + '</div>' +
    '<div class="row wrap mt">' + (rec ? '<button type="button" class="btn sm" data-ioc="' + esc(rec.id) + '">' + NX.icon('dna') + 'Карточка реквизита</button>' : '') +
      (canHold ? (n.blocked ? '<button type="button" class="btn sm" disabled>Операции приостановлены (hold)</button>' : '<button type="button" class="btn sm danger" data-hold="' + esc(n.id) + '">' + NX.icon('lock') + 'Приостановить операции (hold 72 ч)</button>') : '') + '</div>';
}
// бейдж роли узла — классы на токенах (bank-extra.css .role-b.r-*), без инлайн-цветов
const roleB = (role) => '<span class="badge plain role-b r-' + esc(String(role || 'unknown')) + '">' + esc((NX.Graph && NX.Graph.ROLE_RU[role]) || '') + '</span>';
// легенда графа: 5 базовых ролей всегда; «реквизит в стоп-листе», «магазин», recruit и factory — только если такие узлы есть
let legendKey = '';
function syncLegend() {
  const lg = $('#graphLegend'); if (!lg || !NX.Graph) return;
  const N = NX.Graph.nodes || [];
  const has = { ioc: N.some((n) => n.iocValue && !n.merchant), merchant: N.some((n) => n.merchant), recruit: N.some((n) => n.role === 'recruit' || n.truth === 'recruit'), factory: N.some((n) => n.role === 'factory' || n.truth === 'factory') };
  const key = Object.keys(has).map((k) => (has[k] ? k : '')).join(',');
  if (key === legendKey) return;
  legendKey = key;
  $$('[data-lg]', lg).forEach((el) => { el.hidden = !has[el.dataset.lg]; });
}
function pickPpr(k) {
  const Gr = NX.Graph; if (!Gr) return;
  const seed = Gr.selected, x = lastPpr[k];
  if (!seed || !x) return;
  const path = Gr.explainPath(seed, x.node);
  Gr.setHighlight({ seed, nodes: lastPpr.map((y) => y.node), path });
  const el = $('#pprPath');
  if (el) el.innerHTML = path ? '<span class="muted">Путь:</span> ' + esc(path.text) : '<span class="muted">Путь не найден</span>';
  $$('#nodePanel [data-ppr]').forEach((b) => { b.style.background = Number(b.dataset.ppr) === k ? 'var(--accent-soft)' : ''; });
}
// Ручной hold действует и на переводы клиентов: счёт попадает в общий стоп-лист
// (NX.iocs.add с источником «Аналитик · удержание счёта» + confirm), который читает NX.scoreTransfer.
// Счета из базы дропов и реквизиты с корреляцией/подтверждением уже удерживаются — их не трогаем.
function enforceHold(account, node, why) {
  let p = null;
  if (node && node.iocValue && node.iocKind) p = { kind: node.iocKind, value: node.iocValue, raw: String(node.account || node.iocValue) };
  else p = safeParse(account);
  if (!p || !p.value || ['iban', 'phone', 'card', 'crypto'].indexOf(p.kind) < 0) return null;
  try { if (NX.findMule(p.kind, p.value)) return null; } catch (e) { /* ignore */ }
  let rec = null;
  try { rec = NX.iocs.find(p.kind, p.value); } catch (e) { rec = null; }
  if (rec && (strong(effSt(rec)) || (NX.iocHeld && NX.iocHeld(rec)))) return rec;
  try {
    NX.iocs.add([{ kind: p.kind, value: p.value, raw: p.raw || String(account) }], HOLD_SRC, { session: 'analyst_hold:' + p.kind + ':' + p.value, client: '', analystHold: true });
    rec = NX.iocs.find(p.kind, p.value);
    // реквизит из разведки с независимым вторым источником стал «подтверждён корреляцией» — этого достаточно
    // для удержания. Иначе — удержание одним аналитиком (hold 72 ч): переводы удерживаются, но статус
    // «подтверждён аналитиком» не ставится — для него нужны две подписи (confirmIocStep).
    if (!rec || !strong(effSt(rec))) rec = (NX.iocs.hold ? NX.iocs.hold(p.value, signer() + ' · удержание счёта', why || 'Операции по счёту приостановлены аналитиком (hold 72 ч)', p.kind) : null) || rec;
  } catch (e) { return null; }
  if (!rec) return null;
  remember(rec);
  // узел уже есть в графе — помечаем его реквизитом стоп-листа (без синтетической истории)
  if (NX.Graph && node && !node.iocValue) { try { NX.Graph.addIoc(rec, { status: effSt(rec), history: false }); } catch (e) { /* ignore */ } }
  else if (NX.Graph) NX.Graph.setIocStatus(rec.kind, rec.value, effSt(rec));
  return rec;
}
function holdAccount(account, why, opts) {
  const o = opts || {};
  if (!account || account === '—') return false;
  const key = accKey(account);
  if (!B.held.some((a) => a === account || accKey(a) === key)) B.held.push(account);
  const node = o.node || (NX.Graph ? NX.Graph.byAccount(account) : null);
  if (node) { node.manualHold = true; node.blocked = true; }
  const rec = enforceHold(account, node, why);
  if (!o.noAudit) audit('account_hold', 'acc:' + account, node ? node.label + ' · ' + NX.Graph.disp(node) : dispAcc(account), (why || '') + (rec ? ' · в стоп-листе: ' + stLabel(effSt(rec)) : ''));
  B.incidents.filter((i) => i.fromClient && i.account && i.account !== '—' && accKey(i.account) === key && (i.status === 'new' || i.status === 'progress')).forEach((i) => setStatus(i, 'blocked', 'Операции по счёту получателя приостановлены (hold 72 ч)'));
  saveB();
  if (!o.silent) NX.toast('Операции по счёту приостановлены', (node ? node.label + ' · ' : '') + 'hold 72 ч · ' + signer() + (rec ? ' · переводы клиентов на счёт удерживаются' : ''), 'ok', 'lock');
  if (!o.noAudit) logCycle('investigate', 'Аналитик приостановил операции по счёту ' + (node ? node.label : dispAcc(account)) + ' (hold 72 ч)');
  if (rec) renderImmunity(false);
  if (current === 'graph') renderChainPanel();
  return true;
}
// «Hold» сначала спрашивает подтверждение: основание (обязательно) и срок 72 ч
function holdNodeById(id) {
  const n = NX.Graph ? NX.Graph.node(id) : null;
  if (!n || n.blocked) return;
  const box = stdModal({
    title: 'Приостановить операции по счёту?', type: 'hold 72 ч', wide: false,
    body: '<p><b>' + esc(n.label) + '</b> · <span class="mono small">' + esc(NX.Graph.disp(n)) + '</span></p>' +
      '<p class="small mt-s">Входящие и исходящие операции по счёту будут приостановлены на <b>72 часа</b>. Переводы клиентов на этот счёт удерживаются. Решение одного аналитика; подтверждение реквизита в стоп-листе — двумя подписями.</p>' +
      '<div class="field mt"><label class="small muted" for="holdWhy">Основание (обязательно)</label><input class="input" id="holdWhy" placeholder="Например: веер входящих от незнакомых отправителей и транзит за минуты"></div>' +
      '<p class="tiny muted mt-s">Действует: ' + esc(signer()) + '. Решение попадёт в журнал аудита.</p>',
    primary: mBtn('holdGo', 'Приостановить на 72 ч', 'danger', { icon: 'lock' }),
    ghost: '<button type="button" class="btn ghost" data-close>Отмена</button>',
  });
  const cl = box && box.querySelector('.bm-acts [data-close]'); if (cl) cl.onclick = () => NX.closeModal();
  const inp = $('#holdWhy', box);
  try { if (inp) inp.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
  const go2 = $('#holdGo', box);
  if (go2) go2.onclick = () => {
    const why = inp ? inp.value.trim() : '';
    if (why.length < 3) { if (inp) { inp.classList.add('err'); inp.setAttribute('aria-invalid', 'true'); inp.focus(); } NX.toast('Нужно основание', 'Коротко опишите, почему приостанавливаете операции', 'warn', 'info'); return; }
    NX.closeModal();
    holdAccount(n.account, why, { node: n });
    if (NX.Graph.selected === n) nodePanel(n);
    if (current === 'accounts') renderAccounts();
  };
}
function ringHoldStep(id) {
  if (!NX.Graph) return;
  const ring = (NX.Graph.rings || []).find((r) => r.id === id);
  if (!ring) { NX.toast('Сеть не найдена', 'Повторите анализ графа', 'warn', 'graph'); return; }
  const ref = 'ring:' + ring.id, role = roleOf();
  const p = B.pending.find((x) => x.kind === 'ring_hold' && x.ref === ref);
  if (!p) {
    B.pending.push({ id: NX.uid('ap'), kind: 'ring_hold', ref, label: ring.id + ' · ' + ring.name, role, by: signer(role), ts: Date.now(), why: '' });
    audit('ring_hold_request', ref, ring.id + ' · ' + ring.name, cnt(ring.nodes.length, F.acc));
    NX.toast('Подпись 1 из 2', 'Приостановление операций сети ' + ring.id + ' ждёт второй подписи: ' + ROLES[otherRole(role)].title.toLowerCase(), 'info', 'users');
  } else if (p.role === role) {
    NX.toast('Нужна вторая подпись', 'Утвердить должен другой сотрудник — переключите роль на «' + ROLES[otherRole(role)].title + '»', 'warn', 'users');
    return;
  } else {
    B.pending = B.pending.filter((x) => x !== p);
    ring.nodes.forEach((n) => { if (!n.manualHold) holdAccount(n.account, 'Приостановление операций сети ' + ring.id, { silent: true, node: n, noAudit: true }); });
    audit('ring_hold', ref, ring.id + ' · ' + ring.name, p.by + ' + ' + signer(role) + ' · ' + cnt(ring.nodes.length, F.acc));
    NX.toast('Операции сети ' + ring.id + ' приостановлены', cnt(ring.nodes.length, F.acc) + ' · hold 72 ч · две подписи', 'ok', 'graph');
    logCycle('investigate', 'Операции сети ' + ring.id + ' приостановлены · две подписи');
  }
  saveB();
  renderRings(NX.Graph.rings);
  if (current === 'graph') renderChainPanel();
  renderImmunity(false);
  if (NX.Graph.selected) nodePanel(NX.Graph.selected);
  if (current === 'accounts') renderAccounts();
}
function renderRings(rings) {
  const box = $('#rings'); if (!box || !NX.Graph) return;
  const role = roleOf();
  box.innerHTML = rings.length ? rings.map((r) => {
    const p = B.pending.find((x) => x.kind === 'ring_hold' && x.ref === 'ring:' + r.id);
    const all = r.nodes.length && r.nodes.every((n) => n.blocked);
    let btn;
    if (all) btn = '<button type="button" class="btn sm" disabled>' + NX.icon('check', { size: 16 }) + 'Операции сети приостановлены</button>';
    else if (!p) btn = '<button type="button" class="btn sm danger" data-ring="' + esc(r.id) + '">Приостановить операции сети · подпись 1 из 2</button>';
    else if (p.role === role) btn = '<button type="button" class="btn sm" disabled>Ждёт второй подписи: ' + esc(ROLES[otherRole(role)].title.toLowerCase()) + '</button>';
    else btn = '<button type="button" class="btn sm danger" data-ring="' + esc(r.id) + '">Утвердить приостановление · подпись 2 из 2</button>';
    return '<div class="member mb" style="flex-direction:column;align-items:stretch;gap:8px"><div class="row between wrap"><b>' + esc(r.id) + ' · ' + esc(r.name) + '</b><span class="badge high">' + esc(cnt(r.nodes.length, F.acc)) + '</span></div>' +
      '<dl class="kv"><dt>Пострадавших</dt><dd>' + r.victims.length + '</dd><dt>Похищено / удержано</dt><dd>' + NX.fmt(r.stolen) + (r.syntheticAmount ? '<div class="tiny muted">без синтетической истории реквизитов из разведки (' + NX.fmt(r.syntheticAmount) + ')</div>' : '') + '</dd><dt>Вывод</dt><dd>' + esc(r.cashout.join(', ') || '—') + '</dd></dl>' +
      '<div class="row wrap gap-s">' + r.nodes.map((n) => '<span class="tag role-t r-' + esc(n.role) + '">' + esc(n.label) + '</span>').join('') + '</div>' + btn + '</div>';
  }).join('') + '<p class="tiny muted">Синтетические данные; для новых реквизитов из разведки ' + esc(SYNTH_NOTE) + '. Приостановление операций сети — только с двумя подписями; по одному счёту решает аналитик.</p>' : '<p class="small muted">Схем не найдено</p>';
}
function runDetect(quick) {
  const btn = $('#detectBtn');
  const finish = () => {
    const rings = NX.Graph.detect();
    renderRings(rings);
    if (btn) { btn.disabled = false; btn.innerHTML = NX.icon('search') + 'Найти схемы снова'; }
    const total = rings.reduce((a, r) => a + r.nodes.length, 0), vict = rings.reduce((a, r) => a + r.victims.length, 0);
    if (!quick) NX.toast('Найдено схем: ' + rings.length, cnt(total, F.susAcc) + ', ' + cnt(vict, F.victim), 'high', 'graph');
    if (NX.Graph.selected) nodePanel(NX.Graph.selected);
    if (!quick) { const ch = chainsNow(); if (ch.length && !chainSel) { setChainSel(ch[0].start.id); highlightChain(ch[0]); } logCycle('predict', 'Цепочка дропов: найдено цепочек — ' + ch.length + (ch[0] ? ', ' + ch[0].id + ': ' + ch[0].hops + ' ' + NX.plural(ch[0].hops, ['переход', 'перехода', 'переходов']) + ' до обнала' : '')); }
    renderChainPanel();
    return rings;
  };
  if (quick) return finish();
  if (btn) { btn.disabled = true; btn.innerHTML = NX.icon('search') + 'Анализ потоков…'; }
  setTimeout(finish, 900);
  return null;
}
function replayGraph() {
  if (!NX.Graph) return;
  sortIocs(iocList()).reverse().forEach((r) => {
    // ручное удержание без узла в графе — отдельный узел не рисуем (hold восстановится по B.held)
    if (isHoldRec(r) && !NX.Graph.byAccount(r.raw || r.value)) return;
    NX.Graph.addIoc(r, { status: effSt(r), history: !noSynth(r) });
  });
  B.incidents.filter((i) => (i.stage ? /^Удержан/.test(String(i.title || '')) && Number(i.amount) > 0 : i.fromClient && transferKind(i) === 'held')).reverse().forEach((i) => NX.Graph.addVictim(String(i.victimLabel || i.client || 'Клиент').split(' (')[0], i.amount, i.account, i.victimAccount));
  try { if (MX()) MX().replayGraph(); } catch (e) { console.error(e); } // узлы «Не стань дропом»
  try { if (CL()) CL().replayGraph(); } catch (e) { console.error(e); } // «Кредитный замок»: устройство-фабрика заявок
  B.held.forEach((acc) => { const n = NX.Graph.byAccount(acc); if (n) { n.manualHold = true; n.blocked = true; } });
}
function initGraph() {
  const cv = $('#graphCanvas');
  if (!cv || !NX.Graph) return;
  NX.Graph.init(cv, $('#graphTip'));
  replayGraph();
  NX.Graph.onSelect(nodePanel);
  const db = $('#detectBtn'); if (db) db.onclick = () => runDetect(false);
  const gr = $('#graphReset');
  if (gr) gr.onclick = () => {
    NX.Graph.build(); replayGraph(); nodePanel(null); setChainSel(null);
    const rb = $('#rings'); if (rb) rb.innerHTML = '<p class="small muted">Граф перестроен. Нажмите «Найти схемы».</p>';
    renderChainPanel();
  };
}

export { holdAccount, holdNodeById, initGraph, lastPpr, nodePanel, pickPpr, renderRings, ringHoldStep, roleB,
  runDetect, syncLegend };
