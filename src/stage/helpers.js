/* NEXUS AI · сцена — помощники сцены: NX, $, форматирование, тосты, константы демо (клиентка, второй клиент, ширины экранов). */

const NX = window.NX;

/* ---------------- помощники ---------------- */
const $ = (s, r) => (r || document).querySelector(s);
const esc = (v) => NX.esc(v);
// без NX (core.js не загрузился) модуль загружается без ошибки — сообщение покажет main.js
const FL = (NX && NX.flags) || {};
const qp = (k) => { try { return NX.params ? NX.params.get(k) : null; } catch (e) { return null; } };
const NO_INJECT = qp('inject') === '0';
const perf = () => (window.performance && performance.now ? performance.now() : Date.now());
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const secTxt = (ms) => (Math.round(Math.abs(ms) / 100) / 10).toFixed(1).replace('.', ',') + ' с';
const msTxt = (ms) => (ms < 1 ? '< 1' : String(Math.round(ms))) + ' мс';
const mmss = (ms) => { const s = Math.max(0, Math.round((Number(ms) || 0) / 1000)); return Math.floor(s / 60) + ':' + NX.pad(s % 60); };
const mmss2 = (ms) => { const s = Math.max(0, Math.floor((Number(ms) || 0) / 1000)); return NX.pad(Math.floor(s / 60)) + ':' + NX.pad(s % 60); };
const ic = (name, size) => NX.icon(name, '', size || 16);
// якорь (в наборе NX.icon его нет)
const anchorIc = (size) => '<svg width="' + (size || 16) + '" height="' + (size || 16) + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="5" r="2.2"/><path d="M12 7.2V21M8 11h8M4.5 13.5A7.5 7.5 0 0 0 12 21a7.5 7.5 0 0 0 7.5-7.5M4.5 13.5l-1.5 1.5M19.5 13.5l1.5 1.5"/></svg>';
const MQ = window.matchMedia ? window.matchMedia('(max-width: 900px)') : null;
const isMobile = () => !!(MQ && MQ.matches);
function waitFor(fn, ms, step) {
  const t0 = Date.now();
  return new Promise((resolve) => {
    const tick = () => {
      let ok = false;
      try { ok = !!fn(); } catch (e) { ok = false; }
      if (ok) return resolve(true);
      if (Date.now() - t0 >= ms) return resolve(false);
      setTimeout(tick, step || 120);
    };
    tick();
  });
}
function toast(title, text, kind, icon) { try { return NX.toast(title, text || '', kind || 'info', icon); } catch (e) { return null; } }
let lastErr = 0;
function errToast(title, text) {
  const now = Date.now();
  if (now - lastErr < 6000) return;
  lastErr = now;
  toast(title, text || 'Ошибка перехвачена, демо продолжается. Подробности — в консоли.', 'warn', 'alert');
}

const CLIENT_NAME = 'Гульнара Сапарова';
const CLIENT_LABEL = 'Гульнара-апа, 63';
const GUARDIAN = 'Айгерим'; // дочь, доверенное лицо (статья 5 конституции)
const SECOND = { amount: 380000, client: 'Сауле Д., 67 · Шымкент', city: 'Шымкент', label: 'Сауле Д., 67, Шымкент', short: 'Сауле Д., 67' };
const SON = 'Ерлан'; // сын Сауле Д., доверенное лицо второго клиента (Близкие)
// синтетический профиль Сауле Д. для «Обычный перевод» (если банк не вернул r.dna)
const SAULE_PROFILE = { txCount: 46, typical: { p25: 5000, median: 12000, p75: 20000 }, maxToNew: 25000, knownRecipients: 4, dayShare: 0.93, usualHours: [9, 20], summary: 'обычно 5–20 тыс ₸ · 4 знакомых получателя · днём' };
const PHONE_VW = 360;   // виртуальная ширина телефона (CSS px внутри iframe)
const BANK_VW = 920;    // минимальная виртуальная ширина панели банка
const IDLE_MS = 20000;  // судья молчит дольше — автопилот
const ACC_KINDS = ['iban', 'phone', 'card', 'crypto'];
const ROLE_RU = { client: 'клиент', victim: 'пострадавший', mule: 'дроп', transit: 'транзит', cashout: 'обнал', unknown: 'не определено' };


// побочные эффекты раздела при загрузке — main.js вызывает после проверки NX, в исходном порядке
function setupHelpers() {
  window.addEventListener('unhandledrejection', (e) => { console.error('[stage] unhandled', e && e.reason); errToast('Сбой в сцене перехвачен'); });
}

export { NX, $, esc, FL, qp, NO_INJECT, perf, sleep, clamp, secTxt, msTxt, mmss, mmss2, ic, anchorIc, MQ, isMobile,
  waitFor, toast, errToast, CLIENT_NAME, CLIENT_LABEL, GUARDIAN, SECOND, SON, SAULE_PROFILE, PHONE_VW, BANK_VW,
  IDLE_MS, ACC_KINDS, ROLE_RU, setupHelpers };
