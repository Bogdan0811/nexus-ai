// Раздел «Мониторинг» и стандартное окно банка (spec 2.4).

import { $, $$, B, NX, THREATS, audit, esc, signer } from './state.js';
import { render } from './ioc.js';
import { alerts, hoverPause, stream } from './stream.js';
import { decBadge, riskW, rowCls } from './overview.js';

/* ================= MONITOR ================= */
function hasSelection() { try { const s = window.getSelection && window.getSelection(); return !!s && String(s).length > 0; } catch (e) { return false; } }
// фильтр по умолчанию — «Удержанные и высокий риск»
let monFilter = 'focus';
const MON_F = {
  focus: (t) => t.decision === 'block' || t.decision === 'hold' || NX.level(t.score).key === 'high',
  all: () => true,
  held: (t) => t.decision === 'block' || t.decision === 'hold',
  high: (t) => NX.level(t.score).key === 'high',
  med: (t) => NX.level(t.score).key === 'med',
};
function renderMonitor(fromStream) {
  const body = $('#monBody');
  if (!body) return;
  if (fromStream && (hoverPause.mon || hasSelection())) return;
  const q = ($('#monSearch') ? $('#monSearch').value : '').toLowerCase();
  const pass = MON_F[monFilter] || MON_F.all;
  const rows = stream.filter((t) => pass(t) && (!q || (t.client + ' ' + t.to + ' ' + t.city + ' ' + t.id + ' ' + t.channel).toLowerCase().indexOf(q) >= 0));
  const mc = $('#monCount');
  if (mc) mc.textContent = 'Показано ' + Math.min(rows.length, 120) + ' из ' + stream.length + ' в буфере · синтетический поток, выборка 1:1000 · строка открывает подробности';
  // 7 колонок; на телефоне строка превращается в карточку (подписи — из data-l)
  body.innerHTML = rows.slice(0, 120).map((t, i) => '<tr class="' + (fromStream && i === 0 ? 'stream-row-new ' : '') + rowCls(t) + '" data-tx="' + esc(t.id) + '" tabindex="0" style="cursor:pointer"><td class="mono small" data-l="Время">' + NX.time(t.ts) + '</td><td data-l="Клиент">' + esc(t.client) + '</td><td class="mono small" data-l="Получатель">' + esc(t.to) + '</td><td class="num" data-l="Сумма">' + NX.fmt(t.amount) + '</td><td class="small" data-l="Канал">' + esc(t.channel) + '</td><td data-l="Риск">' + riskW(t.score) + '</td><td data-l="Решение">' + decBadge(t.decision) + '</td></tr>').join('') ||
    '<tr><td colspan="7" class="muted">Под фильтр сейчас ничего не попало</td></tr>';
}
function setMonFilter(f) {
  if (!MON_F[f]) return;
  monFilter = f;
  $$('#monChips [data-mf]').forEach((b) => { const on = b.dataset.mf === f; b.classList.toggle('on', on); b.setAttribute('aria-selected', on ? 'true' : 'false'); });
  renderMonitor(false);
}
/* ---------- стандартное окно банка (spec 2.4) ----------
   Липкая шапка: заголовок H3, тип (бейдж), риск, «×» с aria-label. Тело: разделы. Липкий подвал: до 3 действий
   (primary · secondary · ghost) и меню «Ещё ▾». На ≤ 560 px — лист на весь экран, действия закреплены внизу.
   Кнопки передаются готовой разметкой (у каждой свой id — обработчики вешает вызывающий). */
function stdModal(o) {
  const more = (o.more || []).filter(Boolean);
  const meta = [o.type ? '<span class="badge plain">' + esc(o.type) + '</span>' : '', o.riskHtml || '', o.statusHtml || ''].filter(Boolean).join('');
  const html = '<div class="bm-h"><div class="bm-ht"><h3 id="bmTitle">' + esc(o.title || '') + '</h3>' + (meta ? '<div class="bm-meta">' + meta + '</div>' : '') + '</div>' +
    '<button type="button" class="nx-x" data-close aria-label="Закрыть окно">×</button></div>' +
    '<div class="bm-b">' + (o.body || '') + '</div>' +
    '<div class="bm-f">' + (more.length ? '<details class="bm-more"><summary class="btn ghost sm">Ещё' + NX.icon('chevron-down', { size: 16 }) + '</summary><div class="bm-menu" role="menu">' + more.join('') + '</div></details>' : '<span></span>') +
    '<div class="bm-acts">' + [o.ghost, o.secondary, o.primary].filter(Boolean).join('') + '</div></div>';
  const box = NX.modal(html, { wide: o.wide !== false, onClose: o.onClose });
  if (box) {
    box.classList.add('bm');
    if (o.drawer) box.classList.add('drawer');
    box.setAttribute('aria-labelledby', 'bmTitle');
    const x = box.querySelector('.bm-h .nx-x'); if (x) x.onclick = () => NX.closeModal();
  }
  return box;
}
// остальные окна банка: «×» в шапке (общий для всех окон панели)
function bmodal(html, opts) {
  const box = NX.modal('<button type="button" class="nx-x bm-x" aria-label="Закрыть окно">×</button>' + html, opts);
  const x = box && box.querySelector('.bm-x'); if (x) x.onclick = () => NX.closeModal();
  return box;
}
const mBtn = (id, label, cls, opts) => { const p = opts || {}; return '<button type="button" class="btn' + (cls ? ' ' + cls : '') + '" id="' + id + '"' + (p.dis ? ' disabled' : '') + (p.title ? ' title="' + esc(p.title) + '"' : '') + (p.role ? ' role="' + p.role + '"' : '') + '>' + (p.icon ? NX.icon(p.icon) : '') + esc(label) + '</button>'; };
const sec = (title, body) => '<section class="bm-s"><h4>' + esc(title) + '</h4>' + body + '</section>';
function openTx(id) {
  let t = stream.find((x) => x.id === id);
  if (!t) { const a = alerts.find((x) => x.tx && x.tx.id === id); t = a ? a.tx : null; }
  if (!t) return;
  const box = stdModal({
    title: 'Перевод ' + NX.fmt(t.amount), type: t.live ? 'живое демо' : 'синтетика', riskHtml: riskW(t.score), statusHtml: decBadge(t.decision), drawer: true, wide: false,
    body: sec('Что произошло', '<dl class="kv"><dt>Время</dt><dd>' + NX.time(t.ts) + '</dd><dt>Клиент</dt><dd>' + esc(t.client) + '</dd><dt>Получатель</dt><dd class="mono small">' + esc(t.to) + '</dd><dt>Канал</dt><dd>' + esc(t.channel) + '</dd><dt>ID</dt><dd class="mono small">' + esc(t.id) + '</dd><dt>Гео / устройство</dt><dd>' + esc(t.city + ' · ' + t.device) + '</dd></dl>') +
      sec('Почему NEXUS так решил', t.facts.length ? '<ul class="bm-why">' + t.facts.slice(0, 3).map((f) => '<li>' + esc(f) + '</li>').join('') + '</ul>' : '<p class="small muted">Особых признаков нет.</p>') +
      NX.ui.details('<dl class="kv"><dt>Оценка риска</dt><dd>' + Math.round(t.score) + ' из 100</dd>' + (t.facts.length > 3 ? '<dt>Ещё признаки</dt><dd>' + esc(t.facts.slice(3).join(', ')) + '</dd>' : '') + '<dt>Источник</dt><dd>' + (t.live ? 'живая операция демо' : 'синтетический поток, выборка 1:1000') + '</dd></dl>'),
    primary: mBtn('txInc', 'Создать инцидент', 'primary'),
    ghost: '<button type="button" class="btn ghost" data-close>Закрыть</button>',
  });
  const cl = box && box.querySelector('.bm-acts [data-close]'); if (cl) cl.onclick = () => NX.closeModal();
  const b = $('#txInc', box);
  if (b) b.onclick = () => {
    const inc = { id: NX.uid('inc'), ts: Date.now(), client: t.client, type: THREATS[t.threat] || 'Социальная инженерия', title: 'Операция ' + t.id + ' · ' + NX.fmt(t.amount) + ' → ' + t.to, score: t.score, amount: t.amount, account: t.to, source: t.live ? 'Живая операция демо' : 'NEXUS Core · синтетический поток', status: 'new', factors: t.facts.slice(), chain: [{ t: 'Операция ' + t.id + ' · ' + t.channel, ts: t.ts }], notes: [{ ts: Date.now(), t: 'Инцидент создан вручную', by: signer() }], synthetic: !t.live };
    B.incidents.unshift(inc);
    audit('incident_create', 'inc:' + inc.id, inc.title, 'из операции ' + t.id, { dup: true });
    NX.closeModal(); NX.toast('Инцидент создан', inc.title, 'ok', 'folder'); render();
  };
}

export { bmodal, mBtn, openTx, renderMonitor, sec, setMonFilter, stdModal };
