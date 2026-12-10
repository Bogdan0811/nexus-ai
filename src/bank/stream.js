// Поток операций (синтетика): генерация, тик потока, пауза, счётчик опер./с.

import { $, B, CHANNELS, CITIES, F, FIRST, LAST, NX, S, THREATS, cnt, dead, mask } from './state.js';
import { current, effSt, iocForAccount, render, stLabel } from './ioc.js';
import { drawFlow, renderAlerts, renderKpis } from './overview.js';
import { renderMonitor } from './monitor.js';

/* ================= ПОТОК ОПЕРАЦИЙ (синтетика) ================= */
const stream = [];
const alerts = [];
const buckets = []; // 30-секундные корзины за 30 минут
const BUCKET = 30000;
const FRAUD_RATE = 0.004; // доля мошеннических операций в синтетическом потоке
let paused = false, secCount = 0, tps = 0, lastAuto = 0, streamTimer = null, lastTickAt = Date.now();
const hoverPause = { alerts: false, mini: false, mon: false };
let txSeq = 0;
const txBase = 100000 + Math.floor(Math.random() * 800000);
const nextTxId = () => 'TX' + (txBase + ++txSeq);
const lg = (mu, s) => Math.exp(mu + s * (Math.random() + Math.random() + Math.random() - 1.5) * 1.4);
const W8 = { newRecipient: 14, newDevice: 28, geo: 18, night: 10, mule: 70, remote: 42, call: 36, velocity: 14, bigAmount: 20 };
const LBL = { newRecipient: 'новый получатель', newDevice: 'новое устройство', geo: 'гео-аномалия', night: 'ночь', mule: 'дроп-счёт', remote: 'удалённый доступ', call: 'звонок во время операции', velocity: 'серия операций', bigAmount: 'крупная сумма' };

function advanceBuckets(now) {
  if (!buckets.length || now - buckets[buckets.length - 1].ts > 60 * BUCKET) {
    buckets.length = 0;
    for (let i = 59; i >= 0; i--) buckets.push({ ts: now - i * BUCKET, all: 0, high: 0 });
    return;
  }
  let last = buckets[buckets.length - 1];
  while (now - last.ts >= BUCKET) { last = { ts: last.ts + BUCKET, all: 0, high: 0 }; buckets.push(last); if (buckets.length > 60) buckets.shift(); }
}
function bucketFor(ts) {
  advanceBuckets(Math.max(ts, buckets.length ? buckets[buckets.length - 1].ts : ts));
  for (let i = buckets.length - 1; i >= 0; i--) if (ts >= buckets[i].ts) return buckets[i];
  return buckets[0];
}
function randomTo() {
  return Math.random() < 0.5
    ? '+7 7' + Math.floor(Math.random() * 90 + 10) + ' *** ' + Math.floor(Math.random() * 90 + 10) + ' ' + Math.floor(Math.random() * 90 + 10)
    : 'KZ' + Math.floor(Math.random() * 90 + 10) + ' •••• ' + Math.floor(1000 + Math.random() * 8999);
}
function genTx(ts) {
  const fraud = Math.random() < FRAUD_RATE;
  const p = (a, b) => Math.random() < (fraud ? b : a);
  const f = { newRecipient: p(0.22, 0.9), newDevice: p(0.04, 0.55), geo: p(0.04, 0.4), night: p(0.06, 0.35), mule: p(0, 0.42), remote: p(0.005, 0.25), call: p(0.02, 0.5), velocity: p(0.03, 0.3) };
  const amount = Math.round((fraud ? 120000 + Math.random() * 1800000 : lg(9.9, 1)) / 10) * 10;
  f.bigAmount = amount > 400000;
  const facts = Object.keys(f).filter((k) => f[k]);
  let score = facts.length ? NX.combine(facts.map((k) => W8[k])) : 2;
  score = NX.clamp(Math.round(score + (Math.random() - 0.5) * 10), 1, 99);
  const decision = score >= 80 ? 'block' : score >= 60 ? 'hold' : score >= 30 ? 'stepup' : 'pass';
  const ch = fraud ? NX.pick(['Мобильное приложение', 'P2P по номеру', 'Интернет-банк', 'Мобильное приложение']) : NX.pick(CHANNELS);
  const threat = fraud ? (f.mule ? (f.call ? 0 : 3) : f.newDevice ? 2 : f.call ? (Math.random() < 0.2 ? 5 : 0) : Math.random() < 0.5 ? 1 : 4) : -1;
  return {
    id: nextTxId(), ts: ts || Date.now(), client: NX.pick(FIRST) + ' ' + NX.pick(LAST), to: f.mule ? mask(NX.pick(NX.MULE_ACCOUNTS).account) : randomTo(),
    amount, channel: ch, city: f.geo ? NX.pick(['Бишкек', 'Ташкент', 'Стамбул', 'Шымкент', 'VPN · NL']) : NX.pick(CITIES), device: f.newDevice ? 'новое' : 'известное',
    facts: facts.map((k) => LBL[k]), score, decision, fraud, threat, live: false,
  };
}
// операция клиента из кабинета: строится явно (не через genTx — иначе мог унаследовать чужие признаки)
function clientTxRow(p) {
  const score = Math.round(Number(p.score) || 0);
  const ok = !p.status || p.status === 'ok';
  const hit = iocForAccount(p.to);
  const facts = ['операция из кабинета'];
  if (hit) facts.push('реквизит в стоп-листе: ' + stLabel(effSt(hit)));
  return {
    id: nextTxId(), ts: Date.now(), client: String(p.client || 'Клиент') + ' (LIVE)', to: String(p.to || '—'), amount: Number(p.amount) || 0, score,
    channel: 'Мобильное приложение', city: 'Алматы', device: 'известное', facts, fraud: false, threat: -1, immune: false, rule: false, live: true,
    decision: ok ? (score >= 30 ? 'stepup' : 'pass') : score >= 60 ? 'block' : 'hold',
  };
}
function ingest(tx, opts) {
  const o = opts || {};
  stream.unshift(tx); if (stream.length > 300) stream.pop();
  S.processed++;
  if (!o.warm) secCount++;
  const held = tx.decision === 'block' || tx.decision === 'hold';
  // живые операции демо считаются отдельно (B.stats), чтобы не смешивать их с синтетикой
  if (!tx.live) {
    if (tx.score >= 30) S.flagged++;
    if (held) S.blocked++;
    if (tx.fraud && held) { S.tp++; S.prevented += tx.amount; } else if (!tx.fraud && held) S.fp++; else if (tx.fraud) S.fn++; else S.tn++;
    if (tx.fraud && tx.threat >= 0) { S.threat[tx.threat]++; S.hours[new Date(tx.ts).getHours()]++; }
    if (held) { const ci = CHANNELS.indexOf(tx.channel); if (ci >= 0) S.channels[ci]++; }
  }
  const bk = bucketFor(tx.ts); bk.all++; if (held) bk.high++;
  if (held) {
    alerts.unshift({ id: 'a_' + tx.id, ts: tx.ts, title: (tx.decision === 'block' ? 'Удержан для проверки: перевод ' : 'Пауза и звонок клиенту: перевод ') + NX.fmt(tx.amount), sub: tx.client + ' → ' + tx.to, score: tx.score, facts: tx.facts, tx });
    if (alerts.length > 40) alerts.pop();
    if (!o.warm && tx.fraud && tx.score >= 85 && Date.now() - lastAuto > 75000) {
      lastAuto = Date.now();
      B.incidents.unshift({ id: NX.uid('inc'), ts: Date.now(), client: tx.client, type: THREATS[tx.threat] || 'Социальная инженерия', title: 'Авто-инцидент: ' + tx.facts.slice(0, 2).join(' + ') + ' · ' + NX.fmt(tx.amount), score: tx.score, amount: tx.amount, account: tx.to, source: 'NEXUS Core · синтетический поток', status: 'new', factors: tx.facts.slice(), chain: [{ t: 'Операция ' + tx.id + ' · ' + tx.channel, ts: tx.ts }], notes: [], synthetic: true });
      if (B.incidents.length > 80) B.incidents.pop();
    }
  }
}
// 30 минут истории синтетического потока — через тот же генератор, чтобы график и счётчики сходились
function warmUp() {
  const now = Date.now();
  advanceBuckets(now);
  const start = buckets[0].ts;
  for (let b = 0; b < buckets.length - 1; b++) { // текущая корзина наполняется живым потоком
    const n = 36 + Math.round(Math.random() * 14);
    for (let i = 0; i < n; i++) {
      const ts = Math.min(now - 50, start + b * BUCKET + Math.random() * BUCKET);
      ingest(genTx(ts), { warm: true });
    }
  }
  stream.sort((a, b) => b.ts - a.ts);
  alerts.sort((a, b) => b.ts - a.ts);
}
function renderStreamViews() {
  if (current === 'overview') { renderKpis(false); renderAlerts(false); const hc = $('#heroCount'); if (hc) hc.textContent = cnt(S.processed, F.op); }
  else if (current === 'monitor') renderMonitor(true);
}
function streamTick() {
  if (dead) return;
  const modalOpen = NX.isModalOpen && NX.isModalOpen();
  if (!document.hidden) {
    if (!paused && !modalOpen) {
      const n = Math.random() < 0.3 ? 2 : 1;
      for (let i = 0; i < n; i++) ingest(genTx());
      renderStreamViews();
    }
    lastTickAt = Date.now();
  }
  streamTimer = setTimeout(streamTick, 650 + Math.random() * 700);
}
// вкладка снова видима: досинхронизировать поток за время в фоне и перерисовать
function catchUp() {
  const now = Date.now(), gap = now - lastTickAt;
  if (dead) return;
  if (!paused && gap > 3000) {
    const n = Math.min(60, Math.round((gap / 1000) * 1.4));
    for (let i = 0; i < n; i++) ingest(genTx(lastTickAt + ((i + 1) / (n + 1)) * gap), { warm: true });
    stream.sort((a, b) => b.ts - a.ts);
  }
  lastTickAt = now;
  advanceBuckets(now);
  render();
  drawFlow();
}
function updateTps() {
  tps = secCount / 2; secCount = 0;
  const el = $('#tpsLabel');
  if (!el) return;
  const modal = NX.isModalOpen && NX.isModalOpen();
  el.textContent = (paused ? 'поток на паузе' : (modal ? 'пауза: открыто окно · ' : '') + tps.toFixed(1).replace('.', ',') + ' опер./с');
}

// импорт ESM только для чтения: другие модули меняют эти переменные через сеттеры
function setPaused(v) { paused = v; }

export { advanceBuckets, alerts, buckets, catchUp, clientTxRow, hoverPause, ingest, lg, nextTxId, paused, setPaused,
  stream, streamTick, streamTimer, updateTps, warmUp };
