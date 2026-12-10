// Финансовая конституция клиента: журнал срабатываний, запросы доверенному лицу.

import { $, B, F, KEYS, NX, PAL, cnt, dispAcc, esc, saveB } from './state.js';
import { active, current, factorText } from './ioc.js';
import { closeBtn, liveState, renderAlerts, renderKpis, renderLive } from './overview.js';
import { bmodal } from './monitor.js';
import { openIncident, renderIncidents } from './incidents.js';
import { clientFromState, logCycle, renderTc, tcAdd, tcResolve } from './main.js';

/* ================= ФИНАНСОВАЯ КОНСТИТУЦИЯ КЛИЕНТА ================= */
// Персональные правила защиты от манипуляций, которые клиент установил сам (NX.Constitution в кабинете).
// Это не банковские лимиты: банк исполняет волю клиента и видит, какая статья сработала.
// Панель получает события по шине (constitution_hit / constitution_change / protective_mode /
// guardian_request / guardian_response) и читает подписанную редакцию из общего хранилища демо (только чтение).
const CONS_KEY = (NX.Constitution && NX.Constitution.KEY) || KEYS.constitution || 'nexus_ai_constitution_v1';
const CONS_WINDOW = 30 * 60000; // «живое» окно: баннер, закреплённые алерты, связь с инцидентом
const CONS_DEFAULT = {
  1: ['new_recipient_limit', 'Не переводить более 100 000 ₸ новым получателям без дополнительной проверки'],
  2: ['flagged_accounts', 'Не разрешать переводы на счета, отмеченные как подозрительные'],
  3: ['amount_spike', 'При резком изменении суммы требовать повторного подтверждения'],
  4: ['plan_deviation', 'Если операция сильно отличается от запланированной — включать защитный режим'],
  5: ['guardian_help', 'Доверенное лицо может помочь проверить ситуацию (клиент подключил заранее)'],
  6: ['call_guard', 'Во время телефонного звонка — переводы новым получателям только после проверки'],
  7: ['anchor', 'Правило 24 часов: ослабить статью можно только через 24 часа и с уведомлением доверенного лица; во время звонка — нельзя'],
};
const CONS_WHERE = { new_recipient_limit: 'новому получателю', flagged_accounts: 'на счёт из стоп-листа', amount_spike: 'с резким скачком суммы', plan_deviation: 'вне финансового плана клиента', call_guard: 'новому получателю во время звонка', night_guard: 'в ночное время' };
const DEC_RANK = { allow: 0, confirm: 1, hold: 2, protect: 3 };
const DEC_RU = { confirm: 'дополнительная проверка', hold: 'удержан для проверки', protect: 'защитный режим', allow: 'разрешён' };
const DEC_CLS = { confirm: 'warn', hold: 'high', protect: 'high', allow: 'ok' };
const TONE_IC = { high: ['var(--danger-soft)', 'var(--danger-ink)'], warn: ['var(--warn-soft)', 'var(--warn-ink)'], ok: ['var(--ok-soft)', 'var(--ok-ink)'], info: ['var(--accent-soft)', 'var(--accent-ink)'] };
const consIco = (size) => '<svg width="' + (size || 18) + '" height="' + (size || 18) + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5"/><path d="M9 12.5l2 2 4-4"/><path d="M9 18h6"/></svg>';
const str = (v) => (v == null ? '' : typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '');
// кем включён защитный режим: 0 — самим клиентом вручную
const protBy = (n) => (n === 0 ? ' вручную клиентом' : n != null ? ' статьёй ' + n : '');
const artNum = (v) => { const n = Number(v); return v != null && v !== '' && isFinite(n) ? n : null; };

// подписанная редакция конституции клиента (кабинет пишет её в общее хранилище демо)
let consCache = { raw: undefined, doc: null };
function consDoc() {
  let raw = null;
  try { raw = localStorage.getItem(CONS_KEY); } catch (e) { raw = null; }
  if (raw === consCache.raw) return consCache.doc;
  let doc = null;
  try { doc = raw ? JSON.parse(raw) : null; } catch (e) { doc = null; }
  if (doc && !Array.isArray(doc.articles) && doc.state && Array.isArray(doc.state.articles)) doc = doc.state;
  if (!doc || !Array.isArray(doc.articles)) doc = null;
  consCache = { raw, doc };
  return doc;
}
function articleInfo(n) {
  const doc = consDoc();
  const a = doc && n != null ? doc.articles.find((x) => x && Number(x.n) === n) : null;
  if (a) return { n, kind: str(a.kind), title: str(a.title) || str(a.text), enabled: a.enabled !== false, builtin: !!a.builtin };
  const d = CONS_DEFAULT[n];
  return d ? { n, kind: d[0], title: d[1], enabled: true, builtin: true } : { n, kind: '', title: '', enabled: true, builtin: false };
}
function guardianOf(g) {
  if (!g) return null;
  if (typeof g === 'string') return g.trim() ? { name: g.trim(), relation: '' } : null;
  if (typeof g === 'object' && str(g.name)) return { name: str(g.name), relation: str(g.relation) };
  return null;
}
function consGuardian() {
  const doc = consDoc();
  if (doc && doc.guardian && doc.guardian.enabled !== false) {
    const g = guardianOf(doc.guardian);
    if (g) return g;
  }
  // params.auto: имя зависит от персоны клиента и вычисляется в constitution.js (doc.guardian); имя по умолчанию из params не берём —
  // иначе клиент и доверенное лицо в карточке могут оказаться одним человеком
  if (doc) { const a = doc.articles.find((x) => x && x.kind === 'guardian_help' && x.enabled !== false); if (a && a.params && a.params.auto === false) return guardianOf(a.params); }
  return null;
}
const gName = (g) => (g ? g.name + (g.relation ? ' (' + g.relation + ')' : '') : 'доверенное лицо');
function artLabel(ns, cap) {
  const l = ns.filter((n) => n != null);
  if (!l.length) return cap ? 'Статья конституции' : 'статья конституции';
  const s = l.length === 1 ? String(l[0]) : l.slice(0, -1).join(', ') + ' и ' + l[l.length - 1];
  return (l.length === 1 ? (cap ? 'Статья ' : 'статья ') : (cap ? 'Статьи ' : 'статьи ')) + s;
}
function normHits(list) {
  return (Array.isArray(list) ? list : []).map((h) => {
    if (!h || typeof h !== 'object') return null;
    const n = artNum(h.n);
    const info = articleInfo(n);
    return { n, title: str(h.title) || info.title, decision: DEC_RANK[h.decision] != null ? h.decision : null, kind: str(h.kind) || info.kind };
  }).filter(Boolean);
}
const topDec = (hits) => hits.reduce((d, h) => ((DEC_RANK[h.decision] || 0) > (DEC_RANK[d] || 0) ? h.decision : d), 'allow');
const uniqNs = (hits) => hits.map((h) => h.n).filter((n, i, a) => n != null && a.indexOf(n) === i).sort((a, b) => a - b);
function hitTitle(hits, decision, amount) {
  const main = hits.filter((h) => h.decision === decision);
  const use = main.length ? main : hits;
  const ns = uniqNs(use), many = ns.length > 1;
  const kind = (use[0] && use[0].kind) || '';
  const where = CONS_WHERE[kind] ? ' ' + CONS_WHERE[kind] : '';
  const sum = amount > 0 ? ' ' + NX.fmt(amount) : '';
  const head = artLabel(ns, true) + ' конституции клиента ';
  if (decision === 'protect') return head + (many ? 'включили' : 'включила') + ' защитный режим: перевод' + sum + where;
  if (decision === 'hold') return head + (many ? 'удержали' : 'удержала') + ' перевод' + sum + where;
  if (decision === 'confirm') return head + (many ? 'запросили ' : 'запросила ') + (kind === 'amount_spike' ? 'повторное подтверждение' : 'дополнительную проверку') + ' перевода' + sum + where;
  return head + (many ? 'сработали' : 'сработала') + (sum ? ': перевод' + sum : '');
}
const clientKey = (s) => (str(s).toLowerCase().replace(/[^a-zа-яёәғқңөұүһі0-9]+/g, ' ').trim().split(' ')[0] || '');
const sameClient = (a, b) => { const x = clientKey(a), y = clientKey(b); return !x || !y || x === y; };
function consLog(entry) {
  const e = Object.assign({ id: NX.uid('ce'), ts: Date.now(), client: '', tone: 'info', title: '', sub: '' }, entry);
  B.cons.log.unshift(e);
  if (B.cons.log.length > 80) B.cons.log.length = 80;
  liveState.cons = { client: e.client, ts: e.ts };
  return e;
}
// последний инцидент клиента рядом по времени (для таймлайна)
function nearIncident(client, ts, amount, win) {
  return B.incidents.find((i) => (i.fromClient || i.stage) && !(i.stage && i.synthetic && /Сауле/.test(String(i.client || ''))) && Math.abs((i.ts || 0) - ts) <= (win || 180000) && sameClient(i.client, client) && (!amount || !(Number(i.amount) > 0) || Number(i.amount) === amount)) || null;
}
function linkHit(e) {
  const inc = nearIncident(e.client, e.ts, e.amount, 180000);
  if (!inc) return;
  e.incId = inc.id;
  if (!inc.constitution || !Array.isArray(inc.constitution.hits) || !inc.constitution.hits.length) inc.constitution = { hits: e.hits, decision: e.decision, via: 'bus' };
}
// статьи, сработавшие в инциденте: явное поле от кабинета → факторы «Статья N вашей конституции…» → событие шины
function consFor(i) {
  if (!i) return null;
  if (i.constitution && Array.isArray(i.constitution.hits) && i.constitution.hits.length) {
    const hits = normHits(i.constitution.hits);
    if (hits.length) return { hits, decision: DEC_RANK[i.constitution.decision] != null ? i.constitution.decision : topDec(hits) };
  }
  const fromF = [];
  (i.factors || []).forEach((f) => {
    const m = /Стать[яи]\s+(\d+)\s+(?:вашей\s+)?конституци/i.exec(factorText(f));
    if (m && !fromF.some((h) => h.n === Number(m[1]))) fromF.push({ n: Number(m[1]), decision: null });
  });
  if (fromF.length) {
    // решение каждой статьи в факторах не передаётся — показываем «сработала», без домыслов
    const held = /^Удержан/i.test(String(i.title || ''));
    return { hits: normHits(fromF), decision: held ? 'hold' : null };
  }
  return null;
}
function attachCons(inc) {
  if (!inc || !inc.fromClient) return;
  const e = B.cons.log.find((x) => x.type === 'hit' && !x.incId && Math.abs(x.ts - (inc.ts || 0)) <= 180000 && sameClient(x.client, inc.client) && (!x.amount || !(Number(inc.amount) > 0) || Number(inc.amount) === x.amount));
  if (e) {
    e.incId = inc.id;
    // событие шины точнее факторов (в нём все статьи и их решения); явное поле от кабинета — главнее всего
    if (!inc.constitution || !Array.isArray(inc.constitution.hits) || !inc.constitution.hits.length) inc.constitution = { hits: e.hits, decision: e.decision, via: 'bus' };
  }
  B.cons.log.forEach((x) => { if (x.type !== 'hit' && !x.incId && x.tone === 'high' && Math.abs(x.ts - (inc.ts || 0)) <= CONS_WINDOW && sameClient(x.client, inc.client)) x.incId = inc.id; });
}
// события конституции, относящиеся к инциденту (связанные явно или того же клиента в окне ±30 мин)
function consEventsFor(i) {
  if (!i || !(i.fromClient || i.stage)) return [];
  if (i.stage && /Сауле/.test(String(i.client || ''))) return B.cons.log.filter((e) => e.incId === i.id);
  return B.cons.log.filter((e) => e.incId === i.id || (!e.incId && Math.abs(e.ts - (i.ts || 0)) <= CONS_WINDOW && sameClient(e.client, i.client))).slice(0, 12);
}
function protNow() {
  const p = B.cons.prot;
  if (p && p.active && (!p.until || p.until > Date.now())) return p;
  const doc = consDoc();
  const d = doc && doc.protective;
  if (d && d.active && (!d.until || Number(d.until) > Date.now())) return { active: true, reason: str(d.reason), articleN: artNum(d.articleN), until: Number(d.until) || null, client: '' };
  return null;
}
function consPinned() {
  const now = Date.now();
  return B.cons.log.filter((e) => (e.tone === 'high' || e.tone === 'warn') && now - e.ts <= CONS_WINDOW).slice(0, 4);
}
function consKpiDelta() {
  const s = B.cons.stats, parts = [];
  if (s.stopped) parts.push('<span class="danger-text">удержано переводов: ' + NX.num(s.stopped) + (s.stoppedSum ? ' · ' + NX.fmt(s.stoppedSum) : '') + '</span>');
  if (s.confirms) parts.push('доп. проверок: ' + NX.num(s.confirms));
  if (s.refused) parts.push('<span class="warn-text">отклонено попыток ослабить защиту: ' + NX.num(s.refused) + '</span>');
  if (protNow()) parts.push('<span class="danger-text">защитный режим включён</span>');
  return parts.length ? parts.join('<span class="muted"> · </span>') : '<span class="muted">правила, которые клиент установил сам · срабатываний пока нет</span>';
}
function consRowHTML(e) {
  const t = TONE_IC[e.tone] || TONE_IC.info;
  return '<div class="li cons-row" data-cons="' + esc(e.id) + '" role="button" tabindex="0"><div class="ic" style="background:' + t[0] + ';color:' + t[1] + '">' + consIco(18) + '</div><div class="grow"><div class="t">' + esc(e.title) + '</div><div class="s">' + esc([e.sub, NX.ago(e.ts)].filter(Boolean).join(' · ')) + '</div></div><span class="badge plain cons-tag">конституция</span></div>';
}
function decBadgeCons(d, kind) { return d ? '<span class="badge ' + (DEC_CLS[d] || 'plain') + '">' + esc(d === 'confirm' && kind === 'amount_spike' ? 'повторное подтверждение' : DEC_RU[d] || d) + '</span>' : '<span class="badge plain">сработала</span>'; }
function artRowHTML(h) {
  return '<div class="cons-art"><span class="cons-n ' + esc(h.decision || '') + '">' + (h.n != null ? h.n : '•') + '</span><div class="grow"><div class="small"><b>' + (h.n != null ? 'Статья ' + h.n + '.' : 'Статья.') + '</b> ' + esc(h.title || 'правило клиента') + '</div></div>' + decBadgeCons(h.decision, h.kind) + '</div>';
}
function consLiveHTML() {
  const lc = liveState.cons;
  if (!lc) return '';
  const evs = B.cons.log.filter((e) => Date.now() - e.ts <= CONS_WINDOW && sameClient(e.client, lc.client));
  if (!evs.length) return '';
  const hit = evs.find((e) => e.type === 'hit');
  const prot = protNow();
  const g = consGuardian();
  const gq = evs.find((e) => e.type === 'guardian_req' || e.type === 'guardian_resp');
  const refused = evs.filter((e) => e.type === 'change' && e.action === 'refused').length;
  const client = lc.client || (hit && hit.client) || 'клиента';
  const incId = (hit && hit.incId) || (evs.find((e) => e.incId) || {}).incId || null;
  const chips = [];
  if (prot) chips.push('<span class="cons-chip high">' + NX.icon('lock', '', 14) + 'Защитный режим включён' + protBy(prot.articleN) + (prot.until ? ' · до ' + esc(prot.until - Date.now() > 12 * 3600000 ? NX.dateTime(prot.until) : NX.hm(prot.until)) : '') + '</span>');
  if (gq) chips.push('<span class="cons-chip ' + (gq.type === 'guardian_resp' ? (gq.verdict === 'reject' ? 'high' : 'ok') : 'warn') + '">' + NX.icon('users', '', 14) + esc(gq.type === 'guardian_resp' ? (gq.verdict === 'reject' ? 'Доверенное лицо: «Это мошенники»' : 'Доверенное лицо подтвердило операцию') : 'Запрос доверенному лицу: ' + gName(gq.guardian || g)) + '</span>');
  else if (g) chips.push('<span class="cons-chip">' + NX.icon('users', '', 14) + 'Доверенное лицо: ' + esc(gName(g)) + '</span>');
  if (refused) chips.push('<span class="cons-chip warn">' + NX.icon('shield', '', 14) + 'Правило 24 часов: отклонено попыток ослабить защиту — ' + refused + '</span>');
  return '<div class="live-banner cons-live mb"><div class="row between wrap"><div class="row gap-s" style="min-width:0"><span class="dot pulse" style="background:var(--accent);color:var(--accent)"></span><b>LIVE · Финансовая конституция клиента ' + esc(client) + '</b></div><div class="row gap-s">' + (hit ? decBadgeCons(hit.decision) : '') + closeBtn('cons') + '</div></div>' +
    (hit ? '<div class="row wrap gap-l mt-s" style="align-items:flex-end"><div><div class="cons-amt">' + (hit.amount ? NX.fmt(hit.amount) : '—') + '</div><div class="small">' + esc(hit.client || 'Клиент') + (hit.recipient ? ' → <span class="mono">' + esc(dispAcc(hit.recipient)) + '</span>' : '') + '</div></div><div class="small grow" style="min-width:200px">' + esc(hit.title) + '</div></div>' +
      '<div class="col mt-s" style="gap:6px">' + hit.hits.map(artRowHTML).join('') + '</div>' : '') +
    (chips.length ? '<div class="cons-chips mt-s">' + chips.join('') + '</div>' : '') +
    '<div class="list mt-s cons-mini">' + evs.filter((e) => e !== hit).slice(0, 3).map((e) => '<div class="li"><span class="mono tiny muted">' + NX.time(e.ts) + '</span><div class="grow"><div class="small" style="white-space:normal">' + esc(e.title) + '</div>' + (e.sub ? '<div class="tiny muted">' + esc(e.sub) + '</div>' : '') + '</div></div>').join('') + '</div>' +
    '<p class="tiny muted mt-s">Это правила самого клиента, установленные заранее в спокойной обстановке, а не лимиты банка. Банк исполняет их и видит, какая статья сработала.</p>' +
    '<div class="row wrap gap-s mt-s">' + (incId ? '<button type="button" class="btn sm" data-inc="' + esc(incId) + '">Открыть инцидент</button>' : '') + '<button type="button" class="btn sm ghost" data-cons-log="1">' + consIco(16) + 'Журнал конституции</button></div></div>';
}
function consDocSummaryHTML(compact) {
  const doc = consDoc();
  const prot = protNow();
  const g = consGuardian();
  if (!doc) {
    return '<p class="small muted">Редакция конституции появится здесь, когда клиент сохранит её в кабинете. Срабатывания статей приходят в панель по шине событий.</p>' + (prot ? '<div class="notice mt-s">Защитный режим включён' + protBy(prot.articleN) + '</div>' : '');
  }
  const arts = doc.articles.filter(Boolean);
  const on = arts.filter((a) => a.enabled !== false).length;
  const hash = str(doc.hash);
  const pend = (Array.isArray(doc.pending) ? doc.pending : []).filter((c) => c && (c.status || 'pending') === 'pending');
  let html = '<dl class="kv"><dt>Правила подписаны</dt><dd>' + (doc.signedAt ? esc(NX.dateTime(Number(doc.signedAt))) : 'да') + '</dd>' +
    '<dt>Правил</dt><dd>' + NX.num(arts.length) + ' · включено ' + NX.num(on) + '</dd>' +
    '<dt>Близкий человек</dt><dd>' + (g ? esc(gName(g)) : '<span class="muted">не подключено</span>') + '</dd>' +
    '<dt>Защитный режим</dt><dd>' + (prot ? '<span class="danger-text">включён' + protBy(prot.articleN) + (prot.until ? ' · до ' + esc(NX.dateTime(prot.until)) : '') + '</span>' : 'выключен') + '</dd></dl>' +
    (hash && !compact ? '<div class="cons-hash mt-s" title="Отпечаток правил: по нему видно, что их не меняли без клиента">отпечаток: ' + esc(hash.slice(0, 16) + '…') + '</div>' : '');
  if (pend.length) {
    html += '<div class="notice warn mt-s"><b>Ожидают 24 ч (правило 24 часов):</b> ' + pend.slice(0, 3).map((c) => {
      const a = doc.articles.find((x) => x && x.id === c.articleId);
      return esc((a ? 'ослабление статьи ' + a.n : 'ослабление статьи') + (c.effectiveAt ? ' — вступит в силу ' + NX.dateTime(Number(c.effectiveAt)) : ''));
    }).join('; ') + '. Ослабление защиты в период ожидания — повод для звонка клиенту с официального номера.</div>';
  }
  return html;
}
function renderConsPanel() {
  const box = $('#consPanel'); if (!box) return;
  const log = B.cons.log.slice(0, 5);
  box.innerHTML = consDocSummaryHTML(true) + '<div class="divider"></div>' +
    (log.length ? '<div class="list">' + log.map(consRowHTML).join('') + '</div>' : '<div class="small muted">Срабатываний пока нет. Когда правило клиента удержит перевод или мошенник попытается уговорить клиента ослабить защиту во время звонка, событие появится здесь, в алертах и в инциденте.</div>');
}
function openConsLog(focusId) {
  const doc = consDoc();
  const s = B.cons.stats;
  const arts = doc ? doc.articles.filter(Boolean).slice().sort((a, b) => (Number(a.n) || 0) - (Number(b.n) || 0)) : Object.keys(CONS_DEFAULT).map((n) => ({ n: Number(n), title: CONS_DEFAULT[n][1], enabled: true, builtin: true }));
  const hist = doc && Array.isArray(doc.history) ? doc.history.slice(-6).reverse() : [];
  const evs = B.cons.log.map((e) => '<div class="li' + (e.id === focusId ? ' cons-focus' : '') + '"' + (e.incId ? ' data-inc="' + esc(e.incId) + '" role="button" tabindex="0" style="cursor:pointer"' : '') + '><div class="ic" style="background:' + (TONE_IC[e.tone] || TONE_IC.info)[0] + ';color:' + (TONE_IC[e.tone] || TONE_IC.info)[1] + '">' + consIco(16) + '</div><div class="grow"><div class="small" style="white-space:normal"><b>' + esc(e.title) + '</b></div><div class="tiny muted">' + esc([NX.dateTime(e.ts), e.sub].filter(Boolean).join(' · ')) + (e.incId ? ' · открыть инцидент →' : '') + '</div></div></div>').join('') || '<div class="empty">Событий пока нет</div>';
  bmodal('<div class="row between wrap"><h3>Финансовая конституция клиента</h3><span class="badge plain">' + esc(cnt(B.cons.log.length, F.entry)) + '</span></div>' +
    '<p class="small muted">Персональные правила защиты от манипуляций, которые клиент установил сам. Это не банковские лимиты: удержание по статье — исполнение воли клиента. Банк видит срабатывания, подписанную редакцию и журнал поправок.</p>' +
    '<div class="grid g2 mt"><div>' + consDocSummaryHTML(false) + '</div><div><div class="small muted mb" style="margin-bottom:6px">Статьи · сработало в этой панели</div><div class="col" style="gap:6px">' + arts.map((a) => '<div class="cons-art' + (a.enabled === false ? ' off' : '') + '"><span class="cons-n">' + esc(str(a.n) || '•') + '</span><div class="grow small">' + esc(str(a.title) || str(a.text)) + (a.enabled === false ? ' <span class="tag">выключена</span>' : '') + '</div><span class="mono small">' + NX.num(s.byN[a.n] || 0) + '</span></div>').join('') + '</div></div></div>' +
    (hist.length ? '<h4 class="mt mb" style="font-size:13px">История поправок</h4><div class="list">' + hist.map((h) => '<div class="li"><span class="mono tiny muted">' + esc(h.ts ? NX.dateTime(Number(h.ts)) : '') + '</span><div class="grow small" style="white-space:normal">' + (h.version ? 'Редакция №' + esc(str(h.version)) + ' · ' : '') + esc(str(h.summary)) + '</div></div>').join('') + '</div>' : '') +
    '<h4 class="mt mb" style="font-size:13px">Журнал событий в Fraud Fusion Center</h4><div class="list" style="max-height:44vh;overflow:auto">' + evs + '</div>' +
    '<p class="tiny muted mt-s">В демо редакция читается из общего хранилища браузера; в проде — подписанный документ в профиле клиента, банк получает только срабатывания и отпечаток.</p>' +
    '<div class="row mt" style="justify-content:flex-end"><button type="button" class="btn" data-close>Закрыть</button></div>', { wide: true });
}
function consClick(id) {
  const e = B.cons.log.find((x) => x.id === id);
  if (e && e.incId && B.incidents.some((i) => i.id === e.incId)) openIncident(e.incId);
  else openConsLog(id);
}
function refreshCons() {
  if (current === 'overview') { renderLive(); renderKpis(true); renderAlerts(true); renderConsPanel(); renderTc(); const cw = $('#consWhy'); if (cw) cw.innerHTML = consWhyHTML(); }
  else if (current === 'incidents') renderIncidents();
}
function onConsHit(p) {
  const hits = normHits(p.hits);
  if (!hits.length) return;
  const decision = DEC_RANK[p.decision] != null && p.decision !== 'allow' ? p.decision : topDec(hits);
  const amount = Math.max(0, Number(p.amount) || 0);
  const s = B.cons.stats;
  s.fired += hits.length;
  hits.forEach((h) => { if (h.n != null) s.byN[h.n] = (s.byN[h.n] || 0) + 1; });
  if (decision === 'hold' || decision === 'protect') { s.stopped++; s.stoppedSum += amount; } else if (decision === 'confirm') s.confirms++;
  const client = str(p.client), recipient = str(p.recipient);
  const e = consLog({ type: 'hit', client, hits, decision, amount, recipient, tone: decision === 'confirm' ? 'warn' : 'high', title: hitTitle(hits, decision, amount), sub: (client || 'Клиент') + (recipient ? ' → ' + dispAcc(recipient) : '') });
  linkHit(e);
  saveB();
  logCycle('protect', e.title, e.incId ? { inc: e.incId } : null);
  refreshCons();
  NX.toast('Финансовая конституция клиента', e.title, decision === 'confirm' ? 'warn' : 'high', 'shieldCheck');
}
function onConsChange(p) {
  const n = artNum(p.articleN), a = str(p.action), summary = str(p.summary);
  const acc = n != null ? 'статью ' + n : 'статью конституции';
  const gen = n != null ? 'статьи ' + n : 'статьи конституции';
  const eff = Number(p.effectiveAt) || 0;
  const g = consGuardian();
  const s = B.cons.stats;
  let title, tone = 'info';
  if (a === 'refused' && p.held === true) {
    // уже запрошенное ослабление дошло до срока во время звонка/атаки — оно удержано, это не новая попытка
    const why = (str(p.reason) + ' ' + str(p.refused)).toLowerCase();
    title = 'Правило 24 часов: ослабление ' + gen + ' удержано — ' + (/attack|атак/.test(why) ? 'NEXUS Core видит признаки атаки' : 'идёт звонок') + ', вступит в силу, когда угроза пройдёт';
    tone = 'warn';
  } else if (a === 'refused') {
    s.refused++;
    const why = (str(p.reason) + ' ' + str(p.refused) + ' ' + summary).toLowerCase();
    const during = /attack|атак/.test(why) ? ' во время сигнала атаки NEXUS Core' : /call|звон/.test(why) || (liveState.call && !liveState.call.ended) ? ' во время звонка' : '';
    // «доверенное лицо уведомлено» — только если запрос опекуну действительно ушёл: флаг в payload
    // или событие guardian_request этого клиента за последние 20 с (иначе допишет onGuardianReq)
    const cl = str(p.client);
    const gr = p.guardianRequested || p.guardianNotified || p.guardianRequestId ? true
      : B.cons.log.find((x) => x.type === 'guardian_req' && !x.refLinked && Date.now() - x.ts < 20000 && (!cl || !x.client || x.client === cl));
    if (gr && gr !== true) gr.refLinked = true;
    title = 'Правило 24 часов: попытка ослабить ' + acc + during + ' отклонена' + (gr ? ' · доверенное лицо уведомлено' : '');
    tone = 'high';
  } else if (a === 'weaken_requested') {
    s.weakenReq++;
    title = 'Клиент запросил ослабление ' + gen + ' — вступит в силу ' + (eff ? NX.dateTime(eff) : 'через 24 ч') + ' (правило 24 часов)' + ((p.guardianNotified != null ? !!p.guardianNotified : !!g) ? ', доверенное лицо уведомлено' : ', доверенное лицо не подключено');
    tone = 'warn';
  } else if (a === 'weaken_applied') title = 'Ослабление ' + gen + ' вступило в силу после периода ожидания';
  else if (a === 'weaken_cancelled') { title = 'Ослабление ' + gen + ' отменено — защита сохранена'; tone = 'ok'; }
  else if (a === 'strengthen') { title = 'Клиент усилил ' + acc + ' — действует сразу'; tone = 'ok'; }
  else if (a === 'add') { title = 'В конституцию добавлена ' + (n != null ? 'статья ' + n : 'новая статья'); tone = 'ok'; }
  else if (a === 'remove') title = (n != null ? 'Статья ' + n : 'Статья') + ' исключена из конституции';
  else title = 'Изменение конституции клиента' + (n != null ? ' · статья ' + n : '');
  const e = consLog({ type: 'change', action: a, client: str(p.client), n, tone, title, sub: summary, effectiveAt: eff || null });
  if (tone === 'high') { const inc = nearIncident(e.client, e.ts, 0, CONS_WINDOW); if (inc) e.incId = inc.id; }
  saveB();
  if (a === 'refused') logCycle('protect', title, e.incId ? { inc: e.incId } : null);
  refreshCons();
  if (a === 'refused') NX.toast('Правило 24 часов', title, p.held === true ? 'warn' : 'high', p.held === true ? 'clock' : 'shield');
  else if (a === 'weaken_requested') NX.toast('Конституция клиента', title, 'warn', 'clock');
}
function onProtective(p) {
  const active = !!p.active, n = artNum(p.articleN), until = Number(p.until) || null;
  B.cons.prot = { client: str(p.client), active, reason: str(p.reason), articleN: n, until, ts: Date.now() };
  if (active) B.cons.stats.protectiveOn++;
  const title = active
    ? 'Защитный режим включён ' + (n === 0 ? 'клиентом вручную' : n != null ? 'статьёй ' + n + ' конституции клиента' : 'по конституции клиента') + (until ? ' · до ' + NX.dateTime(until) : '')
    : 'Защитный режим клиента выключен';
  consLog({ type: 'protective', client: str(p.client), n, active, tone: active ? 'high' : 'ok', title, sub: str(p.reason) });
  saveB();
  if (active) logCycle('protect', title);
  refreshCons();
  NX.toast(active ? 'Защитный режим клиента' : 'Защитный режим выключен', title, active ? 'high' : 'ok', 'lock');
}
function onGuardianReq(p) {
  const id = str(p.id) || NX.uid('gr');
  const g = guardianOf(p.guardian) || consGuardian();
  const amount = Math.max(0, Number(p.amount) || 0), n = artNum(p.articleN);
  B.cons.guard[id] = { id, client: str(p.client), guardian: g, reason: str(p.reason), articleN: n, amount, ts: Date.now(), verdict: null };
  const keys = Object.keys(B.cons.guard);
  if (keys.length > 40) keys.slice(0, keys.length - 40).forEach((k) => delete B.cons.guard[k]);
  B.cons.stats.guardianReq++;
  // отказ якоря секундой раньше: уведомление доверенному лицу подтверждено — дописываем в алерт
  const ref = B.cons.log.find((e) => e.type === 'change' && e.action === 'refused' && Date.now() - e.ts < 20000 && e.title.indexOf('доверенное лицо уведомлено') < 0);
  if (ref) ref.title += ' · доверенное лицо уведомлено';
  const sub = [str(p.reason), amount ? 'перевод ' + NX.fmt(amount) : '', n != null ? 'статья ' + n : ''].filter(Boolean).join(' · ');
  consLog({ type: 'guardian_req', gid: id, client: str(p.client), guardian: g, n, amount, refLinked: !!ref, tone: 'warn', title:'Доверенному лицу ' + gName(g) + ' отправлен запрос на проверку ситуации', sub });
  tcAdd({ id, client: str(p.client) || clientFromState(), guardian: g, amount, reason: str(p.reason), source: 'client' });
  saveB();
  logCycle('protect', 'Близкие: запрос на проверку отправлен доверенному лицу ' + gName(g));
  refreshCons();
}
function onGuardianResp(p) {
  const id = str(p.id), rec = B.cons.guard[id] || null;
  const verdict = p.verdict === 'reject' ? 'reject' : 'approve';
  const by = str(p.by);
  const g = (rec && rec.guardian) || consGuardian();
  const who = g ? g.name : 'Доверенное лицо';
  if (rec) { rec.verdict = verdict; rec.by = by; rec.rts = Date.now(); }
  if (verdict === 'reject') B.cons.stats.guardianReject++;
  const title = verdict === 'reject' ? who + ': «Это мошенники» — включён защитный режим' : who + ': «Всё в порядке» — операция клиента подтверждена';
  const sub = by === 'demo' ? 'в демо ответ дан кнопкой за доверенное лицо' : by && by !== 'guardian' ? 'ответ: ' + by : 'ответ доверенного лица';
  const e = consLog({ type: 'guardian_resp', gid: id, client: str(p.client) || (rec && rec.client) || '', guardian: g, verdict, tone: verdict === 'reject' ? 'high' : 'ok', title, sub });
  if (verdict === 'reject') { const inc = nearIncident(e.client, e.ts, 0, CONS_WINDOW); if (inc) e.incId = inc.id; }
  tcResolve(id, verdict === 'reject' ? 'hold' : 'ok', by || 'guardian');
  saveB();
  logCycle('protect', 'Близкие: ' + who + (verdict === 'reject' ? ' — «Нужна проверка — удержать»' : ' — «Всё в порядке — я рядом»'), e.incId ? { inc: e.incId } : null);
  refreshCons();
  NX.toast('Доверенное лицо ответило', e.title, verdict === 'reject' ? 'high' : 'ok', 'users');
}
function consWhyHTML() {
  const s = B.cons.stats;
  const ns = Object.keys(s.byN).map(Number).filter((n) => isFinite(n)).sort((a, b) => a - b);
  const mx = Math.max.apply(null, ns.map((n) => s.byN[n]).concat([1]));
  const ic = (n) => '<span class="cons-why-ic">' + (n === 'cons' ? consIco(18) : NX.icon(n, '', 18)) + '</span>';
  const pts = [
    ['clock', 'Решение принято заранее, а не под давлением', 'Мошенник управляет жертвой в моменте: срочность, страх, «безопасный счёт». Статью клиент пишет в спокойной обстановке, а якорь Одиссея не даёт ослабить её во время звонка — уговорить «отключить защиту» не получится.'],
    ['target', 'Персональный порог вместо общего лимита', 'Для пенсионерки 100 000 ₸ новому получателю — аномалия, для предпринимателя — обычный день. Проверка включается там, где её ждёт сам клиент, и не задевает остальных.'],
    ['shieldCheck', 'Удержание — воля клиента, а не решение банка', 'Клиент заранее согласился на паузу и проверку, поэтому удержание по статье не выглядит как «банк заморозил мои деньги» — его проще объяснить и сложнее оспорить под диктовку мошенника.'],
    ['users', 'Второе мнение рядом', 'Доверенное лицо, которое клиент подключил сам, подтверждает или останавливает операцию — это тот самый собеседник, которого мошенник просит исключить («никому не говорите»).'],
    ['cons', 'Объяснимо для аналитика', 'В инциденте видно, какая статья сработала и почему; каждая редакция подписана отпечатком SHA-256, поправки ведутся в журнале. Попытка ослабить статью во время звонка — отдельный сильный сигнал атаки.'],
  ];
  return '<div class="grid g2 cons-why">' + pts.map((p) => '<div class="cons-why-item">' + ic(p[0]) + '<div><b>' + esc(p[1]) + '</b><div class="small muted mt-s">' + esc(p[2]) + '</div></div></div>').join('') +
    '<div class="cons-why-item"><div style="width:100%"><b>Срабатывания статей в этой панели</b><div class="tiny muted mb" style="margin-bottom:6px">живые события демо, не оценка эффекта</div>' +
      (ns.length ? ns.map((n) => '<div class="bar-row"><span class="muted" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis" title="' + esc(articleInfo(n).title) + '">Статья ' + n + '</span><div class="bar"><i style="width:' + (s.byN[n] / mx) * 100 + '%;background:' + PAL.accent + '"></i></div><span class="v">' + NX.num(s.byN[n]) + '</span></div>').join('') +
        '<div class="tiny muted mt-s">Удержано переводов: ' + NX.num(s.stopped) + ' · доп. проверок: ' + NX.num(s.confirms) + ' · отклонено попыток ослабить: ' + NX.num(s.refused) + ' · ответов «Это мошенники»: ' + NX.num(s.guardianReject) + '</div>'
        : '<div class="small muted">Пока нет срабатываний. Проведите перевод в кабинете клиента или запустите сцену — статьи появятся здесь.</div>') +
    '</div></div></div>' +
    '<h4 class="mt mb" style="font-size:13px">Как измерить эффект на пилоте</h4><ol class="small" style="margin:0;padding-left:18px;line-height:1.6">' +
      '<li>A/B в сегменте 60+: потери от социальной инженерии у клиентов с конституцией и без неё при одинаковых правилах банка.</li>' +
      '<li>Доля удержаний по статьям, подтверждённых как мошенничество, и доля отменённых самим клиентом после проверки.</li>' +
      '<li>Попытки ослабить статью во время звонка — как ранний сигнал атаки для антифрода.</li>' +
      '<li>Время ответа доверенного лица и доля ответов «Это мошенники».</li>' +
      '<li>Жалобы на удержания — в сравнении с удержаниями по правилам банка.</li>' +
    '</ol><p class="tiny muted mt-s">Цифр эффекта здесь нет намеренно: честную оценку даст только пилот на данных банка.</p>';
}

export { CONS_KEY, CONS_WINDOW, artRowHTML, attachCons, consClick, consEventsFor, consFor, consIco, consLiveHTML,
  consPinned, consRowHTML, consWhyHTML, gName, guardianOf, onConsChange, onConsHit, onGuardianReq, onGuardianResp,
  onProtective, openConsLog, protNow, renderConsPanel, sameClient, str };
