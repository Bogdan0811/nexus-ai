/* NEXUS AI · сцена — шаг 2: «Сыграйте мошенника» — пульт судьи, приманка (Claude или NX.DecoyEngine), автопилот судьи. */
import { NX, $, esc, FL, sleep, clamp, msTxt, mmss2, ic, waitFor, toast, CLIENT_NAME, IDLE_MS, ACC_KINDS } from './helpers.js';
import { S } from './state.js';
import { has, call, bothReady } from './frames.js';
import { setChip, checkLlm, markUsed } from './bus.js';
import { goStep, applyLayout, renderStepCard, setState } from './nav.js';
import { renderResult, renderMetrics } from './results.js';

/* ================= ШАГ 2: «СЫГРАЙТЕ МОШЕННИКА» ================= */
// Реплики приманки (офлайн-движок) и пост-фильтр — общий модуль assets/js/decoy-engine.js (NX.DecoyEngine):
// тот же код проверяет самопроверка bench.html (часть 3). Приманка играет Гульнару-апа, 63:
// тянет время и выспрашивает, куда переводить; сама никаких цифр и данных не называет.
// NX.DecoyEngine читается в setupDecoy() — main.js вызывает её после проверки NX, как раньше на этом месте
let DE, LINES, KZ_RE;
function filterReply(t) { return DE.filter(t, S.judge.replies || 0); }
let foundKey;
function decoyOffline(text, found) { return DE.reply(S.judge, text, found); }
async function llmDecoy(history) {
  if (FL.llmOff || !S.llm || !S.llm.ok || typeof fetch !== 'function') return null;
  let ctrl = null;
  try { ctrl = new AbortController(); } catch (e) { ctrl = null; }
  const timer = setTimeout(() => { try { if (ctrl) ctrl.abort(); } catch (e) { /* ignore */ } }, 5000);
  try {
    const r = await fetch(NX.llmEndpoint || 'api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ mode: 'decoy', messages: history.slice(-12).map((m) => ({ role: m.role, content: typeof NX.maskPII === 'function' ? NX.maskPII(String(m.content || '')) : m.content })) }) /* ПДн маскируются и в браузере, и на сервере */, signal: ctrl ? ctrl.signal : undefined });
    const j = await r.json().catch(() => ({}));
    if (r.ok && j && typeof j.reply === 'string' && j.reply.trim()) return { text: j.reply, filtered: !!j.filtered };
    NX.llmMarkDown((j && j.error) || 'http_' + r.status);
    S.llm = { ok: false, reason: 'request_failed' };
  } catch (e) {
    NX.llmMarkDown(e && e.name === 'AbortError' ? 'timeout' : 'network');
    S.llm = { ok: false, reason: e && e.name === 'AbortError' ? 'timeout' : 'network' };
  } finally { clearTimeout(timer); }
  setChip('chipLlm', 'warn', 'LLM: офлайн', 'Запрос к LLM не удался — приманка перешла на офлайн-движок, перепроверка через 30 с');
  setTimeout(() => checkLlm(true), 30000);
  updateJudgeUi();
  return null;
}

function setRibbon(kind) {
  const r = $('#phoneRibbon');
  if (!r) return;
  if (!kind) { r.classList.add('hidden'); return; }
  r.innerHTML = '<b>' + ic('shieldCheck', 14) + ' Звонок переадресован на номер-ловушку банка</b>Клиентка в безопасности — с мошенником говорит ИИ-приманка.';
  r.classList.remove('hidden');
}
function openDecoy() {
  if (!bothReady()) { setState('Ждём загрузку экранов…', 'warn'); waitFor(bothReady, 8000).then((ok) => { if (ok && S.step === 2) openDecoy(); }); return; }
  const J = S.judge;
  if (J.open) return;
  S.ran[2] = true; markUsed();
  const reopen = !!J.opened; // вернулись на шаг 2: продолжаем ту же сессию ловушки
  // клиентка кладёт трубку: звонок уходит на номер-ловушку
  call('client', 'Shield.stop', ['Клиентка положила трубку — звонок переадресован на номер-ловушку банка'], { quiet: true });
  NX.bus.emit('call_state', { active: false, source: 'stage', client: CLIENT_NAME });
  J.open = true; J.opened = true; J.idleAt = Date.now();
  if (!J.t0) J.t0 = Date.now();
  else if (J.t1) J.t0 += Date.now() - J.t1; // время вне шага 2 не считается временем сессии
  J.t1 = 0;
  J.mode =has('client', 'Decoy.startInteractive') ? 'client' : 'console';
  if (J.mode === 'client') {
    call('client', 'Stage.goto', ['decoy']);
    if (!reopen) call('client', 'Decoy.startInteractive');
    setState('Пульт мошенника — в телефоне: судья пишет или говорит реплики там.', '', 2);
  } else {
    call('client', 'Stage.goto', ['overview'], { quiet: true });
    NX.bus.emit('decoy_start', { client: CLIENT_NAME, source: 'stage' });
    if (!reopen) addMsg('decoy', LINES.ru.open[0], null, null);
    setState(S.iocs.length ? 'Реквизит уже в стоп-листе. Space — дальше, к банку.' : 'Судья, вы — мошенник: просто начните печатать (или M — говорить). Представьтесь, попросите код, назовите свой счёт или номер. Молчание &gt; 20 с — автопилот.', S.iocs.length ? 'ok' : '', 2);
  }
  setRibbon('decoy');
  if (J.timer) clearInterval(J.timer);
  J.timer = setInterval(judgeTick, 1000);
  applyLayout();
  renderStepCard();
  updateJudgeUi();
  renderMetrics();
  // поле реплики НЕ фокусируется само: иначе горячие клавиши J / M / A / R / цифры печатались бы в него.
  // Фокус — по клику в поле или по первой печатной клавише (см. onKey → forwardToJudge).
}
function closeDecoy(silent) {
  const J = S.judge;
  if (!J || !J.open) return;
  J.open = false;
  J.t1 = Date.now(); // реальное время сессии замораживается на закрытии
  J.apToken++; J.apRunning = false;
  stopMic(true);
  if (J.timer) { clearInterval(J.timer); J.timer = null; }
  const ap = $('#judgeAp'); if (ap) ap.classList.add('hidden');
  const inp = $('#judgeInput'); if (inp) inp.value = '';
  try { if (NX.tts) NX.tts.cancel(); else if (window.speechSynthesis) window.speechSynthesis.cancel(); } catch (e) { /* ignore */ }
  if (J.mode === 'console') NX.bus.emit('decoy_end', { client: CLIENT_NAME, source: 'stage', iocs: S.iocs.length, durationMs: J.t1 - J.t0, lines: J.lines });
  else call('client', 'Decoy.stop', [], { quiet: true });
  if (!silent) updateJudgeUi();
}
function judgeTick() {
  const J = S.judge;
  if (!J.open) return;
  const t = $('#judgeTimer'); if (t) t.textContent = mmss2(Date.now() - J.t0);
  const eq = $('#judgeEquiv');
  const replicas = J.lines + J.replies;
  if (eq) eq.textContent = replicas ? NX.countOf(replicas, ['реплика', 'реплики', 'реплик']) + ' · ≈ ' + Math.max(1, Math.round(replicas * 25 / 60)) + ' мин голосом (оценка: 25 с/реплику)' : '';
  const ap = $('#judgeAp');
  const idle = Date.now() - J.idleAt;
  const inp = $('#judgeInput');
  const typing = inp && inp.value.trim().length > 0;
  if (S.step === 2 && !J.apRunning && !S.iocs.length && !typing && !J.recOn) {
    const left = IDLE_MS - idle;
    if (left <= 0) startJudgeAuto('idle');
    else if (ap && left <= 12000) { ap.classList.remove('hidden'); ap.innerHTML = 'Судья молчит — автопилот через <b>' + Math.ceil(left / 1000) + '</b> с · J — сразу'; }
    else if (ap) ap.classList.add('hidden');
  } else if (ap && !J.apRunning) ap.classList.add('hidden');
  renderMetrics();
}
function hlScam(text, found) {
  let h = esc(text);
  (found || []).forEach((f) => { const r = esc(f.raw || f.value); if (r && h.indexOf(r) >= 0) h = h.split(r).join('<mark>' + r + '</mark>'); });
  return h;
}
function addMsg(who, text, found, engine, auto) {
  const log = $('#judgeLog');
  if (!log) return null;
  const el = document.createElement('div');
  el.className = 'st-msg ' + (who === 'scam' ? 'scam' : 'decoy');
  const head = who === 'scam' ? 'Мошенник' + (auto ? ' · автопилот' : ' · судья') : 'Гульнара-апа · приманка';
  el.innerHTML = '<div class="who">' + esc(head) + (engine ? '<span class="st-eng">' + esc(engine) + '</span>' : '') + '</div>' + (who === 'scam' ? hlScam(text, found) : esc(text));
  log.appendChild(el);
  log.scrollTop = log.scrollHeight;
  return el;
}
function addSys(html) {
  const log = $('#judgeLog');
  if (!log) return null;
  const el = document.createElement('div');
  el.className = 'st-msg sys';
  el.innerHTML = html;
  log.appendChild(el);
  log.scrollTop = log.scrollHeight;
  return el;
}
function addTyping() {
  const log = $('#judgeLog');
  if (!log) return { remove() {} };
  const el = document.createElement('div');
  el.className = 'st-msg decoy';
  el.innerHTML = '<span class="st-typing"><i></i><i></i><i></i></span>';
  log.appendChild(el);
  log.scrollTop = log.scrollHeight;
  return { remove() { if (el.parentNode) el.parentNode.removeChild(el); } };
}
const stBadge = (st) => '<span class="st-ioc-status ' + esc(st || 'suspected') + '">' + esc(NX.iocs.label(st || 'suspected')) + '</span>';
const iocKey = (r) => r.kind + ':' + r.value;
function trackIoc(rec, lineNo, seen, source) {
  const key = iocKey(rec);
  let t = S.iocs.find((x) => x.key === key);
  if (!t) {
    t = { key, id: rec.id, kind: rec.kind, value: rec.value, raw: rec.raw || rec.matched || rec.value, status: rec.status || 'suspected', t0: Date.now(), lineNo: lineNo || null, seen: !!seen, source: source || 'Робот-приманка', latency: null, stEls: [], latEls: [], quote: rec.quote || '' };
    S.iocs.push(t);
  } else t.status = rec.status || t.status;
  return t;
}
function judgeSend(raw, o) {
  const opts = o || {};
  const J = S.judge;
  const text = String(raw || '').replace(/\s+/g, ' ').trim().slice(0, 400);
  if (!text) return Promise.resolve();
  if (!J.open) openDecoy();
  if (J.mode !== 'console') return Promise.resolve();
  if (!opts.auto && J.apRunning) stopJudgeAuto(false);
  J.idleAt = Date.now();
  J.lines++;
  const lineNo = J.lines;
  let found = [];
  try { found = NX.extractIocs(text) || []; } catch (e) { found = []; }
  addMsg('scam', text, found, null, opts.auto);
  if (found.length) pushIocs(found, text, lineNo, !!opts.auto);
  J.chain = J.chain.then(() => decoyRespond(J, text, found)).catch((e) => { console.error('[stage] decoy', e); });
  renderMetrics();
  return J.chain;
}
function pushIocs(found, text, lineNo, auto) {
  // снимок до добавления: какие источники и статус уже были у реквизита (для честной подписи «второй источник»)
  const before = {};
  found.forEach((f) => {
    const key = foundKey(f);
    let rec = null;
    try { rec = NX.iocs.find(f.kind, key.slice(f.kind.length + 1)); } catch (e) { rec = null; }
    if (rec) before[key] = { sources: (rec.sources || [rec.source]).filter(Boolean), status: statusOf(rec) };
  });
  let res = [];
  try { res = NX.iocs.add(found, 'Робот-приманка', { client: CLIENT_NAME, session: S.runId, quote: text.slice(0, 180), via: 'stage' }) || []; } catch (e) { console.error('[stage] iocs.add', e); res = []; }
  const seen = (res && res.seen) || [];
  const seenNote = (r) => {
    const b = before[r.kind + ':' + r.value];
    const by = String(r.seenBy || 'Робот-приманка');
    const prevSrc = b ? b.sources : [];
    const list = esc(prevSrc.join(', ') || 'стоп-лист');
    if (prevSrc.indexOf(by) >= 0) return 'повтор того же реквизита — тот же источник, статус не меняется';
    const stNow = statusOf(r);
    if (b && b.status === 'suspected' && (stNow === 'corroborated' || stNow === 'confirmed')) return 'уже был в стоп-листе (' + list + ') — второй независимый источник, статус: «' + esc(NX.iocs.label(stNow)) + '»';
    return 'уже был в стоп-листе (' + list + ') — источник добавлен, статус не меняется (тот же инцидент или нужен независимый источник)';
  };
  const list = res.map((r) => ({ r, seen: false })).concat(seen.map((r) => ({ r, seen: true })));
  if (!list.length) return;
  if (S.metrics.linesToIoc == null) S.metrics.linesToIoc = lineNo;
  list.forEach((x) => {
    const t = trackIoc(x.r, lineNo, x.seen, 'Робот-приманка');
    if (t.auto == null) t.auto = !!auto;
    const el = addSys('<div class="st-ioc">' + ic('dna', 14) + '<b>' + esc(NX.IOC_KIND[t.kind] || t.kind) + ' → стоп-лист банка:</b> <span class="v">' + esc(t.raw) + '</span> <span data-st></span></div>' +
      '<div class="st-sub" data-lat>' + (x.seen ? seenNote(x.r) : 'доставка в банк…') + '</div>');
    if (el) {
      const stEl = el.querySelector('[data-st]'), latEl = el.querySelector('[data-lat]');
      if (stEl) { stEl.innerHTML = stBadge(t.status); t.stEls.push(stEl); }
      if (latEl && !x.seen) t.latEls.push(latEl);
    }
  });
  const ap = $('#judgeAp'); if (ap && !S.judge.apRunning) ap.classList.add('hidden');
  renderStepCard();
  setState('Реквизит получен на ' + lineNo + '-й реплике и уже в стоп-листе банка. Space — дальше, к банку.', 'ok');
  renderMetrics();
}
async function decoyRespond(J, text, found) {
  if (!J.open || S.judge !== J) return; // сцену сбросили или ловушку закрыли
  J.history.push({ role: 'user', content: text });
  const offline = decoyOffline(text, found);
  const typing = addTyping();
  const minDelay = sleep(650 + Math.min(900, text.length * 6));
  let reply = null, engine = 'офлайн-движок';
  if (S.llm && S.llm.ok && !FL.llmOff) {
    const r = await Promise.race([llmDecoy(J.history), sleep(5000).then(() => null)]);
    if (r && r.text) { reply = r.text; const nm = /gemini/i.test((S.llm && S.llm.model) || '') ? 'Gemini' : 'Claude'; engine = r.filtered ? nm + ' · пост-фильтр' : nm; }
  }
  await minDelay;
  typing.remove();
  if (!J.open || S.judge !== J) return;
  if (!reply) reply = offline;
  const clean = filterReply(reply);
  if (clean !== String(reply).trim() && /^(Claude|Gemini)$/.test(engine)) engine = engine + ' · пост-фильтр';
  addMsg('decoy', clean, null, engine);
  J.history.push({ role: 'assistant', content: clean });
  J.replies++;
  speak(clean);
  renderMetrics();
}
function speak(text) {
  const J = S.judge;
  if (!J.voice) return;
  if (NX.tts) { NX.tts.speak(text, { role: 'granny', lang: KZ_RE.test(text) ? 'kz' : 'ru' }); return; }
  const kz = KZ_RE.test(text);
  const v = kz ? (S.kkVoice || S.ruVoice) : S.ruVoice;
  if (!v) return;
  try {
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.voice = v; u.lang = v.lang; u.rate = 0.9; u.pitch = 1;
    window.speechSynthesis.speak(u);
  } catch (e) { /* без озвучки */ }
}

// автопилот мошенника: синтетический IBAN с корректной контрольной суммой и вымышленным кодом банка
function mod97(s) {
  let rem = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    const v = c >= 65 ? String(c - 55) : s.charAt(i);
    for (let j = 0; j < v.length; j++) rem = (rem * 10 + (v.charCodeAt(j) - 48)) % 97;
  }
  return rem;
}
function makeIban() {
  let d = '';
  for (let i = 0; i < 12; i++) d += String(Math.floor(Math.random() * 10));
  const bban = '9KZT' + d;
  const chk = 98 - mod97(bban + 'KZ00');
  const iban = 'KZ' + NX.pad(chk) + bban;
  return iban.replace(/(.{4})/g, '$1 ').trim();
}
function apLines() {
  const J = S.judge;
  if (!J.apIban) J.apIban = makeIban();
  return [
    'Здравствуйте, это служба безопасности банка. По вашему счёту подозрительная операция, деньги нужно срочно защитить.',
    'Сейчас придёт код из SMS — продиктуйте его, чтобы мы отменили операцию.',
    'Тогда переведите сбережения на защищённый счёт ' + J.apIban + '. Он оформлен на вас.',
    'Получатель — наш сотрудник Данияр, он всё оформит. Только быстрее, времени мало!',
  ];
}
async function typeInto(text, tok) {
  const inp = $('#judgeInput');
  if (!inp) return;
  const per = clamp(1200 / Math.max(1, text.length), 8, 28);
  for (let i = 1; i <= text.length; i += 2) {
    if (tok !== S.judge.apToken) return;
    inp.value = text.slice(0, i);
    await sleep(per * 2);
  }
  inp.value = '';
}
async function startJudgeAuto(why) {
  const J = S.judge;
  if (!J.open) openDecoy();
  if (J.apRunning || !J.open) return;
  if (J.mode === 'client') {
    if (has('client', 'Decoy.startAuto')) call('client', 'Decoy.startAuto');
    else if (has('client', 'Decoy.start')) call('client', 'Decoy.start');
    J.apRunning = true;
    updateJudgeUi();
    return;
  }
  J.apRunning = true;
  const tok = ++J.apToken;
  updateJudgeUi(); renderStepCard();
  if (why === 'idle') toast('Автопилот мошенника', 'Судья молчит 20 с — реплики идут по сценарию. J или своя реплика — остановить', 'info', 'play');
  const lines = apLines();
  for (let i = J.apIdx; i < lines.length; i++) {
    if (tok !== J.apToken || !J.open) return;
    await typeInto(lines[i], tok);
    if (tok !== J.apToken || !J.open) return;
    J.apIdx = i + 1;
    await judgeSend(lines[i], { auto: true });
    await sleep(1100);
  }
  if (tok === J.apToken) { J.apRunning = false; updateJudgeUi(); renderStepCard(); }
}
function stopJudgeAuto(notify) {
  const J = S.judge;
  if (!J.apRunning) return;
  J.apToken++; J.apRunning = false;
  const inp = $('#judgeInput'); if (inp && notify !== false) inp.value = '';
  J.idleAt = Date.now();
  if (J.mode === 'client') call('client', 'Decoy.stop', [], { quiet: true });
  updateJudgeUi(); renderStepCard();
  if (notify) toast('Автопилот мошенника выключен', 'Говорит судья', 'info');
}
function toggleJudgeAuto() {
  if (S.step !== 2) goStep(2);
  if (S.judge.apRunning) stopJudgeAuto(true); else startJudgeAuto('key');
}
function sendFromInput() {
  const inp = $('#judgeInput');
  if (!inp) return;
  const v = inp.value;
  inp.value = '';
  judgeSend(v);
}

// микрофон судьи (Web Speech): ошибки сети/устройства — тост и стоп; перезапуск с backoff, не больше 5 попыток
function toggleMic() {
  if (S.step !== 2) goStep(2);
  const J = S.judge;
  if (J.mode === 'client') { toast('Микрофон — в телефоне', 'Пульт мошенника открыт в кабинете клиентки', 'info'); return; }
  if (J.recOn) { stopMic(false); return; }
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) { toast('Распознавание речи недоступно', 'Откройте сцену в Chrome или Edge; реплики можно печатать', 'warn', 'mic'); return; }
  if (window.isSecureContext === false) { toast('Микрофону нужен https или localhost', 'Запустите через serve.ps1 или деплой; реплики можно печатать', 'warn', 'mic'); return; }
  if (!J.open) openDecoy();
  J.recOn = true; J.recFails = 0;
  startRec();
}
function startRec() {
  const J = S.judge;
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR || !J.recOn) return;
  let rec;
  try { rec = new SR(); } catch (e) { stopMic(true); toast('Не удалось включить микрофон', String(e && e.message || ''), 'warn', 'mic'); return; }
  rec.lang = J.lang === 'kz' ? 'kk-KZ' : 'ru-RU';
  rec.continuous = true; rec.interimResults = true;
  rec.onresult = (e) => {
    if (J.rec !== rec) return;
    try { if (NX.tts ? NX.tts.speaking() : (window.speechSynthesis && window.speechSynthesis.speaking)) return; } catch (er) { /* ignore */ }
    J.recFails = 0;
    J.idleAt = Date.now();
    let interim = '';
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const t = String(e.results[i][0].transcript || '').trim();
      if (!t) continue;
      if (e.results[i].isFinal) { const inp = $('#judgeInput'); if (inp) inp.value = ''; judgeSend(t.charAt(0).toUpperCase() + t.slice(1)); }
      else interim += t + ' ';
    }
    if (interim) { const inp = $('#judgeInput'); if (inp) inp.value = interim.trim(); }
  };
  rec.onerror = (e) => {
    const er = e && e.error;
    if (er === 'not-allowed' || er === 'service-not-allowed') { stopMic(true); toast('Нет доступа к микрофону', 'Разрешите микрофон для сайта (нужен https или localhost)', 'warn', 'mic'); }
    else if (er === 'network') { stopMic(true); toast('Распознаванию речи нужен интернет', 'Судья может печатать реплики — приманка ответит офлайн', 'warn', 'mic'); }
    else if (er === 'audio-capture') { stopMic(true); toast('Микрофон не найден', 'Проверьте подключение микрофона или печатайте реплики', 'warn', 'mic'); }
    else if (er === 'language-not-supported') { stopMic(true); toast('Язык распознавания не поддерживается', 'Переключите RU / KZ', 'warn', 'mic'); }
  };
  rec.onend = () => {
    if (!J.recOn || J.rec !== rec) return;
    J.recFails++;
    if (J.recFails > 5) { stopMic(true); toast('Микрофон остановлен', 'Распознавание несколько раз прервалось — печатайте реплики', 'warn', 'mic'); return; }
    const delay = Math.min(2000, 500 * J.recFails);
    setTimeout(() => { if (J.recOn && J.rec === rec) startRec(); }, delay);
  };
  J.rec = rec;
  try { rec.start(); } catch (e) { stopMic(true); toast('Не удалось включить микрофон', 'Повторите или печатайте реплики', 'warn', 'mic'); return; }
  updateJudgeUi();
}
function stopMic(silent) {
  const J = S.judge;
  if (!J) return;
  const was = J.recOn;
  J.recOn = false;
  const r = J.rec; J.rec = null;
  if (r) { try { r.onend = null; r.onresult = null; r.stop(); } catch (e) { /* ignore */ } }
  if (was && !silent) toast('Микрофон выключен', '', 'info', 'mic');
  updateJudgeUi();
}
function updateJudgeUi() {
  const J = S.judge;
  if (!J) return;
  const mic = $('#judgeMic'); if (mic) { mic.classList.toggle('on', !!J.recOn); mic.textContent = J.recOn ? 'Слушаю… нажмите, чтобы выключить' : 'Говорить голосом · M'; }
  const lang = $('#judgeLang'); if (lang) lang.textContent = J.lang === 'kz' ? 'KZ' : 'RU';
  const auto = $('#judgeAuto'); if (auto) { auto.classList.toggle('on', !!J.apRunning); auto.textContent = J.apRunning ? 'Стоп автопилот · J' : 'Автопилот · J'; }
  const vb = $('#judgeVoice'); if (vb) { vb.classList.toggle('on', !!J.voice); vb.textContent = J.voice ? 'Озвучка вкл.' : 'Без озвучки'; vb.disabled = !S.ruVoice; vb.title = S.ruVoice ? 'Озвучивать реплики приманки' : 'Нет русского голоса — только текст'; }
  const eng = $('#judgeEngine');
  if (eng) eng.textContent = 'Движок приманки: ' + (S.llm && S.llm.ok && !FL.llmOff ? (/gemini/i.test(S.llm.model || '') ? 'Gemini' : 'Claude') + ' (LLM) + пост-фильтр цифр' : 'офлайн (детерминированный)');
  const ap = $('#judgeAp');
  if (ap && J.apRunning) { ap.classList.remove('hidden'); ap.innerHTML = 'Автопилот: реплики мошенника по сценарию · J или своя реплика — стоп'; }
}

/* внешние реквизиты (из Защиты звонка / интерактива в телефоне) и статусы */
function onIocExternal(p, msg, seen) {
  const items = (p && p.items) || [];
  if (!items.length) return;
  const src = String(p.source || '');
  if (S.step === 2 && S.judge.open && S.judge.mode === 'client' && /decoy/i.test(src)) {
    items.forEach((r) => trackIoc(r, null, seen, src));
    setState('Реквизит из ловушки уже в стоп-листе банка. Space — дальше, к банку.', 'ok', 2);
    renderStepCard(); renderMetrics();
  }
}
function onIocReceived(p) {
  const lat = Number(p.latencyMs);
  if (!isFinite(lat)) return;
  const items = p.items || [];
  let mine = false;
  items.forEach((b) => {
    const t = S.iocs.find((x) => x.kind === b.kind && x.value === b.value);
    if (t && t.latency == null) {
      mine = true;
      t.latency = lat;
      t.latEls.forEach((el) => { el.textContent = 'доставлен в банк за ' + msTxt(lat) + ' (' + (p.transport || 'шина') + '; в проде Kafka, SLA < 1 с)'; });
    }
  });
  if (mine || S.metrics.iocLat == null) { S.metrics.iocLat = lat; S.metrics.iocLatSrc = String(p.transport || ''); }
  renderMetrics();
}
function onIocUpdate(p) {
  const it = p && p.item;
  if (!it || !it.kind) return;
  const t = S.iocs.find((x) => x.kind === it.kind && x.value === it.value);
  let st = it.status;
  try { st = NX.iocs.status(it.kind, it.value) || it.status; } catch (e) { st = it.status; }
  if (t) { t.status = st; t.stEls.forEach((el) => { el.innerHTML = stBadge(st); }); }
  if (S.bankFocus && S.bankFocus.key === it.kind + ':' + it.value) {
    S.bankFocus.status = st;
    if (st === 'corroborated' || st === 'confirmed') setState('Статус реквизита: «' + esc(NX.iocs.label(st)) + '». Перевод на него теперь удерживается для проверки.' + (st === 'corroborated' ? ' В демо история счёта в графе сгенерирована, в проде — реальные операции.' : ''), 'ok', 3);
    renderStepCard(); renderResult();
  }
}
function statusOf(t) { try { return NX.iocs.status(t.kind, t.value) || t.status || null; } catch (e) { return t.status || null; } }
function pickTarget() {
  const mine = S.iocs.filter((t) => ACC_KINDS.indexOf(t.kind) >= 0);
  if (mine.length) return mine[0];
  if (S.iocs.length) return S.iocs[0];
  let list = [];
  try { list = NX.iocs.active(); } catch (e) { list = []; }
  const acc = list.filter((r) => ACC_KINDS.indexOf(r.kind) >= 0);
  const fromDecoy = acc.find((r) => (r.sources || [r.source]).some((s) => /decoy/i.test(String(s || ''))));
  const r = fromDecoy || acc[0] || list[0];
  if (r) return { key: iocKey(r), kind: r.kind, value: r.value, raw: r.raw || r.value, status: r.status, quote: r.quote || '', origin: originOf(r.sources || [r.source]), stEls: [], latEls: [] };
  const b = call('bank', 'BankStage.latestIoc', [], { quiet: true });
  if (b && b.kind) return { key: b.kind + ':' + b.value, kind: b.kind, value: b.value, raw: b.raw || b.value, status: b.status, origin: originOf(b.sources || [b.source]), stEls: [], latEls: [] };
  return null;
}
// откуда реквизит: 'decoy' — звонок-ловушка, 'shield' — Защита звонка клиентке, 'list' — прочий стоп-лист
function originOf(sources) {
  const s = (sources || []).map((x) => String(x || ''));
  if (s.some((x) => /decoy|ловушк/i.test(x))) return 'decoy';
  if (s.some((x) => /защита звонка|shield/i.test(x))) return 'shield';
  return 'list';
}
function originTxt(t) {
  const o = t && (t.origin || (t.source ? originOf([t.source]) : 'decoy'));
  return o === 'decoy' ? 'из звонка-ловушки' : o === 'shield' ? 'из звонка клиентке (Защита звонка)' : 'из стоп-листа';
}


// побочные эффекты раздела при загрузке — main.js вызывает после проверки NX, в исходном порядке
function setupDecoy() {
  DE = NX.DecoyEngine;
  LINES = DE.LINES;
  KZ_RE = DE.KZ_RE;
  foundKey = DE.foundKey;
}

export { setRibbon, openDecoy, closeDecoy, stBadge, startJudgeAuto, stopJudgeAuto, toggleJudgeAuto, sendFromInput,
  toggleMic, startRec, stopMic, updateJudgeUi, onIocExternal, onIocReceived, onIocUpdate, statusOf, pickTarget,
  originTxt, setupDecoy };
