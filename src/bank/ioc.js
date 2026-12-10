// IOC: чтение стоп-листа реквизитов, статусы и переходы, переключение разделов.

import { $, $$, B, NX, PAL, VIEWS, VIEW_ALIAS, esc, rgbaOf } from './state.js';
import { renderAnalyticsView, renderOverview } from './overview.js';
import { renderMonitor } from './monitor.js';
import { syncLegend } from './graph.js';
import { renderAccounts, renderIncidents } from './incidents.js';
import { renderChainPanel } from './chain.js';

/* ---------------- IOC: чтение и статусы ---------------- */
const iocKey = (r) => r.kind + ':' + r.value;
const effSt = (r) => (!r ? null : r.status === 'revoked' ? 'revoked' : r.expiresAt && Date.now() > r.expiresAt ? 'expired' : r.status || 'suspected');
const active = (st) => (NX.iocActive ? NX.iocActive(st) : st === 'suspected' || st === 'corroborated' || st === 'confirmed');
const strong = (st) => st === 'corroborated' || st === 'confirmed';
const dispIoc = (r) => String((r && (r.raw || r.value)) || '');
const srcList = (r) => ((r && r.sources && r.sources.length ? r.sources : [r && r.source]).filter(Boolean));
const srcText = (r) => srcList(r).join(' + ') || 'NEXUS';
const stLabel = (st) => (NX.IOC_STATUS && NX.IOC_STATUS[st]) || st || '';
// [текст (*-ink, ≥ 4,5:1), подложка]; рамка — текст + альфа '66'
const ST_STYLE = { suspected: [PAL.warnInk, 'var(--warn-soft)'], corroborated: [PAL.dangerInk, 'var(--danger-soft)'], confirmed: [PAL.dangerInk, rgbaOf(PAL.danger, 0.16)], revoked: [PAL.muted, 'var(--panel2)'], expired: [PAL.muted, 'var(--panel2)'] };
function stChip(st) {
  const s = ST_STYLE[st] || ST_STYLE.suspected;
  return '<span class="ioc-st ioc-st-' + esc(st || 'suspected') + '" style="display:inline-flex;align-items:center;font-size:12px;font-weight:650;padding:2px 8px;border-radius:999px;white-space:nowrap;color:' + s[0] + ';background:' + s[1] + ';border:1px solid ' + s[0] + '66">' + esc(stLabel(st || 'suspected')) + '</span>';
}
const safeParse = (s) => { try { return NX.parseAccount(s); } catch (e) { return null; } };
// фактор может прийти строкой или объектом {t, d} из scoreTransfer
const factorText = (f) => (typeof f === 'string' ? f : f && typeof f === 'object' ? String(f.t || f.text || '') : String(f == null ? '' : f));
// записи из сообщений шины — на случай, если localStorage другой вкладки ещё не синхронизировался
const overrides = new Map();
function remember(item) {
  if (!item || !item.kind || !item.value) return;
  const k = iocKey(item), prev = overrides.get(k);
  if (!prev || (item.lastChange || 0) >= (prev.lastChange || 0)) overrides.set(k, item);
}
function iocList() {
  let list = [];
  try { list = NX.iocs.all(); } catch (e) { list = []; }
  if (overrides.size) {
    const byKey = new Map(list.map((r) => [iocKey(r), r]));
    overrides.forEach((o, k) => {
      const r = byKey.get(k);
      if (!r) list.unshift(o);
      else if ((o.lastChange || 0) > (r.lastChange || 0)) list[list.indexOf(r)] = o;
      else overrides.delete(k); // хранилище догнало
    });
  }
  return list;
}
const sortIocs = (list) => list.slice().sort((a, b) => (b.firstSeen || b.ts || 0) - (a.firstSeen || a.ts || 0));
function findIoc(x) {
  const list = iocList();
  if (!list.length) return null;
  if (x && typeof x === 'object') {
    if (x.id) { const r = list.find((i) => i.id === x.id); if (r) return r; }
    if (x.kind && (x.value || x.raw)) { const v = NX.normIoc(x.kind, x.value || x.raw); const r = list.find((i) => i.kind === x.kind && i.value === v); if (r) return r; }
    x = x.raw || x.value || '';
  }
  if (typeof x === 'string' && x.trim()) {
    const s = x.trim();
    let r = list.find((i) => i.id === s || i.value === s || i.raw === s || iocKey(i) === s);
    if (r) return r;
    const p = safeParse(s);
    if (p && p.value) { r = list.find((i) => i.kind === p.kind && i.value === p.value); if (r) return r; }
    let ex = [];
    try { ex = NX.extractIocs(s); } catch (e) { ex = []; }
    for (let k = 0; k < ex.length; k++) { r = list.find((i) => i.kind === ex[k].kind && i.value === ex[k].value); if (r) return r; }
    return null;
  }
  // без аргумента — самый свежий действующий реквизит (счёт/номер приоритетнее домена)
  const act = sortIocs(list.filter((i) => active(effSt(i))));
  // мерчант из Leak Radar — не реквизит перевода: «последним реквизитом» для сцены не считается
  const pay = act.filter((i) => i.kind !== 'merchant');
  return pay.find((i) => i.kind !== 'domain') || pay[0] || null;
}
function findIocByKey(key) {
  const k = String(key || ''), p = k.indexOf(':');
  if (p < 0) return null;
  const kind = k.slice(0, p), value = k.slice(p + 1);
  return iocList().find((i) => i.kind === kind && i.value === value) || null;
}
function iocForAccount(acc) {
  const s = String(acc == null ? '' : acc).trim();
  if (!s || s === '—') return null;
  const list = iocList();
  if (!list.length) return null;
  const p = safeParse(s);
  if (p && p.value) { const r = list.find((i) => i.kind === p.kind && i.value === p.value); if (r) return r; }
  let ex = [];
  try { ex = NX.extractIocs(s); } catch (e) { ex = []; }
  for (let k = 0; k < ex.length; k++) { const r = list.find((i) => i.kind === ex[k].kind && i.value === ex[k].value); if (r) return r; }
  return null;
}
const brief = (r) => (!r ? null : { id: r.id, kind: r.kind, value: r.value, raw: dispIoc(r), status: effSt(r), label: stLabel(effSt(r)), sources: srcList(r), firstSeen: r.firstSeen || r.ts || null });
function quoteOf(r) {
  if (!r) return '';
  const q = [r.quote, r.utterance, r.context, r.phrase, r.text, r.line].find((x) => typeof x === 'string' && x.trim());
  return q ? q.trim().slice(0, 180) : '';
}
function mmss(ms) {
  const s = Math.max(0, Math.round((Number(ms) || 0) / 1000));
  if (s >= 3600) return Math.floor(s / 3600) + ' ч ' + NX.pad(Math.floor((s % 3600) / 60)) + ' мин';
  return Math.floor(s / 60) + ':' + NX.pad(s % 60);
}

let current = 'overview';
function go(view) {
  let anchor = null;
  if (VIEW_ALIAS[view]) { anchor = VIEW_ALIAS[view][1]; view = VIEW_ALIAS[view][0]; }
  if (!VIEWS[view]) view = 'overview';
  current = view;
  $$('.view').forEach((v) => v.classList.toggle('active', v.id === 'view-' + view));
  $$('.nav-btn[data-view]').forEach((b) => b.classList.toggle('active', b.dataset.view === view));
  const t = $('#viewTitle'), s = $('#viewSub');
  if (t) t.textContent = VIEWS[view][0];
  if (s) s.textContent = VIEWS[view][1];
  try { window.history.replaceState(null, '', '#' + view); } catch (e) { /* ignore */ }
  if (NX.closeSidebar) NX.closeSidebar();
  render();
  if (anchor) {
    const el = document.getElementById(anchor);
    if (el && el.scrollIntoView) setTimeout(() => { try { el.scrollIntoView({ block: 'start', behavior: 'smooth' }); } catch (e) { /* ignore */ } }, 60);
  }
}
function render() {
  const fn = { overview: renderOverview, monitor: () => renderMonitor(false), accounts: renderAccounts, incidents: renderIncidents, graph: () => { renderChainPanel(); syncLegend(); }, analytics: renderAnalyticsView }[current];
  try { if (fn) fn(); } catch (e) { console.error(e); }
  const n = B.incidents.filter((i) => i.status === 'new').length;
  const b = $('#incBadge');
  if (b) { b.textContent = n; b.classList.toggle('hidden', !n); }
}

export { active, brief, current, dispIoc, effSt, factorText, findIoc, findIocByKey, go, iocForAccount, iocKey,
  iocList, mmss, quoteOf, remember, render, safeParse, sortIocs, srcList, srcText, stChip, stLabel, strong };
