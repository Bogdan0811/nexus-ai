// Общие константы и помощники, состояние панели (B из localStorage), синтетические счётчики потока, роли и журнал аудита.

const NX = window.NX;
NX.page = 'bank';
const $ = (s, r) => (r || document).querySelector(s);
const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
const esc = NX.esc;
const KEYS = NX.KEYS || {};
const BANK_KEY = KEYS.bank || 'nexus_ai_bank_v1';
const INBOX_KEY = KEYS.inbox || 'nexus_ai_inbox_v1';
const BANK_V = 2;
const PAGE_T0 = Date.now();
const TRANSPORT = 'BroadcastChannel' in window ? 'BroadcastChannel' : 'localStorage';
const F = {
  inc: ['инцидент', 'инцидента', 'инцидентов'],
  acc: ['счёт', 'счёта', 'счетов'],
  susAcc: ['подозрительный счёт', 'подозрительных счёта', 'подозрительных счетов'],
  ioc: ['реквизит', 'реквизита', 'реквизитов'],
  net: ['сеть', 'сети', 'сетей'],
  op: ['операция', 'операции', 'операций'],
  tr: ['перевод', 'перевода', 'переводов'],
  victim: ['пострадавший', 'пострадавших', 'пострадавших'],
  sender: ['отправитель', 'отправителя', 'отправителей'],
  caseF: ['кейс', 'кейса', 'кейсов'],
  entry: ['запись', 'записи', 'записей'],
};
const cnt = (n, f) => NX.countOf(n, f);
const mask = (s) => (NX.Graph && NX.Graph.mask ? NX.Graph.mask(s) : String(s == null ? '' : s));
// демо-номера из базы дропов показываем с частичной маской
const dispAcc = (acc) => { const s = String(acc == null ? '' : acc); try { return NX.findMule && NX.findMule(s) ? mask(s) : s; } catch (e) { return s; } };

const VIEWS = {
  overview: ['Сейчас', 'Что требует внимания аналитика прямо сейчас'],
  monitor: ['Мониторинг', 'Каждая операция получает оценку риска · синтетический поток, выборка 1:1000'],
  graph: ['Граф', 'Путь денег от пострадавших через дропов к обналу'],
  accounts: ['Счета', 'Дропы, транзитные счета и точки обнала · синтетические данные'],
  incidents: ['Инциденты', 'Кейсы для аналитика: сигналы с устройства клиента, обращения и удержанные переводы'],
  analytics: ['Аналитика', 'Тренды, каналы атак, обмен сигналами и проверка модели'],
};
// старые адреса: #now → «Сейчас»
const VIEW_ALIAS = { now: ['overview', null] };
const THREATS = ['Социальная инженерия', 'Фишинг', 'Захват аккаунта', 'Дроп-счета', 'Инвестиционный скам', 'Синтез голоса (deepfake)'];
// палитра для canvas/SVG и подложек с альфой: общие токены единой тёмной дизайн-системы (:root в style.css),
// читаются через getComputedStyle; второе значение — тёмный запасной hex (только 6-значные: к ним дописывается альфа)
const PAL = (function () {
  const T = {
    ink: ['--text', '#E8ECF7'], muted: ['--muted', '#95A1BE'], slate: ['--muted', '#95A1BE'], grid: ['--panel3', '#1A2440'],
    accent: ['--accent', '#6366F1'], ok: ['--ok', '#2DD4A3'], warn: ['--warn', '#FFB020'], danger: ['--danger', '#FF5470'],
    violet: ['--accent2', '#8B5CF6'], pink: ['--accent3', '#22D3EE'], blue: ['--info', '#38BDF8'],
    accentInk: ['--accent-ink', '#A5B4FC'], okInk: ['--ok-ink', '#5EEAC0'], warnInk: ['--warn-ink', '#FFC861'], dangerInk: ['--danger-ink', '#FF8A9E'], violetInk: ['--violet-ink', '#C4B5FD'],
  };
  let cs = null;
  try { cs = window.getComputedStyle(document.documentElement); } catch (e) { cs = null; }
  const out = {};
  Object.keys(T).forEach((k) => {
    let v = cs ? String(cs.getPropertyValue(T[k][0]) || '').trim() : '';
    if (/^#[0-9a-f]{3}$/i.test(v)) v = '#' + v[1] + v[1] + v[2] + v[2] + v[3] + v[3];
    out[k] = /^#[0-9a-f]{6}$/i.test(v) ? v.toUpperCase() : T[k][1];
  });
  return out;
})();
const rgbaOf = (hex, a) => 'rgba(' + parseInt(hex.slice(1, 3), 16) + ',' + parseInt(hex.slice(3, 5), 16) + ',' + parseInt(hex.slice(5, 7), 16) + ',' + a + ')';
const THREAT_COLORS = [PAL.danger, PAL.warn, PAL.violet, PAL.pink, PAL.blue, PAL.accent];
const CHANNELS = ['Мобильное приложение', 'Интернет-банк', 'P2P по номеру', 'POS-терминал', 'QR-оплата', 'Банкомат'];
const CITIES = ['Алматы', 'Астана', 'Шымкент', 'Караганда', 'Актобе', 'Павлодар', 'Усть-Каменогорск', 'Атырау', 'Костанай', 'Тараз'];
const FIRST = ['Алихан', 'Мадина', 'Руслан', 'Асель', 'Даурен', 'Жанар', 'Ильяс', 'Камила', 'Бауыржан', 'Олжас', 'Айым', 'Тимур', 'Дана', 'Арман', 'Лаура', 'Нурлан', 'Әсем', 'Ержан', 'Зарина', 'Санжар', 'Гаухар', 'Аскар', 'Меруерт', 'Ринат', 'Айжан'];
const LAST = ['Б.', 'К.', 'Т.', 'Н.', 'С.', 'О.', 'М.', 'Е.', 'А.', 'Д.', 'Р.', 'Ж.', 'И.', 'Ш.'];
// вымышленные сотрудники для демонстрации принципа «четырёх глаз»
// no — табельный номер демо-сотрудника (синтетический): его видит клиент в отметке «Сейчас вам действительно звонит банк»
const ROLES = { analyst: { name: 'А. Касымов', title: 'Аналитик', no: '1042' }, senior: { name: 'Д. Нурланова', title: 'Старший аналитик', no: '2087' } };

/* ---------------- состояние панели ---------------- */
function seedBank() {
  const now = Date.now();
  const M = NX.MULE_ACCOUNTS;
  const mk = (o) => Object.assign({ id: NX.uid('inc'), status: 'new', chain: [], factors: [], notes: [], synthetic: true }, o);
  return {
    v: BANK_V,
    incidents: [
      mk({ ts: now - 4 * 60000, client: 'Алия Щ., 66 лет', type: 'Социальная инженерия', title: 'Перевод 640 000 ₸ на «безопасный счёт» во время звонка', score: 91, amount: 640000, account: M[1].account, source: 'Проверка перевода', factors: ['Звонок 31 мин во время операции', 'Получатель в базе дропов банка', 'Сумма в 9 раз выше обычной'], chain: [{ t: 'Входящий звонок с неизвестного номера', ts: now - 35 * 60000 }, { t: 'Попытка перевода 640 000 ₸ — удержан для проверки', ts: now - 4 * 60000 }] }),
      mk({ ts: now - 17 * 60000, client: 'Ильяс М.', type: 'Захват аккаунта', title: 'Вход с эмулятора и смена номера телефона', score: 86, amount: 0, account: '—', source: 'Кибер-сигналы устройства', status: 'progress', factors: ['Эмулятор Android', 'Новый IP (VPN)', 'Смена номера через 3 мин после входа'], notes: [{ ts: now - 10 * 60000, t: 'Взят в работу', by: 'А. Касымов (аналитик)' }] }),
      mk({ ts: now - 42 * 60000, client: 'Камила Е.', type: 'Фишинг', title: 'Ввод данных карты на gift-bonus-kz.test', score: 78, amount: 49990, account: 'gift-bonus-kz.test', source: 'Проверка ссылок', factors: ['Домен-двойник (демо-домен)', 'Оплата сразу после перехода по ссылке'] }),
      mk({ ts: now - 75 * 60000, client: 'Даурен С.', type: 'Инвестиционный скам', title: 'Серия переводов ИП «Капитал Профит» (вымышл.)', score: 82, amount: 1200000, account: 'KZ77 8KZT 2210 0004 1190', source: 'Граф связей', status: 'resolved', factors: ['Получатель — узел дроп-сети', '4 перевода за 2 дня'], notes: [{ ts: now - 60 * 60000, t: 'Мошенничество подтверждено. Операции по счёту получателя приостановлены (hold), подготовлен черновик сообщения в АФМ.', by: 'А. Касымов (аналитик)' }] }),
      mk({ ts: now - 2.2 * 3600000, client: 'Олжас Р.', type: 'Синтез голоса (deepfake)', title: 'Звонок «сына» с признаками синтеза голоса', score: 74, amount: 300000, account: M[3].account, source: 'Защита звонка', status: 'resolved', notes: [{ ts: now - 2 * 3600000, t: 'Клиент предупреждён, перевод отменён.', by: 'Д. Нурланова (старший аналитик)' }] }),
      mk({ ts: now - 3.5 * 3600000, client: 'Арман И.', type: 'Дроп-счета', title: 'Аномальная входящая активность: 9 отправителей за 6 ч', score: 69, amount: 2150000, account: 'KZ58 3KZT 7720 0003 4410', source: 'NEXUS Core', status: 'false_positive', notes: [{ ts: now - 3 * 3600000, t: 'Сбор денег на свадьбу, подтверждено клиентом.', by: 'А. Касымов (аналитик)' }] }),
    ],
    imported: [],
    // только «живые» счётчики демо; синтетический поток пересчитывается при каждой загрузке
    stats: { iocHeld: 0, iocPrevented: 0, liveHeld: 0, livePrevented: 0, falseHeld: 0, falseHeldSum: 0, attempts: 0, attemptsSum: 0 },
    holds: [], held: [], seen: [], pending: [], audit: [], iocMeta: {}, lastIoc: null, role: 'analyst',
  };
}
let B = null;
try { B = JSON.parse(localStorage.getItem(BANK_KEY) || 'null'); } catch (e) { B = null; }
if (!B || B.v !== BANK_V || !Array.isArray(B.incidents) || !B.stats) B = seedBank();
(function normalize() {
  ['imported', 'holds', 'held', 'seen', 'pending', 'audit'].forEach((k) => { if (!Array.isArray(B[k])) B[k] = []; });
  if (!B.iocMeta || typeof B.iocMeta !== 'object') B.iocMeta = {};
  ['iocHeld', 'iocPrevented', 'liveHeld', 'livePrevented', 'falseHeld', 'falseHeldSum', 'attempts', 'attemptsSum'].forEach((k) => { if (typeof B.stats[k] !== 'number') B.stats[k] = 0; });
  if (!ROLES[B.role]) B.role = 'analyst';
  // финансовая конституция клиента: журнал срабатываний и изменений, счётчики, запросы доверенному лицу
  if (!B.cons || typeof B.cons !== 'object') B.cons = {};
  if (!Array.isArray(B.cons.log)) B.cons.log = [];
  if (!B.cons.stats || typeof B.cons.stats !== 'object') B.cons.stats = {};
  ['fired', 'stopped', 'stoppedSum', 'confirms', 'refused', 'weakenReq', 'guardianReq', 'guardianReject', 'protectiveOn'].forEach((k) => { if (typeof B.cons.stats[k] !== 'number') B.cons.stats[k] = 0; });
  if (!B.cons.stats.byN || typeof B.cons.stats.byN !== 'object') B.cons.stats.byN = {};
  if (!B.cons.guard || typeof B.cons.guard !== 'object') B.cons.guard = {};
  if (!B.cons.prot || typeof B.cons.prot !== 'object') B.cons.prot = null;
  // 3.0: цикл защиты, проверки связанных со Scam Chain счетов, Trust Circle, «Заблокировать всё», CrossBank
  if (!Array.isArray(B.cycle)) B.cycle = [];
  if (!B.chainRev || typeof B.chainRev !== 'object') B.chainRev = {};
  if (!Array.isArray(B.chainLog)) B.chainLog = [];
  if (!Array.isArray(B.tc)) B.tc = [];
  if (!B.em || typeof B.em !== 'object') B.em = null;
  if (!B.xb || typeof B.xb !== 'object') B.xb = {};
  if (!B.xb.shared || typeof B.xb.shared !== 'object') B.xb.shared = {};
  if (!B.xb.checked || typeof B.xb.checked !== 'object') B.xb.checked = {};
  if (typeof B.xb.t0 !== 'number') B.xb.t0 = Date.now();
  // заметки демо-кейсов из seedBank — заготовка, а не журнал: в «первую реакцию» не входят
  const seedNotes = new Set();
  try { seedBank().incidents.forEach((i) => (i.notes || []).forEach((n) => seedNotes.add(i.title + '|' + n.t))); } catch (e) { /* ignore */ }
  B.incidents.forEach((i) => { if (i && i.synthetic && !i.stage && Array.isArray(i.notes)) i.notes.forEach((n) => { if (n && !n.seed && seedNotes.has(i.title + '|' + n.t)) n.seed = true; }); });
})();
let dead = false; // идёт сброс — ничего не сохраняем
function saveB() {
  if (dead || (NX.isResetting && NX.isResetting())) return false;
  try { localStorage.setItem(BANK_KEY, JSON.stringify(B)); return true; } catch (e) { return false; }
}

// синтетический поток (в память, не сохраняется — пересчитывается при загрузке)
const S = {
  processed: 0, flagged: 0, blocked: 0, prevented: 0, tp: 0, fp: 0, fn: 0, tn: 0,
  threat: THREATS.map(() => 0), channels: CHANNELS.map(() => 0),
  hours: (function () { const r = NX.rng(99); return Array.from({ length: 24 }, (_, h) => Math.round((h >= 9 && h <= 21 ? 8 : 3) + r() * 8 + (h >= 18 && h <= 21 ? 6 : 0))); })(),
};

/* ---------------- роли и журнал аудита ---------------- */
const roleOf = () => (ROLES[B.role] ? B.role : 'analyst');
const otherRole = (r) => (r === 'senior' ? 'analyst' : 'senior');
const signer = (r) => { const x = ROLES[r || roleOf()]; return x.name + ' (' + x.title.toLowerCase() + ')'; };
const AUDIT_RU = {
  ioc_confirm_request: 'Запрошено подтверждение реквизита (подпись 1 из 2)', ioc_confirm: 'Реквизит подтверждён (две подписи)', ioc_revoke: 'Реквизит снят как ложное срабатывание',
  ioc_corroborate: 'Корреляция с дроп-сетью в графе', afc_package: 'Сформирован пакет для АФЦ НБРК (симуляция, не отправлен)', account_hold: 'Операции по счёту приостановлены (hold 72 ч)',
  ring_hold_request: 'Запрошено приостановление операций сети (подпись 1 из 2)', ring_hold: 'Операции сети приостановлены (две подписи)', str_draft: 'Сформирован черновик сообщения в АФМ (не отправлен)',
  role_switch: 'Смена роли', incident_status: 'Статус инцидента', second_client_hold: 'Перевод второго клиента на реквизит из стоп-листа', incident_create: 'Создан инцидент',
  ioc_revoke_request: 'Запрошено снятие реквизита (подпись 1 из 2)', hold_release: 'Удержания сняты: реквизит признан ложным срабатыванием',
  link_review: 'Цепочка дропов: связанный счёт взят на проверку', link_clear: 'Цепочка дропов: подозрение со связанного счёта снято', link_restore: 'Цепочка дропов: связанный счёт возвращён в мониторинг',
  xbank_check: 'CrossBank: входящий индикатор сверен (симуляция)', xbank_share: 'CrossBank: индикатор передан (симуляция)',
};
// источник записи стоп-листа, когда аналитик вручную приостановил операции по счёту
const HOLD_SRC = 'Аналитик · удержание счёта';
const isHoldRec = (r) => !!(r && (r.analystHold || r.source === HOLD_SRC));
// реквизиты без синтетической истории в графе: ручное удержание и счета продавцов из споров (safe-deal.js)
const noSynth = (r) => isHoldRec(r) || !!(r && r.noSynthHistory);
// нормализованный ключ счёта: '87085551290' и '+7 708 555 12 90' — один и тот же реквизит
function accKey(a) {
  const s = String(a == null ? '' : a).trim();
  if (!s) return '';
  try { const p = NX.parseAccount(s); return p && p.value ? p.kind + ':' + p.value : s; } catch (e) { return s; }
}
const SYNTH_NOTE = (NX.Graph && NX.Graph.SYNTH_NOTE) || 'в демо история счёта в графе сгенерирована; в проде — реальные операции';
function audit(action, ref, label, why, extra) {
  const r = roleOf();
  B.audit.push(Object.assign({ id: NX.uid('au'), ts: Date.now(), who: ROLES[r].name, role: ROLES[r].title, action, ref: ref || '', label: label || '', why: why || '' }, extra || {}));
  if (B.audit.length > 400) B.audit = B.audit.slice(-400);
  saveB();
}

// импорт ESM только для чтения: другие модули меняют эти переменные через сеттеры
function setDead(v) { dead = v; }

export { $, $$, AUDIT_RU, B, CHANNELS, CITIES, F, FIRST, HOLD_SRC, INBOX_KEY, KEYS, LAST, NX, PAGE_T0, PAL, ROLES, S,
  SYNTH_NOTE, THREATS, THREAT_COLORS, TRANSPORT, VIEWS, VIEW_ALIAS, accKey, audit, cnt, dead, dispAcc, esc, isHoldRec,
  mask, noSynth, otherRole, rgbaOf, roleOf, saveB, setDead, signer };
