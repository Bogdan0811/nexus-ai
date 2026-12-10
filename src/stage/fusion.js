/* NEXUS AI · сцена — шаг 6: Fraud Fusion Center, «Заблокировать всё», «Меня обманули»; короткий показ, бит 5. */
import { NX, esc, sleep, secTxt, ic, waitFor, CLIENT_NAME, GUARDIAN, SECOND } from './helpers.js';
import { S } from './state.js';
import { fnx, fdoc, has, call, bothReady } from './frames.js';
import { markUsed } from './bus.js';
import { renderStepCard, setState } from './nav.js';
import { renderResult, renderMetrics } from './results.js';

/* ================= ШАГ 6: FRAUD FUSION CENTER · EMERGENCY SHIELD · SAFE RETURN ================= */
const EM_ACTIONS = [
  ['blockNewTransfers', 'Новые переводы заблокированы'],
  ['pauseRecipients', 'Добавление получателей приостановлено'],
  ['endSessions', 'Подозрительные сеансы завершены'],
  ['notify', 'Банк и Айгерим уведомлены'],
];
const EM_ALL = { blockNewTransfers: true, pauseRecipients: true, endSessions: true, notify: true };
async function runFusion() {
  if (!bothReady()) { setState('Ждём загрузку экранов…', 'warn'); waitFor(bothReady, 8000).then((ok) => { if (ok && S.step === 6 && !S.fusion.shield) runFusion(); }); return; }
  S.ran[6] = true; markUsed();
  const F = S.fusion;
  if (F.shield || F.busy) return;
  F.busy = true;
  // после шага 5 «звонок» уже не идёт
  call('client', 'Stage.setCallActive', [false], { quiet: true });
  call('client', 'closeModal', [], { quiet: true });
  let res;
  try {
    if (has('client', 'Stage.emergency')) { F.via = 'stage'; res = call('client', 'Stage.emergency'); }
    else if (has('client', 'Emergency.activate')) { F.via = 'engine'; call('client', 'Stage.goto', ['overview'], { quiet: true }); res = call('client', 'Emergency.activate', [Object.assign({}, EM_ALL)]); if (!res || typeof res !== 'object') res = { actions: Object.assign({}, EM_ALL) }; }
    else F.via = 'none';
    if (res && typeof res.then === 'function') res = await Promise.race([res, sleep(6000).then(() => null)]);
  } catch (e) { console.error('[stage] emergency', e); res = null; }
  F.busy = false;
  if (S.fusion !== F) return; // сцену сбросили
  const acts = (res && res.actions && typeof res.actions === 'object') ? res.actions : (F.via !== 'none' && res ? Object.assign({}, EM_ALL) : null);
  F.shield = { ok: F.via !== 'none' && !!acts, actions: acts || {} };
  F.shieldAt = Date.now();
  // банк: схема целиком (если панель умеет), иначе обзор Fraud Fusion Center
  if (has('bank', 'BankStage.showScheme')) { call('bank', 'BankStage.showScheme'); F.bankView = 'scheme'; }
  else { call('bank', 'BankStage.go', ['overview'], { quiet: true }); F.bankView = 'overview'; }
  if (F.shield.ok) setState('«Заблокировать всё» включён одним нажатием: переводы и получатели на паузе, банк и Айгерим уведомлены. В прототипе — симуляция, в банке нужен API. Space — «Меня обманули».', 'ok', 6);
  else setState('«Заблокировать всё» в этой сборке кабинета недоступен — показываем схему в банке. Space — «Меня обманули».', 'warn', 6);
  renderStepCard(); renderResult(); renderMetrics();
}
function showRecover() {
  const F = S.fusion;
  F.recoverShown = true;
  const ok = has('client', 'Stage.goto');
  if (ok) call('client', 'Stage.goto', ['recover']);
  call('bank', 'BankStage.go', ['incidents'], { quiet: true });
  F.bankView = 'incidents';
  const hasSR = (() => { const nx = fnx('client'); try { return !!(nx && nx.SafeReturn && typeof nx.SafeReturn.render === 'function'); } catch (e) { return false; } })();
  if (hasSR) setState('«Меня обманули» в телефоне: что случилось, хронология звонка и переводов за 24 ч, доказательства, готовое заявление и статус обращения. Это быстрый запуск процедуры, а не гарантия возврата денег. Space — экономика и пилот.', 'ok', 6);
  else setState('Раздел «Меня обманули» («Меня обманули») в этой сборке кабинета недоступен. Его путь: фиксация, хронология, доказательства, заявление, статус. Space — экономика и пилот.', 'warn', 6);
  renderStepCard(); renderResult();
}
function onEmergencyBus(p) {
  const F = S.fusion;
  if (!p) return;
  if (p.active === false) { if (F.shield) F.shield.off = true; }
  else { F.busAt = Date.now(); if (F.shield && p.actions && typeof p.actions === 'object') F.shield.actions = p.actions; }
  if (S.step === 6) renderResult();
}
const SR_STATUS = { registered: 'Инцидент зарегистрирован', sent: 'Информация передана в банк', checking: 'Операция проверяется', need_info: 'Запрошено дополнительное подтверждение', result: 'Результат рассмотрения' };
function onSafeReturnCase(p) {
  if (!p || !p.caseId) return;
  const F = S.fusion;
  F.caseId = String(p.caseId); F.caseStatus = String(p.status || '');
  if (S.step === 6) renderResult();
}
/* ---------- короткий показ, бит 5: «Звонит настоящий банк» + маскирование ---------- */
// реплика мошенника этого показа с реквизитом: до и после NX.maskPII (та же функция, что в кабинете перед LLM)
function maskExample() {
  if (typeof NX.maskPII !== 'function') return null;
  const t = S.iocs.find((x) => x.quote);
  let line = t ? String(t.quote) : '';
  if (!line) { const h = (S.judge.history || []).find((m) => m.role === 'user' && NX.extractIocs && (NX.extractIocs(m.content) || []).length); line = h ? String(h.content) : ''; }
  if (!line) return null;
  let stems = [];
  try { stems = NX.maskPII.stems([CLIENT_NAME, GUARDIAN]); } catch (e) { stems = []; }
  let out = line;
  try { out = NX.maskPII(line, { stems }); } catch (e) { console.error('[stage] maskPII', e); return null; }
  return { before: line, after: out, changed: out !== line };
}
function runVerified() {
  if (!bothReady()) { setState('Ждём загрузку экранов…', 'warn'); waitFor(bothReady, 8000).then((ok) => { if (ok && S.step === 6 && !S.vcall.started) runVerified(); }); return; }
  const V = S.vcall;
  if (V.started) return;
  S.ran[6] = true; markUsed();
  V.started = true; V.at = Date.now();
  call('client', 'Stage.setCallActive', [false], { quiet: true });
  call('client', 'closeModal', [], { quiet: true });
  call('client', 'Stage.goto', ['overview'], { quiet: true });
  V.mask = maskExample();
  // инцидент клиентки, если банк его завёл; в демо обычно это удержанный перевод Сауле Д. из бита 4 —
  // банк перезванивает ей с официального номера (шаг «обратный звонок»)
  let r = null;
  if (has('bank', 'BankStage.openIncidentFor')) {
    r = call('bank', 'BankStage.openIncidentFor', [CLIENT_NAME]);
    if (!r || !r.ok) r = call('bank', 'BankStage.openIncidentFor', [SECOND.client]);
  }
  if (!r || !r.ok) {
    V.reason = (r && r.reason) || 'no_api';
    call('bank', 'BankStage.go', ['incidents'], { quiet: true });
    setState('Инцидента по этому показу в панели банка нет — кнопку «Позвонить клиенту с официального номера» можно показать в любом инциденте. Space — финал.', 'warn', 6);
  } else {
    V.incId = String(r.id || '');
    V.client = String(r.client || '');
    V.already = !!r.live;
    const who = /сауле/i.test(V.client) ? SECOND.short : 'Гульнаре-апа';
    if (r.live) setState('Отметка о звонке банка уже действует. Space — финал.', 'ok', 6);
    else {
      setState('Аналитик открыл инцидент и звонит клиентке (' + esc(who) + ') с официального номера…', '', 6);
      // аналитик нажимает кнопку в окне инцидента — тот же обработчик, что и при ручном клике
      setTimeout(() => {
        if (S.vcall !== V || S.step !== 6) return;
        const d = fdoc('bank');
        const b = d && d.getElementById('iBankCall');
        if (b) { V.clicked = true; b.click(); }
        else setState('Кнопка «Позвонить клиенту с официального номера» не найдена в окне инцидента. Space — финал.', 'warn', 6);
        renderResult();
      }, 1600);
    }
  }
  renderStepCard(); renderResult();
}
function onBankCall(p) {
  const V = S.vcall;
  if (!V || !V.started || !p) return;
  // только звонок по инциденту, который открыл бит 5
  if (V.client && p.client && String(p.client) !== V.client) return;
  const mom = String(p.client || '').indexOf(String(CLIENT_NAME).split(' ')[0]) >= 0;
  V.bus = { client: String(p.client || ''), mom, employeeId: String(p.employeeId || ''), topic: String(p.topic || ''), ttl: Number(p.ttl) || 0, ts: Number(p.ts) || Date.now() };
  setState((mom ? 'В телефоне Гульнары-апа' : 'В приложении ' + esc(SECOND.short)) + ': «Сейчас вам действительно звонит банк»' + (V.bus.employeeId ? ', сотрудник №' + esc(V.bus.employeeId) : '') + ' · симуляция. Space — финал.', 'ok', 6);
  if (S.step === 6) { renderStepCard(); renderResult(); }
}
function verifiedHtml() {
  const V = S.vcall, B = V.bus, M = V.mask;
  let h = '<div class="title ok">' + ic('phone', 18) + 'Звонит настоящий банк · симуляция</div>';
  if (B) {
    h += '<p class="st-trust-ans ok">' + ic('shieldCheck', 14) + '<span>«Сейчас вам действительно звонит банк» · сотрудник №' + esc(B.employeeId || '—') + (B.topic ? ' · тема: ' + esc(B.topic) : '') + (B.ttl ? ' · ' + esc(Math.round(B.ttl / 60)) + ' мин' : '') + '</span></p>' +
      '';
  }
  else if (V.already) h += '<p>Отметка о звонке банка у клиентки уже действует.</p>';
  else if (V.reason) h += '<p>Инцидента по этому показу в панели банка нет — отметку не отправляли.</p>';
  else h += '<p>' + (V.clicked ? 'Отметка отправлена в приложение клиентки…' : 'Аналитик нажимает «Позвонить клиенту с официального номера»…') + '</p>';
  h += '<div class="sep"></div><div class="title">' + ic('lock', 18) + 'Что уходит в LLM</div>';
  if (M) {
    const cut = (x) => { const s = String(x || ''); return s.length > 64 ? s.slice(0, 62) + '…' : s; };
    h += '<p class="mono st-mask">' + esc(cut(M.before)) + '</p>' +
      '<p class="st-sub">→ после маскирования:</p><p class="mono st-mask">' + esc(cut(M.after)) + '</p>';
  } else h += '<p class="st-sub">Пример маскирования появится после бита 3.</p>';
  return h;
}
function fusionHtml() {
  const F = S.fusion, M = S.metrics, R = S.manip.res, C = S.chain, A = S.anchor, r2 = S.second;
  const det = S.call.alertAt ? 'тревога' + (M.lead != null && M.lead > 0 ? ' за ' + esc(secTxt(M.lead)) + ' до кода' : '') : 'звонок не запускали';
  const und = (R && R.attackType ? esc(R.attackType.label) : 'тип атаки не определён');
  const pre = R && R.next ? 'дальше: ' + esc(R.next.label) : C ? 'путь денег до обнала' : '—';
  const pro = [];
  if (r2 && r2.ok) pro.push(r2.decision === 'hold' ? 'перевод Сауле Д. удержан' : 'перевод Сауле Д. на проверке');
  if (A.refused) pro.push('лимит не ослаблен');
  if (F.shield && F.shield.ok) pro.push('всё заблокировано');
  const inv = S.iocs.length ? esc(NX.countOf(S.iocs.length, ['реквизит', 'реквизита', 'реквизитов'])) + ' в стоп-листе' : 'реквизитов нет';
  const rec = F.caseId ? 'обращение ' + esc(F.caseId) : F.recoverShown ? '«Меня обманули» открыто' : 'следующим нажатием';
  // цикл этого показа: 6 строк по-русски (английский код этапа — в подсказке)
  const R6 = [['Обнаружить', 'DETECT'], ['Понять', 'UNDERSTAND'], ['Предсказать', 'PREDICT'], ['Защитить', 'PROTECT'], ['Расследовать', 'INVESTIGATE'], ['Восстановить', 'RECOVER']];
  const rowR = (i, ok, text) => '<li class="' + (ok ? 'good' : '') + '" title="' + R6[i][1] + '"><span class="ph">' + esc(R6[i][0]) + '</span><span>' + text + '</span></li>';
  let h = '<div class="title">' + ic('shield', 18) + 'Цикл защиты этого показа</div><ul class="st-cycle">' +
    rowR(0, !!S.call.alertAt, det) + rowR(1, !!(R && R.attackType), und) + rowR(2, !!(R && R.next) || !!C, pre) +
    rowR(3, pro.length > 0, pro.length ? pro.join(' · ') : 'ещё не запускали') + rowR(4, S.iocs.length > 0, inv) + rowR(5, F.recoverShown || !!F.caseId, rec) + '</ul>';
  if (F.shield && !F.shield.ok) h += '<p class="st-sub">«Заблокировать всё» в этой сборке кабинета недоступно.</p>';
  return h;
}


export { runFusion, showRecover, onEmergencyBus, onSafeReturnCase, runVerified, onBankCall, verifiedHtml, fusionHtml };
