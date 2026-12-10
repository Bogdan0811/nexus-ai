// Общие элементы (строка операции, лента событий, индикатор ядра), «Главная» и «Финансы» (только ?full=1).
import { $, $$, FULL, NX, S, catFallback, esc, setHtml, setText } from './base.js';
import { callActive } from './transfer.js';
import { protection } from './security.js';
import { renderTcBadge } from './family.js';
import { emergencyActive, renderEmergencyChrome } from './dna.js';
import { cxGet } from './constitution.js';
import { cxSetStable } from './constitution-view.js';


/* ================= ОБЩИЕ ЭЛЕМЕНТЫ ================= */
function txRow(t) {
  const c = NX.CATEGORIES[t.category] || { color: catFallback() };
  // линейная иконка по категории и направлению (ui-kit), цвет категории — только для подложки и штриха
  const ic = NX.iconFor ? NX.iconFor(t.category, { amount: t.amount, size: 20 }) : NX.icon(c.icon || 'card', '', 20);
  const held = t.status === 'blocked';
  const cancelled = t.status === 'cancelled';
  const status = held ? ' <span class="badge high">задержан</span>' : cancelled ? ' <span class="badge plain">отменён</span>' : '';
  const why = held ? '<button class="btn sm ghost" type="button" data-why="' + esc(t.id) + '">Почему?</button>' : '';
  const amt = held || cancelled ? '<s style="opacity:.55">' + NX.fmtSigned(t.amount) + '</s>' : NX.fmtSigned(t.amount);
  return '<div class="li"><div class="ic tx-ic" style="background:' + c.color + '1f;color:' + c.color + '">' + ic + '</div><div class="grow"><div class="t">' + esc(txTitle(t)) + status + '</div><div class="s">' + esc(t.category) + ' · ' + NX.dateTime(t.ts) + '</div></div>' + why +
    '<div class="amt" style="color:' + (t.amount > 0 ? 'var(--ok)' : 'var(--text)') + '">' + amt + '</div></div>';
}
// Лента событий обновляется по 15-секундному тику; .tl-item появляется с fadeIn —
// уже показанные события рисуем без анимации, одинаковую разметку не переписываем
const FEED = { seen: new Set(), html: null };
const eventKey = (e) => String(e.id || (e.ts + ':' + e.type + ':' + e.title));
function renderEventFeed(list) {
  const el = $('#eventFeed'); if (!el) return;
  const first = !FEED.seen.size;
  const html = list.map((e) => eventItem(e, !first && FEED.seen.has(eventKey(e)))).join('') || '<div class="empty">Событий нет</div>';
  const plain = list.map((e) => eventItem(e)).join('') || '-';
  if (plain === FEED.html && el.firstChild) return;
  FEED.html = plain;
  el.innerHTML = html;
  list.forEach((e) => FEED.seen.add(eventKey(e)));
}
export function eventItem(e, old) {
  const tag = e.manual ? ' <span class="tag">ручная проверка</span>' : e.resolved ? ' <span class="tag">разобрано</span>' : '';
  const sev = { high: 'high', med: 'med', low: 'low' }[e.severity] || 'low';
  const sty = (old ? 'animation:none;' : '') + (e.manual || e.resolved ? 'opacity:.75' : '');
  return '<div class="tl-item ' + sev + '"' + (sty ? ' style="' + sty + '"' : '') + '><div class="row between"><div class="t">' + esc(e.title) + tag + '</div><span class="tiny muted">' + NX.ago(e.ts) + '</span></div><div class="s">' + esc(e.source) + ' · ' + esc(e.details || '') + '</div></div>';
}
export function renderCorePill() {
  const a = NX.Core.assess();
  const pill = $('#corePillText'), d = $('#corePill .dot');
  if (pill) pill.textContent = a.score >= 60 ? 'атака · индекс ' + a.score : a.score >= 30 ? 'внимание · индекс ' + a.score : 'угроз нет';
  if (d) { d.style.background = NX.riskColor(a.score); d.style.color = NX.riskColor(a.score); }
  const b = $('#scoreBadge');
  if (b) { const cs = protection(); b.textContent = cs.score; b.classList.toggle('hidden', !FULL || cs.score >= 70); }
  renderTcBadge();
  renderEmergencyChrome();
}

/* ================= ГЛАВНАЯ ================= */
// в кабинете — обобщённые названия магазинов (без брендов); имена людей в переводах остаются
const GENERIC_MERCHANT = { 'Продукты': 'Супермаркет', 'Кафе и рестораны': 'Кафе', 'Транспорт': 'Такси и АЗС', 'Развлечения': 'Кино и досуг', 'Здоровье': 'Аптека', 'Онлайн-покупки': 'Магазин электроники', 'Коммунальные': 'Коммунальные услуги', 'Подписки': 'Подписка' };
function txTitle(t) {
  if (t.type === 'income') return /аванс/i.test(String(t.merchant || '')) ? 'Аванс' : 'Зарплата';
  if (t.category === 'Переводы' || /^transfer/.test(String(t.type || '')) || t.type === 'internal' || t.type === 'savings') return t.merchant;
  return GENERIC_MERCHANT[t.category] || t.category || t.merchant;
}
// одна строка статуса: модули (P4/P5) могут добавить свою через NX.ClientUI.statusProviders
function homeStatus() {
  const list = [];
  (NX.ClientUI.statusProviders || []).forEach((fn) => { try { const s = fn(); if (s && s.text) list.push(s); } catch (e) { console.error('[client] status provider', e); } });
  let shieldOn = false;
  try { const ss = NX.Shield && typeof NX.Shield.status === 'function' ? NX.Shield.status() : null; shieldOn = !!(ss && ss.active && ss.alerted); } catch (e) { shieldOn = false; }
  // идущий звонок важнее равных по рангу «ожидающих» статусов модулей (пауза, ждём банк)
  if (shieldOn || callActive) list.push({ kind: 'warn', text: 'Идёт подозрительный звонок', link: { text: 'открыть', goto: 'shield' }, rank: 2.5 });
  if (emergencyActive()) list.push({ kind: 'warn', text: 'Включено «Заблокировать всё»: новые переводы задержаны', link: { text: 'подробнее', goto: 'recover' }, rank: 1 });
  const held = (S().transactions || []).find((t) => t.status === 'blocked' && Date.now() - t.ts < 3600000);
  if (held) list.push({ kind: 'warn', text: 'Перевод задержан. Деньги на вашем счёте', link: { text: 'почему', why: held.id }, rank: 1 });
  const rank = (s) => (s.kind === 'danger' ? 3 : 0) + (s.rank || 0);
  list.sort((a, b) => rank(b) - rank(a));
  return list[0] || { kind: 'calm', text: 'Всё спокойно' };
}
function renderHomeStatus() {
  const el = $('#homeStatus'); if (!el) return;
  const s = homeStatus();
  const kind = s.kind === 'danger' || s.kind === 'warn' ? s.kind : 'calm';
  const link = s.link ? (s.link.why ? '<button type="button" class="status-go" data-why="' + esc(s.link.why) + '">' + esc(s.link.text) + ' →</button>'
    : '<button type="button" class="status-go" data-goto="' + esc(s.link.goto || 'overview') + '">' + esc(s.link.text) + ' →</button>') : '';
  cxSetStable(el, '<div class="status-line ' + kind + '" role="status"><span class="status-dot" aria-hidden="true"></span><span class="status-t">' + esc(s.text) + '</span>' + link + '</div>');
}
export function renderOverview() {
  const st = S();
  setText('#balance', NX.fmt(st.user.balance));
  setText('#cardNum', st.user.card);
  setText('#userName', st.user.name);
  const bc = $('#bankCard'); if (bc) bc.classList.toggle('blocked', !!st.user.cardBlocked);
  cxSetStable($('#recentTx'), st.transactions.slice(0, 5).map(txRow).join(''));
  renderHomeStatus();
  // напоминание — только если правила ещё не подписаны
  const s = cxGet();
  cxSetStable($('#homeRules'), s && !s.signedAt ? '<button type="button" class="home-remind" data-goto="constitution">' + NX.icon('book', '', 18) + '<span><b>Подпишите свои правила</b><span class="small muted">Две минуты сейчас — защита, когда вас торопят по телефону</span></span></button>' : '');
  if (FULL) {
    const fin = NX.finance();
    const ins = fin.insights[0];
    setHtml('#overviewInsight', ins ? '<div class="li"><div class="ic">' + NX.icon(ins.icon, { size: 20 }) + '</div><div class="grow"><div class="t" style="white-space:normal">' + esc(ins.t) + '</div><div class="s" style="white-space:normal">' + esc(ins.d) + '</div></div></div>' : '');
  }
}

/* ================= ФИНАНСЫ (только ?full=1) ================= */
export function renderFinance() {
  const f = NX.finance();
  const st = S();
  const delta = f.spendPrev30 ? Math.round((f.spend30 / f.spendPrev30 - 1) * 100) : 0;
  setHtml('#finKpis', [
    ['Доход · 30 дней', NX.fmt(f.income30), '<span class="muted">по операциям</span>'],
    ['Расход · 30 дней', NX.fmt(f.spend30), '<span class="' + (delta > 0 ? 'warn-text' : 'ok-text') + '">' + (delta > 0 ? '+' : '') + delta + '% к прошлому периоду</span>'],
    ['Норма сбережений', Math.round(f.rate * 100) + '%', '<span class="muted">рекомендуем ≥ 20%</span>'],
    ['Подписки в месяц', NX.fmt(f.subTotal), '<span class="muted">' + NX.fmt(f.subTotal * 12) + ' в год</span>'],
  ].map((k) => '<div class="card kpi"><div class="label">' + k[0] + '</div><div class="value">' + k[1] + '</div><div class="delta">' + k[2] + '</div></div>').join(''));
  const max = Math.max(...f.months.map((m) => Math.max(m.income, m.spend)), 1);
  const W = 560, H = 220, bw = 46, gap = W / f.months.length;
  let svg = '<svg viewBox="0 0 ' + W + ' ' + (H + 30) + '" style="width:100%;height:auto">';
  for (let i = 0; i <= 4; i++) { const y = 10 + (H - 10) * (i / 4); svg += '<line x1="0" x2="' + W + '" y1="' + y + '" y2="' + y + '" style="stroke:var(--line)"/>'; }
  f.months.forEach((m, i) => {
    const x = gap * i + gap / 2 - bw - 3;
    const hi = ((H - 10) * m.income) / max, hs = ((H - 10) * m.spend) / max;
    svg += '<rect x="' + x + '" y="' + (H - hi) + '" width="' + bw + '" height="' + hi + '" rx="6" style="fill:var(--ok)" opacity=".85"><title>Доход: ' + NX.fmt(m.income) + '</title></rect>';
    svg += '<rect x="' + (x + bw + 6) + '" y="' + (H - hs) + '" width="' + bw + '" height="' + hs + '" rx="6" style="fill:var(--accent2)"><title>Расход: ' + NX.fmt(m.spend) + '</title></rect>';
    svg += '<text x="' + (gap * i + gap / 2) + '" y="' + (H + 20) + '" text-anchor="middle" style="fill:var(--muted)" font-size="14">' + esc(m.label) + '</text>';
    svg += '<text x="' + (x + bw / 2) + '" y="' + (H - hi - 6) + '" text-anchor="middle" style="fill:var(--muted)" font-size="13">' + Math.round(m.income / 1000) + 'k</text>';
    svg += '<text x="' + (x + bw * 1.5 + 6) + '" y="' + (H - hs - 6) + '" text-anchor="middle" style="fill:var(--muted)" font-size="13">' + Math.round(m.spend / 1000) + 'k</text>';
  });
  setHtml('#finBars', svg + '</svg>');
  const cats = Object.entries(f.last30).sort((a, b) => b[1] - a[1]);
  const total = cats.reduce((a, c) => a + c[1], 0) || 1;
  const R = 70, C = 2 * Math.PI * R; let off = 0;
  let d = '<div class="row gap-l wrap" style="justify-content:center"><svg viewBox="0 0 200 200" style="width:180px;height:180px;transform:rotate(-90deg)">';
  cats.forEach(([c, v]) => { const len = (v / total) * C; d += '<circle cx="100" cy="100" r="' + R + '" fill="none" stroke="' + ((NX.CATEGORIES[c] || {}).color || catFallback()) + '" stroke-width="26" stroke-dasharray="' + Math.max(len - 2, 0) + ' ' + C + '" stroke-dashoffset="' + -off + '"><title>' + esc(c) + ': ' + NX.fmt(v) + '</title></circle>'; off += len; });
  d += '</svg><div class="grow" style="min-width:200px">' + cats.map(([c, v]) => '<div class="row between small" style="padding:3px 0"><span class="row gap-s"><i style="width:10px;height:10px;border-radius:3px;background:' + ((NX.CATEGORIES[c] || {}).color || catFallback()) + '"></i>' + esc(c) + '</span><b>' + Math.round((v / total) * 100) + '%</b></div>').join('') + '</div></div>';
  setHtml('#finDonut', d);
  setHtml('#finInsights', f.insights.map((i) => '<div class="li"><div class="ic">' + NX.icon(i.icon, { size: 20 }) + '</div><div class="grow"><div class="t" style="white-space:normal">' + esc(i.t) + '</div><div class="s" style="white-space:normal">' + esc(i.d) + '</div></div><span class="badge ' + (i.kind === 'warn' ? 'warn' : i.kind === 'ok' ? 'ok' : 'info') + ' plain">' + (i.kind === 'warn' ? 'внимание' : i.kind === 'ok' ? 'совет' : 'факт') + '</span></div>').join(''));
  setText('#subTotal', NX.fmt(f.subTotal) + ' / мес');
  const subsBox = setHtml('#finSubs', f.subs.map((x) => { const offS = st.subsCancelled.includes(x.merchant); return '<div class="li"><div class="ic">' + NX.icon('reset', '', 16) + '</div><div class="grow"><div class="t" style="' + (offS ? 'text-decoration:line-through;opacity:.5' : '') + '">' + esc(x.merchant) + '</div><div class="s">' + NX.fmt(x.amount) + ' / мес · последнее ' + NX.date(x.last) + '</div></div><label class="switch"><input type="checkbox" data-sub="' + esc(x.merchant) + '" ' + (offS ? '' : 'checked') + '><span></span></label></div>'; }).join(''));
  if (subsBox) $$('[data-sub]', subsBox).forEach((cb) => (cb.onchange = () => {
    const m = cb.dataset.sub;
    if (cb.checked) st.subsCancelled = st.subsCancelled.filter((x) => x !== m); else if (!st.subsCancelled.includes(m)) st.subsCancelled.push(m);
    NX.save(); NX.toast(cb.checked ? 'Подписка активна' : 'Подписка отключена', m, cb.checked ? 'info' : 'ok'); renderFinance();
  }));
  const g = st.goal;
  const done = g.saved >= g.target;
  const pct = Math.min(100, Math.round((g.saved / g.target) * 100));
  const monthly = Math.max(0, f.income30 - f.spend30) * 0.5;
  const months = monthly ? Math.max(1, Math.ceil((g.target - g.saved) / monthly)) : null;
  const goalBox = setHtml('#finGoal', '<div class="row between"><b>' + esc(g.name) + '</b><span class="small muted">' + pct + '%</span></div><div class="meter mt-s"><i style="width:' + pct + '%;background:var(--grad)"></i></div><div class="row between small muted mt-s"><span>' + NX.fmt(g.saved) + '</span><span>' + NX.fmt(g.target) + '</span></div>' +
    (done ? '<div class="notice mt">Цель достигнута.</div>' : '<div class="notice mt">Если откладывать 50% свободных средств (~' + NX.fmt(monthly) + '/мес), цель будет достигнута ' + (months ? 'через <b>' + NX.countOf(months, ['месяц', 'месяца', 'месяцев']) + '</b>' : '<b>не скоро</b> — сейчас свободных средств нет') + '.</div>') +
    '<button class="btn sm mt" type="button" data-goal-add ' + (done ? 'disabled' : '') + '>Отложить 50 000 ₸</button>');
  const ga = goalBox && $('[data-goal-add]', goalBox);
  if (ga) ga.onclick = () => {
    if (g.saved >= g.target) return;
    if (st.user.balance < 50000) return NX.toast('Недостаточно средств', '', 'warn');
    st.user.balance -= 50000; g.saved += 50000;
    st.transactions.unshift({ id: NX.uid('tx'), ts: Date.now(), category: 'Переводы', merchant: 'Накопления: ' + g.name, amount: -50000, type: 'savings' });
    NX.save(); NX.toast('Отложено', '50 000 ₸ → «' + g.name + '»', 'ok'); renderFinance();
  };
  const sel = $('#finFilter');
  if (sel && !sel.options.length) { sel.innerHTML = '<option value="">Все категории</option>' + Object.keys(NX.CATEGORIES).map((c) => '<option>' + esc(c) + '</option>').join(''); sel.onchange = renderFinance; }
  const flt = sel ? sel.value : '';
  setHtml('#finTx', st.transactions.filter((t) => !flt || t.category === flt).slice(0, 80).map(txRow).join(''));
}
