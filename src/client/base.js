// Общая основа кабинета: NX и флаги страницы, мелкие помощники ($, esc, withTimeout, маски), дополнительные иконки, данные персоны MOM.

export const NX = window.NX;

export const $ = (s, r) => (r || document).querySelector(s);
export const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
export const S = () => NX.state;
export const esc = (v) => NX.esc(v);
export const FLAGS = (NX && NX.flags) || {};
export const FULL = !!FLAGS.full;
export const DEMO = !!FLAGS.demo;
export const EMBED = !!FLAGS.embed;
export const LLM_TIMEOUT = 8000;

/* ---------------- мелкие помощники ---------------- */
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export function withTimeout(p, ms, msg) {
  let timer = null;
  const t = new Promise((_, rej) => { timer = setTimeout(() => { const e = new Error(msg || 'timeout'); e.reason = 'timeout'; rej(e); }, ms); });
  return Promise.race([p, t]).then((v) => { clearTimeout(timer); return v; }, (e) => { clearTimeout(timer); throw e; });
}
export const setText = (sel, v) => { const el = $(sel); if (el) el.textContent = v; return el; };
export const setHtml = (sel, v) => { const el = $(sel); if (el) el.innerHTML = v; return el; };
export const toggleHidden = (sel, hide) => { const el = $(sel); if (el) el.classList.toggle('hidden', !!hide); };
export const initials = (name) => String(name || '').trim().split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w.charAt(0).toUpperCase()).join('') || '•';
export function maskAcc(raw) {
  const s = String(raw || '').trim();
  const g = s.split(/\s+/);
  if (/^KZ/i.test(s) && g.length >= 4) return g[0] + ' •••• •••• ' + g[g.length - 1];
  if (/^\+7/.test(s) && g.length >= 5) return g[0] + ' ' + g[1] + ' ••• ' + g.slice(3).join(' ');
  return s;
}
export function sinceClock(ts) {
  if (!ts) return '—';
  const s = Math.max(0, Math.round((Date.now() - ts) / 1000));
  if (s >= 3600) return NX.ago(ts);
  return Math.floor(s / 60) + ':' + NX.pad(s % 60) + ' назад';
}
/* ---------- дополнительные иконки (book, anchor …) поверх NX.icon из core.js ---------- */
export const EXTRA_ICONS = {
  book: '<path d="M4 4.5A2.5 2.5 0 0 1 6.5 2H20v17H6.5A2.5 2.5 0 0 0 4 21.5z"/><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M9 7h7M9 10.5h5"/>',
  anchor: '<circle cx="12" cy="5" r="2.5"/><path d="M12 7.5V21"/><path d="M5 13H3a9 9 0 0 0 18 0h-2"/><path d="M8.5 11h7"/>',
  edit: '<path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16z"/><path d="M13.5 6.5l4 4"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  heart: '<path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/>',
  spark: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/><path d="M19 17l.7 1.8 1.8.7-1.8.7L19 22l-.7-1.8-1.8-.7 1.8-.7z"/>',
  fingerprint: '<path d="M7 18.5c1.2-1.8 2-4 2-6.5a3 3 0 0 1 6 0c0 1.5-.2 3-.6 4.4"/><path d="M12 12c0 3.4-1 6.4-2.8 8.6"/><path d="M4.5 15.5A12 12 0 0 0 5 12a7 7 0 0 1 12-4.9"/><path d="M19 11.5c.1 2.8-.4 5.6-1.5 8"/>',
  pen: '<path d="M3 21l3.5-1L19 7.5 16.5 5 4 17.5z"/><path d="M14 7.5L16.5 10"/><path d="M14 21h7"/>',
  lifebuoy: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4"/><path d="M5.6 5.6l3.6 3.6M14.8 14.8l3.6 3.6M18.4 5.6l-3.6 3.6M9.2 14.8l-3.6 3.6"/>',
  route: '<circle cx="5" cy="18" r="2.2"/><circle cx="19" cy="6" r="2.2"/><path d="M7.2 18H15a3.5 3.5 0 0 0 0-7H9a3.5 3.5 0 0 1 0-7h7.8"/>',
};

const dot = (color) => '<i style="display:inline-block;width:9px;height:9px;border-radius:50%;background:' + color + '"></i>';
export const wDot = (w) => dot(w >= 30 ? 'var(--danger)' : w >= 15 ? 'var(--warn)' : 'var(--muted2)');
export const LVL_COLOR = { high: 'var(--danger)', med: 'var(--warn)', low: 'var(--ok)' };
export const levelIcon = (lvl, size) => '<span style="color:' + (LVL_COLOR[lvl] || 'var(--muted)') + '">' + NX.icon(lvl === 'low' ? 'shieldCheck' : 'alert', '', size || 22) + '</span>';
const SOURCE_LABEL = { 'NEXUS Decoy': 'робот-приманка', 'Live Call Shield': 'Защита звонка', 'База дропов банка': 'База дропов банка (синтетика)' };
export const srcLabel = (s) => SOURCE_LABEL[s] || s || '';
export const safeIocs = () => { try { return NX.iocs.active(); } catch (e) { return []; } };
export function hashStr(s) { let h = 5381; const t = String(s || ''); for (let i = 0; i < t.length; i++) h = ((h << 5) + h + t.charCodeAt(i)) >>> 0; return h.toString(16); }
// цвета дуги индекса защиты и категорий: SVG-атрибут stroke не принимает var(), поэтому берём значения общих токенов
// из :root через getComputedStyle (запасной hex — единая тёмная палитра style.css)
const tok = (name, fb) => { try { const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim(); return v && !/^var\(/.test(v) ? v : fb; } catch (e) { return fb; } };
const scoreColor = (s) => (s >= 80 ? tok('--ok', '#2DD4A3') : s >= 60 ? tok('--accent', '#6366F1') : s >= 40 ? tok('--warn', '#FFB020') : tok('--danger', '#FF5470'));
export const catFallback = () => tok('--muted2', '#7A87A8');

export function factorList(factors, max) {
  const list = (factors || []).slice(0, max || 20);
  if (!list.length) return '';
  return '<ul class="reasons">' + list.map((f) => {
    const mark = f.rule ? '<span class="ri" style="color:var(--danger-ink)">' + NX.icon('lock', '', 14) + '</span>'
      : f.core ? '<span class="ri" style="color:var(--violet-ink)">' + NX.icon('brain', '', 14) + '</span>'
        : '<span class="ri">' + wDot(f.w || 0) + '</span>';
    const w = f.rule ? '<span class="w">правило</span>' : '<span class="w">+' + (f.w || 0) + '</span>';
    return '<li>' + mark + '<span><b>' + esc(f.t) + '</b>' + (f.d ? '<div class="tiny muted">' + esc(f.d) + '</div>' : '') + '</span>' + w + '</li>';
  }).join('') + '</ul>';
}
export function reasonList(reasons) {
  return '<ul class="reasons">' + reasons.map((r) => '<li><span class="ri">' + (r.good ? '<span style="color:var(--ok-ink)">' + NX.icon('check', '', 14) + '</span>' : wDot(r.w)) + '</span><span>' + esc(r.why) +
    (r.sub ? '<div class="tiny muted">' + r.sub.map((x) => esc(x)).join(' · ') + '</div>' : '') + '</span><span class="w">' + (r.good ? NX.icon('check', { size: 14 }) : '+' + r.w) + '</span></li>').join('') + '</ul>';
}
export function iocStatusBadge(status) {
  const cls = status === 'suspected' ? 'warn' : status === 'revoked' || status === 'expired' ? 'info' : 'high';
  return '<span class="badge ' + cls + '">' + esc(NX.iocs.label(status)) + '</span>';
}
export function iocHitChip(h) {
  const src = (h.sources && h.sources.length ? h.sources : [h.source]).filter(Boolean).map(srcLabel).join(', ');
  const when = h.firstSeen || h.ts ? ' · получен ' + sinceClock(h.firstSeen || h.ts) : '';
  return '<div class="ioc-chip"><span class="k">' + esc(NX.IOC_KIND[h.kind] || h.kind) + '</span><span class="v">' + esc(h.matched || h.raw || h.value) +
    '<span class="tiny muted" style="display:block;font-family:var(--font)">источник: ' + esc(src) + esc(when) + '</span></span><span class="st">' + iocStatusBadge(h.status || 'suspected') + '</span></div>';
}
export function iocNotice(ioc) {
  const suspected = ioc.status === 'suspected';
  const src = (ioc.sources && ioc.sources.length ? ioc.sources : [ioc.source]).filter(Boolean).map(srcLabel).join(', ');
  return '<div class="notice ' + (suspected ? '' : 'warn') + ' mt">Реквизит в стоп-листе NEXUS: <b>' + esc(ioc.label || NX.iocs.label(ioc.status)) + '</b> · источник: ' + esc(src) +
    (ioc.firstSeen ? ' · получен ' + esc(sinceClock(ioc.firstSeen)) : '') +
    (suspected ? '<br>Один источник: сам по себе реквизит перевод не удерживает — только усиленная проверка (защита от отравления стоп-листа). Удержать может другое правило, например активный звонок.' : '') + '</div>';
}

/* ================= ПЕРСОНА (mom — клиентка, которой звонят) ================= */
export const MOM = { name: 'Гульнара Сапарова', short: 'Гульнара', age: 63, label: 'Гульнара С., 63' };
