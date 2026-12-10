// «Семья» и Trust Circle («Близкие»): запросы доверенному лицу без реквизитов.
import { $, $$, MOM, NX, S, esc, initials, setHtml } from './base.js';
import { persona, personaBase } from './persona.js';
import { go, shown } from './nav.js';
import { eventItem, renderCorePill } from './home.js';
import { CX, GUARD_WAIT, cxArt, cxGet, cxGuardian, cxRequestGuardian, cxResolveGuardian, nameAcc, nameDat } from './constitution.js';
import { cxSetStable, renderCxGuardian } from './constitution-view.js';
import { safe } from './main.js';


/* ================= СЕМЬЯ ================= */
export function withState(tmp, fn) { const saved = NX.state; NX.state = tmp; try { return fn(); } finally { NX.state = saved; } }
// синтетический профиль другого клиента для оценки перевода (без чужих сигналов Core)
export function syntheticClient(p) {
  const now = Date.now(), DAY = 86400000;
  return {
    version: 2,
    user: { name: p.name, short: p.short || p.name, balance: p.balance || 900000, savings: 0, card: '', cardBlocked: false },
    transactions: [25000, 30000, 35000].map((a, i) => ({ id: 'syn' + i, ts: now - (9 + i * 14) * DAY, type: 'transfer', category: 'Переводы', merchant: 'Перевод', amount: -a })),
    events: [], devices: [], family: [], subsCancelled: [], scoreHistory: [], goal: { name: '', target: 1, saved: 0 },
    settings: { twoFA: true, pushAlerts: true, biometrics: false, nightLimit: false, geoLock: false, remoteAccessBlock: true, transferLimit: 1000000, scamCallProtect: false, coolingPeriod: true },
  };
}
export function guardianPush(p) {
  const o = p || {};
  const st = S();
  const ward = o.ward || (persona === 'mom' ? MOM.name + ', ' + MOM.age : 'Гульнара Сапарова, 63');
  const guardian = o.guardian || (persona === 'mom' ? (personaBase ? personaBase.name : 'Айгерим Нурланова') : st.user.name);
  const payload = { ward, guardian, score: o.score || null, category: o.category || '', quote: o.quote || '', amount: o.amount || 0, simulated: !!o.simulated, t0: Date.now() };
  NX.bus.emit('guardian_push', payload);
  NX.addEvent({ type: 'guardian_push', source: 'Семья', severity: 'med', title: 'Опекуну отправлено уведомление', details: ward + ' · ' + (o.category || 'звонок мошенника распознан') + (o.score ? ' · индекс ' + o.score : '') });
  NX.toast('Опекун получил уведомление', guardian.split(' ')[0] + ' видит тревогу и может вмешаться', 'info', 'users');
  if (shown('family')) renderFamily();
  return payload;
}
export function renderFamily() {
  const st = S();
  let head = '';
  if (persona === 'mom') {
    const g = personaBase ? personaBase.name : 'Айгерим Нурланова';
    head = '<div class="member"><div class="avatar" style="width:46px;height:46px">' + esc(initials(g)) + '</div><div class="grow"><b>Ваш опекун: ' + esc(g) + '</b><div class="small muted">Дочь · получает уведомление, если NEXUS распознаёт звонок мошенника или крупный перевод</div></div><span class="badge ok">подключён</span></div>';
  }
  // в персоне «мама» кабинет принадлежит подопечной: показываем опекуна, а не список близких дочери
  const members = persona === 'mom' ? [] : st.family;
  const list = setHtml('#familyList', head + members.map((f) => '<div class="member"><div class="avatar" style="width:46px;height:46px">' + esc(initials(f.name)) + '</div><div class="grow"><b>' + esc(f.name) + '</b><div class="small muted">' + esc(f.relation) + ' · ' + esc(f.phone) + '</div><div class="row wrap gap-s mt-s">' +
    (f.protected ? '<span class="badge ok">под защитой</span>' : '<span class="badge warn">не защищён</span>') + '<span class="badge info plain">лимит ' + NX.fmt(f.limit) + '</span>' + (f.guardian ? '<span class="badge violet plain">вы — опекун</span>' : '') +
    (f.alerts ? '<span class="badge high">' + NX.countOf(f.alerts, ['угроза', 'угрозы', 'угроз']) + ' за месяц</span>' : '') + '</div></div><div class="col gap-s" style="align-items:flex-end"><label class="switch" title="Защита"><input type="checkbox" data-fam="' + esc(f.id) + '" aria-label="Защита: ' + esc(f.name || '') + '" ' +(f.protected ? 'checked' : '') + '><span></span></label><button class="btn sm danger" type="button" data-panic="' + esc(f.id) + '">Тревога</button></div></div>').join(''));
  if (list) {
    $$('[data-fam]', list).forEach((cb) => (cb.onchange = () => { const f = st.family.find((x) => x.id === cb.dataset.fam); if (!f) return; f.protected = cb.checked; f.guardian = cb.checked; NX.save(); renderFamily(); renderCorePill(); NX.toast(cb.checked ? 'Защита включена' : 'Защита отключена', f.name, cb.checked ? 'ok' : 'warn'); }));
    $$('[data-panic]', list).forEach((b) => (b.onclick = () => { const f = st.family.find((x) => x.id === b.dataset.panic); if (!f) return; NX.addEvent({ type: 'family_panic', source: 'Семья', severity: 'med', title: 'Тревожная кнопка: карты заблокированы', details: f.name }); NX.toast('Карты заблокированы', 'Все карты: ' + f.name + ' — временно', 'warn', 'lock'); renderFamily(); }));
  }
  const famEv = st.events.filter((e) => e.source === 'Семья' || e.source === 'Family Protection' || e.source === 'Trust Circle');
  setHtml('#famFeed', famEv.slice(0, 8).map((e) => eventItem(e)).join('') || '<div class="empty">Событий пока нет</div>');
  renderTc();
  safe('guardian card', () => { const s = cxGet(); if (s) renderCxGuardian(s); });
}
export function initFamily() {
  const add = $('#addMemberBtn');
  if (add) add.onclick = () => {
    const box = NX.modal('<h3>Добавить близкого</h3><p class="small muted">Мы отправим приглашение в приложение NEXUS. Защита включится после согласия близкого.</p><div class="col mt"><div class="field"><label for="fmName">Имя</label><input class="input" id="fmName" maxlength="60" placeholder="Имя и фамилия"></div><div class="field"><label for="fmRel">Кем приходится</label><input class="input" id="fmRel" maxlength="60" placeholder="Например: папа, 68 лет"></div><div class="field"><label for="fmPhone">Телефон</label><input class="input mono" id="fmPhone" maxlength="20" placeholder="+7 7__ ___ __ __"></div><div class="field"><label for="fmLimit">Лимит перевода без вашего подтверждения</label><select class="input" id="fmLimit"><option value="50000">50 000 ₸</option><option value="100000" selected>100 000 ₸</option><option value="200000">200 000 ₸</option></select></div></div><div class="row mt" style="justify-content:flex-end"><button class="btn" type="button" data-close>Отмена</button><button class="btn primary" type="button" data-fm-save>Отправить приглашение</button></div>');
    const save = box && $('[data-fm-save]', box);
    if (save) save.onclick = () => {
      const name = ($('#fmName', box).value || '').trim();
      if (!name) return NX.toast('Укажите имя', '', 'warn');
      const ph = ($('#fmPhone', box).value || '').trim();
      const limit = +$('#fmLimit', box).value || 100000;
      S().family.push({ id: NX.uid('f'), name, relation: ($('#fmRel', box).value || '').trim() || 'Родственник', phone: ph ? ph.replace(/(\+?\d[\d\s]{3,6})[\d\s]{3,4}/, '$1 *** ') : '—', protected: true, limit, alerts: 0, guardian: true });
      NX.save(); NX.closeModal(); renderFamily(); renderCorePill(); NX.toast('Приглашение отправлено', name, 'ok');
    };
  };
  const sim = $('#famSimBtn');
  if (sim) sim.onclick = () => { tcSimulate(); };
  const tcBox = $('#tcRequests');
  if (tcBox) tcBox.addEventListener('click', onTcClick);
}
/* ================= TRUST CIRCLE (Семья) ================= */
// Доверенное лицо получает не просто уведомление, а запрос на проверку с двумя решениями.
// Реквизиты скрыты: сумма округлена, получатель — «новый получатель»; баланс и история не видны;
// деньгами доверенное лицо не распоряжается. Запросы живут в NX.Constitution (requestGuardian /
// resolveGuardian, bus guardian_request / guardian_response); демо-запросы для кабинета дочери — локально.
export const TC = { meta: {}, ext: [], local: [] };
const MOM_WARD = { name: MOM.name, short: 'Гульнара-апа', dat: 'Маме', nom: 'Мама', label: MOM.label };
export function tcRound(a) {
  const n = Math.abs(Number(a) || 0);
  if (!n) return '';
  const step = n >= 1000000 ? 100000 : n >= 100000 ? 10000 : 1000;
  return '≈' + NX.fmt(Math.max(step, Math.round(n / step) * step));
}
export function tcWard(item) {
  const m = (item && item.meta) || {};
  if (item && item.ward) return item.ward;
  if (m.ward) return m.ward;
  if (persona === 'mom' || m.mom) return MOM_WARD;
  const u = S().user || {};
  return { name: u.name, short: u.short, dat: nameDat(u.short || ''), nom: u.short, label: u.name };
}
// запрос о переводе ('check') или о смене защиты (weaken, exit, plan, emergency, emergency_off)
export function tcIsTransfer(item) { const p = (item && item.purpose) || 'check'; return p === 'check' || p === 'transfer'; }
// текст, который видит доверенное лицо (без реквизитов)
export function tcText(item) {
  const w = tcWard(item);
  const sum = tcRound(item.amount);
  const purpose = item.purpose || 'check';
  if (purpose === 'weaken') return w.nom + ' пытается ослабить свои правила' + (item.call ? ' во время телефонного звонка' : '');
  if (purpose === 'exit') return w.nom + ' просит досрочно снять защитный режим';
  if (purpose === 'plan') return w.nom + ' добавляет новый план платежей в свои правила';
  if (purpose === 'emergency') return w.nom + ' включила «Заблокировать всё» и просит поддержки';
  if (purpose === 'emergency_off') return w.nom + ' просит снять «Заблокировать всё» — защитный режим кабинета';
  if (!tcIsTransfer(item)) return w.nom + ' просит подтвердить изменение защиты';
  const what = 'отправить ' + (sum || 'деньги') + ' новому получателю';
  const held = item.held != null ? item.held : !(item.meta && item.meta.held === false);
  return item.call ? w.dat + ' звонит предполагаемый мошенник, она пытается ' + what : w.nom + ' пытается ' + what + (held ? ' — перевод удержан до проверки' : ' — нужно ваше подтверждение');
}
const TC_STATUS = { approved: 'approve', approve: 'approve', rejected: 'reject', reject: 'reject', pending: 'pending' };
export function tcList() {
  const s = cxGet();
  const cxReqs = ((s && s.requests) || []).filter((r) => r && r.id).map((r) => {
    const m = TC.meta[r.id] || {};
    return { id: r.id, ts: r.ts || 0, status: TC_STATUS[r.status] || 'expired', purpose: r.purpose || 'check', amount: r.amount || m.amount || 0,
      call: m.call != null ? !!m.call : /звон/i.test(String(r.reason || '')), guardian: r.guardian || '', relation: r.relation || '', src: 'cx', meta: m, resolvedAt: r.resolvedAt || 0, by: r.by || '' };
  });
  const ids = new Set(cxReqs.map((r) => r.id));
  return TC.ext.filter((r) => !ids.has(r.id)).concat(TC.local, cxReqs)
    .sort((a, b) => (a.status === 'pending' ? 0 : 1) - (b.status === 'pending' ? 0 : 1) || (b.ts || 0) - (a.ts || 0));
}
export function tcPending() { try { return tcList().filter((r) => r.status === 'pending').length; } catch (e) { return 0; } }
export function renderTcBadge() {
  const b = $('#tcBadge'); if (!b) return;
  const n = tcPending();
  b.textContent = n ? String(n) : '';
  b.classList.toggle('hidden', !n);
}
// кому адресован запрос и от чьего имени нажимаются кнопки
export function tcAddressee(it) {
  if (it.src === 'ext') return { name: it.guardian || 'доверенное лицо', relation: it.relation || 'доверенное лицо', self: !!it.toMe };
  if (it.src === 'local') return { name: S().user.name, relation: 'дочь', self: true };
  const g = cxGuardian(cxGet());
  return { name: it.guardian || g.name, relation: it.relation || g.relation, self: false };
}
function tcItemHtml(it, compact) {
  const to = tcAddressee(it);
  const short = String(to.name || '').split(' ')[0] || 'доверенное лицо';
  const pending = it.status === 'pending';
  const isTx = tcIsTransfer(it);
  const head = '<div class="tc-push"><div class="tc-push-top"><span class="tc-app">' + NX.icon('users', '', 14) + 'NEXUS · «Близкие»</span><span class="tiny muted">' + esc(it.ts ? NX.hm(it.ts) : '') + '</span></div>' +
    '<div class="tc-push-t">' + (pending ? 'Нужна ваша проверка' : 'Запрос на проверку') + '</div>' +
    '<div class="tc-push-x">«' + esc(tcText(it)) + '»</div>' +
    '<div class="tc-mask">' + (isTx ? '<span>' + NX.icon('lock', '', 12) + 'сумма округлена</span><span>' + NX.icon('lock', '', 12) + 'получатель скрыт</span>' : '') + '<span>' + NX.icon('lock', '', 12) + 'баланс не виден</span></div></div>';
  const meta = '<div class="tc-to small muted">' + (to.self ? 'Запрос пришёл вам как доверенному лицу' : 'Получатель запроса: <b>' + esc(short) + '</b> (' + esc(to.relation || 'доверенное лицо') + ') — видит его ровно так') + (it.simulated ? ' · <span class="cx-demo-tag">демо</span>' : '') + '</div>';
  let body;
  if (pending) {
    const demo = !to.self;
    // полноразмерные кнопки — только у главного запроса (первый, что пришёл вам); остальные и ответы «за близкого» — мелкие
    const cls = compact || demo ? ['btn sm ghost', 'btn sm ghost'] : ['btn danger', 'btn ok'];
    body = '<div class="tc-acts">' + (demo ? '<span class="tiny muted tc-demo-note"><span class="cx-demo-tag">демо</span> ответить за ' + esc(nameAcc(short)) + ':</span>' : '') +
      '<button class="' + cls[0] + '" type="button" data-tc="reject" data-id="' + esc(it.id) + '">' + NX.icon('lock', '', 15) + (isTx ? 'Нужна проверка — удержать' : 'Нужна проверка — оставить защиту') + '</button>' +
      '<button class="' + cls[1] + '" type="button" data-tc="approve" data-id="' + esc(it.id) + '">' + NX.icon('check', '', 15) + (isTx ? 'Всё в порядке — я рядом' : 'Всё в порядке — разрешить') + '</button></div>';
  } else if (it.status === 'reject') {
    body = '<div class="tc-res bad">' + NX.icon('shield', '', 16) + '<div><b>Решение: «' + (isTx ? 'Нужна проверка — удержать' : 'Нужна проверка — оставить защиту') + '»</b><div class="small muted">' + (isTx ? 'Перевод не уйдёт, на 24 часа включён защитный режим. Доверенное лицо перезвонит; банк проверит операцию.' : 'Защита остаётся включённой. Доверенное лицо перезвонит.') + '</div></div></div>';
  } else if (it.status === 'approve') {
    body = '<div class="tc-res ok">' + NX.icon('shieldCheck', '', 16) + '<div><b>Решение: «' + (isTx ? 'Всё в порядке — я рядом' : 'Всё в порядке — разрешить') + '»</b><div class="small muted">' + (isTx ? 'Если банк видит признаки мошенничества, он всё равно проверит операцию — решение доверенного лица это не отменяет.' : 'Доверенное лицо подтвердило изменение защиты.') + '</div></div></div>';
  } else body = '<div class="tc-res">' + NX.icon('clock', '', 16) + '<div class="small muted">' + (it.meta && it.meta.cancelled ? 'Перевод отменён — проверка больше не нужна' : 'Запрос больше не актуален') + '</div></div>';
  return '<div class="tc-req' + (pending ? ' pending' : '') + '" data-tc-item="' + esc(it.id) + '">' + head + meta + body + '</div>';
}
export function renderTc() {
  const el = $('#tcRequests'); if (!el) return;
  // запросы, пришедшие вам, и запросы, которые вы отправили близкому, — двумя группами с разными заголовками
  const all = tcList().slice(0, 4);
  const inbox = all.filter((it) => tcAddressee(it).self);
  const sent = all.filter((it) => !tcAddressee(it).self);
  const mainId = (inbox.find((it) => it.status === 'pending') || {}).id;
  const group = (title, arr) => arr.length ? '<h4 class="small mt-s mb-s">' + esc(title) + '</h4><div class="tc-list">' + arr.map((it) => tcItemHtml(it, it.id !== mainId)).join('') + '</div>' : '';
  const list = all;
  const sim = $('#famSimBtn');
  if (sim) { sim.textContent = ''; sim.insertAdjacentHTML('afterbegin', NX.icon('play', '', 16)); sim.appendChild(document.createTextNode(persona === 'mom' ? 'Демо: запрос Айгерим' : 'Демо: маме звонит мошенник')); }
  const intro = persona === 'mom'
    ? '<p class="small muted mb-s">Если ваш перевод похож на результат обмана, NEXUS не просто уведомит дочь, а попросит её проверить ситуацию. Она увидит только это — без реквизитов и баланса.</p>'
    : '<p class="small muted mb-s">Вы — доверенное лицо мамы. Когда ей звонит предполагаемый мошенник и она пытается перевести деньги, сюда приходит запрос на проверку.</p>';
  cxSetStable(el, intro + (list.length ? group('Пришло вам — нужна ваша проверка', inbox) + group('Вы попросили близкого проверить', sent)
    : '<div class="empty" style="padding:18px 8px"><div class="empty-ic">' + NX.icon('users', '', 26) + '</div><b>Запросов на проверку нет</b><p class="small mt-s">Запрос появится, когда перевод удержит ваше правило или NEXUS распознает звонок мошенника. Нажмите «' + (persona === 'mom' ? 'Демо: запрос Айгерим' : 'Демо: маме звонит мошенник') + '», чтобы увидеть, как он выглядит.</p></div>'));
  renderTcBadge();
}
export function tcDecide(id, verdict) {
  const it = tcList().find((x) => x.id === id);
  if (!it || it.status !== 'pending') return false;
  const v = verdict === 'approve' ? 'approve' : 'reject';
  const to = tcAddressee(it);
  if (it.src === 'cx') cxResolveGuardian(id, v, to.self ? 'guardian' : 'demo');
  else {
    const rec = TC.local.find((x) => x.id === id) || TC.ext.find((x) => x.id === id);
    if (rec) { rec.status = v; rec.resolvedAt = Date.now(); }
    NX.bus.emit('guardian_response', { id, verdict: v, by: 'guardian', trustCircle: true, ward: tcWard(it).label || '', amount: it.amount || 0 });
    if (GUARD_WAIT[id]) GUARD_WAIT[id](v);
    if (it.src === 'local' && v === 'reject') {
      const f = (S().family || []).find((x) => x.name === MOM.name) || (S().family || [])[0];
      NX.inbox.push({ id: NX.uid('inc'), ts: Date.now(), client: MOM.label + ' (доверенное лицо: ' + S().user.short + ')', type: 'Вишинг пожилого клиента', title: '«Близкие»: удержан перевод ' + tcRound(it.amount) + ' новому получателю', score: 85, amount: it.amount || 0, account: 'новый получатель', source: 'Trust Circle', status: 'new',
        factors: ['Звонок предполагаемого мошенника во время перевода', 'Новый получатель', 'Доверенное лицо: «Нужна проверка — удержать»'], chain: [{ t: 'Звонок «службы безопасности»', ts: (it.ts || Date.now()) - 60000 }, { t: 'Попытка перевода ' + tcRound(it.amount), ts: it.ts || Date.now() }, { t: 'Доверенное лицо попросило удержать', ts: Date.now() }] });
      if (f) f.alerts = (f.alerts || 0) + 1;
    }
  }
  const w = tcWard(it);
  const isTx = tcIsTransfer(it);
  if (isTx) {
    NX.addEvent({ type: 'trust_circle', source: 'Trust Circle', severity: v === 'reject' ? 'med' : 'low', title: v === 'reject' ? 'Доверенное лицо: «Нужна проверка — удержать»' : 'Доверенное лицо: «Всё в порядке — я рядом»', details: (w.label || w.nom || '') + ' · ' + (tcRound(it.amount) || 'перевод') + ' · новый получатель' });
    NX.toast(v === 'reject' ? 'Перевод удержан' : 'Ответ отправлен', v === 'reject' ? 'Доверенное лицо попросило проверку: деньги остаются на счёте' : 'Доверенное лицо рядом; банк всё равно проверит операцию при признаках мошенничества', v === 'reject' ? 'high' : 'ok', 'users');
  } else {
    NX.addEvent({ type: 'trust_circle', source: 'Trust Circle', severity: v === 'reject' ? 'med' : 'low', title: v === 'reject' ? 'Доверенное лицо: «Нужна проверка — оставить защиту»' : 'Доверенное лицо: «Всё в порядке — разрешить»', details: tcText(it) });
    NX.toast('Ответ отправлен', v === 'reject' ? 'Доверенное лицо попросило оставить защиту' : 'Доверенное лицо подтвердило изменение защиты', v === 'reject' ? 'high' : 'ok', 'users');
  }
  NX.save();
  setTimeout(() => { if (shown('family')) renderFamily(); renderCorePill(); }, 80);
  return true;
}
function onTcClick(e) {
  const b = e.target && e.target.closest ? e.target.closest('[data-tc]') : null;
  if (!b || b.disabled) return;
  tcDecide(b.getAttribute('data-id'), b.getAttribute('data-tc'));
}
// демо: в кабинете мамы — запрос её доверенному лицу через конституцию; в кабинете дочери — входящий запрос
export function tcSimulate(opts) {
  const o = opts || {};
  const amount = Number(o.amount) || 350000;
  let id = null;
  if (persona === 'mom' && CX()) {
    const s = cxGet(); const g = cxGuardian(s);
    if (!g.enabled) { NX.toast('Доверенное лицо выключено', 'Включите «Доверенное лицо» в «Правила → Близкие»', 'warn'); return null; }
    const art = cxArt(s, 'guardian_help');
    id = cxRequestGuardian({ purpose: 'check', reason: 'Звонок предполагаемого мошенника и перевод ' + tcRound(amount) + ' новому получателю', articleN: art ? art.n : 5, amount, tx: { amount, recipient: 'новый получатель' } });
    TC.meta[id] = { call: true, amount, mom: true };
    NX.addEvent({ type: 'trust_circle', source: 'Trust Circle', severity: 'med', title: 'Запрос на проверку отправлен: ' + g.short, details: tcText({ amount, call: true, meta: { mom: true } }) + ' · демо' });
    NX.toast('Запрос отправлен ' + nameDat(g.short), 'Она видит сумму ' + tcRound(amount) + ' и «новый получатель» — без реквизитов', 'info', 'users');
  } else {
    id = NX.uid('tc');
    TC.local.unshift({ id, ts: Date.now(), status: 'pending', purpose: 'check', amount, call: true, src: 'local', meta: { mom: true, call: true, amount }, simulated: true });
    NX.bus.emit('guardian_push', { ward: MOM.label, guardian: S().user.name, category: '«Близкие»: запрос на проверку', amount, simulated: true, t0: Date.now() });
    // тот же запрос — в банк (Fraud Fusion Center, карточка «Близкие»), с тем же id, что и ответ доверенного лица
    NX.bus.emit('guardian_request', { id, client: MOM.label, guardian: { name: S().user.name, relation: 'дочь' }, reason: 'Звонок предполагаемого мошенника и перевод ' + tcRound(amount) + ' новому получателю (демо)', amount, purpose: 'check', trustCircleDemo: true, simulated: true });
    NX.addEvent({ type: 'trust_circle', source: 'Trust Circle', severity: 'high', title: '«Близкие»: маме звонит предполагаемый мошенник', details: 'Попытка перевода ' + tcRound(amount) + ' новому получателю · демо' });
    NX.toast('«Близкие»: нужна ваша проверка', 'Маме звонит предполагаемый мошенник, она пытается отправить ' + tcRound(amount) + ' новому получателю', 'high', 'users');
  }
  if (!shown('family')) go('family'); else renderFamily();
  renderCorePill();
  return id;
}
// запрос из другой вкладки или со сцены (например, Сауле Д., 67 → её сын Ерлан): показываем входящим
export function tcExternal(p, toMe) {
  const o = p || {};
  const id = o.id || NX.uid('tc');
  if (TC.ext.some((x) => x.id === id)) return id;
  const wardName = String(o.ward || '').trim();
  const ward = wardName ? { name: wardName, nom: o.wardNom || wardName.split(',')[0], dat: o.wardDat || wardName.split(',')[0], label: wardName } : null;
  TC.ext.unshift({ id, ts: o.ts || Date.now(), status: 'pending', purpose: o.purpose || 'check', amount: Number(o.amount) || 0, call: o.call !== false, src: 'ext', ward, guardian: o.guardian || '', relation: o.relation || '', toMe: !!toMe, simulated: !!o.simulated });
  if (TC.ext.length > 12) TC.ext.length = 12;
  if (shown('family')) renderFamily();
  renderTcBadge();
  return id;
}
