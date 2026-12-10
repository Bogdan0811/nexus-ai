// «Безопасность»: «Защищённость N/100», устройство, «Проверка защиты» из 8 мер.
import { $, $$, EMBED, FULL, NX, S, esc, setHtml, setText } from './base.js';
import { Consent } from './persona.js';
import { go, refreshAll, shown } from './nav.js';
import { renderCorePill } from './home.js';
import { hh } from './dna.js';
import { cxArt, cxGet, cxGuardian, cxRequest } from './constitution.js';
import { cxSetStable } from './constitution-view.js';
import { safe } from './boot.js';


/* ================= БЕЗОПАСНОСТЬ (индекс защиты + устройство + настройки) ================= */
const SETTINGS = [
  ['twoFA', 'Двухфакторная аутентификация', 'Код подтверждения при входе с нового устройства', false],
  ['biometrics', 'Вход по биометрии', 'Face ID / отпечаток для входа и подтверждения', false],
  ['pushAlerts', 'Push-уведомления', 'Уведомление о каждой операции', false],
  ['scamCallProtect', 'Защита от звонков мошенников', 'Переводы во время подозрительного звонка удерживаются для проверки', true],
  ['nightLimit', 'Ночной лимит', 'С 00:00 до 06:00 переводы больше 50 000 ₸ удерживаются для проверки', true],
  ['remoteAccessBlock', 'Защита от удалённого доступа', 'Если мобильный SDK обнаружит AnyDesk / RustDesk — переводы приостанавливаются', true],
  ['geoLock', 'Гео-защита', 'После входа с нового устройства переводы удерживаются для проверки', true],
  ['coolingPeriod', 'Период охлаждения', 'Пауза перед переводом с повышенным риском (в демо — 15 с)', true],
];
const SETTING_KEYS = SETTINGS.map((x) => x[0]);
export function initSecurity() {
  const dc = $('#devCheck');
  if (dc) dc.innerHTML = '<p class="small muted">Четыре сигнала, которые реально помогают против мошенников: новое устройство или сеанс, управление браузером программой (WebDriver), удалённый доступ или демонстрация экрана, встраивание страницы в чужой сайт.</p>';
  const sec = $('#secScore');
  if (sec) { sec.addEventListener('click', onProtFix); sec.addEventListener('click', onSecClick); sec.addEventListener('change', onSecChange); sec.addEventListener('input', onSecChange); }
}

/* ---------- «Защищённость N/100»: один понятный показатель вместо отдельного «Индекса защиты» ---------- */
// Каждый пункт: что даёт, как улучшить, кнопка. Сумма баллов — 100; активные сигналы NEXUS Core снижают итог.
export function protection() {
  const st = S(), s = st.settings || {};
  const cx = cxGet();
  const anchor = cx ? cxArt(cx, 'anchor') : null;
  const gArt = cx ? cxArt(cx, 'guardian_help') : null;
  const g = cx ? cxGuardian(cx) : { enabled: false };
  const items = [
    { key: 'scamCallProtect', ok: !!s.scamCallProtect || !!callArt(), pts: 12, t: 'Удержание переводов во время подозрительного звонка', gives: 'Если вас уговаривают по телефону, деньги не уйдут, пока операцию не проверят', how: 'Включите настройку — она сразу применяется к переводам', fix: 'Включить' },
    { key: 'consent', ok: Consent.has(), pts: 10, t: 'Анализ звонка (ваше согласие)', gives: 'Защита звонка и детектор манипуляций распознают сценарий мошенника до просьбы кода', how: 'Дайте согласие: аудио не сохраняется, в банк уходит только индекс риска', fix: 'Дать согласие' },
    { key: 'anchor', ok: !!(anchor && anchor.enabled !== false), pts: 12, t: 'Правило 24 часов', gives: 'Во время звонка ослабить защиту нельзя, в спокойное время — только через паузу', how: cx ? 'Включите «Правило 24 часов» в разделе «Правила»' : 'Правила не загрузились — обновите страницу', fix: cx ? 'Включить' : '', na: !cx },
    { key: 'guardian', ok: !!(cx && g.enabled), pts: 10, t: 'Доверенное лицо в «Близких»', gives: 'Близкий получает запрос на проверку, если перевод выглядит как результат обмана', how: cx ? 'Включите «Доверенное лицо» — реквизиты и баланс ему не видны' : 'Правила не загрузились', fix: cx && gArt ? 'Включить' : '', na: !cx },
    { key: 'twoFA', ok: !!s.twoFA, pts: 10, t: 'Двухфакторная аутентификация', gives: 'Вход с нового устройства требует второго подтверждения', how: 'Включите код при входе с нового устройства', fix: 'Включить' },
    { key: 'devices', ok: (st.devices || []).every((d) => d.trusted || d.current), pts: 10, t: 'Нет чужих устройств и сеансов', gives: 'Мошенник не сможет действовать из вашего аккаунта со своего устройства', how: 'Завершите сеансы, которые вы не узнаёте', fix: 'Завершить чужие' },
    { key: 'remoteAccessBlock', ok: !!s.remoteAccessBlock, pts: 8, t: 'Пауза переводов при удалённом доступе', gives: 'Если на телефоне запущен AnyDesk или идёт демонстрация экрана, переводы приостанавливаются (в продукте — мобильный SDK)', how: 'Включите защиту от удалённого доступа', fix: 'Включить' },
    { key: 'coolingPeriod', ok: !!s.coolingPeriod, pts: 8, t: 'Период охлаждения для рискованных переводов', gives: 'Пауза перед переводом: мошенники торопят, а у вас появляется время подумать', how: 'Включите период охлаждения', fix: 'Включить' },
    { key: 'family', ok: (st.family || []).every((f) => f.protected), pts: 6, t: 'Близкие под защитой', gives: 'Вы узнаете, если мошенники звонят вашим родителям или детям', how: 'Включите защиту для каждого близкого в «Семье»', fix: 'Открыть «Семью»' },
    { key: 'limit', ok: Number(s.transferLimit) <= 1000000, pts: 6, t: 'Разумный суточный лимит переводов', gives: 'Даже под давлением за день нельзя вывести больше лимита без подтверждения', how: 'Снизьте лимит до 1 000 000 ₸ или меньше', fix: 'Снизить до 1 млн' },
    { key: 'pushAlerts', ok: !!s.pushAlerts, pts: 4, t: 'Уведомления о каждой операции', gives: 'Вы сразу увидите операцию, которую не совершали', how: 'Включите push-уведомления', fix: 'Включить' },
    { key: 'biometrics', ok: !!s.biometrics, pts: 4, t: 'Подтверждение по биометрии', gives: 'Перевод не подтвердить, просто узнав ваш пароль', how: 'Включите Face ID или отпечаток', fix: 'Включить' },
  ];
  const got = items.reduce((a, i) => a + (i.ok ? i.pts : 0), 0);
  let core = 0;
  try { core = NX.Core.assess().score || 0; } catch (e) { core = 0; }
  const threatPenalty = Math.round(core * 0.25);
  const score = NX.clamp(got - threatPenalty, 0, 100);
  return { score, got, items, threatPenalty, grade: score >= 80 ? 'отлично' : score >= 60 ? 'хорошо' : score >= 40 ? 'требует внимания' : 'под угрозой' };
}
function protFix(key) {
  const st = S();
  const cx = cxGet();
  if (key === 'consent') { Consent.ask().then(() => { if (shown('security')) renderSecurity(); renderCorePill(); }); return; }
  if (key === 'devices') { const n = killOtherSessions(); NX.toast('Чужие сеансы завершены', n ? 'Отключено: ' + NX.countOf(n, ['устройство', 'устройства', 'устройств']) : 'Недоверенных сеансов не осталось', 'ok', 'shieldCheck'); return; }
  if (key === 'family') { go('family'); return; }
  if (key === 'threats') { killOtherSessions(); NX.toast('Угрозы разобраны', 'Чужие сеансы завершены, сигналы NEXUS Core отмечены разобранными', 'ok', 'shieldCheck'); return; }
  if (key === 'anchor' || key === 'guardian') {
    const a = cx ? cxArt(cx, key === 'anchor' ? 'anchor' : 'guardian_help') : null;
    if (!a) { go('constitution'); return; }
    if (a.enabled === false) cxRequest(a, { enabled: true }); // включение статьи — усиление, действует сразу
    setTimeout(() => { if (shown('security')) renderSecurity(); renderCorePill(); }, 80);
    return;
  }
  if (key === 'limit') st.settings.transferLimit = Math.min(Number(st.settings.transferLimit) || 1000000, 1000000);
  else if (SETTING_KEYS.indexOf(key) >= 0) st.settings[key] = true;
  else return;
  NX.save();
  const it = protection().items.find((x) => x.key === key);
  NX.toast(FULL ? 'Защищённость повышена' : 'Мера защиты включена', it ? it.t : '', 'ok', 'shieldCheck');
  if (shown('security')) renderSecurity();
  renderCorePill();
}
function onProtFix(e) {
  const b = e.target && e.target.closest ? e.target.closest('[data-prot-fix]') : null;
  if (!b || b.disabled) return;
  protFix(b.getAttribute('data-prot-fix'));
}
/* ---------- «Проверка защиты»: один список из 8 мер, у каждой один переключатель ----------
   Ночной лимит — это статья 8 правил (constitution.js): значения и включение берём только оттуда.
   Согласие на анализ звонка — тот же флаг, что и в «Звонке» (Consent). */
function nightArt() { const s = cxGet(); return s ? cxArt(s, 'night_guard') : null; }
function nightText() {
  const a = nightArt();
  if (!a) return 'Ночью крупные переводы — только после проверки (правила не загрузились)';
  const p = a.params || {};
  return 'С ' + hh(p.from) + ' до ' + hh(p.to) + ' переводы больше ' + NX.fmt(p.amount) + ' — только после проверки (правило ' + a.n + ' в «Правилах»)';
}
// удержание во время звонка: два источника (настройка — все переводы; правило «Защита во время звонка» —
// переводы новым получателям). Переключатель показывает «вкл», если действует хотя бы один из них.
function callArt() { const s = cxGet(); const a = s ? cxArt(s, 'call_guard') : null; return a && a.enabled !== false ? a : null; }
function callHoldText(s, ca) {
  if (s.scamCallProtect) return 'Деньги не уйдут, пока операцию не проверят';
  if (ca) return 'Сейчас работает правило «Защита во время звонка»: переводы новым получателям во время звонка задерживаются. Включите, чтобы задерживать все переводы';
  return 'Деньги не уйдут, пока операцию не проверят';
}
function secMeasures() {
  const s = S().settings || {};
  const na = nightArt();
  const ca = callArt();
  return [
    { key: 'consent', on: Consent.has(), t: 'Анализ звонка', d: 'NEXUS слушает звонящего и предупреждает до просьбы кода. Аудио не сохраняется', rec: true },
    { key: 'scamCallProtect', on: !!s.scamCallProtect || !!ca, t: 'Задерживать переводы во время подозрительного звонка', d: callHoldText(s, ca), rec: true },
    { key: 'night', on: !!(na && na.enabled !== false), t: 'Ночной лимит', d: nightText(), rec: true, na: !na },
    { key: 'remoteAccessBlock', on: !!s.remoteAccessBlock, t: 'Пауза при удалённом доступе', d: 'Если на телефоне запущена программа удалённого доступа, переводы приостанавливаются (в продукте — через приложение банка)', rec: true },
    { key: 'geoLock', on: !!s.geoLock, t: 'Проверка после входа с нового устройства', d: 'Первые переводы с нового устройства задерживаются для проверки', rec: true },
    { key: 'coolingPeriod', on: !!s.coolingPeriod, t: 'Пауза перед рискованным переводом', d: 'Мошенники торопят — у вас появляется время подумать (в демо — 15 с)', rec: true },
    { key: 'twoFA', on: !!s.twoFA, t: 'Код при входе с нового устройства', d: 'Пароля недостаточно, чтобы войти в ваш аккаунт', rec: true },
    { key: 'pushAlerts', on: !!s.pushAlerts, t: 'Уведомление о каждой операции', d: 'Вы сразу увидите операцию, которую не совершали', rec: true },
  ];
}
function setMeasure(key, on) {
  const st = S();
  if (key === 'consent') {
    if (on) return Consent.ask().then(() => { renderSecScore(); renderCorePill(); });
    Consent.revoke(); NX.toast('Анализ звонка выключен', 'NEXUS не будет слушать разговор', 'warn');
    renderSecScore(); return null;
  }
  if (key === 'night') {
    const a = nightArt();
    if (!a) { NX.toast('Правила не загрузились', 'Обновите страницу', 'warn'); return null; }
    // включить — усиление (сразу); выключить — ослабление: через 24 ч и никогда во время звонка
    cxRequest(a, { enabled: !!on });
    setTimeout(() => { renderSecScore(); renderCorePill(); }, 60);
    return null;
  }
  if (SETTING_KEYS.indexOf(key) < 0) return null;
  if (key === 'scamCallProtect' && !on) {
    // выключить — значит снять и настройку, и правило; правило ослабляется по своим правилам (24 ч, не во время звонка)
    const ca = callArt();
    st.settings.scamCallProtect = false; NX.save();
    if (ca) { cxRequest(ca, { enabled: false }); setTimeout(() => { renderSecScore(); renderCorePill(); }, 60); return null; }
  }
  st.settings[key] = !!on; NX.save();
  const m = secMeasures().find((x) => x.key === key);
  NX.toast(on ? 'Защита включена' : 'Защита выключена', m ? m.t : '', on ? 'ok' : 'warn');
  renderSecScore(); renderCorePill();
  return null;
}
function enableRecommended() {
  const st = S();
  secMeasures().forEach((m) => {
    if (m.on || !m.rec || m.na) return;
    if (m.key === 'consent' || m.key === 'night') return;
    st.settings[m.key] = true;
  });
  NX.save();
  const a = nightArt(); if (a && a.enabled === false) cxRequest(a, { enabled: true });
  NX.toast('Рекомендуемые меры включены', Consent.has() ? '' : 'Осталось разрешить анализ звонка', 'ok', 'shieldCheck');
  setTimeout(() => { renderSecScore(); renderCorePill(); }, 60);
  if (!Consent.has()) Consent.ask().then(() => renderSecScore());
}
function renderSecScore() {
  const el = $('#secScore'); if (!el) return;
  const list = secMeasures();
  const on = list.filter((m) => m.on).length;
  const st = S();
  const limit = Number(st.settings.transferLimit) || 1000000;
  const row = (m) => '<div class="setting"><div class="grow"><div class="t">' + esc(m.t) + '</div><div class="d">' + esc(m.d) + '</div></div>' +
    '<label class="switch"><input type="checkbox" data-measure="' + esc(m.key) + '" aria-label="' + esc(m.t) + '"' + (m.on ? ' checked' : '') + (m.na ? ' disabled' : '') + '><span></span></label></div>';
  cxSetStable(el, '<div class="card-h"><h3>Проверка защиты</h3><span class="hint">включено ' + on + ' из ' + list.length + '</span></div>' +
    list.map(row).join('') +
    '<div class="setting"><div class="grow"><div class="t">Лимит переводов в сутки</div><div class="d" id="limitLabel">' + esc(NX.fmt(limit) + ' · больше — только с подтверждением') + '</div></div><input type="range" id="limitRange" min="100000" max="5000000" step="50000" value="' + esc(limit) + '" style="width:140px;accent-color:var(--accent)" aria-label="Лимит переводов в сутки"></div>' +
    (on < list.length ? '<div class="card-f"><button class="btn" type="button" data-sec-all>Включить все рекомендуемые</button></div>' : '<p class="small ok-text mt-s">Все меры включены</p>'));
}
function onSecChange(e) {
  const t = e.target;
  if (!t || !t.closest) return;
  const m = t.closest('[data-measure]');
  if (m && e.type === 'change') { const key = m.getAttribute('data-measure'); const want = m.checked; m.checked = !want; setMeasure(key, want); return; }
  if (t.id === 'limitRange') {
    const v = +t.value;
    setText('#limitLabel', NX.fmt(v) + ' · больше — только с подтверждением');
    if (e.type === 'change') { S().settings.transferLimit = v; NX.save(); NX.toast('Лимит обновлён', NX.fmt(v), 'ok'); }
  }
}
function onSecClick(e) {
  const b = e.target && e.target.closest ? e.target.closest('[data-sec-all]') : null;
  if (b) enableRecommended();
}
export function renderSecurity() {
  const st = S();
  renderSecScore();
  safe('device check', () => runDeviceCheck(true));
  const dl = setHtml('#devList', st.devices.map((d) => '<div class="li"><div class="ic">' + NX.icon(d.kind === 'mobile' ? 'phone' : 'devices', '', 18) + '</div><div class="grow"><div class="t">' + esc(d.name) + (d.current ? ' <span class="badge info plain">это устройство</span>' : d.attacker ? ' <span class="badge high">подозрительное</span>' : '') + '</div><div class="s">' + esc(d.location) + ' · ' + (d.current ? 'активно сейчас' : NX.ago(d.lastSeen)) + '</div></div>' +
    (d.current ? '' : (d.trusted ? '<span class="badge ok">доверенное</span>' : '<button class="btn sm" type="button" data-trust="' + esc(d.id) + '">Доверять</button>')) + '</div>').join(''));
  if (dl) {
    $$('[data-trust]', dl).forEach((b) => (b.onclick = () => { const d = st.devices.find((x) => x.id === b.dataset.trust); if (!d) return; d.trusted = true; NX.save(); renderSecurity(); NX.toast('Устройство доверенное', d.name, 'ok'); }));
  }
  setText('#secCardNum', st.user.card);
  setHtml('#secCardState', st.user.cardBlocked ? '<span class="danger-text">Заблокирована</span>' : '<span class="ok-text">Активна</span>');
  const ct2 = $('#cardToggle');
  if (ct2) { ct2.textContent = st.user.cardBlocked ? 'Разблокировать' : 'Заблокировать'; ct2.className = 'btn ' + (st.user.cardBlocked ? 'ok' : 'danger'); ct2.onclick = () => setCardBlocked(!S().user.cardBlocked); }
}
export function setCardBlocked(v) {
  S().user.cardBlocked = v;
  NX.addEvent({ type: v ? 'card_block' : 'card_unblock', source: 'Безопасность', severity: v ? 'med' : 'low', title: v ? 'Карта заблокирована клиентом' : 'Карта разблокирована', details: S().user.card });
  NX.bus.emit('card', { blocked: v, client: S().user.name });
  NX.toast(v ? 'Карта заблокирована' : 'Карта разблокирована', S().user.card, v ? 'warn' : 'ok', 'lock');
  refreshAll();
}
export function killOtherSessions() {
  const st = S();
  const removed = st.devices.filter((d) => !d.current && !d.trusted);
  st.devices = st.devices.filter((d) => d.current || d.trusted);
  // угроза устранена: все события окна Core помечаются разобранными
  const n = NX.Core.resolveAll('sessions_killed');
  NX.addEvent({ type: 'sessions_killed', source: 'Безопасность', severity: 'low', title: 'Чужие сеансы завершены', details: 'Отключено: ' + NX.countOf(removed.length, ['устройство', 'устройства', 'устройств']) + (n ? ' · разобрано ' + NX.countOf(n, ['событие', 'события', 'событий']) + ' Core' : '') });
  refreshAll();
  return removed.length;
}
// Только полезные сигналы (контракт §1): новое устройство/сеанс, автоматизация, удалённый доступ, встраивание во фрейм
export function runDeviceCheck(silent) {
  const st = S();
  const checks = [];
  const add = (ok, t, d, real) => checks.push({ ok, t, d, real });
  const strangers = (st.devices || []).filter((d) => !d.current && !d.trusted);
  const attacker = strangers.find((d) => d.attacker);
  add(strangers.length ? (attacker ? false : 'warn') : true, 'Новое устройство или сеанс',
    strangers.length ? (attacker ? 'Подозрительный вход: ' + attacker.name + ', ' + attacker.location + '. Если это не вы — завершите сеанс.' : NX.countOf(strangers.length, ['недоверенный сеанс', 'недоверенных сеанса', 'недоверенных сеансов']) + ': проверьте список ниже') : 'Все сеансы — ваши доверенные устройства',
    'На симулированных данных');
  add(!navigator.webdriver, 'Управление браузером программой', navigator.webdriver ? 'Обнаружен WebDriver: браузером управляет программа, а не человек' : 'Признаков WebDriver нет', 'Работает в прототипе');
  let remote = false;
  try { remote = NX.Core.assess().parts.some((p) => p.key === 'remote'); } catch (e) { remote = false; }
  add(!remote, 'Удалённый доступ и демонстрация экрана', remote ? 'NEXUS Core видит сигнал удалённого доступа — переводы приостановлены' : 'Сигналов нет. Браузер не видит запущенные AnyDesk или RustDesk — в продукте это сообщает мобильный SDK банка', 'Требует интеграции с API банка');
  let framed = false;
  try { framed = window.top !== window.self; } catch (e) { framed = true; }
  add(framed ? (EMBED ? true : 'warn') : true, 'Встраивание в чужой сайт', framed ? (EMBED ? 'Открыто на сцене для жюри (?embed=1) — это наш собственный показ' : 'Страница открыта внутри чужого фрейма: возможен обман кликами') : 'Страница не встроена в чужой сайт', 'Работает в прототипе');
  const ok = checks.filter((c) => c.ok === true).length;
  const mark = (c) => c.ok === true ? '<span style="color:var(--ok-ink)">' + NX.icon('check', '', 14) + '</span>' : '<span style="color:' + (c.ok === 'warn' ? 'var(--warn-ink)' : 'var(--danger-ink)') + '">' + NX.icon('alert', '', 14) + '</span>';
  setHtml('#devCheck', '<div class="row between mb"><b>' + (ok === checks.length ? 'Опасных сигналов нет' : 'Требует внимания: ' + (checks.length - ok) + ' из ' + checks.length) + '</b><span class="tiny muted">проверено ' + NX.hm(Date.now()) + '</span></div><ul class="reasons">' +
    checks.map((c) => '<li><span class="ri">' + mark(c) + '</span><span><b>' + esc(c.t) + '</b><div class="tiny muted">' + esc(c.d) + '</div></span></li>').join('') + '</ul>');
  if (silent === true) return;
  NX.toast('Проверка устройства', ok === checks.length ? 'Опасных сигналов нет' : 'Требует внимания: ' + (checks.length - ok) + ' из ' + checks.length, ok === checks.length ? 'ok' : 'warn');
  NX.addEvent({ type: 'device_check', manual: true, source: 'Безопасность', severity: ok === checks.length ? 'low' : 'med', title: 'Проверка устройства', details: ok === checks.length ? 'Опасных сигналов нет' : 'Требует внимания: ' + (checks.length - ok) + ' из ' + checks.length });
}
