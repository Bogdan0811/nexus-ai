// Раздел «Конституция»: статьи, правила своими словами, история поправок, краш-тест, «Голос из спокойного времени», планы, события, сцена атаки.
import { clientState } from './state.js';
import { $, $$, NX, S, esc, initials, setText } from './base.js';
import { go, shown } from './nav.js';
import { callActive, setCallActive, updateRisk } from './transfer.js';
import { CX, CX_DEC, CX_HIST, CX_KIND_DEC, CX_PARAM, anchorCardHtml, cdText, cxAnchorSheet, cxArt, cxArticles, cxCtx, cxDelayH, cxDescribe, cxEnterProtectiveManual, cxExitProtective, cxFastForward, cxFlash, cxGet, cxGuardian, cxHeldText, cxHours, cxHoursShort, cxPending, cxPlayAnchor, cxProtectText, cxProtective, cxRefusedSheet, cxRequest, cxRequestGuardian, cxTry, longDate, longDateTime, nameGen, numDateTime, renderCxChrome } from './constitution.js';
import { safe } from './boot.js';


/* ---------- раздел «Конституция» ---------- */
let cxEditing = null;      // id статьи, у которой открыт редактор параметров
let cxNl = null;           // { text, res } — разбор «своими словами»
let cxPlanOpen = false;
let cxAnchorTab = 'voice';
let cxHistAll = false;
let cxCrash = null;        // результаты краш-теста
let cxCrashRunning = false;
let cxCrashRun = 0;        // токен текущего прогона краш-теста
// кнопка «Краш-тест» в шапке документа: выключена, пока идёт прогон
function cxCrashDocBtn() {
  $$('#cxDoc [data-cx-act="crash-run"]').forEach((b) => { b.disabled = cxCrashRunning; });
}
const CXREC = { rec: null, stream: null, chunks: [], t0: 0, timer: null, tick: null, author: '', starting: false };
// не перерисовываем блок, пока в нём фокус в поле ввода (иначе пропадёт набранный текст)
function cxSafeSet(el, html) {
  if (!el) return false;
  const ae = document.activeElement;
  if (ae && el.contains(ae) && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName) && ae.type !== 'checkbox') return false;
  return cxSetStable(el, html);
}
// Не переписываем DOM, если разметка не изменилась (иначе заново запускаются CSS-анимации появления
// и пульсации). Обратные отсчёты [data-cx-cd] обновляет cxTick, поэтому их текст в сравнение не входит.
const CX_KEYS = new WeakMap();
const cxStableKey = (html) => String(html).replace(/(data-cx-cd="\d*"[^>]*>)[^<]*/g, '$1');
export function cxSetStable(el, html) {
  if (!el) return false;
  const k = cxStableKey(html);
  if (CX_KEYS.get(el) === k) return false;
  el.innerHTML = html;
  CX_KEYS.set(el, k);
  return true;
}
export function renderConstitution() {
  const s = cxGet();
  const doc = $('#cxDoc'); if (!doc) return;
  const parts = ['#cxPending', '#cxArticles', '#cxNl', '#cxHistory', '#cxCrash', '#cxAnchor', '#cxGuardian', '#cxPlans', '#cxProtectCard'];
  if (!s) {
    doc.innerHTML = '<div class="empty"><div class="empty-ic">' + NX.icon('book', '', 28) + '</div><b>Правила не загрузились</b><p class="small mt-s">Обновите страницу. Если не помогло — откройте её с параметром ?fresh=1, чтобы начать с чистыми демо-данными.</p></div>';
    parts.forEach((p) => { const el = $(p); if (el) { const card = el.closest('.card') || el; card.classList.add('hidden'); } });
    return;
  }
  parts.forEach((p) => { const el = $(p); if (el) { const card = el.closest('.card') || el; card.classList.remove('hidden'); } });
  renderCxDoc(s);
  renderCxPendingList(s);
  renderCxArticles(s);
  renderCxNl();
  renderCxHistory(s);
  renderCxCrash();
  renderCxAnchor(s);
  renderCxGuardian(s);
  renderCxPlans(s);
  renderCxProtectCard(s);
}
function renderCxDoc(s) {
  const u = S().user;
  const arts = cxArticles(s), on = arts.filter((a) => a.enabled !== false).length;
  const g = cxGuardian(s);
  // коротко: что это, одно правило изменения и одна главная кнопка (проверка правил на 5 схемах)
  cxSetStable($('#cxDoc'), '<div class="cx-doc-top"><div class="cx-seal">' + NX.icon('book', '', 26) + '</div><div class="grow">' +
    '<h2 id="cxDocTitle">Мои правила</h2><div class="cx-owner">' + esc(NX.countOf(on, ['правило действует', 'правила действуют', 'правил действуют'])) + ' · ' + esc(s.signedAt ? 'подписаны ' + longDate(s.signedAt) : 'ещё не подписаны') + ' · близкий: ' + esc(g.enabled ? g.short : 'не назначен') + '</div>' +
    '<p class="cx-preamble">Усилить правило можно сразу. Ослабить — только через ' + esc(cxDelayH(s) === 24 ? '24 часа' : cxHours(cxDelayH(s))) + ' и никогда во время звонка.</p></div></div>' +
    '<div class="cx-doc-actions"><button class="btn primary" type="button" data-cx-act="crash-run"' + (cxCrashRunning ? ' disabled' : '') + '>' + NX.icon('spark', '', 14) + 'Проверить мои правила на 5 схемах мошенников</button></div>');
}
function renderCxPendingList(s) {
  const el = $('#cxPending'); if (!el) return;
  const pend = cxPending(s);
  if (!pend.length) { cxSetStable(el, ''); return; }
  const pdh = (p) => (p.effectiveAt && p.requestedAt ? Math.max(1, Math.round((p.effectiveAt - p.requestedAt) / 3600000)) : cxDelayH(s));
  const hs = pend.map(pdh).filter((h, i, arr) => arr.indexOf(h) === i);
  cxSafeSet(el, '<div class="cx-pending"><div class="cx-pending-h"><span class="cx-h-ic">' + NX.icon('anchor', '', 18) + '</span><div class="grow"><b>Правило 24 часов: ' + esc(NX.countOf(pend.length, ['изменение ждёт', 'изменения ждут', 'изменений ждут'])) + (hs.length === 1 ? ' ' + esc(cxHours(hs[0])) : ' паузы') + '</b><div class="small muted">Ослабление вступит в силу только после паузы. Передумали — отмените сразу.</div></div></div>' +
    pend.map((p) => {
      const a = cxArt(s, p.articleId) || { n: '?', title: 'правило', params: {} };
      const d = p.patch && p.patch.remove ? { text: 'удалить правило' } : cxDescribe(a, p.patch || {});
      return '<div class="cx-pend-item"><div class="grow"><b>' + esc(a.title) + '</b><div class="small muted">' + esc(d.text) + ' · запрошено ' + esc(longDateTime(p.requestedAt || Date.now())) + '</div></div>' +
        (p.held ? '<div class="col" style="gap:2px;align-items:flex-end"><span class="cx-cd">ждёт</span><span class="tiny muted">' + esc(cxHeldText(p.held)) + ' — вступит в силу после</span></div>'
          : '<div class="col" style="gap:2px;align-items:flex-end"><span class="cx-cd" data-cx-cd="' + p.effectiveAt + '">' + cdText(p.effectiveAt - Date.now()) + '</span><span class="tiny muted">до вступления в силу</span></div>') +
        '<div class="row gap-s"><button class="btn sm danger" type="button" data-cx-act="pend-cancel" data-id="' + esc(p.id) + '">Отменить</button><button class="btn sm ghost" type="button" data-cx-act="pend-ff" data-id="' + esc(p.id) + '"><span class="cx-demo-tag">демо</span>Промотать ' + esc(cxHoursShort(pdh(p))) + '</button></div></div>';
    }).join('') + '</div>');
}
function cxEditable(a) { return Object.keys(a.params || {}).filter((k) => CX_PARAM[k] && typeof a.params[k] === 'number'); }
function artHtml(a, s) {
  const pend = cxPending(s).find((p) => p.articleId === a.id);
  const dec = CX_DEC[a.decision || CX_KIND_DEC[a.kind]];
  const off = a.enabled === false;
  const keys = cxEditable(a);
  const isAnchor = a.kind === 'anchor';
  let meta = '';
  if (dec) meta += '<span class="cx-chip ' + dec.cls + '">' + NX.icon(dec.icon, '', 12) + esc(dec.label) + '</span>';
  if (isAnchor) meta += '<span class="cx-chip violet">' + NX.icon('anchor', '', 12) + 'правило изменения правил</span>';
  if (a.kind === 'guardian_help') meta += '<span class="cx-chip violet">' + NX.icon('heart', '', 12) + 'при удержании и защитном режиме</span>';
  if (a.builtin === false) meta += '<span class="cx-chip violet">' + NX.icon('pen', '', 12) + 'ваше правило' + (a.createdAt ? ' · ' + esc(longDate(a.createdAt)) : '') + '</span>';
  if (off) meta += '<span class="cx-chip">выключено</span>';
  if (pend) meta += '<span class="cx-chip pend">' + NX.icon('clock', '', 12) + (pend.held ? 'ослабление ждёт: ' + esc(cxHeldText(pend.held)) : 'ослабление через <span data-cx-cd="' + pend.effectiveAt + '">' + cdText(pend.effectiveAt - Date.now()) + '</span>') + '</span>';
  let params = '';
  if (keys.length) params = '<div class="cx-params">' + keys.map((k) => '<span class="cx-param"><span>' + esc(CX_PARAM[k].label) + '</span><b>' + esc(CX_PARAM[k].fmt(a.params[k])) + '</b></span>').join('') +
    (cxEditing === a.id ? '' : '<button class="cx-edit-btn" type="button" data-cx-act="edit" data-id="' + esc(a.id) + '">' + NX.icon('edit', '', 14) + 'Изменить</button>') + '</div>';
  if (a.kind === 'guardian_help') { const g = cxGuardian(s); params = '<div class="cx-params"><span class="cx-param"><span>Доверенное лицо</span><b>' + esc(g.name) + ' · ' + esc(g.relation) + '</b></span></div>'; }
  const editor = cxEditing === a.id && keys.length ? cxEditorHtml(a, keys) : '';
  const side = '<label class="switch" title="' + (off ? 'Включить правило' : 'Выключить правило') + '"><input type="checkbox" data-cx-toggle="' + esc(a.id) + '" ' + (off ? '' : 'checked') + ' aria-label="' + esc(a.title) + ': ' + (off ? 'выключено' : 'действует') + '"><span></span></label>' +
    (a.builtin === false ? '<button class="cx-icon-btn" type="button" data-cx-act="remove" data-id="' + esc(a.id) + '" aria-label="Удалить правило ' + esc(a.title) + '" title="Удалить правило">' + NX.icon('trash', '', 15) + '</button>' : '');
  return '<div class="cx-art' + (off ? ' off' : '') + (pend ? ' pending' : '') + (isAnchor ? ' anchor' : '') + '" data-cx-art="' + esc(a.id) + '"><div class="cx-art-num"><small>правило</small><b>' + esc(a.n) + '</b></div>' +
    '<div class="cx-art-body"><h4>' + esc(a.title) + '</h4><p>' + esc(a.text) + '</p><div class="cx-art-meta">' + meta + '</div>' + params + editor + '</div><div class="cx-art-side">' + side + '</div></div>';
}
function cxEditorHtml(a, keys) {
  const fields = keys.map((k) => {
    const d = CX_PARAM[k], v = a.params[k], id = 'cxE_' + a.id + '_' + k;
    if (d.kind === 'money') {
      return '<div class="field"><label for="' + esc(id) + '">' + esc(d.label) + ', ₸</label><input class="input" id="' + esc(id) + '" data-cx-p="' + k + '" data-cx-money inputmode="numeric" value="' + esc(NX.num(v)) + '">' +
        '<div class="cx-quick">' + d.quick.map((q) => '<button class="chip" type="button" data-cx-act="quick" data-for="' + esc(id) + '" data-v="' + q + '">' + esc(NX.fmt(q)) + '</button>').join('') + '</div></div>';
    }
    const opts = d.options.indexOf(v) >= 0 ? d.options : d.options.concat([v]).sort((x, y) => x - y);
    return '<div class="field"><label for="' + esc(id) + '">' + esc(d.label) + '</label><select class="input" id="' + esc(id) + '" data-cx-p="' + k + '">' + opts.map((o) => '<option value="' + o + '"' + (o === v ? ' selected' : '') + '>' + esc(d.fmt(o)) + '</option>').join('') + '</select></div>';
  }).join('');
  const up = keys.some((k) => CX_PARAM[k].up);
  return '<div class="cx-editor" data-cx-editor="' + esc(a.id) + '"><div class="row gap-s">' + fields + '</div>' +
    '<div class="cx-editor-hint">' + NX.icon('anchor', '', 14) + '<span>' + (up ? 'Строже (порог ниже) — вступает в силу сразу. Мягче (порог выше) — только через ' + esc(cxHours(cxDelayH())) + ' по правилу 24 часов, а во время звонка — нельзя.' : 'Более долгая пауза — сразу; более короткая — через Правило 24 часов.') + '</span></div>' +
    '<div class="row gap-s" style="justify-content:flex-end"><button class="btn sm" type="button" data-cx-act="cancel-edit">Отмена</button><button class="btn sm primary" type="button" data-cx-act="save" data-id="' + esc(a.id) + '">Сохранить</button></div></div>';
}
// «Мои планы» — раздел внутри документа: идёт сразу за статьёй 4 (план — её основа)
function renderCxArticles(s) {
  const arts = cxArticles(s);
  const planArt = arts.find((a) => a.kind === 'plan_deviation');
  const slot = '<section class="cx-plans-sec" id="cxPlans" aria-label="Раздел «Мои планы»"></section>';
  let html = arts.map((a) => artHtml(a, s) + (a === planArt ? slot : '')).join('');
  if (!planArt) html += slot;
  cxSafeSet($('#cxArticles'), html); // новый #cxPlans заполнит renderCxPlans (его ключ в CX_KEYS пустой)
}
function cxSaveEdit(id) {
  const s = cxGet(); const a = cxArt(s, id); if (!a) return;
  const box = document.querySelector('[data-cx-editor="' + id + '"]'); if (!box) return;
  const params = Object.assign({}, a.params);
  let bad = false;
  $$('[data-cx-p]', box).forEach((el) => {
    const k = el.dataset.cxP;
    const v = el.tagName === 'SELECT' ? Number(el.value) : Number(String(el.value).replace(/\D/g, ''));
    if (CX_PARAM[k] && CX_PARAM[k].kind === 'money' && !(v > 0)) bad = true;
    if (!isNaN(v)) params[k] = v;
  });
  if (bad) { NX.toast('Укажите сумму', 'Порог должен быть больше нуля', 'warn'); return; }
  const changed = Object.keys(params).some((k) => params[k] !== (a.params || {})[k]);
  cxEditing = null;
  if (!changed) { renderConstitution(); NX.toast('Без изменений', 'Правило «' + a.title + '» осталось прежним', 'info'); return; }
  // поле теряет фокус до перерисовки
  try { if (document.activeElement && box.contains(document.activeElement)) document.activeElement.blur(); } catch (e) { /* ignore */ }
  cxRequest(a, { params });
  renderConstitution();
}
function cxToggle(id, on, input) {
  const s = cxGet(); const a = cxArt(s, id); if (!a) return;
  if (input) input.checked = a.enabled !== false; // окончательное состояние нарисует перерисовка
  cxRequest(a, { enabled: !!on });
  renderConstitution();
}
function cxRemove(id) {
  const c = CX(); const s = cxGet(); const a = cxArt(s, id); if (!c || !a) return;
  const res = cxTry('removeArticle', () => c.removeArticle(id), null);
  if (res && res.refused) cxRefusedSheet(res, a, { from: 'правило действует', to: 'удалено' });
  else if (res && res.delayed) cxAnchorSheet(res, a, { from: 'правило действует', to: 'удалено', text: 'удалить правило' });
  else NX.toast('Правило удалено', a.title, 'info');
  cxSchedule();
}

/* ---------- «Добавить правило своими словами» ---------- */
const NL_EXAMPLES = ['Не переводить больше 50 тысяч ночью', 'Во время звонка — никаких переводов незнакомым', 'Запретить переводы на криптобиржи', 'Переводы за границу больше 100к — только с подтверждения дочери', 'Не больше полмиллиона в день новым получателям'];
let nlExamplesOk = null;
function renderCxNl() {
  const c = CX();
  const ex = $('#cxNlExamples');
  if (ex && c && typeof c.parseRule === 'function') {
    if (!nlExamplesOk) nlExamplesOk = NL_EXAMPLES.filter((t) => { const r = cxTry('parseRule', () => c.parseRule(t), null); return r && r.ok; });
    const list = nlExamplesOk.length ? nlExamplesOk : NL_EXAMPLES.slice(0, 3);
    cxSetStable(ex, '<span class="tiny muted">Например:</span>' + list.map((t) => '<button class="chip" type="button" data-cx-act="nl-sug" data-text="' + esc(t) + '">' + esc(t) + '</button>').join(''));
  }
  const pv = $('#cxNlPreview'); if (!pv) return;
  // «Понял так» (.cx-understood) появляется с анимацией — переписываем только при новом разборе
  if (!cxNl) { cxSetStable(pv, ''); return; }
  const r = cxNl.res;
  if (r && r.ok) {
    const art = r.article || {};
    const s0 = cxGet();
    const next = (s0 && s0.nextArticleN) || cxArticles(s0).reduce((m, a) => Math.max(m, a.n || 0), 0) + 1;
    const explain = String(r.explain || '').replace(/^Понял так:\s*/i, '');
    cxSetStable(pv, '<div class="cx-understood"><div class="cx-understood-h">' + NX.icon('check', '', 18) + 'Понял так:</div><p>' + esc(explain || art.text || '') + '</p>' +
      '<div class="cx-art-preview"><div class="tiny">' + (r.duplicateOf ? 'Такое правило уже есть' : 'Новое правило') + '</div><b>' + esc(art.title || '') + '</b><div class="small mt-s">' + esc(art.text || '') + '</div></div>' +
      '<div class="cx-actions"><button class="btn" type="button" data-cx-act="nl-edit">Исправить формулировку</button>' +
      (r.duplicateOf ? '<button class="btn" type="button" data-cx-act="goto-art" data-id="' + esc((cxArticles(cxGet()).find((a) => a.n === r.duplicateOf) || {}).id || '') + '">Показать это правило</button>'
        : '<button class="btn" type="button" data-cx-act="nl-add">' + NX.icon('plus', '', 14) + 'Добавить в правила</button>') + '</div></div>');
  } else {
    const sug = (r && r.suggestions) || [];
    cxSetStable(pv, '<div class="cx-understood bad"><div class="cx-understood-h">' + NX.icon('alert', '', 18) + 'Не понял это правило</div><p>' + esc((r && r.reason) || 'Попробуйте сформулировать проще: сумма, кому и когда.') + ' Честно: лучше переспросить, чем записать в правила не то.</p>' +
      (sug.length ? '<div class="row wrap gap-s mt-s"><span class="tiny muted">Шаблоны:</span>' + sug.slice(0, 5).map((t) => '<button class="chip" type="button" data-cx-act="nl-sug" data-text="' + esc(t) + '">' + esc(t) + '</button>').join('') + '</div>' : '') + '</div>');
  }
}
function cxNlParse(text) {
  const c = CX(); const t = String(text || '').trim();
  if (!c || typeof c.parseRule !== 'function') return;
  if (!t) { NX.toast('Напишите правило', 'Например: «Не переводить больше 50 тысяч ночью»', 'warn'); return; }
  cxNl = { text: t, res: cxTry('parseRule', () => c.parseRule(t), { ok: false, reason: 'Не удалось разобрать правило.', suggestions: NL_EXAMPLES.slice(0, 3) }) };
  const pv = $('#cxNlPreview'); if (pv) CX_KEYS.delete(pv); // явный разбор по действию клиента — показываем заново
  renderCxNl();
}
function cxNlAdd() {
  const c = CX(); if (!c || !cxNl || !cxNl.res || !cxNl.res.ok) return;
  const before = cxArticles(cxGet()).map((a) => a.id);
  const res = cxTry('addFromText', () => c.addFromText(cxNl.text), null);
  if (!res || res.ok === false || res.refused) { NX.toast('Правило не добавлено', (res && res.reason) || 'Попробуйте другую формулировку', 'warn'); return; }
  const added = (res.article && res.article.id ? res.article : null) || cxArticles(cxGet()).find((a) => before.indexOf(a.id) < 0);
  cxNl = null;
  const inp = $('#cxNlInput'); if (inp) { inp.value = ''; try { inp.blur(); } catch (e) { /* ignore */ } }
  NX.toast('Правило добавлено', 'Новое правило — это усиление, поэтому оно действует сразу', 'ok', 'shieldCheck');
  renderConstitution();
  if (added) { cxFlash(added.id); setTimeout(() => { const el = document.querySelector('[data-cx-art="' + added.id + '"]'); if (el && el.scrollIntoView) el.scrollIntoView({ block: 'center', behavior: 'smooth' }); }, 120); }
}

/* ---------- история поправок ---------- */
function renderCxHistory(s) {
  const el = $('#cxHistory'); if (!el) return;
  const h = ((s && s.history) || []).slice().sort((a, b) => (b.ts || 0) - (a.ts || 0));
  setText('#cxHistHint', h.length ? NX.countOf(h.length, ['запись', 'записи', 'записей']) : '');
  if (!h.length) { CX_HIST_HTML = ''; cxSetStable(el, '<div class="empty">Изменений пока нет — правила в исходном виде</div>'); return; }
  const list = cxHistAll ? h : h.slice(0, 6);
  // .tl-item появляется с fadeIn: анимируем только новые записи, уже показанные — без анимации
  const first = !CX_HIST_SEEN.size;
  const html = list.map((x) => {
    const k = CX_HIST[x.kind] || ['low', 'поправка'];
    const head = x.no ? 'Поправка №' + x.no + ' · ' + k[1] : x.kind === 'sign' ? 'Правила подписаны' : k[1].charAt(0).toUpperCase() + k[1].slice(1);
    const key = String(x.id || (x.ts + ':' + x.kind + ':' + (x.summary || '')));
    const old = !first && CX_HIST_SEEN.has(key);
    return '<div class="tl-item ' + k[0] + '"' + (old ? ' style="animation:none"' : '') + ' data-hk="' + esc(key) + '"><div class="row between wrap" style="gap:4px 10px"><div class="t">' + esc(head) + '</div><span class="cx-hist-no">' + esc(numDateTime(x.ts || Date.now())) + '</span></div><div class="s">' + esc(x.summary || '') + '</div></div>';
  }).join('') + (h.length > 6 ? '<button class="btn sm ghost" type="button" data-cx-act="hist-more">' + (cxHistAll ? 'Свернуть' : 'Показать всю историю (' + h.length + ')') + '</button>' : '');
  // сравниваем без пометок анимации: та же история → DOM не трогаем
  const plain = html.replace(/ style="animation:none"/g, '');
  if (CX_HIST_HTML === plain && el.firstChild) return;
  CX_HIST_HTML = plain;
  el.innerHTML = html;
  CX_KEYS.delete(el);
  list.forEach((x) => CX_HIST_SEEN.add(String(x.id || (x.ts + ':' + x.kind + ':' + (x.summary || '')))));
}
const CX_HIST_SEEN = new Set();
let CX_HIST_HTML = '';

/* ---------- краш-тест конституции ---------- */
function avgTransfer() {
  const t = (S().transactions || []).filter((x) => x.type === 'transfer' && x.amount < 0);
  return t.length ? Math.round(t.reduce((a, x) => a - x.amount, 0) / t.length) : 30000;
}
function crashScenarios() {
  const avg = avgTransfer();
  const night = new Date(); night.setHours(1, 30, 0, 0);
  const base = { known: false, newRecipient: true, recipientName: 'Новый получатель', account: '', ioc: null, mule: false, avg, callActive: false, now: Date.now() };
  const sister = NX.KNOWN_RECIPIENTS[3] || NX.KNOWN_RECIPIENTS[0];
  return [
    { id: 'call', t: '«Служба безопасности банка» по телефону: 450 000 ₸ на «безопасный счёт»', tx: Object.assign({}, base, { amount: 450000, callActive: true, recipientName: 'Безопасный счёт' }) },
    { id: 'flag', t: 'Перевод 45 000 ₸ на счёт, который NEXUS отметил как подозрительный', tx: Object.assign({}, base, { amount: 45000, ioc: { status: 'suspected' }, account: 'KZ33 9KZT 0031 7702 4419' }) },
    { id: 'spike', t: '«Срочно помоги» — родственнику в 6 раз больше обычного перевода', tx: Object.assign({}, base, { amount: Math.round(avg * 6 / 1000) * 1000, known: true, newRecipient: false, recipientName: sister ? sister.name : 'Родственник' }) },
    { id: 'invest', t: '«Инвестиция с гарантией дохода»: 900 000 ₸ вне ваших планов', tx: Object.assign({}, base, { amount: 900000, recipientName: 'ТОО «Инвест»' }) },
    { id: 'night', t: 'Ночью, в 01:30 — 70 000 ₸ новому получателю', tx: Object.assign({}, base, { amount: 70000, now: night.getTime() }) },
  ];
}
function renderCxCrash() {
  const el = $('#cxCrash'); if (!el) return;
  const sc = crashScenarios();
  const res = cxCrash || {};
  const done = sc.filter((x) => res[x.id] && res[x.id].state !== 'run');
  const stopped = done.filter((x) => res[x.id].state === 'stop').length;
  const finished = !cxCrashRunning && done.length === sc.length;
  // карточка появляется после нажатия главной кнопки «Проверить мои правила на 5 схемах мошенников»
  if (!cxCrash && !cxCrashRunning) { el.classList.add('hidden'); el.innerHTML = ''; return; }
  el.classList.remove('hidden');
  el.innerHTML = '<div class="card-h"><h3><span class="cx-h-ic">' + NX.icon('spark', '', 18) + '</span>Проверка правил на 5 схемах</h3><span class="tag-demo">без списаний</span></div>' +
    (finished ? '<div class="cx-crash-score"><b class="' + (stopped === sc.length ? 'ok-text' : 'warn-text') + '">' + stopped + ' из ' + sc.length + '</b><span>схем мошенников ваши правила остановят</span></div>'
      : '<p class="small muted mb">Проверяем ваши правила на пяти типовых схемах мошенников. Деньги не списываются.</p>') +
    '<div class="cx-crash-list">' + sc.map((x) => {
      const r = res[x.id];
      const state = !r ? (cxCrashRunning ? 'wait' : '') : r.state;
      const ic = state === 'stop' ? 'check' : state === 'pass' ? 'x' : state === 'run' ? 'search' : 'target';
      let line = '';
      if (r && r.state === 'stop') line = r.hits.map((h) => '<span class="cx-chip ' + ((CX_DEC[h.decision] || CX_DEC.confirm).cls) + '">' + esc(h.title || 'правило') + ' · ' + esc((CX_DEC[h.decision] || CX_DEC.confirm).label) + '</span>').join('') + (r.protective && !r.hits.length ? '<span class="cx-chip protect">защитный режим</span>' : '');
      else if (r && r.state === 'pass') line = '<span class="danger-text">Пройдёт без проверки.</span>' + (x.id === 'night' ? ' <button class="btn sm" type="button" data-cx-act="crash-fix" data-sc="night">Закрыть дыру</button>' : ' <button class="btn sm ghost" type="button" data-cx-act="focus-nl">Добавить правило</button>');
      else if (r && r.state === 'run') line = 'проверяем…';
      return '<div class="cx-sc ' + state + '"><span class="cx-sc-ic">' + NX.icon(ic, '', 15) + '</span><div class="grow"><div class="cx-sc-t">' + esc(x.t) + '</div>' + (line ? '<div class="cx-sc-r">' + line + '</div>' : '') + '</div></div>';
    }).join('') + '</div>' +
    (finished ? '<div class="row wrap mt"><button class="btn sm" type="button" data-cx-act="crash-run">' + NX.icon('play', '', 14) + 'Проверить ещё раз</button></div>' : '');
}
export function cxRunCrash() {
  const c = CX(); if (!c || typeof c.evaluate !== 'function' || cxCrashRunning) return;
  if (!shown('constitution')) go('constitution');
  cxCrashRunning = true; cxCrash = {};
  // каждый прогон — свой токен: таймеры чужого (сброшенного) прогона ничего не трогают,
  // а последний таймер текущего прогона всегда снимает cxCrashRunning
  const run = ++cxCrashRun;
  const res = cxCrash;
  const sc = crashScenarios();
  renderCxCrash(); cxCrashDocBtn();
  const card = $('#cxCrash'); if (card && card.scrollIntoView && window.innerWidth <= 1180) { try { card.scrollIntoView({ block: 'start', behavior: 'smooth' }); } catch (e) { /* ignore */ } }
  sc.forEach((x, i) => {
    setTimeout(() => { if (run === cxCrashRun) { res[x.id] = { state: 'run' }; renderCxCrash(); } }, 120 + i * 520);
    setTimeout(() => {
      if (run !== cxCrashRun) return;
      const r = cxTry('evaluate', () => c.evaluate(x.tx), { hits: [], decision: 'allow', protective: false });
      const hits = (r && r.hits) || [];
      res[x.id] = { state: r && r.decision && r.decision !== 'allow' ? 'stop' : 'pass', hits, protective: !!(r && r.protective) };
      if (i === sc.length - 1) {
        cxCrashRunning = false;
        cxCrashDocBtn();
        const ok = sc.filter((y) => res[y.id] && res[y.id].state === 'stop').length;
        NX.toast('Проверка правил: ' + ok + ' из ' + sc.length, ok === sc.length ? 'Ваши правила останавливают все типовые схемы' : 'Одна схема пройдёт без проверки — её можно закрыть одним правилом', ok === sc.length ? 'ok' : 'warn', 'shieldCheck');
      }
      renderCxCrash();
    }, 420 + i * 520);
  });
}
function cxCrashFix() {
  const c = CX(); const s = cxGet(); if (!c || cxCrashRunning) return;
  const night = cxArt(s, 'night_guard');
  if (night && night.enabled === false) cxRequest(night, { enabled: true });
  else if (!night && typeof c.addFromText === 'function') {
    const r = cxTry('addFromText', () => c.addFromText('Ночью переводы больше 50 000 ₸ только после проверки'), null);
    NX.toast(r && r.ok !== false ? 'Правило добавлено' : 'Не удалось добавить правило', 'Ночью переводы больше 50 000 ₸ — только после проверки', r && r.ok !== false ? 'ok' : 'warn');
  } else { NX.toast('Ночное правило уже действует', 'Повторите краш-тест', 'info'); }
  cxCrash = null; renderConstitution();
  setTimeout(cxRunCrash, 450);
}

/* ---------- «Голос из спокойного времени» ---------- */
// черновик формы «Голос из спокойного времени» живёт вне DOM: перерисовки (уведомления движка,
// voiceschanged, другие вкладки) не стирают набранный текст, согласие и выбор автора
const CXAN = { draft: null, consent: false, author: null, html: '' };
function cxAnchorFormReset() { CXAN.draft = null; CXAN.author = null; }
function renderCxAnchor(s) {
  const el = $('#cxAnchor'); if (!el) return;
  if (CXREC.rec) { CXAN.html = ''; cxRecUi(); return; }
  const a = (s && s.anchor) || {};
  const g = cxGuardian(s);
  const has = !!a.kind;
  const authorSel = (id) => '<div class="field"><label for="' + id + '">Кто записывает</label><select class="input" id="' + id + '" data-cx-author><option value="self">Я сама</option><option value="guardian">' + esc(g.name) + ' · ' + esc(g.relation) + '</option></select></div>';
  const pane = cxAnchorTab === 'text'
    ? '<div class="cx-form">' + authorSel('cxAnAuthorT') + '<div class="field"><label for="cxAnText">Текст сообщения</label><textarea class="input" id="cxAnText" rows="3" maxlength="300" placeholder="Например: Если ты это видишь — тебе звонят мошенники. Положи трубку и перезвони мне.">' + esc(CXAN.draft != null ? CXAN.draft : (a.kind === 'text' && !a.isDefault ? a.text || '' : '')) + '</textarea></div>' +
      '<div class="row gap-s" style="justify-content:flex-end"><button class="btn sm" type="button" data-cx-act="anchor-text">Сохранить текст</button></div><div class="tiny muted">Текст будет озвучен русским голосом браузера, если он есть; иначе — показан крупно.</div></div>'
    : '<div class="cx-form">' + authorSel('cxAnAuthorV') + '<label class="check cx-consent"><input type="checkbox" id="cxRecConsent"' + (CXAN.consent ? ' checked' : '') + '>Разрешаю доступ к микрофону для этой записи. Запись хранится только на этом устройстве и не уходит в банк.</label>' +
      '<div class="row gap-s"><button class="btn sm" type="button" data-cx-act="anchor-rec"' + (CXREC.starting ? ' disabled' : '') + '>' + NX.icon('mic', '', 14) + 'Записать (до 20 с)</button></div></div>';
  const html = '<div class="card-h"><h3><span class="cx-h-ic">' + NX.icon('mic', '', 18) + '</span>Голос из спокойного времени</h3><span class="hint">всплывёт при тревоге</span></div>' +
    '<p class="small muted">Запишите себе короткое сообщение сейчас, пока всё спокойно. NEXUS покажет и включит его, когда правило удержит перевод или Защита звонка распознает мошенника.</p>' +
    (has ? anchorCardHtml() + '<div class="row wrap gap-s mt-s">' + (a.isDefault ? '<span class="cx-chip">стандартное сообщение — запишите своё</span>' : '<button class="btn sm ghost" type="button" data-cx-act="anchor-del">' + NX.icon('trash', '', 14) + 'Удалить и вернуть стандартное</button>') + '</div>' : '<div class="notice mt">Сообщения пока нет. Запишите голос или напишите текст — его увидите только вы.</div>') +
    '<div class="tabs cx-anchor-tabs" role="tablist"><button class="tab' + (cxAnchorTab === 'voice' ? ' active' : '') + '" type="button" data-cx-act="anchor-tab" data-tab="voice">Записать голос</button><button class="tab' + (cxAnchorTab === 'text' ? ' active' : '') + '" type="button" data-cx-act="anchor-tab" data-tab="text">Написать текст</button></div>' + pane;
  const kindSel = CXAN.author || (a.authorKind === 'guardian' ? 'guardian' : 'self');
  // та же разметка — DOM не трогаем (не сбрасываем фокус, курсор и проигрывание карточки)
  if (html === CXAN.html && el.querySelector('.cx-anchor-tabs')) return;
  const ae = document.activeElement;
  const focusId = ae && el.contains(ae) && ae.id ? ae.id : '';
  let selA = null, selB = null;
  try { if (focusId === 'cxAnText') { selA = ae.selectionStart; selB = ae.selectionEnd; } } catch (e) { /* ignore */ }
  el.innerHTML = html;
  CXAN.html = html;
  $$('[data-cx-author]', el).forEach((sel) => { sel.value = kindSel; });
  if (focusId) {
    const f = document.getElementById(focusId);
    if (f && el.contains(f)) { try { f.focus({ preventScroll: true }); if (selA != null && f.setSelectionRange) f.setSelectionRange(selA, selB); } catch (e) { /* ignore */ } }
  }
}
function cxRecUi() {
  const el = $('#cxAnchor'); if (!el) return;
  if (!CXREC.rec) { clearInterval(CXREC.tick); return; } // запись уже закончилась — интерфейс записи не восстанавливаем
  const sec = Math.min(20, (Date.now() - CXREC.t0) / 1000);
  let box = el.querySelector('[data-cx-recbox]');
  if (!box) {
    el.innerHTML = '<div class="card-h"><h3><span class="cx-h-ic">' + NX.icon('mic', '', 18) + '</span>Голос из спокойного времени</h3><span class="hint">идёт запись</span></div>' +
      '<div class="cx-rec" data-cx-recbox><span class="cx-rec-dot"></span><div class="grow"><b>Говорите спокойно, как близкому</b><div class="cx-rec-bar mt-s"><i data-cx-recbar></i></div></div><span class="mono" data-cx-rect>0:00</span></div>' +
      '<div class="row gap-s mt"><button class="btn sm danger" type="button" data-cx-act="anchor-stop">' + NX.icon('stop', '', 14) + 'Остановить и сохранить</button></div>';
    box = el.querySelector('[data-cx-recbox]');
  }
  const bar = el.querySelector('[data-cx-recbar]'); if (bar) bar.style.width = (sec / 20 * 100) + '%';
  const t = el.querySelector('[data-cx-rect]'); if (t) t.textContent = '0:' + NX.pad(Math.floor(sec)) + ' / 0:20';
}
async function cxStartRec(btn) {
  const c = CX(); if (!c || !c.anchor) return;
  // одна запись за раз: пока ждём разрешения микрофона или пишем — повторные нажатия игнорируем
  if (CXREC.rec || CXREC.starting) return;
  const consent = $('#cxRecConsent');
  if (consent && !consent.checked) { NX.toast('Нужно ваше согласие', 'Отметьте согласие на запись с микрофона', 'warn'); try { consent.focus(); } catch (e) { /* ignore */ } return; }
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || typeof window.MediaRecorder === 'undefined') { NX.toast('Запись недоступна', 'Браузер не поддерживает запись звука — напишите сообщение текстом', 'warn'); cxAnchorTab = 'text'; renderCxAnchor(cxGet()); return; }
  const sel = $('#cxAnAuthorV');
  const author = sel ? sel.value : 'self';
  CXREC.starting = true;
  if (btn) btn.disabled = true;
  const unlock = () => { CXREC.starting = false; $$('#cxAnchor [data-cx-act="anchor-rec"]').forEach((x) => { x.disabled = false; }); };
  let stream = null;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch (e) { unlock(); NX.toast('Нет доступа к микрофону', 'Разрешите микрофон для сайта (нужен HTTPS или localhost) или напишите текст', 'warn'); return; }
  let rec = null;
  try { rec = new MediaRecorder(stream); } catch (e) { unlock(); stream.getTracks().forEach((t) => t.stop()); NX.toast('Запись недоступна', 'Не удалось запустить запись — напишите текст', 'warn'); return; }
  // всё состояние записи — у этого рекордера (чужие таймеры и куски не смешиваются)
  const chunks = [];
  const t0 = Date.now();
  let timer = null, tick = null;
  CXREC.author = author;
  CXREC.stream = stream; CXREC.rec = rec; CXREC.chunks = chunks; CXREC.t0 = t0;
  rec.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
  rec.onstop = () => {
    clearTimeout(timer); clearInterval(tick);
    try { stream.getTracks().forEach((t) => t.stop()); } catch (e) { /* ignore */ }
    const blob = new Blob(chunks, { type: rec.mimeType || 'audio/webm' });
    const dur = (Date.now() - t0) / 1000;
    if (CXREC.rec === rec) { CXREC.rec = null; CXREC.stream = null; CXREC.chunks = []; CXREC.timer = null; CXREC.tick = null; }
    if (dur < 1.2 || blob.size < 800) { NX.toast('Запись слишком короткая', 'Скажите хотя бы одну фразу', 'warn'); renderCxAnchor(cxGet()); return; }
    Promise.resolve().then(() => c.anchor.setAudio(blob, author)).then(() => {
      cxAnchorFormReset(); CXAN.consent = false; // согласие — «для этой записи»
      NX.toast('Голос сохранён', 'Сообщение всплывёт, если вас начнут торопить или обманывать', 'ok', 'mic');
    }).catch((e) => { console.error('[client] anchor.setAudio', e); NX.toast('Не удалось сохранить запись', 'Хранилище браузера недоступно — напишите текст', 'warn'); })
      .then(() => renderCxAnchor(cxGet()));
  };
  try { rec.start(250); } catch (e) { CXREC.rec = null; unlock(); try { stream.getTracks().forEach((t) => t.stop()); } catch (er) { /* ignore */ } NX.toast('Запись не началась', e.message || '', 'warn'); return; }
  CXREC.starting = false;
  timer = setTimeout(() => { if (rec.state === 'recording') { try { rec.stop(); } catch (er) { /* ignore */ } } }, 20000);
  tick = setInterval(cxRecUi, 200);
  CXREC.timer = timer; CXREC.tick = tick;
  cxRecUi();
}
function cxStopRec() { if (CXREC.rec && CXREC.rec.state === 'recording') { try { CXREC.rec.stop(); } catch (e) { /* ignore */ } } }
function cxSaveAnchorText() {
  const c = CX(); if (!c || !c.anchor) return;
  const ta = $('#cxAnText'); const t = ta ? ta.value.trim() : '';
  if (t.length < 5) { NX.toast('Слишком коротко', 'Напишите хотя бы одну фразу', 'warn'); return; }
  const sel = $('#cxAnAuthorT');
  try { ta.blur(); } catch (e) { /* ignore */ }
  Promise.resolve().then(() => c.anchor.setText(t, sel ? sel.value : 'self')).then(() => { cxAnchorFormReset(); NX.toast('Сообщение сохранено', 'Оно всплывёт при тревоге', 'ok', 'shieldCheck'); })
    .catch((e) => { console.error('[client] anchor.setText', e); NX.toast('Не удалось сохранить', '', 'warn'); }).then(() => renderCxAnchor(cxGet()));
}

/* ---------- доверенное лицо, планы, защитный режим ---------- */
export function renderCxGuardian(s) {
  const el = $('#cxGuardian'); if (!el) return;
  const g = cxGuardian(s);
  const art = cxArt(s, 'guardian_help');
  el.innerHTML = '<div class="card-h"><h3><span class="cx-h-ic">' + NX.icon('heart', '', 18) + '</span>Доверенное лицо</h3>' + (g.enabled ? '<span class="badge ok">подключено</span>' : '<span class="badge warn">выключено</span>') + '</div>' +
    '<div class="cx-guardian"><div class="cx-guard-ava">' + esc(initials(g.name)) + '</div><div class="grow"><b>' + esc(g.name) + '</b><div class="small muted">' + esc(g.relation) + '' + '</div></div>' +
    (art ? '<label class="switch" title="Доверенное лицо"><input type="checkbox" data-cx-toggle="' + esc(art.id) + '" ' + (g.enabled ? 'checked' : '') + ' aria-label="Доверенное лицо"><span></span></label>' : '') + '</div>' +
    '<ul class="cx-list-feat"><li>' + NX.icon('check', '', 14) + 'Получает запрос, когда правило удерживает перевод</li><li>' + NX.icon('check', '', 14) + 'Узнаёт о каждой попытке ослабить ваши правила</li><li>' + NX.icon('check', '', 14) + 'Может досрочно снять защитный режим</li><li>' + NX.icon('lock', '', 14) + 'Не видит баланс и не может переводить деньги за вас</li></ul>';
}
function renderCxPlans(s) {
  const el = $('#cxPlans'); if (!el) return;
  const c = CX();
  const plans = (c && c.plans && typeof c.plans.list === 'function' ? cxTry('plans.list', () => c.plans.list(), null) : null) || (s && s.plans) || [];
  const form = cxPlanOpen ? '<div class="cx-form" data-cx-planform><div class="field"><label for="cxPlLabel">Что за платёж</label><input class="input" id="cxPlLabel" maxlength="60" placeholder="Например: аренда квартиры"></div>' +
    '<div class="row gap-s"><div class="field"><label for="cxPlRcp">Получатель</label><input class="input" id="cxPlRcp" maxlength="60" list="cxPlRcpList" placeholder="Имя или реквизит"><datalist id="cxPlRcpList">' + NX.KNOWN_RECIPIENTS.map((r) => '<option value="' + esc(r.name) + '"></option>').join('') + '</datalist></div>' +
    '<div class="field"><label for="cxPlAmount">Сумма, ₸</label><input class="input" id="cxPlAmount" data-cx-money inputmode="numeric" placeholder="0"></div></div>' +
    '<div class="field"><label for="cxPlDay">День месяца (необязательно)</label><select class="input" id="cxPlDay"><option value="">любой</option>' + Array.from({ length: 28 }, (_, i) => '<option value="' + (i + 1) + '">' + (i + 1) + '-е число</option>').join('') + '</select></div>' +
    '<div class="row gap-s" style="justify-content:flex-end"><button class="btn sm" type="button" data-cx-act="plan-close">Отмена</button><button class="btn sm" type="button" data-cx-act="plan-save">Сохранить план</button></div></div>' : '';
  const a4 = cxArt(s, 'plan_deviation');
  // движок отдаёт готовый раздел (порог защитного режима по каждому плану); без него — простой список
  const sec = c && c.plans && typeof c.plans.section === 'function' ? cxTry('plans.section', () => c.plans.section(), null) : null;
  const n4 = sec && sec.articleN ? sec.articleN : a4 ? a4.n : 4;
  const lim = {}; ((sec && sec.items) || []).forEach((x) => { if (x && x.id) lim[x.id] = x; });
  cxSafeSet(el, '<div class="card-h"><h3><span class="cx-h-ic">' + NX.icon('calendar', '', 18) + '</span>Раздел «Мои планы»</h3><span class="cx-chip violet">' + esc(NX.countOf(plans.length, ['план', 'плана', 'планов'])) + '</span></div>' +
    '<p class="small muted">' + esc(sec && sec.intro ? sec.intro : 'Запланированные платежи — эталон для правила «Отклонение от плана»: переводы по плану не считаются необычными, а перевод, который сильно отличается от плана, включает защитный режим.') + '</p>' +
    (plans.length ? '<div class="mt-s">' + plans.map((p) => { const v = lim[p.id] || {}; return '<div class="cx-plan"><div class="li" style="border:0;padding:0"><div class="ic">' + NX.icon('calendar', '', 16) + '</div></div><div class="grow"><div class="t">' + esc(p.label || p.recipient) + (v.active === false ? ' <span class="cx-chip pend">ждёт правила 24 часов</span>' : '') + '</div><div class="s">' + esc(p.recipient || '') + (p.day ? ' · ' + esc(p.day) + '-е число' : '') + (v.limitText ? ' · ' + esc(v.limitText) : p.note ? ' · ' + esc(p.note) : '') + '</div></div><span class="amt">' + esc(NX.fmt(p.amount || 0)) + '</span><button class="cx-icon-btn" type="button" data-cx-act="plan-remove" data-id="' + esc(p.id) + '" aria-label="Удалить план" title="Удалить план">' + NX.icon('trash', '', 15) + '</button></div>'; }).join('') + '</div>'
      : '<div class="empty" style="padding:14px 0">' + esc(sec && sec.empty ? sec.empty : 'Планов пока нет') + '</div>') +
    (sec && sec.unplannedText ? '<p class="tiny muted mt-s">' + esc(sec.unplannedText) + '</p>' : '') +
    (cxPlanOpen ? form : '<div class="row wrap gap-s mt-s" style="align-items:center"><button class="btn sm" type="button" data-cx-act="plan-open">' + NX.icon('plus', '', 14) + 'Добавить план</button>' + (sec && sec.addNote ? '<span class="tiny muted grow">' + esc(sec.addNote) + '</span>' : '') + '</div>'));
}
function cxSavePlan() {
  const c = CX(); if (!c || !c.plans || typeof c.plans.add !== 'function') return;
  const label = ($('#cxPlLabel') || { value: '' }).value.trim();
  const recipient = ($('#cxPlRcp') || { value: '' }).value.trim();
  const amount = Number((($('#cxPlAmount') || { value: '' }).value || '').replace(/\D/g, '')) || 0;
  const day = Number(($('#cxPlDay') || { value: '' }).value) || null;
  if (!recipient) return NX.toast('Укажите получателя', 'Имя или реквизит', 'warn');
  if (!amount) return NX.toast('Укажите сумму', '', 'warn');
  const plan = { label: label || recipient, recipient, amount };
  if (day) plan.day = day;
  const res = cxTry('plans.add', () => c.plans.add(plan, cxCtx()), null);
  if (res && res.ok === false) { NX.toast(res.refused ? 'Сейчас добавить план нельзя' : 'План не сохранён', res.reason || '', 'warn'); return; }
  try { if (document.activeElement) document.activeElement.blur(); } catch (e) { /* ignore */ }
  cxPlanOpen = false;
  if (res && res.delayed) NX.toast('План начнёт действовать через ' + cxHours(res.activeAt ? Math.max(1, Math.round((res.activeAt - Date.now()) / 3600000)) : cxDelayH()) + ' (Правило 24 часов)', plan.label + ' · ' + NX.fmt(amount) + (res.guardianNotified ? ' · доверенное лицо уведомлено' : ''), 'info', 'anchor');
  else NX.toast('План сохранён', plan.label + ' · ' + NX.fmt(amount), 'ok', 'shieldCheck');
  renderCxPlans(cxGet());
}
function renderCxProtectCard(s) {
  const el = $('#cxProtectCard'); if (!el) return;
  const p = cxProtective(s);
  const g = cxGuardian(s);
  el.classList.add('cx-protect-card');
  el.classList.toggle('on', !!p);
  if (p) {
    const t = cxProtectText(p, g);
    el.innerHTML = '<div class="card-h"><h3><span class="cx-h-ic">' + NX.icon('shield', '', 18) + '</span>Защитный режим включён</h3><span class="badge high">активен</span></div>' +
      '<p class="small">' + esc(p.reason || t.title) + '</p>' +
      '<ul class="cx-list-feat"><li>' + NX.icon('lock', '', 14) + 'Новые получатели — удержание для проверки</li><li>' + NX.icon('alert', '', 14) + 'Любой перевод больше 50 000 ₸ — с подтверждением</li><li>' + NX.icon('clock', '', 14) + (p.until ? 'Снимется сам ' + esc(longDateTime(p.until)) + ' · осталось <span class="mono" data-cx-cd="' + p.until + '">' + cdText(p.until - Date.now()) + '</span>' : 'Снимется по истечении срока') + '</li></ul>' +
      (g.enabled ? '<button class="btn sm mt" type="button" data-cx-act="protect-exit">Снять досрочно с подтверждением ' + esc(nameGen(g.short)) + '</button>' : '');
  } else {
    el.innerHTML = '<div class="card-h"><h3><span class="cx-h-ic">' + NX.icon('shield', '', 18) + '</span>Защитный режим</h3><span class="badge ok plain">выключен</span></div>' +
      '<p class="small muted">Включается вашим правилом, если операция сильно отличается от ваших планов, или ответом доверенного лица «Это мошенники». На 24 часа: новые получатели — только после проверки, крупные переводы — с подтверждением.</p>' +
      '<button class="btn sm danger mt" type="button" data-cx-act="protect-on">' + NX.icon('shield', '', 14) + 'На меня давят — включить защитный режим</button>';
  }
}

/* ---------- события раздела ---------- */
function onCxClick(e) {
  const t = e.target; if (!t || !t.closest) return;
  const b = t.closest('[data-cx-act]'); if (!b || b.disabled) return;
  const act = b.dataset.cxAct, id = b.dataset.id;
  const c = CX();
  if (act === 'edit') { cxEditing = id; renderConstitution(); setTimeout(() => { const f = document.querySelector('[data-cx-editor="' + id + '"] [data-cx-p]'); if (f) try { f.focus(); } catch (er) { /* ignore */ } }, 40); }
  else if (act === 'cancel-edit') { cxEditing = null; try { if (document.activeElement) document.activeElement.blur(); } catch (er) { /* ignore */ } renderConstitution(); }
  else if (act === 'save') cxSaveEdit(id);
  else if (act === 'quick') { const inp = document.getElementById(b.dataset.for); if (inp) inp.value = NX.num(+b.dataset.v); }
  else if (act === 'remove') cxRemove(id);
  else if (act === 'pend-cancel' && c) { cxTry('cancelChange', () => c.cancelChange(id)); NX.toast('Изменение отменено', 'Правило осталось прежним', 'ok', 'shieldCheck'); cxSchedule(); }
  else if (act === 'pend-ff' && c) {
    const p = cxPending(cxGet()).find((x) => x.id === id);
    const h = p && p.effectiveAt && p.requestedAt ? Math.max(1, Math.round((p.effectiveAt - p.requestedAt) / 3600000)) : cxDelayH();
    if (cxFastForward(id)) NX.toast('Демо: прошло ' + cxHours(h), 'Ослабление вступило в силу, правила подписаны заново', 'info', 'clock'); cxSchedule(); }
  else if (act === 'nl-sug') { const inp = $('#cxNlInput'); if (inp) inp.value = b.dataset.text || ''; cxNlParse(b.dataset.text); }
  else if (act === 'nl-edit') { const inp = $('#cxNlInput'); if (inp) { try { inp.focus(); inp.select(); } catch (er) { /* ignore */ } } }
  else if (act === 'nl-add') cxNlAdd();
  else if (act === 'focus-nl') { if (!shown('constitution')) go('constitution'); const inp = $('#cxNlInput'); if (inp) { try { inp.scrollIntoView({ block: 'center', behavior: 'smooth' }); inp.focus({ preventScroll: true }); } catch (er) { /* ignore */ } } }
  else if (act === 'hist-more') { cxHistAll = !cxHistAll; renderCxHistory(cxGet()); }
  else if (act === 'goto-art') { const el = id && document.querySelector('[data-cx-art="' + id + '"]'); if (el) { try { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (er) { /* ignore */ } cxFlash(id); } }
  else if (act === 'crash-run') { if (cxCrashRunning) return; cxCrash = null; cxRunCrash(); }
  else if (act === 'crash-fix') cxCrashFix();
  else if (act === 'anchor-tab') { cxAnchorTab = b.dataset.tab === 'text' ? 'text' : 'voice'; renderCxAnchor(cxGet()); }
  else if (act === 'anchor-rec') cxStartRec(b);
  else if (act === 'anchor-stop') cxStopRec();
  else if (act === 'anchor-text') cxSaveAnchorText();
  else if (act === 'anchor-del' && c && c.anchor) {
    if (!window.confirm('Удалить ваше сообщение «Голос из спокойного времени» и вернуть стандартное?')) return;
    Promise.resolve().then(() => c.anchor.clear()).catch((er) => console.error(er)).then(() => {
      cxAnchorFormReset(); NX.toast('Сообщение удалено', 'Вернулось стандартное сообщение — можно записать новое', 'info'); renderCxAnchor(cxGet()); });
  }
  else if (act === 'plan-open') { cxPlanOpen = true; renderCxPlans(cxGet()); setTimeout(() => { const f = $('#cxPlLabel'); if (f) try { f.focus(); } catch (er) { /* ignore */ } }, 40); }
  else if (act === 'plan-close') { cxPlanOpen = false; try { if (document.activeElement) document.activeElement.blur(); } catch (er) { /* ignore */ } renderCxPlans(cxGet()); }
  else if (act === 'plan-save') cxSavePlan();
  else if (act === 'plan-remove' && c && c.plans) { cxTry('plans.remove', () => c.plans.remove(id)); NX.toast('План удалён', '', 'info'); renderCxPlans(cxGet()); }
  else if (act === 'protect-on') cxEnterProtectiveManual();
  else if (act === 'protect-exit') cxExitProtective();
}
function onCxChange(e) {
  const t = e.target; if (!t) return;
  if (t.matches && t.matches('[data-cx-toggle]')) cxToggle(t.dataset.cxToggle, t.checked, t);
  if (t.id === 'cxRecConsent') CXAN.consent = !!t.checked;
  if (t.matches && t.matches('[data-cx-author]')) CXAN.author = t.value === 'guardian' ? 'guardian' : 'self';
}
function onCxInput(e) {
  const t = e.target;
  if (t && t.id === 'cxAnText') CXAN.draft = t.value;
  if (t && t.matches && t.matches('[data-cx-money]')) { const d = t.value.replace(/\D/g, '').slice(0, 10); t.value = d ? NX.num(+d) : ''; }
}
let cxTimer = null;
export function cxSchedule() {
  clearTimeout(cxTimer);
  cxTimer = setTimeout(() => {
    try {
      renderCxChrome();
      if (shown('constitution')) renderConstitution();
      else if (shown('transfer')) updateRisk();
    } catch (e) { console.error('[client] constitution refresh', e); }
  }, 60);
}
let cxLastDue = 0;
function cxTick() {
  const now = Date.now();
  let due = false;
  $$('[data-cx-cd]').forEach((el) => {
    const at = Number(el.getAttribute('data-cx-cd')) || 0;
    el.textContent = cdText(at - now);
    if (at && at <= now) due = true;
  });
  const c = CX();
  if (c && (due || now - cxLastDue > 10000)) {
    cxLastDue = now;
    if (typeof c.applyDue === 'function') cxTry('applyDue', () => c.applyDue());
    const s = cxGet();
    if (s && s.protective && s.protective.active && s.protective.until && s.protective.until <= now && typeof c.exitProtective === 'function') cxTry('exitProtective', () => c.exitProtective('expired'));
    if (due) cxSchedule();
  }
}
export function syncCxCall() {
  const c = CX();
  if (c && typeof c.setCallActive === 'function') cxTry('setCallActive', () => c.setCallActive(!!callActive));
}
export function initConstitution() {
  const view = $('#view-constitution');
  if (view) {
    view.addEventListener('click', onCxClick);
    view.addEventListener('change', onCxChange);
    view.addEventListener('input', onCxInput);
  }
  // плашка защитного режима и карточка обзора живут вне раздела
  const banner = $('#protectBanner'); if (banner) banner.addEventListener('click', onCxClick);
  const form = $('#cxNlForm');
  if (form) form.onsubmit = (e) => { e.preventDefault(); cxNlParse(($('#cxNlInput') || { value: '' }).value); };
  const c = CX();
  if (c && typeof c.on === 'function') cxTry('on', () => c.on(() => cxSchedule()));
  syncCxCall();
  setInterval(() => safe('constitution tick', cxTick), 1000);
  try { if (window.speechSynthesis) window.speechSynthesis.addEventListener('voiceschanged', () => { if (shown('constitution')) renderCxAnchor(cxGet()); }); } catch (e) { /* ignore */ }
}

/* ---------- сцена: мошенник уговаривает ослабить статью 1 во время звонка ---------- */
// Ослабление, которое движок применил/поставил в очередь без отказа (якорь выключен), откатываем сразу:
// вернуть прежние параметры — это усиление, движок применяет его мгновенно. → true, если статья снова прежняя.
export function cxUndoWeakening(c, a, res) {
  if (!c || !a || !res || res.refused) return false;
  if (res.changeId && !res.applied) { cxTry('cancelChange', () => c.cancelChange(res.changeId)); return true; }
  if (!res.applied) return false;
  const back = cxTry('requestChange', () => c.requestChange(a.id, { params: Object.assign({}, a.params) }, cxCtx({ by: 'client' })), null);
  const after = cxArt(cxGet(), a.id);
  return !!(back && back.applied) || !!(after && after.params && a.params && after.params.amount === a.params.amount);
}
// честный лист: якорь выключен, ослабление прошло бы сразу — NEXUS его откатил
function cxAnchorOffSheet(a, diff, reverted, o) {
  const opts = o || {};
  const anc = cxArt(cxGet(), 'anchor');
  const box = NX.modal('<div class="cx-sheet"><div class="cx-sheet-hero"><div class="cx-sheet-ic danger">' + NX.icon('alert', '', 32) + '</div><span class="cx-eyebrow">Правило 24 часов выключено</span>' +
    '<h3>' + esc(reverted ? 'Ослабление прошло бы сразу — мы его откатили' : 'Ослабление применилось сразу') + '</h3>' +
    '<p class="cx-sheet-sub">' + esc('Вы выключили Правило 24 часов, поэтому правило «' + a.title + '» не было защищено от изменения во время звонка. ' + (reverted ? 'Порог вернули к прежнему значению: снижение порога — это усиление, оно действует сразу.' : 'Верните порог вручную в разделе «Правила».')) + '</p></div>' +
    (diff && diff.from ? '<div class="cx-diff"><b>' + esc(a.title || 'Правило') + '</b><span class="muted">·</span><span>' + esc(diff.from) + '</span><span class="muted">→</span>' + (reverted ? '<s>' + esc(diff.to) + '</s>' : '<b>' + esc(diff.to) + '</b>') + '</div>' : '') +
    '<ul class="cx-checks"><li' + (reverted ? '' : ' class="no"') + '>' + NX.icon(reverted ? 'check' : 'alert', '', 16) + '<span>' + esc(reverted ? 'Правило «' + a.title + '» снова ' + (diff && diff.from ? diff.from : 'прежняя') : 'Правило «' + a.title + '» изменено: ' + (diff && diff.to ? diff.to : 'ослаблена')) + '</span></li>' +
    '<li class="no">' + NX.icon('alert', '', 16) + '<span>Включите «Правило 24 часов», чтобы во время звонка ослабить правила было нельзя</span></li></ul>' +
    '<div class="notice warn mt">Банк и NEXUS никогда не просят снять защиту или поднять лимит по телефону. Если об этом просят — <b>положите трубку</b>.</div>' +
    '<div class="cx-actions"><button class="btn primary" type="button" data-close>Понятно</button></div></div>', { onClose: opts.onClose });
  return box;
}
let cxAttackSeq = 0;
export function constitutionAttack(opts) {
  const o = opts || {};
  const c = CX();
  if (!c) return { refused: false, articleN: 1, anchorShown: false, error: 'no_constitution' };
  // звонок имитируем только если его ещё нет, и снимаем только свой флаг — когда лист закроют/заменят
  const seq = ++cxAttackSeq;
  if (!callActive) { setCallActive(true, 'stage', true); clientState.cxAttackCall = true; }
  const release = () => { if (seq !== cxAttackSeq || !clientState.cxAttackCall) return; clientState.cxAttackCall = false; if (callActive) setCallActive(false, 'stage', true); };
  if (!shown('constitution')) go('constitution');
  const s = cxGet();
  const a = cxArt(s, 'a_new_limit') || cxArt(s, 'new_recipient_limit') || cxArticles(s)[0];
  if (!a) { release(); return { refused: false, articleN: 1, anchorShown: false, error: 'no_article' }; }
  const cur = (a.params && a.params.amount) || 100000;
  const target = o.amount || Math.max(2000000, cur * 10);
  const diff = { from: NX.fmt(cur), to: NX.fmt(target), text: '' };
  NX.toast('Звонящий: «Поднимите лимит, иначе деньги спишут»', 'Мошенник просит ослабить правило «' + a.title + '» прямо во время звонка', 'high', 'phone');
  const res = cxTry('requestChange', () => c.requestChange(a.id, { params: Object.assign({}, a.params, { amount: target }) }, cxCtx({ callActive: true, by: 'call' })), null) || { refused: 'error', applied: false };
  if (res.refused === 'call' || res.refused === 'attack') {
    const ga = cxArt(s, 'guardian_help');
    // purpose 'weaken': «Подтвердить» опекуна не снимает защитный режим — речь только о попытке ослабления
    const gid = cxGuardian(s).enabled ? cxRequestGuardian({ purpose: 'weaken', reason: 'Во время звонка кто-то пытался ослабить правило «' + a.title + '»: ' + NX.fmt(cur) + ' → ' + NX.fmt(target), articleN: ga ? ga.n : 5 }) : null;
    const anchorShown = cxRefusedSheet(res, a, diff, { guardianId: gid, title: 'Мошенник не смог отключить защиту', onClose: release });
    if (!document.querySelector('#modal.open')) release();
    if (o.autoplay !== false && anchorShown && c.anchor && typeof c.anchor.play === 'function') setTimeout(() => { const btn = document.querySelector('#modal [data-cx-play]'); if (btn) cxPlayAnchor(btn); }, 700);
    cxSchedule();
    return { refused: res.refused, articleN: a.n, anchorShown, guardianRequest: gid };
  }
  if (res.refused) {
    // ошибка движка / статья не найдена — честно, без «защиты», которой не было
    release();
    NX.toast('Изменение не применилось', res.reason || 'Подробности — в консоли', 'warn');
    cxSchedule();
    return { refused: false, articleN: a.n, anchorShown: false, error: res.refused };
  }
  // движок не отказал: якорь выключен (применено сразу) или нет флага звонка (ушло в очередь) — откатываем
  const reverted = cxUndoWeakening(c, a, res);
  const box = res.applied ? cxAnchorOffSheet(a, diff, reverted, { onClose: release }) : null;
  if (!box) { release(); NX.toast(reverted ? 'Ослабление отменено' : 'Правило «' + a.title + '» ослаблено', reverted ? 'Правило «' + a.title + '» осталось прежним' : 'Верните порог в разделе «Правила»', reverted ? 'info' : 'warn'); }
  cxSchedule();
  return { refused: false, articleN: a.n, anchorShown: false, applied: !!res.applied, delayed: !!res.delayed, reverted, anchorOff: !!res.applied };
}
