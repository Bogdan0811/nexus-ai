/* NEXUS AI · сцена — шина клиент↔банк, индикатор готовности, LLM и голос, подготовка сцены (R). */
import { NX, FL, perf, sleep, waitFor, toast } from './helpers.js';
import { SHORT, S, resetSession } from './state.js';
import { FR, call, bothReady, cover, loadFrame } from './frames.js';
import { goStep } from './nav.js';
import { onShieldAlert, onManipUpdate, onGuardianPush, trustAnswer } from './call.js';
import { closeDecoy, stopJudgeAuto, updateJudgeUi, onIocExternal, onIocReceived, onIocUpdate } from './decoy.js';
import { onConstChange, onGuardianRequest, onProtective, onAttackStep } from './ato.js';
import { onEmergencyBus, onSafeReturnCase, onBankCall } from './fusion.js';
import { renderResult } from './results.js';
import { cancelAuto } from './autopilot.js';

/* ---------------- шина ---------------- */
function onBus(msg, local) {
  if (!msg || local) return;
  const p = msg.payload || {};
  switch (msg.type) {
    case 'pong': if (p.page && FR[p.page]) { FR[p.page].lastPong = Date.now(); updateLink(); } break;
    case 'ready': if (p.page && FR[p.page]) { FR[p.page].ready = true; FR[p.page].lastPong = Date.now(); updateLink(); } break;
    case 'shield_alert': onShieldAlert(p); break;
    case 'guardian_push': onGuardianPush(p); break;
    case 'ioc_received': onIocReceived(p); break;
    case 'ioc': onIocExternal(p, msg, false); break;
    case 'ioc_seen': onIocExternal(p, msg, true); break;
    case 'ioc_update': onIocUpdate(p); break;
    case 'attack_start': S.ato.started = true; S.ato.steps = []; renderResult(); break;
    case 'attack_step': onAttackStep(p); break;
    case 'constitution_change': onConstChange(p); break;
    case 'guardian_request': onGuardianRequest(p); break;
    case 'protective_mode': onProtective(p); break;
    case 'manip_update': onManipUpdate(p); break;
    case 'emergency_shield': onEmergencyBus(p); break;
    case 'safe_return_case': onSafeReturnCase(p); break;
    case 'trust_circle_response':
      // ответ дан в панели банка — сцена показывает его же
      if (S.trust && S.trust.at && !S.trust.answer && (!S.trust.bankId || !p.id || String(p.id) === S.trust.bankId)) trustAnswer(p.verdict === 'ok' ? 'ok' : 'check', 'банк');
      break;
    case 'bank_call': if (SHORT) onBankCall(p); break;
    case 'reset': onExternalReset(); break;
    default: break;
  }
}
function ping() { NX.bus.emit('ping', { from: 'stage' }); setTimeout(updateLink, 1500); }
function setChip(id, cls, text, title) {
  const el = document.getElementById(id);
  if (!el) return;
  el.className = 'st-chip' + (cls ? ' ' + cls : '');
  el.textContent = text;
  if (title != null) el.title = title;
  updateReady();
}
// одна точка готовности в шапке вместо четырёх чипов: худшее состояние, подробности — в подсказке и в справке «?»
const CHIP_IDS = ['chipLink', 'chipLlm', 'chipVoice', 'chipScene'];
function chipStates() {
  return CHIP_IDS.map((id) => { const el = document.getElementById(id); return el ? { cls: (el.className.match(/\b(ok|warn|bad|busy)\b/) || [''])[0], text: el.textContent, title: el.title || '' } : null; }).filter(Boolean);
}
function updateReady() {
  const dot = document.getElementById('stReady');
  if (!dot) return;
  const st = chipStates();
  // связь и сцена — критичные; LLM и звук — нет (без них демо идёт офлайн и текстом)
  const crit = st.filter((c, i) => i === 0 || i === 3);
  const k = crit.some((c) => c.cls === 'bad') ? 'bad' : st.some((c) => c.cls === 'busy') ? 'busy' : crit.some((c) => c.cls === 'warn') ? 'warn' : 'ok';
  dot.className = 'st-ready ' + k;
  const lbl = { ok: 'Сцена готова', warn: 'Проверьте сцену', bad: 'Нет связи', busy: 'Подготовка…' }[k];
  const t = dot.querySelector('.t'); if (t) t.textContent = lbl;
  dot.title = lbl + ' — ' + st.map((c) => c.text).join(' · ') + '. Подробнее — «?»';
}
function updateLink() {
  const now = Date.now();
  const okC = now - FR.client.lastPong < 7000, okB = now - FR.bank.lastPong < 7000;
  if (FR.client.dot) FR.client.dot.className = 'st-dot ' + (okC ? 'ok' : 'bad');
  if (FR.bank.dot) FR.bank.dot.className = 'st-dot ' + (okB ? 'ok' : 'bad');
  if (okC && okB) setChip('chipLink', 'ok', 'Связь клиент–банк', 'Оба экрана отвечают на пинг по шине (BroadcastChannel / localStorage)');
  else if (S.prepping) setChip('chipLink', 'busy', 'Связь…', 'Идёт подготовка сцены');
  else setChip('chipLink', 'bad', 'Связь клиент–банк: нет', (okC ? '' : 'Кабинет клиента не отвечает. ') + (okB ? '' : 'Панель банка не отвечает. ') + 'Нажмите R');
}

/* ---------------- LLM, голос, состояние сцены ---------------- */
const LLM_REASON = { not_configured: 'ключ API не настроен', local_static_server: 'локальный сервер без LLM', timeout: 'таймаут', network: 'нет сети', disabled_by_flag: '?llm=off', auth: 'ошибка ключа', rate_limited: 'лимит запросов', model_not_found: 'модель недоступна' };
function checkLlm(force) {
  if (FL.llmOff) { S.llm = { ok: false, reason: 'disabled_by_flag' }; setChip('chipLlm', 'warn', 'LLM выкл. · офлайн', 'Запущено с ?llm=off — приманка на офлайн-движке. L — включить'); updateJudgeUi(); return; }
  setChip('chipLlm', 'busy', 'LLM…');
  NX.llmStatus({ timeout: 2500, force: !!force }).then((r) => {
    S.llm = r || { ok: false };
    if (S.llm.ok) setChip('chipLlm', 'ok', /gemini/i.test(S.llm.model || '') ? 'Gemini' : 'Claude', 'LLM доступен: ' + (S.llm.model || '') + '. L — выключить');
    else setChip('chipLlm', 'warn', 'LLM: офлайн', 'Офлайн-движок: ' + (LLM_REASON[S.llm.reason] || S.llm.reason || 'недоступен') + '. Для зрителя разницы нет');
    updateJudgeUi();
  });
}
function initVoices() {
  if (!('speechSynthesis' in window)) { setChip('chipVoice', 'warn', 'Без озвучки', 'Браузер не поддерживает синтез речи — демо идёт текстом'); return; }
  const upd = () => {
    let vs = [];
    try { vs = window.speechSynthesis.getVoices() || []; } catch (e) { vs = []; }
    S.ruVoice = (NX.tts && NX.tts.pick('granny', 'ru')) || vs.find((v) => /^ru/i.test(v.lang)) || null;
    S.kkVoice = (NX.tts && NX.tts.pick('granny', 'kz')) || vs.find((v) => /^kk/i.test(v.lang)) || null;
    if (S.kkVoice && !/^kk/i.test(S.kkVoice.lang || '')) S.kkVoice = null;
    const vi = NX.tts ? NX.tts.info('ru') : null;
    const rec = !!(NX.tts && NX.tts.hasRecordings && NX.tts.hasRecordings());
    if (rec) S.ruVoice = S.ruVoice || { name: 'ElevenLabs', lang: 'ru-RU' };
    if (rec) setChip('chipVoice', 'ok', 'Живой голос', 'Реплики демо записаны нейросетевыми голосами ElevenLabs; свои фразы судьи читает голос браузера' + (vi && vi.voice ? ' (' + vi.name + ')' : ''));
    else if (S.ruVoice && vi && vi.quality === 'natural') setChip('chipVoice', 'ok', 'Живой голос', vi.hint + ': ' + S.ruVoice.name);
    else if (S.ruVoice) setChip('chipVoice', 'warn', 'Озвучка ru', (vi ? vi.hint : 'Русский голос') + ' · сейчас: ' + S.ruVoice.name);
    else setChip('chipVoice', 'warn', 'Без озвучки', 'Нет русского голоса — демо идёт текстом');
    if (S.judge && !S.judge.opened) S.judge.voice = !!S.ruVoice;
    updateJudgeUi();
  };
  upd();
  try { window.speechSynthesis.addEventListener('voiceschanged', upd); } catch (e) { window.speechSynthesis.onvoiceschanged = upd; }
}
function checkScene() {
  let n = 0, inc = 0;
  try { n = NX.iocs.all().length; } catch (e) { n = 0; }
  try { inc = NX.inbox.all().length; } catch (e) { inc = 0; }
  if (n || inc) setChip('chipScene', 'warn', 'Данные прогона · R', 'В стоп-листе ' + NX.countOf(n, ['реквизит', 'реквизита', 'реквизитов']) + ', во входящих банка ' + NX.countOf(inc, ['инцидент', 'инцидента', 'инцидентов']) + '. Нажмите R, чтобы очистить сцену');
  else setChip('chipScene', 'ok', 'Сцена готова', 'Стоп-лист и входящие пусты');
}
function markUsed() { if (!S.used) { S.used = true; setChip('chipScene', '', 'Идёт показ · R — сброс', 'R — подготовить сцену заново'); } }

/* ---------------- подготовка сцены (R) ---------------- */
// o.keepAuto — сброс по просьбе самого автопилота (A): автопилот не останавливаем
async function prepareScene(o) {
  if (S.prepping) return;
  S.prepping = true;
  const t0 = perf();
  if (o && o.keepAuto) { if (S.judge && S.judge.apRunning) stopJudgeAuto(false); } else cancelAuto(true);
  closeDecoy(true);
  resetSession();
  setChip('chipScene', 'busy', 'Подготовка…');
  updateLink();
  cover('client', true, 'Сброс сцены…'); cover('bank', true, 'Сброс сцены…');
  try { NX.resetAll({ reload: false }); } catch (e) { console.error('[stage] resetAll', e); }
  try { if (NX.closeModal) NX.closeModal(); } catch (e) { /* ignore */ }
  await sleep(150);
  const token = Date.now().toString(36);
  loadFrame('client', token); loadFrame('bank', token);
  const ok = await waitFor(() => FR.client.loaded && FR.bank.loaded && bothReady(), 9000);
  S.prepping = false;
  cover('client', false); cover('bank', false);
  S.framesUp = bothReady();
  call('client', 'Stage.setPersona', ['mom'], { quiet: true });
  const sec = (perf() - t0) / 1000;
  let left = 0;
  try { left = NX.iocs.all().length + NX.inbox.all().length; } catch (e) { left = 0; }
  if (ok && !left) {
    setChip('chipScene', 'ok', 'Сцена готова', 'Очищено за ' + String(sec.toFixed(1)).replace('.', ',') + ' с');
    toast('Сцена готова', 'Оба экрана очищены и перезагружены за ' + String(sec.toFixed(1)).replace('.', ',') + ' с', 'ok', 'check');
  } else {
    setChip('chipScene', 'warn', 'Сцена: проверьте', ok ? 'После сброса остались данные' : 'Один из экранов загрузился не полностью');
    toast('Сцена подготовлена не полностью', ok ? 'В хранилище остались данные — нажмите R ещё раз' : 'Один из экранов не ответил — нажмите R ещё раз', 'warn');
  }
  ping();
  goStep(S.step > 0 ? 1 : 0, 0, { force: true });
}
let extResetAt = 0;
function onExternalReset() {
  if (S.prepping || Date.now() - extResetAt < 3000) return;
  extResetAt = Date.now();
  cancelAuto(true);
  closeDecoy(true);
  resetSession();
  FR.client.loaded = false; FR.bank.loaded = false;
  S.framesUp = false; S.pendingEnter = true;
  cover('client', true, 'Сцена сбрасывается…'); cover('bank', true, 'Сцена сбрасывается…');
  toast('Сцена сброшена', 'Сброс пришёл из кабинета или панели банка', 'info', 'reset');
  setTimeout(() => {
    // если экраны не перезагрузились сами — перезагрузить
    if (!FR.client.loaded) loadFrame('client', Date.now().toString(36) + 'c');
    if (!FR.bank.loaded) loadFrame('bank', Date.now().toString(36) + 'b');
  }, 2500);
  goStep(S.step > 0 ? 1 : 0, 0, { force: true, noEnter: true });
}


// побочные эффекты раздела при загрузке — main.js вызывает после проверки NX, в исходном порядке
function setupBus() {
  NX.bus.on(onBus);
  setInterval(ping, 3000);
}

export { ping, setChip, chipStates, updateLink, checkLlm, initVoices, checkScene, markUsed, prepareScene, setupBus };
