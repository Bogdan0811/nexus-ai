/* NEXUS AI · сцена — шаги 3–4: цепочка дропов в банке и второй клиент (Сауле Д.), «Обычный перевод». */
import { NX, esc, perf, clamp, ic, SECOND, SON, SAULE_PROFILE, ROLE_RU } from './helpers.js';
import { S, freshTrust } from './state.js';
import { fnx, has, missing, call, bothReady } from './frames.js';
import { markUsed } from './bus.js';
import { renderStepCard, setState } from './nav.js';
import { renderPush } from './call.js';
import { stBadge, statusOf, pickTarget, originTxt } from './decoy.js';
import { renderResult, renderMetrics } from './results.js';

/* ================= ШАГ 3: БАНК ================= */
function runBank() {
  if (!bothReady()) { setState('Ждём загрузку панели банка…', 'warn'); return; }
  S.ran[3] = true; markUsed();
  const t = pickTarget();
  if (!t) {
    S.bankFocus = { ok: false, reason: 'no_ioc' };
    S.ran[3] = false; // шаг не выполнен: после шага 2 Space/Enter запустит его снова
    setState('В стоп-листе пока нет реквизитов — вернитесь на шаг 2 (← или 2).', 'warn');
    renderResult(); renderStepCard();
    return;
  }
  let r = null;
  // Цепочка дропов (контракт §2.6): цепочка счетов и распространение риска; без неё — прежний фокус графа
  let ch = null;
  if (has('bank', 'BankStage.showChain')) {
    ch = normChain(call('bank', 'BankStage.showChain', [t.value]));
    if (!ch && t.raw && t.raw !== t.value) ch = normChain(call('bank', 'BankStage.showChain', [t.raw], { quiet: true }));
  }
  if (!ch && has('bank', 'BankStage.focusGraphOnIoc')) r = call('bank', 'BankStage.focusGraphOnIoc', [{ kind: t.kind, value: t.value, raw: t.raw }, { k: 1.1 }]);
  else if (!ch) { missing('bank', 'BankStage.focusGraphOnIoc'); call('bank', 'BankStage.go', ['graph'], { quiet: true }); }
  S.chain = ch;
  const st = (ch && ch.iocStatus) || (r && r.status) || statusOf(t);
  S.bankFocus = { key: t.kind + ':' + t.value, t, r: r || null, ok: !!(ch || (r && r.ok)), reason: r && r.reason, status: st };
  if (ch) setState('Реквизит — звено цепочки ' + esc(ch.chainId || '') + ': ' + esc(NX.countOf(ch.hops || ch.nodes.length, ['переход', 'перехода', 'переходов'])) + (ch.minutesToCashout != null ? ', до обнала ' + esc(minTxt(ch.minutesToCashout)) : '') + '. Риск распространён на ' + esc(NX.countOf(ch.linkedCount, ['связанный счёт', 'связанных счёта', 'связанных счетов'])) + ' — связь не равна вине, решает аналитик.', 'ok');
  else if (r && r.ok) setState((r.corroborated ? 'Реквизит связан с дроп-сетью: статус «' + esc(NX.iocs.label(st)) + '».' : 'Реквизит в графе — идёт корреляция с дроп-сетью…') + ' Панель банка пока не показывает цепочку счетов целиком. В демо история счёта в графе сгенерирована.', r.corroborated ? 'ok' : '');
  else setState(r && r.reason === 'no_money_links' ? 'Сайт не участвует в денежных потоках — для подтверждения нужен второй независимый источник.' : 'Граф недоступен — статус реквизита показан по стоп-листу.', 'warn');
  renderStepCard(); renderResult(); renderMetrics();
}
const minTxt = (m) => { const v = Math.round(Number(m) || 0); return v < 60 ? NX.countOf(v, ['минута', 'минуты', 'минут']) : Math.floor(v / 60) + ' ч ' + NX.pad(v % 60) + ' мин'; };
function firstNum(arr) { const v = (arr || []).find((x) => x != null && x !== '' && typeof x !== 'boolean' && isFinite(Number(x))); return v == null ? null : Number(v); }
const CHAIN_ROLE = { victim: 'жертва', mule: 'дроп-счёт', drop: 'дроп-счёт', transit: 'транзит', cashout: 'обнал', client: 'клиент', ioc: 'реквизит из ловушки' };
// приводим ответ NX.BankStage.showChain к одному виду (форма узлов у банка может отличаться)
function normChain(c) {
  if (!c || typeof c !== 'object' || c.ok === false) return null;
  const nodes = (Array.isArray(c.nodes) ? c.nodes : []).filter(Boolean).map((n) => {
    if (typeof n === 'string') return { label: n, role: '', amount: null, min: null };
    const role = String(n.role || n.type || '');
    return {
      label: String(n.account || n.masked || n.label || n.raw || n.value || n.id || ''),
      role, roleRu: String(n.roleLabel || CHAIN_ROLE[role] || ROLE_RU[role] || role),
      amount: firstNum([n.amountIn, n.amount]),
      min: firstNum([n.minutesFromPrev, n.dtMin, n.delayMin]),
      dwell: firstNum([n.dwellMin]),
      count: firstNum([n.inbound, n.count]),
      hit: !!(n.ioc || n.isIoc || n.focus || n.match),
      blocked: !!n.blocked,
    };
  });
  if (!nodes.length) return null;
  const linked = c.linkedAccounts;
  const linkedCount = Array.isArray(linked) ? linked.length : isFinite(Number(linked)) ? Number(linked) : 0;
  const prop = (Array.isArray(c.propagated) ? c.propagated : []).filter(Boolean).slice(0, 4).map((p) => (typeof p === 'string' ? { label: p, index: null, note: '' } : {
    label: String(p.account || p.masked || p.label || p.value || p.id || ''),
    index: firstNum([p.index, p.riskIndex, p.risk, p.after, p.score]),
    before: firstNum([p.before, p.base]),
    note: String(p.why || p.reason || p.status || ''),
  }));
  return { chainId: String(c.chainId || c.id || ''), ringName: String(c.ringName || ''), nodes, hops: Number(c.hops) || Math.max(0, nodes.length - 1), minutesToCashout: firstNum([c.minutesToCashout]), linkedCount: linkedCount || prop.length, propagated: prop, chainStatus: String(c.status || ''), victims: firstNum([c.victims]), synthetic: !!c.synthetic, iocStatus: c.iocStatus || null };
}
function chainHtml() {
  const C = S.chain, f = S.bankFocus;
  // по строке на счёт: роль · хвост реквизита · сумма; время перехода — в подсказке
  const tail = (s) => { const v = String(s || ''); return v.length > 12 ? '•• ' + v.replace(/\s+/g, '').slice(-4) : v; };
  const nodes = C.nodes.map((n, i) => '<li class="' + (n.hit ? 'alert' : 'on') + '"' + (i && C.nodes[i].min != null && isFinite(C.nodes[i].min) ? ' title="через ' + esc(Math.round(C.nodes[i].min)) + ' мин"' : '') + '><span class="m">' + (i ? '↓' : '·') + '</span><span><b>' + esc(n.roleRu || 'счёт') + '</b> <span class="mono">' + esc(tail(n.label)) + '</span>' + (n.amount != null ? ' · ' + esc(NX.fmt(n.amount)) : '') + '</span></li>').join('');
  return '<div class="title">' + ic('graph', 18) + 'Цепочка дропов</div>' +
    (f && f.t ? '<p>Реквизит из ловушки: ' + stBadge(f.status) + '</p>' : '') +
    '<ul class="st-list">' + nodes + '</ul>' +
    '<div class="st-kv">' + (C.minutesToCashout != null ? '<span>До обнала: <b>' + esc(minTxt(C.minutesToCashout)) + '</b></span>' : '') + '<span>Связанных счетов: <b>' + esc(C.linkedCount) + '</b></span></div>' +
    '<p class="st-sub">Связь — не вина: решает аналитик. История счетов сгенерирована.</p>';
}

/* ================= ШАГ 4: ВТОРОЙ КЛИЕНТ ================= */
function runSecond() {
  if (!bothReady()) { setState('Ждём загрузку панели банка…', 'warn'); return; }
  S.ran[4] = true; markUsed();
  const t = pickTarget();
  if (!t) {
    S.second = { ok: false, reason: 'no_ioc' };
    S.ran[4] = false; // шаг не выполнен: после шага 2 Space/Enter запустит его снова
    setState('Нет реквизита из ловушки — пройдите шаг 2: судья должен назвать счёт или номер.', 'warn');
    renderResult(); renderStepCard();
    return;
  }
  const tgt = { kind: t.kind, value: t.value, raw: t.raw };
  const t0 = perf();
  let r = null, via = 'bank';
  if (has('bank', 'BankStage.secondClientTransfer')) r = call('bank', 'BankStage.secondClientTransfer', [tgt, { amount: SECOND.amount, client: SECOND.client, city: SECOND.city }]);
  const ms = perf() - t0;
  if (!r || !r.ok) {
    if (has('client', 'Stage.secondClient')) {
      via = 'client';
      const t1 = perf();
      const c = call('client', 'Stage.secondClient', [t.raw || t.value, { amount: SECOND.amount, report: true, silent: true }]);
      if (c) {
        const dec = c.decision === 'block' ? 'hold' : c.decision === 'confirm' ? 'stepup' : 'pass';
        r = { ok: true, decision: dec, held: dec === 'hold', amount: c.amount, client: c.client, score: c.score, status: c.iocStatus, label: c.iocLabel, ageMs: c.iocFirstSeen ? Date.now() - c.iocFirstSeen : null, latencyMs: null, quote: t.quote || '', ioc: { raw: c.account }, decisionMs: c.decisionMs != null ? c.decisionMs : perf() - t1, dna: c.dna || null };
      }
    } else if (!has('bank', 'BankStage.secondClientTransfer')) missing('bank', 'BankStage.secondClientTransfer');
  }
  if (!r || !r.ok) {
    S.second = { ok: false, reason: (r && r.reason) || 'failed' };
    setState('Перевод второго клиента не выполнен — проверьте стоп-лист (шаг 2).', 'warn');
    renderResult(); renderStepCard();
    return;
  }
  const decMs = r.decisionMs != null ? r.decisionMs : ms;
  const orig = originTxt(t);
  S.second = Object.assign({}, r, { via, ms: decMs, raw: (r.ioc && r.ioc.raw) || t.raw, quote: r.quote || t.quote || '', originTxt: orig });
  S.metrics.secondMs = decMs; S.metrics.secondAge = r.ageMs; S.metrics.secondDecision = r.decision;
  if (r.latencyMs != null && S.metrics.iocLat == null) S.metrics.iocLat = r.latencyMs;
  // «Обычный перевод»: из ответа банка (r.dna), иначе — тем же NX.DNA на синтетическом профиле Сауле Д.
  const dna = normDna(r.dna) || secondDna(r, t);
  S.second.dna = dna;
  if (dna) { S.metrics.dnaIndex = dna.index; S.metrics.dnaTier = dna.tierLabel; }
  S.lastCase = { id: 'case-' + S.runId + '-' + Date.now().toString(36), amount: r.amount || SECOND.amount, client: SECOND.label, held: r.decision === 'hold' };
  // Близкие: запрос на проверку сыну Сауле Д. (если перевод не пропущен)
  S.trust = freshTrust();
  if (r.decision !== 'pass') S.trust.at = Date.now();
  if (r.trustCircle && r.trustCircle.id) { S.trust.bankId = String(r.trustCircle.id); S.trust.msg = String(r.trustCircle.message || ''); }
  // телефон судьи (stage-phone.js): тот же запрос приходит на настоящий телефон в зале
  if (S.trust.at && NX.StagePhone) { try { NX.StagePhone.request({ amountText: '≈ ' + Math.max(10, Math.round((Number(r.amount) || SECOND.amount) / 10000) * 10) + ' тыс ₸' }); } catch (e) { console.error('[stage-phone]', e); } }
  renderPush();
  if (r.decision === 'hold') setState((t.auto === false ? 'Удержан для проверки до потери. Реквизит, который придумал судья, только что защитил другого человека.' : 'Удержан для проверки до потери. Реквизит ' + esc(orig) + ' только что защитил другого человека.') + ' ' + esc(SON) + ' получил запрос проверить.', 'ok');
  else if (r.decision === 'stepup') setState('Реквизит пока «на проверке» — перевод на усиленной проверке, без удержания (защита от отравления стоп-листа).', 'warn');
  else setState('Реквизит не в активном стоп-листе — действует обычный скоринг.', 'warn');
  renderStepCard(); renderResult(); renderMetrics();
}

/* ---------- «Обычный перевод» второго перевода ---------- */
const TIER_RU = { normal: 'обычная операция', check: 'дополнительная проверка', cooling: 'период охлаждения', hold: 'удержание и проверка банком' };
function normDna(d) {
  if (!d || typeof d !== 'object' || d.index == null || !isFinite(Number(d.index))) return null;
  const factors = (Array.isArray(d.factors) ? d.factors : []).filter((f) => f && (f.label || f.key)).map((f) => ({ key: String(f.key || ''), label: String(f.label || f.key), points: Math.round(Number(f.points) || 0), detail: String(f.detail || '') }));
  const tier = String(d.tier || '');
  const prof = typeof d.profile === 'string' ? d.profile : d.profileSummary ? String(d.profileSummary) : '';
  return { index: clamp(Math.round(Number(d.index)), 0, 100), tier, tierLabel: String(d.tierLabel || TIER_RU[tier] || ''), explain: String(d.explain || ''), factors, src: d.src || 'bank', profile: prof, callAssumed: d.callAssumed !== false };
}
function dnaEngine() {
  // DNA сцены, затем банка, затем кабинета — один и тот же engine-пакет (assets/js/dna.js)
  const cands = [NX, fnx('bank'), fnx('client')];
  for (let i = 0; i < cands.length; i++) { try { const D = cands[i] && cands[i].DNA; if (D && typeof D.assess === 'function') return D; } catch (e) { /* ignore */ } }
  return null;
}
function secondDna(r, t) {
  const D = dnaEngine();
  if (!D) return null;
  const h = new Date().getHours();
  const tx = { amount: Number(r.amount) || SECOND.amount, newRecipient: true, recipient: (r.ioc && r.ioc.raw) || t.raw || t.value, hour: h, profile: SAULE_PROFILE, client: SECOND.short };
  // звонок с неизвестного номера во время перевода — сигнал SDK (в демо — симуляция), подозрительного текста у Сауле Д. нет
  const ctx = { callActive: true, scamSignal: false, weakenAttempt: false, emergency: false, profile: SAULE_PROFILE };
  try { const d = normDna(D.assess(tx, ctx)); if (d) d.src = 'scene'; return d; } catch (e) { console.error('[stage] DNA', e); return null; }
}
function dnaHtml(d) {
  if (!d) return '';
  // «обычный перевод» — источник причин, без собственного индекса на экране (индекс — в заметках и bench.html)
  return '<div class="st-dna"><div class="st-dna-h">' + ic('dna', 16) + '<b>Не похоже на её обычные переводы</b></div>' +
    (d.factors.length ? '<ul class="st-list">' + d.factors.slice(0, 3).map((f) => '<li class="on"><span class="m">·</span><span>' + esc(f.label) + '</span></li>').join('') + '</ul>' : '') +
    '</div>';
}


export { runBank, chainHtml, runSecond, dnaEngine, dnaHtml };
