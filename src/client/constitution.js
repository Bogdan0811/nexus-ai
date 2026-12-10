// Финансовая конституция, ядро интерфейса: доступ к NX.Constitution, запрос доверенному лицу, Правило 24 часов, защитный режим, шапка и обзор.
import { $, NX, S, esc, initials } from './base.js';
import { shown } from './nav.js';
import { callActive } from './transfer.js';
import { cxSchedule, cxSetStable, renderConstitution } from './constitution-view.js';


/* =====================================================================
   ФИНАНСОВАЯ КОНСТИТУЦИЯ — интерфейс поверх NX.Constitution (constitution.js)
   Документ со статьями, Правило 24 часов (ослабление — через 24 ч, во время
   звонка — никогда), «Голос из спокойного времени», правила своими словами,
   доверенное лицо, планы, защитный режим, краш-тест и история поправок.
   Всё работает и без движка: если NX.Constitution нет — раздел честно говорит об этом.
   ===================================================================== */
export const CX = () => (NX.Constitution && typeof NX.Constitution.get === 'function' ? NX.Constitution : null);
export function cxTry(name, fn, fallback) { try { return fn(); } catch (e) { console.error('[client] constitution.' + name, e); return fallback; } }
export function cxGet() { const c = CX(); return c ? cxTry('get', () => c.get(), null) : null; }
export const CX_DEC = {
  confirm: { cls: 'confirm', label: 'доп. проверка', icon: 'alert' },
  hold: { cls: 'hold', label: 'удержание для проверки', icon: 'lock' },
  protect: { cls: 'protect', label: 'защитный режим', icon: 'shield' },
};
export const CX_KIND_DEC = { new_recipient_limit: 'confirm', flagged_accounts: 'hold', amount_spike: 'confirm', plan_deviation: 'protect', call_guard: 'hold', night_guard: 'confirm' };
export const CX_PARAM = {
  amount: { label: 'Порог', kind: 'money', fmt: (v) => NX.fmt(v), quick: [30000, 50000, 100000, 200000], up: true },
  unplannedOver: { label: 'Незапланированный перевод больше', kind: 'money', fmt: (v) => NX.fmt(v), quick: [100000, 200000, 500000], up: true },
  ratio: { label: 'Сумма больше обычной в', kind: 'select', fmt: (v) => String(v).replace('.', ',') + '×', options: [2, 3, 4, 5, 10], up: true },
  tolerance: { label: 'Отклонение от плана больше', kind: 'select', fmt: (v) => Math.round(v * 100) + '%', options: [0.2, 0.3, 0.5, 1], up: true },
  delayHours: { label: 'Пауза перед ослаблением', kind: 'select', fmt: (v) => NX.countOf(v, ['час', 'часа', 'часов']), options: [24, 48, 72], up: false },
  from: { label: 'Ночь с', kind: 'select', fmt: (v) => NX.pad(v) + ':00', options: [21, 22, 23, 0] },
  to: { label: 'до', kind: 'select', fmt: (v) => NX.pad(v) + ':00', options: [5, 6, 7, 8, 9] },
};
export const CX_HIST = {
  strengthen: ['low', 'усиление'], weaken_requested: ['med', 'запрошено ослабление'], weaken_applied: ['high', 'ослабление вступило в силу'],
  weaken_cancelled: ['low', 'ослабление отменено'], add: ['low', 'новое правило'], remove: ['med', 'правило удалено'], sign: ['low', 'подписание'],
  protective_on: ['high', 'защитный режим включён'], protective_off: ['low', 'защитный режим снят'], guardian: ['med', 'доверенное лицо'],
  refused: ['high', 'отклонено правилом 24 часов'],
};
export const longDate = (ts) => { try { return new Date(ts).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' }); } catch (e) { return NX.date(ts); } };
export const longDateTime = (ts) => longDate(ts) + ' ' + new Date(ts).getFullYear() + ', ' + NX.hm(ts);
export const numDateTime = (ts) => { const d = new Date(ts); return NX.pad(d.getDate()) + '.' + NX.pad(d.getMonth() + 1) + '.' + d.getFullYear() + ' ' + NX.hm(ts); };
const fpClean = (h) => String(h || '').replace(/[^0-9a-f]/gi, '').toLowerCase();
function fpShort(h) { const x = fpClean(h); if (!x) return 'вычисляется…'; return x.length > 12 ? x.slice(0, 4) + ' ' + x.slice(4, 8) + ' … ' + x.slice(-4) : x; }
function fpTiny(h) { const x = fpClean(h); return x ? x.slice(0, 4) + '…' : '…'; }
export function cdText(ms) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return NX.pad(Math.floor(s / 3600)) + ':' + NX.pad(Math.floor((s % 3600) / 60)) + ':' + NX.pad(s % 60);
}
// склонение короткого имени: «Айгерим» не склоняется, «Гульнара» → «Гульнаре» / «Гульнару»
export const nameDat = (n) => (/[ая]$/.test(n) ? n.slice(0, -1) + 'е' : n);
export const nameAcc = (n) => (/а$/.test(n) ? n.slice(0, -1) + 'у' : /я$/.test(n) ? n.slice(0, -1) + 'ю' : n);
export const nameGen = (n) => (/[гкхжшщч]а$/.test(n) ? n.slice(0, -1) + 'и' : /а$/.test(n) ? n.slice(0, -1) + 'ы' : /я$/.test(n) ? n.slice(0, -1) + 'и' : n);
export function cxCtx(extra) {
  let attack = false;
  try { attack = NX.Core.assess().level.key === 'high'; } catch (e) { attack = false; }
  return Object.assign({ callActive: !!callActive, underAttack: attack, by: 'client' }, extra || {});
}
// пауза правила 24 часов (статья 7): 24 / 48 / 72 ч — во всех подписях берём настоящее значение
export function cxDelayH(s) {
  const anc = cxArt(s || cxGet(), 'anchor');
  const h = anc && anc.params ? Number(anc.params.delayHours) : 0;
  return h > 0 ? h : 24;
}
export const cxHours = (h) => NX.countOf(h, ['час', 'часа', 'часов']);
export const cxHoursShort = (h) => h + ' ч';
export function cxArticles(s) { return ((s && s.articles) || []).slice().sort((a, b) => (a.n || 0) - (b.n || 0)); }
export function cxArt(s, idOrKind) { return cxArticles(s).find((a) => a.id === idOrKind) || cxArticles(s).find((a) => a.kind === idOrKind) || null; }
// демо-промотка: число применённых изменений; 0 — удержано (звонок/атака: движок сам показал предупреждение) или нечего применять
export function cxFastForward(id) {
  const c = CX(); if (!c || typeof c.demoFastForward !== 'function') return 0;
  const n = Number(cxTry('demoFastForward', () => c.demoFastForward(id), 0)) || 0;
  if (!n) {
    const h = typeof c.lastHold === 'function' ? cxTry('lastHold', () => c.lastHold(), null) : null;
    if (!h) NX.toast('Промотать нечего', 'Это изменение уже вступило в силу или отменено', 'info');
  }
  return n;
}
export function cxHeldText(h) { const r = h && h.reason; return r === 'call' ? 'идёт телефонный звонок' : r === 'attack' ? 'NEXUS Core видит признаки атаки' : 'угроза ещё не прошла'; }
export function cxPending(s) { return ((s && s.pending) || []).filter((p) => p && p.status === 'pending'); }
export function cxProtective(s) { const p = s && s.protective; return p && p.active && (!p.until || p.until > Date.now()) ? p : null; }
// доверенное лицо (в кабинете дочери, где опекун — она сама, показываем маму из «Семьи»)
export function cxGuardian(s) {
  const g = (s && s.guardian) || {};
  let name = g.name || 'Айгерим Нурланова', relation = g.relation || 'дочь';
  const u = S().user;
  if (u && name === u.name) {
    const f = (S().family || []).find((x) => /мам|пап/i.test(x.relation || '')) || (S().family || [])[0];
    if (f) { name = f.name; relation = String(f.relation || '').split(',')[0].toLowerCase(); }
  }
  const art = cxArt(s, 'guardian_help');
  const enabled = g.enabled !== false && (!art || art.enabled !== false);
  return { name, relation, enabled, short: name.split(' ')[0] };
}
export const cxHits = (r) => (r && r.constitution && Array.isArray(r.constitution.hits) ? r.constitution.hits : []);
const isConstFactor = (f) => !!(f && (f.constitution || /(^|_)const_/.test(String(f.key || ''))));
export function bankFactors(factors) { return (factors || []).filter((f) => !isConstFactor(f)); }
export const cxIsProtHit = (h) => !!(h && (h.kind === 'protective_mode' || h.articleId === 'protective'));
// защитный режим, включённый кнопкой «На меня давят» (articleN 0 или пометка «вручную» в причине)
const cxProtManual = (p) => !!(p && (p.articleN === 0 || /вручную/i.test(String(p.reason || ''))));
export function cxHitsHtml(hits) {
  if (!hits || !hits.length) return '';
  return '<div class="cx-hits">' + hits.map((h) => {
    const d = CX_DEC[h.decision] || CX_DEC.confirm;
    const prot = cxIsProtHit(h);
    // подзаголовок — по тому, что именно делает защитный режим с этим переводом
    const protSub = h.decision === 'confirm' ? 'Переводы больше 50 000 ₸ — только с подтверждением' : 'Новые получатели — только после проверки';
    return '<div class="cx-hit ' + d.cls + '"><div class="cx-hit-n">' + (prot ? NX.icon('shield', '', 20) : NX.icon('shieldCheck', '', 20)) + '</div><div class="grow"><div class="cx-hit-t">' + (prot ? 'Действует защитный режим' : 'Сработало ваше правило') + '</div><div class="cx-hit-d">' + esc(prot ? protSub : h.title || '') + '</div>' +
      (h.why ? '<div class="cx-hit-why">' + esc(h.why) + '</div>' : '') + '</div><span class="cx-chip ' + d.cls + '">' + NX.icon(d.icon, '', 12) + esc(d.label) + '</span></div>';
  }).join('') + '</div>';
}
function ruVoiceReady() { try { return !!(window.speechSynthesis && window.speechSynthesis.getVoices().some((v) => /^ru/i.test(v.lang))); } catch (e) { return false; } }
// карточка «Голос из спокойного времени» (её же показывают shield.js и модальные окна удержания)
export function anchorCardHtml() {
  const c = CX(); if (!c) return '';
  const a = (c.anchor && typeof c.anchor.get === 'function' ? cxTry('anchor.get', () => c.anchor.get(), null) : null) || ((cxGet() || {}).anchor);
  if (!a || !a.kind) return '';
  const u = S().user || {};
  const self = a.authorKind ? a.authorKind === 'self' : (!a.author || a.author === 'self' || a.author === 'Вы' || a.author === u.name);
  const when = a.recordedAt ? longDate(a.recordedAt) : '';
  const audio = a.kind === 'audio' || !!a.hasAudio;
  // стандартный текст NEXUS клиент не писал и не записывал — не приписываем его клиенту
  const stdSelf = !!a.isDefault && self;
  const lbl = stdSelf ? 'Стандартное сообщение NEXUS · запишите своё в разделе «Правила»'
    : a.caption || (self ? 'Сообщение, которое вы записали' + (when ? ' ' + when : '') : 'Сообщение от доверенного лица' + (when ? ' · ' + when : ''));
  const meta = stdSelf ? 'Голос из спокойного времени · своё сообщение можно записать заранее, когда спокойно'
    : self ? 'Голос из спокойного времени · записано заранее, когда было спокойно' : 'Автор: ' + a.author + ' · записано заранее, в спокойной обстановке';
  const canPlay = audio || (a.text && ruVoiceReady());
  return '<div class="cx-voice" data-cx-voice><div class="cx-voice-ava">' + (self ? NX.icon('mic', '', 22) : esc(initials(String(a.author || '').replace(/\(.*?\)/g, ' ')))) + '</div><div class="grow"><div class="cx-voice-lbl">' + esc(lbl) + '</div>' +
    (a.text ? '<div class="cx-voice-text">«' + esc(a.text) + '»</div>' : audio ? '<div class="cx-voice-text">Голосовое сообщение</div>' : '') +
    '<div class="cx-voice-meta">' + esc(meta) + '</div></div>' +
    (canPlay ? '<button class="btn sm" type="button" data-cx-play' + (audio ? ' data-cx-audio="1"' : '') + '>' + NX.icon('play', '', 14) + (audio ? 'Прослушать' : 'Озвучить') + '</button>' : '') + '</div>';
}
// «Голос из спокойного времени» в панели задержанного перевода — одна строка и кнопка (единственное место показа)
export function anchorLineHtml() {
  const c = CX(); if (!c) return '';
  const a = (c.anchor && typeof c.anchor.get === 'function' ? cxTry('anchor.get', () => c.anchor.get(), null) : null) || ((cxGet() || {}).anchor);
  if (!a || !a.kind) return '';
  const audio = a.kind === 'audio' || !!a.hasAudio;
  const canPlay = audio || (a.text && ruVoiceReady());
  const txt = a.text ? '«' + String(a.text).slice(0, 90) + (String(a.text).length > 90 ? '…' : '') + '»' : 'Голосовое сообщение';
  return '<div class="cx-voice-line" data-cx-voice>' + NX.icon('mic', '', 16) + '<span class="grow small"><b>Голос из спокойного времени:</b> ' + esc(txt) + '</span>' +
    (canPlay ? '<button class="btn sm ghost" type="button" data-cx-play' + (audio ? ' data-cx-audio="1"' : '') + '>' + NX.icon('play', '', 14) + 'Прослушать</button>' : '') + '</div>';
}
export function cxPlayAnchor(btn) {
  const c = CX(); if (!c || !c.anchor || typeof c.anchor.play !== 'function') return;
  const card = btn && btn.closest ? btn.closest('[data-cx-voice]') : null;
  if (card) card.classList.add('playing');
  if (btn) btn.disabled = true;
  const hadAudio = !!(btn && btn.getAttribute && btn.getAttribute('data-cx-audio') === '1');
  Promise.resolve().then(() => c.anchor.play()).then((r) => {
    if (!(r === false || (r && r.mode === 'text'))) return;
    // «нет русского голоса» — только если его действительно нет (и нет своей записи);
    // иначе браузер просто не дал воспроизвести (автозапуск без нажатия, not-allowed и т.п.)
    const why = String((r && (r.reason || r.error)) || '');
    const blocked = why === 'no_voice' ? hadAudio : (!!(r && r.blocked) || /not-allowed|blocked|interrupted|canceled|autoplay/i.test(why) || ruVoiceReady() || hadAudio);
    if (why === 'no_text') NX.toast('Нечего озвучить', 'Сообщение пустое — запишите своё в разделе «Голос из спокойного времени»', 'info');
    else if (blocked) NX.toast('Браузер не дал воспроизвести', 'Нажмите «' + (hadAudio ? 'Прослушать' : 'Озвучить') + '» ещё раз — сообщение пока показано текстом', 'info');
    else NX.toast('Озвучить не получилось', 'В браузере нет русского голоса — сообщение показано текстом', 'info');
  }).catch((e) => { console.error('[client] anchor.play', e); NX.toast('Не удалось воспроизвести', 'Сообщение показано текстом', 'warn'); })
    .then(() => { if (card) card.classList.remove('playing'); if (btn) btn.disabled = false; });
}

/* ---------- запрос доверенному лицу (встраиваемый блок + ответ «за опекуна» в демо) ---------- */
export const GUARD_WAIT = {};
export function guardianBlockHtml(id, g, what) {
  return '<div class="cx-guard-box" data-cx-guard="' + esc(id) + '"><div class="cx-guard-top"><div class="cx-guard-ava">' + esc(initials(g.name)) + '</div><div class="grow"><b>Запрос отправлен ' + esc(nameDat(g.short)) + '</b>' +
    '<div class="small muted">' + esc(what) + '</div><div class="cx-guard-state" data-cx-gstate><span class="cx-dots"><i></i><i></i><i></i></span>ждём ответа · ' + esc(g.relation) + ', доверенное лицо</div></div></div>' +
    '<div class="cx-guard-demo" data-cx-gdemo><span class="tiny muted"><span class="cx-demo-tag">демо</span> Ответить за ' + esc(nameAcc(g.short)) + ':</span><button class="btn sm ok" type="button" data-cx-gv="approve">Подтвердить</button><button class="btn sm danger" type="button" data-cx-gv="reject">Это мошенники</button></div></div>';
}
export function bindGuardianBlock(root, id, onResolved) {
  const box = root && root.querySelector('[data-cx-guard="' + id + '"]');
  if (!box) return;
  GUARD_WAIT[id] = (verdict) => {
    delete GUARD_WAIT[id];
    if (!box.isConnected) { if (onResolved) onResolved(verdict, null); return; }
    const st = box.querySelector('[data-cx-gstate]');
    if (st) st.innerHTML = verdict === 'approve' ? '<span class="ok-text">ответ получен</span>' : '<span class="danger-text">ответ получен</span>';
    const demo = box.querySelector('[data-cx-gdemo]'); if (demo) demo.remove();
    const res = document.createElement('div');
    res.className = 'cx-guard-res ' + (verdict === 'approve' ? 'ok' : 'bad');
    res.innerHTML = verdict === 'approve'
      ? NX.icon('shieldCheck', '', 18) + '<div><b>Ответ доверенного лица: «Подтверждаю, всё в порядке»</b><div class="small muted mt-s" data-cx-gnext></div></div>'
      : NX.icon('alert', '', 18) + '<div><b>Ответ доверенного лица: «Это мошенники»</b><div class="small muted mt-s" data-cx-gnext>Включён защитный режим на 24 часа. Положите трубку и перезвоните близкому сами.</div></div>';
    box.appendChild(res);
    if (onResolved) onResolved(verdict, res.querySelector('[data-cx-gnext]'));
  };
  box.querySelectorAll('[data-cx-gv]').forEach((b) => (b.onclick = () => cxResolveGuardian(id, b.dataset.cxGv, 'demo')));
}
export function cxResolveGuardian(id, verdict, by) {
  const c = CX();
  if (c && typeof c.resolveGuardian === 'function') cxTry('resolveGuardian', () => c.resolveGuardian(id, verdict, by || 'demo'));
  // движок шлёт guardian_response по шине; если не прислал — обновляем блок сами
  if (GUARD_WAIT[id]) GUARD_WAIT[id](verdict);
}
export function cxRequestGuardian(ctx) {
  const c = CX();
  const id = c && typeof c.requestGuardian === 'function' ? cxTry('requestGuardian', () => c.requestGuardian(ctx), null) : null;
  return id || NX.uid('greq');
}

/* ---------- изменение статьи через Правило 24 часов ---------- */
export function cxDescribe(a, patch) {
  if (patch && 'enabled' in patch) return { from: a.enabled ? 'правило действует' : 'правило выключено', to: patch.enabled ? 'правило действует' : 'правило выключено', text: patch.enabled ? 'правило включено' : 'правило выключено' };
  const p0 = a.params || {}, p1 = (patch && patch.params) || {};
  const keys = Object.keys(p1).filter((k) => CX_PARAM[k] && p1[k] !== p0[k]);
  if (!keys.length) return { from: '', to: '', text: 'без изменений' };
  return {
    from: keys.map((k) => CX_PARAM[k].fmt(p0[k])).join(', '),
    to: keys.map((k) => CX_PARAM[k].fmt(p1[k])).join(', '),
    text: keys.map((k) => CX_PARAM[k].label.toLowerCase() + ': ' + CX_PARAM[k].fmt(p0[k]) + ' → ' + CX_PARAM[k].fmt(p1[k])).join('; '),
  };
}
export function cxRequest(a, patch, opts) {
  const c = CX(); if (!c || !a) return null;
  const o = opts || {};
  const before = JSON.parse(JSON.stringify(a));
  const diff = cxDescribe(before, patch);
  const res = cxTry('requestChange', () => c.requestChange(a.id, patch, cxCtx(o.ctx)), null);
  if (!res) { NX.toast('Изменение не применилось', 'Подробности — в консоли', 'warn'); renderConstitution(); return null; }
  if (res.refused) { if (!o.silent) cxRefusedSheet(res, before, diff, o); }
  else if (res.delayed) { if (!o.silent) cxAnchorSheet(res, before, diff); }
  else if (res.applied !== false) { if (!o.silent) NX.toast('Правило «' + before.title + '» усилено', diff.text.charAt(0).toUpperCase() + diff.text.slice(1) + ' — вступило в силу сразу', 'ok', 'shieldCheck'); cxFlash(before.id); }
  cxSchedule();
  return res;
}
export function cxAnchorSheet(res, a, diff) {
  const c = CX();
  const g = cxGuardian(cxGet());
  const s0 = cxGet();
  const anc = cxArt(s0, 'anchor');
  const reqAt = res.requestedAt || Date.now();
  // пауза — из самого изменения (effectiveAt − момент запроса), иначе из статьи 7
  const dh = res.effectiveAt ? Math.max(1, Math.round((res.effectiveAt - reqAt) / 3600000)) : cxDelayH(s0);
  const eff = res.effectiveAt || (Date.now() + dh * 3600000);
  const box = NX.modal('<div class="cx-sheet"><div class="cx-sheet-hero"><div class="cx-sheet-ic">' + NX.icon('anchor', '', 32) + '</div><span class="cx-eyebrow">Правило 24 часов</span>' +
    '<h3>Ослабление вступит в силу через ' + esc(cxHours(dh)) + '</h3><p class="cx-sheet-sub">Вы ослабляете правило «' + esc(a.title) + '». Мошенники торопят — ваши правила дают ' + esc(dh === 24 ? 'сутки' : cxHours(dh)) + ', чтобы спокойно подумать.</p></div>' +
    (diff.from ? '<div class="cx-diff"><s>' + esc(diff.from) + '</s><span class="muted">→</span><b>' + esc(diff.to) + '</b></div>' : '') +
    '<div class="cx-big-cd" data-cx-cd="' + eff + '">' + cdText(eff - Date.now()) + '</div><div class="cx-cd-sub">вступит в силу ' + esc(longDateTime(eff)) + '</div>' +
    '<ul class="cx-checks"><li>' + NX.icon('check', '', 16) + '<span>Поправка записана в историю; после вступления в силу правила будут подписаны заново</span></li>' +
    (g.enabled ? '<li>' + NX.icon('check', '', 16) + '<span>' + esc(g.short) + ' (' + esc(g.relation) + ') — уведомление отправлено: доверенное лицо может позвонить вам и уточнить</span></li>' : '<li class="no">' + NX.icon('alert', '', 16) + '<span>Доверенное лицо выключено — уведомление не отправлено</span></li>') +
    '<li>' + NX.icon('check', '', 16) + '<span>Отменить можно в любой момент — сразу, без ожидания</span></li></ul>' +
    '<div class="cx-actions"><button class="btn danger" type="button" data-cx-s="cancel">Отменить изменение</button><button class="btn ghost" type="button" data-cx-s="ff"><span class="cx-demo-tag">демо</span>Промотать ' + esc(cxHoursShort(dh)) + '</button><button class="btn primary" type="button" data-close>Понятно</button></div></div>');
  if (!box) return;
  const cancel = box.querySelector('[data-cx-s="cancel"]'), ff = box.querySelector('[data-cx-s="ff"]');
  if (cancel) cancel.onclick = () => { if (res.changeId) cxTry('cancelChange', () => c.cancelChange(res.changeId)); NX.closeModal(); NX.toast('Изменение отменено', 'Правило «' + a.title + '» осталось прежним', 'ok', 'shieldCheck'); cxSchedule(); };
  if (ff) ff.onclick = () => { const n = res.changeId ? cxFastForward(res.changeId) : 0; NX.closeModal(); if (n) NX.toast('Демо: прошло ' + cxHours(dh), 'Ослабление правила «' + a.title + '» вступило в силу, правила подписаны заново', 'info', 'clock'); cxSchedule(); };
}
export function cxRefusedSheet(res, a, diff, o) {
  const opts = o || {};
  // лист отказа — только для настоящего отказа якоря (звонок / атака); ошибки движка — честным тостом
  if (!res || (res.refused !== 'call' && res.refused !== 'attack')) {
    NX.toast('Изменение не применилось', (res && res.reason) || 'Подробности — в консоли', 'warn');
    if (typeof opts.onClose === 'function') opts.onClose();
    return false;
  }
  const g = cxGuardian(cxGet());
  const call = res.refused === 'call';
  const dh = cxDelayH();
  const parts = (() => { try { return NX.Core.assess().parts.map((p) => p.t); } catch (e) { return []; } })();
  const why = call
    ? 'Сейчас идёт телефонный звонок. Пока вы на линии, ослабить правила нельзя — так мошенник не сможет уговорить вас отключить защиту.'
    : 'NEXUS Core видит признаки атаки за последние 60 минут' + (parts.length ? ' (' + parts.slice(0, 3).join(', ').toLowerCase() + ')' : '') + '. Пока угроза не прошла, ослабить правила нельзя.';
  const gid = opts.guardianId || null;
  const box = NX.modal('<div class="cx-sheet"><div class="cx-sheet-hero"><div class="cx-sheet-ic danger">' + NX.icon('anchor', '', 32) + '</div><span class="cx-eyebrow">Правило 24 часов</span>' +
    '<h3>' + esc(opts.title || 'Изменение отклонено вашими правилами') + '</h3><p class="cx-sheet-sub">' + esc(why) + '</p></div>' +
    (diff && diff.from ? '<div class="cx-diff"><b>' + esc(a.title || 'Правило') + '</b><span class="muted">·</span><span>' + esc(diff.from) + '</span><span class="muted">→</span><s>' + esc(diff.to) + '</s></div>' : '') +
    anchorCardHtml() +
    (gid ? guardianBlockHtml(gid, g, 'Во время ' + (call ? 'звонка' : 'атаки') + ' кто-то пытался ослабить ваше правило «' + a.title + '»') : '') +
    '<ul class="cx-checks"><li>' + NX.icon('check', '', 16) + '<span>Правило «' + esc(a.title) + '» не изменилось — защита действует</span></li><li>' + NX.icon('check', '', 16) + '<span>Если решение действительно ваше — вернитесь ' + (call ? 'после звонка' : 'когда угроза пройдёт') + ': ослабление вступит в силу через ' + esc(cxHours(dh)) + '</span></li></ul>' +
    '<div class="notice warn mt">Банк и NEXUS никогда не просят снять защиту или поднять лимит по телефону. Если об этом просят — <b>положите трубку</b>.</div>' +
    '<div class="cx-actions"><button class="btn primary" type="button" data-close>Понятно</button></div></div>', { onClose: opts.onClose });
  if (box && gid) bindGuardianBlock(box, gid, (v, next) => {
    if (v === 'approve' && next) next.textContent = cxProtective(cxGet()) ? 'Доверенное лицо в курсе и на связи. Правило не изменилось, защитный режим продолжает действовать.' : 'Доверенное лицо в курсе и на связи. Защита осталась без изменений.';
    cxSchedule();
  });
  return !!(box && box.querySelector('[data-cx-voice]'));
}
export function cxFlash(id) {
  setTimeout(() => { const el = document.querySelector('[data-cx-art="' + id + '"]'); if (el) { el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash'); } }, 80);
}

/* ---------- защитный режим ---------- */
export function cxProtectText(p, g) {
  const reason = String(p.reason || '');
  const by = /вручную/i.test(reason) ? 'включён вами вручную'
    : /мошенник/i.test(reason) ? 'включён по ответу доверенного лица («это мошенники»)'
      : p.articleN ? 'включён вашим правилом' : 'включён вашими правилами';
  return {
    title: 'Защитный режим: ' + by,
    body: (p.until ? 'До ' + longDateTime(p.until) + '. ' : '') + 'Переводы новым получателям удерживаются для проверки, переводы больше 50 000 ₸ — только с подтверждением. ' +
      (g.enabled ? 'Выйти раньше можно только с подтверждением ' + nameGen(g.short) + '.' : 'Режим снимется сам по истечении срока.'),
  };
}
export function cxExitProtective() {
  const c = CX(); const s = cxGet(); const p = cxProtective(s);
  if (!c || !p) return;
  const g = cxGuardian(s);
  if (!g.enabled) { NX.toast('Досрочный выход недоступен', 'Доверенное лицо выключено — режим снимется сам ' + (p.until ? longDateTime(p.until) : 'по истечении срока'), 'warn'); return; }
  const id = cxRequestGuardian({ purpose: 'exit', reason: 'Досрочный выход из защитного режима', articleN: p.articleN || null });
  const box = NX.modal('<div class="cx-sheet"><div class="cx-sheet-hero"><div class="cx-sheet-ic danger">' + NX.icon('shield', '', 32) + '</div><h3>Снять защитный режим досрочно</h3>' +
    '<p class="cx-sheet-sub">Выйти раньше срока можно только с подтверждением доверенного лица. Если вас сейчас уговаривают по телефону снять защиту — это мошенники.</p></div>' +
    guardianBlockHtml(id, g, 'Просьба снять защитный режим' + (p.until ? ' до ' + longDateTime(p.until) : '')) +
    '<div class="cx-actions"><button class="btn" type="button" data-close>Закрыть</button></div></div>');
  bindGuardianBlock(box, id, (v, next) => {
    if (v === 'approve') {
      if (CX() && CX().isProtective && cxTry('isProtective', () => CX().isProtective(), false)) cxTry('exitProtective', () => CX().exitProtective('guardian'));
      if (next) next.textContent = 'Защитный режим снят. Ваши обычные правила продолжают действовать.';
      NX.toast('Защитный режим снят', 'Доверенное лицо подтвердило, что всё в порядке', 'ok', 'shieldCheck');
    } else if (next) next.textContent = 'Защитный режим остаётся включённым. Доверенное лицо уже знает о ситуации.';
    cxSchedule();
  });
}
export function cxEnterProtectiveManual() {
  const c = CX(); if (!c || typeof c.enterProtective !== 'function') return;
  cxTry('enterProtective', () => c.enterProtective('Включён вами вручную: «на меня давят»', 0, 24)); // 0 — не статья, а ручное включение
  NX.toast('Защитный режим включён', 'На 24 часа: новые получатели — только после проверки', 'high', 'shield');
  cxSchedule();
}

/* ---------- шапка, обзор, бейдж, плашка ---------- */
export function renderCxChrome() {
  const s = cxGet();
  const ov = $('#constOverview');
  if (ov) {
    if (!s) ov.classList.add('hidden');
    else {
      const arts = cxArticles(s), on = arts.filter((a) => a.enabled !== false).length;
      const pend = cxPending(s), prot = cxProtective(s);
      ov.classList.remove('hidden');
      ov.classList.toggle('alert', !!prot);
      cxSetStable(ov, '<span class="cx-ov-ic">' + NX.icon(prot ? 'shield' : 'book', '', 26) + '</span><span class="cx-ov-main"><span class="cx-eyebrow">Ваши правила</span>' +
        '<b>' + esc((s.summary && s.summary.label) || NX.countOf(on, ['правило', 'правила', 'правил'])) + ' · подписана · отпечаток <span class="mono">' + esc(fpTiny(s.hash)) + '</span></b>' +
        '<span class="cx-ov-sub">Редакция №' + esc(s.version || 1) + (s.signedAt ? ' от ' + esc(longDateTime(s.signedAt)) : '') + ' · ваши правила против давления мошенников</span>' +
        ((pend.length || prot) ? '<span class="cx-ov-flags">' + (prot ? '<span class="cx-chip protect">' + NX.icon('shield', '', 12) + 'защитный режим включён</span>' : '') +
          (pend.length ? '<span class="cx-chip pend">' + NX.icon('anchor', '', 12) + (pend[0].held ? 'ослабление ждёт: ' + esc(cxHeldText(pend[0].held)) : 'ослабление через <span data-cx-cd="' + pend[0].effectiveAt + '">' + cdText(pend[0].effectiveAt - Date.now()) + '</span>') + '</span>' : '') + '</span>' : '') +
        '</span><span class="cx-ov-cta">Открыть →</span>');
    }
  }
  const badge = $('#constBadge');
  if (badge) {
    const pend = s ? cxPending(s).length : 0, prot = s ? !!cxProtective(s) : false;
    badge.textContent = prot ? '!' : pend ? String(pend) : '';
    badge.classList.toggle('hidden', !prot && !pend);
  }
  renderCxBanner(s);
  renderCxSecSummary(s);
}
function renderCxBanner(s) {
  const el = $('#protectBanner'); if (!el) return;
  const p = cxProtective(s);
  document.body.classList.toggle('nx-protective', !!p);
  if (!p) { el.classList.add('hidden'); cxSetStable(el, ''); return; }
  const g = cxGuardian(s);
  const t = cxProtectText(p, g);
  el.classList.remove('hidden');
  // та же плашка — не переписываем (иначе бесконечная пульсация .cx-protect-ic начинается заново)
  cxSetStable(el, '<div class="cx-protect-in"><span class="cx-protect-ic">' + NX.icon('shield', '', 20) + '</span><div class="grow"><b>' + esc(t.title) + '</b><div class="small cx-protect-long">' + esc(t.body) +
    (p.until ? ' Осталось <span class="mono" data-cx-cd="' + p.until + '">' + cdText(p.until - Date.now()) + '</span>.' : '') + '</div>' +
    '<div class="small cx-protect-short">Новые получатели — только после проверки' + (p.until ? ' · ещё <span class="mono" data-cx-cd="' + p.until + '">' + cdText(p.until - Date.now()) + '</span>' : '') + '</div></div>' +
    '<div class="row gap-s">' + (g.enabled ? '<button class="btn sm" type="button" data-cx-act="protect-exit">Снять досрочно</button>' : '') + (!shown('constitution') ? '<button class="btn sm ghost" type="button" data-goto="constitution">Подробнее</button>' : '') + '</div></div>');
}
function renderCxSecSummary(s) {
  const el = $('#secConstSummary'); if (!el) return;
  if (!s) { el.innerHTML = '<span class="cx-chip">правила не загрузились</span>'; return; }
  const arts = cxArticles(s), on = arts.filter((a) => a.enabled !== false).length;
  const anchor = cxArt(s, 'anchor'), g = cxGuardian(s), p = cxProtective(s);
  const delay = anchor && anchor.params && anchor.params.delayHours ? anchor.params.delayHours : 24;
  el.innerHTML = '<span class="cx-chip ok">' + NX.icon('book', '', 12) + esc(s.summary ? NX.countOf(s.summary.mainOn, ['правило действует', 'правила действуют', 'правил действуют']) + (s.summary.optional ? ' + ' + s.summary.optional + ' доп. (' + (s.summary.optionalOn ? 'вкл.' : 'выкл.') + ')' : '') : NX.countOf(on, ['правило действует', 'правила действуют', 'правил действуют'])) + '</span>' +
    '<span class="cx-chip violet">' + NX.icon('anchor', '', 12) + 'Правило 24 часов: ' + esc(NX.countOf(delay, ['час', 'часа', 'часов'])) + '</span>' +
    '<span class="cx-chip' + (g.enabled ? ' ok' : '') + '">' + NX.icon('users', '', 12) + 'доверенное лицо: ' + esc(g.enabled ? g.short : 'выключено') + '</span>' +
    (p ? '<span class="cx-chip protect">' + NX.icon('shield', '', 12) + 'защитный режим включён</span>' : '');
}
