/* NEXUS AI · сцена — два iframe (кабинет клиента и панель банка): загрузка, масштаб, вызовы NX.* внутри экранов. */
import { $, FL, NO_INJECT, clamp, MQ, isMobile, waitFor, toast, errToast, PHONE_VW, BANK_VW } from './helpers.js';
import { S } from './state.js';
import { checkScene } from './bus.js';
import { enterStep, applyLayout } from './nav.js';
import { onKey } from './input.js';

/* ---------------- iframe ---------------- */
const FR = {
  client: { el: $('#frClient'), host: $('#hostClient'), cover: $('#coverClient'), dot: $('#dotClient'), file: 'client.html', hash: 'shield', vw: PHONE_VW, name: 'кабинет клиента', loaded: false, ready: false, lastPong: 0, token: '', scale: 1 },
  bank: { el: $('#frBank'), host: $('#hostBank'), cover: $('#coverBank'), dot: $('#dotBank'), file: 'bank.html', hash: 'overview', vw: BANK_VW, name: 'панель банка', loaded: false, ready: false, lastPong: 0, token: '', scale: 1 },
};
function frameUrl(k, token) {
  const f = FR[k];
  const q = ['embed=1'];
  if (k === 'client') q.push('persona=mom');
  if (FL.llmOff) q.push('llm=off');
  if (FL.present) q.push('present=1');
  if (token) q.push('_r=' + token);
  return f.file + '?' + q.join('&') + '#' + f.hash;
}
function win(k) { try { return FR[k].el ? FR[k].el.contentWindow : null; } catch (e) { return null; } }
function fnx(k) { const w = win(k); try { return w && w.NX ? w.NX : null; } catch (e) { return null; } }
function fdoc(k) { try { return FR[k].el ? FR[k].el.contentDocument : null; } catch (e) { return null; } }
function api(k, path) {
  const nx = fnx(k);
  if (!nx) return null;
  const parts = path.split('.');
  let ctx = nx, cur = nx;
  for (let i = 0; i < parts.length; i++) {
    ctx = cur;
    try { cur = cur != null ? cur[parts[i]] : undefined; } catch (e) { cur = undefined; }
  }
  return typeof cur === 'function' ? { fn: cur, ctx } : null;
}
const has = (k, path) => !!api(k, path);
const warned = {};
function missing(k, path) {
  const label = (k === 'client' ? 'Кабинет' : 'Банк') + ': NX.' + path;
  if (warned[label]) return;
  warned[label] = 1;
  if (!fnx(k)) toast((k === 'client' ? 'Кабинет клиента' : 'Панель банка') + ' ещё загружается', 'Действие «' + path + '» пропущено — повторите через пару секунд', 'warn', 'clock');
  else toast('Функция недоступна', label + ' — шаг продолжается без неё', 'warn', 'info');
  if (!fnx(k)) setTimeout(() => { delete warned[label]; }, 4000);
}
function call(k, path, args, opts) {
  const a = api(k, path);
  if (!a) { if (!(opts && opts.quiet)) missing(k, path); return undefined; }
  try {
    const r = a.fn.apply(a.ctx, args || []);
    if (r && typeof r.then === 'function' && typeof r.catch === 'function') r.catch((e) => { console.error('[stage] ' + path, e); errToast('Сбой в ' + FR[k].name + ' перехвачен'); });
    return r;
  } catch (e) {
    console.error('[stage] ' + k + ' NX.' + path, e);
    errToast('Сбой в ' + FR[k].name + ' перехвачен', 'NX.' + path + ' — демо продолжается');
    return undefined;
  }
}
function frameReady(k) {
  const nx = fnx(k);
  if (!nx) return false;
  if (k === 'client') { try { return !!(nx.Stage && typeof nx.Stage.status === 'function' && nx.Stage.status().ready); } catch (e) { return false; } }
  return !!(nx.BankStage || nx.page === 'bank');
}
const bothReady = () => frameReady('client') && frameReady('bank');

// подключить stage.css и классы в документ iframe, перехват клавиш и ошибок
function prepFrame(k) {
  const d = fdoc(k);
  if (!d || !d.documentElement || !d.head) return false;
  let href = '';
  try { href = d.location.href; } catch (e) { return false; }
  if (!href || href === 'about:blank') return false;
  const de = d.documentElement;
  // мобильная сцена: банк показывает собственную мобильную раскладку (см. stage.css, раздел 2)
  const mob = isMobile();
  if (de.classList.contains('nx-stage-mobile') !== mob) de.classList.toggle('nx-stage-mobile', mob);
  if (de.classList.contains('nx-stage-frame')) return true;
  de.classList.add('nx-stage-frame', 'nx-stage-' + k);
  if (!NO_INJECT && !d.querySelector('link[data-nx-stage]')) {
    const l = d.createElement('link');
    l.rel = 'stylesheet'; l.href = 'assets/css/stage.css'; l.setAttribute('data-nx-stage', '1');
    d.head.appendChild(l);
  }
  try { d.addEventListener('keydown', (e) => onKey(e, k)); } catch (e) { /* ignore */ }
  try { win(k).addEventListener('error', (ev) => { if (ev && ev.message && ev.message !== 'Script error.') { console.warn('[stage] ошибка в ' + FR[k].name + ': ' + ev.message + ' (' + String(ev.filename || '').split('/').pop() + ':' + ev.lineno + ')'); errToast('Сбой в ' + FR[k].name + ' перехвачен'); } }); } catch (e) { /* ignore */ }
  return true;
}

function fitFrame(k) {
  const f = FR[k];
  if (!f.host || !f.el) return;
  const W = f.host.clientWidth, H = f.host.clientHeight;
  if (!W || !H) return;
  // ПК: телефон — виртуальные 360 px, банк — не уже 920 px; мобильный: оба экрана по ширине панели (не уже 360 px)
  const s = isMobile() ? W / Math.max(W, 360) : k === 'client' ? W / f.vw : Math.min(1, W / f.vw);
  f.scale = s;
  f.el.style.width = Math.round(W / s) + 'px';
  f.el.style.height = Math.round(H / s) + 'px';
  f.el.style.transform = 'scale(' + s.toFixed(4) + ')';
}
function fitAll() { fitFrame('client'); fitFrame('bank'); }
function layoutScale() {
  const w = window.innerWidth || 1366, h = window.innerHeight || 768;
  const root = document.documentElement;
  if (isMobile()) {
    // мобильная сцена: обычный rem, раскладка — в stage.css
    root.style.setProperty('--stage-scale', '1');
    fitAll();
    setTimeout(fitAll, 400);
    return;
  }
  const s = clamp(Math.min(w / 1366, h / 768), 0.72, 1.35);
  root.style.setProperty('--stage-scale', s.toFixed(3));
  const rem = 16 * s * (FL.present ? 17 / 16 : 1);
  const grid = $('#stGrid');
  const gh = grid ? grid.clientHeight : h - 3.6 * rem;
  const shellH = gh - 2 * 0.7 * rem - 1.6 * rem;
  const pw = clamp(Math.round(shellH * 0.5), 230, 440);
  root.style.setProperty('--phone-w', Math.min(pw, Math.max(230, Math.floor(w * 0.3))) + 'px');
  fitAll();
  setTimeout(fitAll, 400); // после анимации колонок
}
function onMqChange() { prepFrame('client'); prepFrame('bank'); applyLayout(); layoutScale(); }

function cover(k, on, text) {
  const c = FR[k].cover;
  if (!c) return;
  if (text) { const sp = c.querySelector('span'); if (sp) sp.textContent = text; }
  c.classList.toggle('off', !on);
}
function loadFrame(k, token) {
  const f = FR[k];
  f.loaded = false; f.ready = false; f.token = token || '';
  cover(k, true, k === 'client' ? 'Загрузка кабинета…' : 'Загрузка панели банка…');
  f.el.src = frameUrl(k, token);
}
function onFrameUp(k) {
  if (S.prepping) return;
  if (k === 'client') call('client', 'Stage.setPersona', ['mom'], { quiet: true });
  if (bothReady()) {
    const first = !S.framesUp;
    S.framesUp = true;
    if (S.pendingEnter) { S.pendingEnter = false; enterStep(S.step); }
    if (first) checkScene();
  } else S.pendingEnter = true;
}


// побочные эффекты раздела при загрузке — main.js вызывает после проверки NX, в исходном порядке
function setupFrames() {
  setInterval(() => { prepFrame('client'); prepFrame('bank'); }, 120);
  window.addEventListener('resize', layoutScale);
  if (MQ) { try { MQ.addEventListener('change', onMqChange); } catch (e) { try { MQ.addListener(onMqChange); } catch (er) { /* ignore */ } } }
  if (window.ResizeObserver) {
    try { const ro = new ResizeObserver(fitAll); ro.observe(FR.client.host); ro.observe(FR.bank.host); } catch (e) { /* ignore */ }
  }
  ['client', 'bank'].forEach((k) => {
    const f = FR[k];
    if (!f.el) return;
    f.el.addEventListener('load', () => {
      let href = '';
      try { href = f.el.contentWindow.location.href; } catch (e) { href = ''; }
      if (f.token && href.indexOf('_r=' + f.token) < 0) return; // промежуточная загрузка до нашей
      f.token = '';
      f.loaded = true;
      prepFrame(k);
      fitFrame(k);
      if (!S.prepping) cover(k, false);
      waitFor(() => frameReady(k), 6000).then(() => onFrameUp(k));
    });
  });
}

export { FR, win, fnx, fdoc, has, missing, call, bothReady, fitAll, layoutScale, cover, loadFrame, setupFrames };
