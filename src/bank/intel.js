// Активная защита · разведка угроз (IOC) и передача в АФЦ НБРК / STR (симуляция).

import { $, AUDIT_RU, B, F, NX, ROLES, SYNTH_NOTE, TRANSPORT, accKey, audit, cnt, dead, dispAcc, esc, noSynth,
  otherRole, roleOf, saveB, signer } from './state.js';
import { active, brief, current, dispIoc, effSt, factorText, findIoc, findIocByKey, iocForAccount, iocKey, iocList,
  quoteOf, remember, render, safeParse, sortIocs, srcList, srcText, stChip, stLabel, strong } from './ioc.js';
import { isAttackLive, liveState, renderLive } from './overview.js';
import { bmodal, sec, stdModal } from './monitor.js';
import { nodePanel, renderRings, ringHoldStep } from './graph.js';
import { openIncident, setStatus } from './incidents.js';
import { logCycle } from './live.js';
import { renderChainPanel } from './chain.js';
import { focusGraphOnIoc } from './stage-api.js';

/* ================= АКТИВНАЯ ЗАЩИТА · РАЗВЕДКА УГРОЗ (IOC) ================= */
function roleSwitchHTML() {
  const r = roleOf();
  return '<div class="tabs nx-role" style="display:inline-flex" role="group" aria-label="Роль сотрудника">' + Object.keys(ROLES).map((k) => '<button type="button" class="tab' + (k === r ? ' active' : '') + '" data-role="' + k + '" aria-pressed="' + (k === r ? 'true' : 'false') + '">' + (k === 'analyst' ? 'Аналитик' : 'Старший') + '</button>').join('') + '</div><div class="tiny muted mt-s">' + esc(signer(r)) + '</div>';
}
function iocChip(r, st) {
  const m = B.iocMeta[iocKey(r)] || {};
  return '<button type="button" class="ioc-chip" data-ioc="' + esc(r.id) + '" style="display:inline-flex;flex-direction:column;align-items:flex-start;gap:3px;text-align:left;padding:8px 10px;border-radius:12px;border:1px solid var(--line2);background:var(--bg2);color:var(--text);cursor:pointer;max-width:100%;font:inherit">' +
    '<span class="row" style="gap:6px;flex-wrap:wrap"><span class="tiny muted">' + esc(NX.IOC_KIND[r.kind] || r.kind) + '</span><b class="mono small" style="word-break:break-all">' + esc(dispIoc(r)) + '</b>' + stChip(st) + '</span>' +
    '<span class="tiny muted">' + (m.lat != null ? 'доставлен за ' + m.lat + ' мс · ' : '') + esc(srcText(r)) + ' · ' + esc(NX.ago(r.firstSeen || r.ts)) + '</span></button>';
}
function pendingRow(p) {
  const mine = p.role === roleOf();
  const what = p.kind === 'ioc_confirm' ? 'Подтвердить реквизит: ' : p.kind === 'ioc_revoke' ? 'Снять реквизит (ложное срабатывание): ' : 'Приостановить операции сети: ';
  return '<div class="li"><div class="grow"><div class="t">' + esc(what) + esc(p.label) + '</div><div class="s">подпись 1: ' + esc(p.by) + ' · ' + esc(NX.ago(p.ts)) + (p.kind === 'ioc_revoke' && p.why ? ' · основание: ' + esc(p.why) : '') + '</div></div>' +
    (mine ? '<span class="tiny muted">нужна подпись: ' + esc(ROLES[otherRole(p.role)].title.toLowerCase()) + '</span>' : '<button type="button" class="btn sm ok" data-approve="' + esc(p.id) + '">Подпись 2 из 2</button>') + '</div>';
}
function auditLine(a) {
  return '<div class="li"><span class="mono tiny muted">' + NX.time(a.ts) + '</span><div class="grow"><div class="small">' + esc(AUDIT_RU[a.action] || a.action) + (a.label ? ' · ' + esc(a.label) : '') + '</div><div class="tiny muted">' + esc(a.who + (a.role ? ' (' + String(a.role).toLowerCase() + ')' : '')) + (a.why ? ' · ' + esc(a.why) : '') + '</div></div></div>';
}
let immHtmlPrev = null, immChipsPrev = new Set();
var immForce = false; // var: renderLive читает флаг и до этой строки // аналитик открыл стоп-лист ссылкой из тихого героя
document.addEventListener('click', (e) => {
  const t = e.target && e.target.closest ? e.target.closest('[data-imm-open]') : null;
  if (!t) return;
  e.preventDefault();
  immForce = true; renderImmunity(false);
  const d = document.querySelector('#immunity details.imm-more');
  if (d) { d.open = true; try { d.scrollIntoView({ block: 'nearest' }); } catch (er) { /* ignore */ } }
});
function renderImmunity(flash) {
  const box = $('#immunity'); if (!box) return;
  // без атаки карточка на «Сейчас» скрыта (строка-ссылка в герое), во время атаки — свёрнутая сводка
  box.classList.toggle('hidden', !(immForce || isAttackLive()));
  if (current === 'overview') { try { renderLive(); } catch (e) { /* ignore */ } }
  const list = sortIocs(iocList());
  if (!list.length && !B.seen.length && !B.pending.length) { box.innerHTML = ''; immHtmlPrev = null; immChipsPrev = new Set(); return; }
  const sts = list.map(effSt);
  const by = (s) => sts.filter((x) => x === s).length;
  const nAct = sts.filter(active).length;
  const last = B.lastIoc;
  const seen = B.seen.slice(0, 3).map((s) => '<span class="tag" style="white-space:normal">уже в стоп-листе · ' + esc(s.raw) + ' · ' + esc((s.sources && s.sources.length ? s.sources.join(' + ') : s.seenBy) || 'NEXUS') + (s.firstSeen ? ', получен ' + esc(NX.ago(s.firstSeen)) : '') + (s.seenBy ? ' · повторно: ' + esc(s.seenBy) : '') + '</span>').join('');
  const pend = B.pending.map(pendingRow).join('');
  const aud = B.audit.slice(-3).reverse().map(auditLine).join('');
  // анимация появления — только у карточки, впервые появившейся в блоке, и у новых реквизитов;
  // подсветка нового IOC — отдельным классом (box-shadow), фон-градиент карточки не трогается
  const chipKeys = new Set(list.slice(0, 10).map(iocKey));
  const isNewChip = (r) => !immChipsPrev.has(iocKey(r));
  const chips2 = list.slice(0, 10).map((r, i) => {
    const h = iocChip(r, sts[i]);
    return isNewChip(r) ? h.replace('class="ioc-chip"', 'class="ioc-chip ioc-new"') : h;
  }).join('');
  const hadCard = !!box.querySelector('.immune');
  // на «Сейчас» (без прокрутки на 1366×768) — одна строка-сводка; вся карточка — по раскрытию
  const prevDet = box.querySelector('details.imm-more');
  const wasOpen = !!(prevDet && prevDet.open);
  const sumLine = 'стоп-лист: ' + cnt(nAct, F.ioc) + (by('suspected') ? ' · на проверке: ' + by('suspected') : '') + (B.pending.length ? ' · ждут второй подписи: ' + B.pending.length : '');
  const html = '<details class="more imm-more mb"><summary>' + NX.icon('dna', '', 16) + ' Активная защита · ' + esc(sumLine) + '</summary><div class="more-b">' +
    '<div class="immune' + (hadCard ? '' : ' immune-in') + '">' +
    '<div class="row between wrap gap-l" style="align-items:flex-start">' +
      '<div class="grow" style="min-width:260px">' +
        '<div class="row wrap gap-s">' + NX.icon('dna', '', 20) + '<b>Активная защита · разведка угроз</b><span class="badge ok">стоп-лист: ' + esc(cnt(nAct, F.ioc)) + '</span>' +
          (by('suspected') ? '<span class="badge warn">на проверке: ' + by('suspected') + '</span>' : '') + (by('corroborated') ? '<span class="badge high">корреляция: ' + by('corroborated') + '</span>' : '') + (by('confirmed') ? '<span class="badge high">аналитиком: ' + by('confirmed') + '</span>' : '') + (by('revoked') ? '<span class="badge info">снято: ' + by('revoked') + '</span>' : '') + '</div>' +
        '<p class="small muted mt-s">Реквизиты, которые мошенники назвали в звонке-ловушке или во время звонка клиенту. Подозрение ≠ блокировка: один источник — только предупреждение и усиленная проверка перевода; удержание — после корреляции (граф связей, база дропов или 2+ независимых источника); окончательное решение — аналитик в четыре глаза. У каждой записи есть срок проверки и путь обжалования.</p>' +
        '<p class="tiny muted mt-s">Корреляция по графу в демо: для нового счёта или номера ' + esc(SYNTH_NOTE) + ', поэтому связь с дроп-сетью находится почти всегда.</p>' +
        (chips2 ? '<div class="row wrap gap-s mt-s">' + chips2 + '</div>' : '') +
        (seen ? '<div class="row wrap gap-s mt-s">' + seen + '</div>' : '') +
        (pend ? '<div class="mt"><div class="small muted">Ожидают второй подписи</div><div class="list">' + pend + '</div></div>' : '') +
      '</div>' +
      '<div class="col" style="min-width:210px;gap:12px">' +
        '<div><div class="small muted">Удержано переводов на эти реквизиты</div><div class="big danger-text">' + NX.num(B.stats.iocHeld) + '</div><div class="tiny muted">предотвращено ' + NX.fmt(B.stats.iocPrevented) + (B.stats.falseHeld ? ' · снято как ложные: ' + NX.num(B.stats.falseHeld) + ' (' + NX.fmt(B.stats.falseHeldSum) + ')' : '') + '</div></div>' +
        '<div><div class="small muted">Доставка реквизита в банк</div><div class="big">' + (last && last.lat != null ? last.lat + ' мс' : '—') + '</div><div class="tiny muted">' + TRANSPORT + ' · в проде Kafka, SLA &lt; 1 с</div></div>' +
        '<div><div class="small muted mb" style="margin-bottom:6px">Роль</div>' + roleSwitchHTML() + '</div>' +
      '</div>' +
    '</div>' +
    (aud ? '<div class="divider"></div><div class="row between wrap"><span class="small muted">Журнал аудита · записи только добавляются</span><button type="button" class="btn sm ghost" data-audit="1">Весь журнал</button></div><div class="list">' + aud + '</div>' : '') +
    '</div></div></details>';
  // сравниваем разметку без одноразовых классов анимации: та же картинка — не переписываем DOM
  const cmp = html.replace(' immune-in', '').split('class="ioc-chip ioc-new"').join('class="ioc-chip"');
  if (!(hadCard && cmp === immHtmlPrev)) {
    box.innerHTML = wasOpen ? html.replace('<details class="more imm-more mb">', '<details class="more imm-more mb" open>') : html;
    immHtmlPrev = cmp;
  }
  immChipsPrev = chipKeys;
  if (flash) {
    const card = box.querySelector('.immune');
    if (card) { card.classList.remove('immune-flash'); void card.offsetWidth; card.classList.add('immune-flash'); }
  }
}
function openAudit() {
  const rows = B.audit.slice().reverse().map(auditLine).join('') || '<div class="empty">Записей пока нет</div>';
  bmodal('<div class="row between wrap"><h3>Журнал аудита</h3><span class="badge plain">' + esc(cnt(B.audit.length, F.entry)) + '</span></div><p class="small muted">Кто, когда и почему изменил статус реквизита, инцидента или счёта. Записи только добавляются.</p><div class="list mt" style="max-height:60vh;overflow:auto">' + rows + '</div><div class="row mt" style="justify-content:flex-end"><button type="button" class="btn" data-close>Закрыть</button></div>', { wide: true });
}

// новый реквизит от приманки / Защиты звонка
const corrTimers = {};
function handleIocs(p, msg) {
  const items = (p && p.items) || [];
  if (!items.length) return;
  const t0 = Number(p.t0) || (msg && msg.ts) || Date.now();
  const lat = Math.max(0, Date.now() - t0);
  items.forEach((it) => {
    if (!it || !it.kind) return;
    remember(it);
    B.iocMeta[iocKey(it)] = { lat, at: Date.now(), via: TRANSPORT, client: String(p.client || ''), source: String(p.source || it.source || '') };
    const st = effSt(it);
    // ручное удержание аналитиком — не разведданные: синтетическую историю ему не строим
    const res = NX.Graph ? NX.Graph.addIoc(it, { status: st, history: !noSynth(it) }) : null;
    if (res && res.node && res.corroborated && active(st)) scheduleCorroboration(it, res);
  });
  B.lastIoc = { key: iocKey(items[0]), lat, at: Date.now() };
  saveB();
  if (NX.Graph && NX.Graph.detected) renderRings(NX.Graph.detect());
  renderImmunity(true);
  if (current === 'graph' && NX.Graph && NX.Graph.selected) nodePanel(NX.Graph.selected);
  const first = items[0];
  NX.toast('Реквизит в стоп-листе за ' + lat + ' мс', cnt(items.length, F.ioc) + ' · ' + (p.source || 'NEXUS') + ' · статус: ' + stLabel(effSt(first)), 'warn', 'dna');
  logCycle('investigate', 'Стоп-лист: ' + cnt(items.length, F.ioc) + ' от «' + (p.source || 'NEXUS') + '» · ' + stLabel(effSt(first)));
  if (current === 'graph') renderChainPanel();
  NX.bus.emit('ioc_received', { items: items.map(brief), latencyMs: lat, transport: TRANSPORT, source: p.source || '', client: p.client || '', t0 });
}
function handleSeen(p) {
  const items = (p && p.items) || [];
  if (!items.length) return;
  items.forEach((it) => {
    remember(it);
    B.seen.unshift({ ts: Date.now(), kind: it.kind, value: it.value, raw: String(it.matched || it.raw || it.value || ''), seenBy: String(it.seenBy || p.source || ''), sources: srcList(it).slice(), firstSeen: it.firstSeen || it.ts || null, status: effSt(it) });
    if (NX.Graph) NX.Graph.setIocStatus(it.kind, it.value, effSt(it));
  });
  B.seen = B.seen.slice(0, 20);
  saveB();
  renderImmunity(false);
  const it = items[0];
  NX.toast('Реквизит уже в стоп-листе', dispIoc(it) + ' · ' + srcText(it) + (it.firstSeen ? ', получен ' + NX.ago(it.firstSeen) : ''), 'info', 'dna');
}
function handleIocUpdate(p, local) {
  const it = p && p.item;
  if (!it || !it.kind) return;
  remember(it);
  const st = effSt(it);
  if (NX.Graph) {
    NX.Graph.setIocStatus(it.kind, it.value, st);
    if (!local && NX.Graph.detected) renderRings(NX.Graph.detect());
  }
  renderImmunity(false);
  if (current === 'graph' && NX.Graph && NX.Graph.selected) nodePanel(NX.Graph.selected);
  if (!local && p.from !== st) NX.toast('Реквизит в стоп-листе: ' + stLabel(st), dispIoc(it) + ' · ' + srcText(it), strong(st) ? 'high' : 'info', 'dna');
}
function scheduleCorroboration(it, res, delay) {
  const k = iocKey(it);
  if (corrTimers[k]) return;
  corrTimers[k] = setTimeout(() => { delete corrTimers[k]; corroborateFromGraph(it, res, 0); }, delay == null ? 1400 : delay);
}
// Корреляция по графу: если узел реквизита связан с известной дроп-сетью — +сигнал 'graph' (α += 2)
function corroborateFromGraph(it, res, attempt) {
  if (dead || !it || !NX.Graph) return null;
  const k = iocKey(it);
  if (corrTimers[k]) { clearTimeout(corrTimers[k]); delete corrTimers[k]; }
  let rec = null;
  try { rec = NX.iocs.find(it.kind, it.value); } catch (e) { rec = null; }
  if (!rec) {
    // запись ещё не синхронизировалась из другой вкладки — повторить
    if ((attempt || 0) < 3) setTimeout(() => corroborateFromGraph(it, res, (attempt || 0) + 1), 800);
    return null;
  }
  const before = effSt(rec);
  if (!active(before)) return rec;
  const r2 = res && res.node && NX.Graph.nodes.indexOf(res.node) >= 0 ? res : NX.Graph.addIoc(rec, { status: before, history: !noSynth(rec) });
  if (!r2 || !r2.node || !NX.Graph.inNetwork(r2.node)) return rec;
  if ((rec.signals || []).indexOf('graph') >= 0) { NX.Graph.setIocStatus(rec.kind, rec.value, before); return rec; }
  const path = NX.Graph.explainPath(r2.node, NX.Graph.hub);
  const synth = NX.Graph.isSynthetic ? NX.Graph.isSynthetic(r2.node) : !!r2.node.synthHistory;
  const why = 'Связь с известной дроп-сетью в графе' + (path ? ': ' + path.text : '') + (synth ? ' (' + SYNTH_NOTE + ')' : '');
  const upd = NX.iocs.corroborate(rec.value, { signal: 'graph', by: 'Граф связей (корреляция)', why, synthetic: synth }, rec.kind);
  const cur = upd || rec;
  remember(cur);
  const after = effSt(cur);
  NX.Graph.setIocStatus(rec.kind, rec.value, after);
  audit('ioc_corroborate', iocKey(rec), dispIoc(rec), why, { who: 'NEXUS · граф связей', role: 'система', dup: true });
  if (after !== before) NX.toast('Реквизит в стоп-листе: ' + stLabel(after), dispIoc(rec) + ' · связь с дроп-сетью в графе' + (synth ? ' (демо: история счёта сгенерирована)' : ''), 'high', 'graph');
  if (NX.Graph.detected) renderRings(NX.Graph.detect());
  renderImmunity(false);
  if (current === 'graph' && NX.Graph.selected) nodePanel(NX.Graph.selected);
  return cur;
}
function scheduleReplayCorrelation() {
  if (!NX.Graph) return;
  let i = 0;
  iocList().forEach((r) => {
    const st = effSt(r);
    if (st !== 'suspected' || (r.signals || []).indexOf('graph') >= 0) return;
    const n = NX.Graph.findIoc(r.kind, r.value);
    if (n && NX.Graph.inNetwork(n)) scheduleCorroboration(r, { node: n }, 1500 + 300 * i++);
  });
}

// решения аналитика
function confirmIocStep(r, why) {
  const key = iocKey(r), role = roleOf();
  const st = effSt(r);
  if (st === 'confirmed') { NX.toast('Уже подтверждён', dispIoc(r) + ' · ' + stLabel(st), 'info', 'check'); return 'done'; }
  if (!active(st)) { NX.toast('Реквизит не действует', stLabel(st) + ' — подтверждение недоступно', 'warn', 'info'); return 'inactive'; }
  const p = B.pending.find((x) => x.kind === 'ioc_confirm' && x.ref === key);
  if (!p) {
    B.pending.push({ id: NX.uid('ap'), kind: 'ioc_confirm', ref: key, label: dispIoc(r), role, by: signer(role), ts: Date.now(), why: why || '' });
    audit('ioc_confirm_request', key, dispIoc(r), why || '');
    NX.toast('Подпись 1 из 2', 'Подтверждение реквизита ждёт второй подписи: ' + ROLES[otherRole(role)].title.toLowerCase(), 'info', 'users');
    renderImmunity(false);
    return 'requested';
  }
  if (p.role === role) { NX.toast('Нужна вторая подпись', 'Подтвердить должен другой сотрудник — переключите роль на «' + ROLES[otherRole(role)].title + '»', 'warn', 'users'); return 'same'; }
  const by = p.by + ' + ' + signer(role);
  const res = NX.iocs.confirm(r.value, by, why || p.why || 'Подтверждено в четыре глаза', r.kind, { allowRevoked: true });
  if (!res) { NX.toast('Не удалось подтвердить', 'Запись реквизита ещё синхронизируется — повторите через секунду', 'warn', 'info'); return 'fail'; }
  remember(res);
  B.pending = B.pending.filter((x) => x !== p);
  audit('ioc_confirm', key, dispIoc(r), by, { dup: true });
  if (NX.Graph) { NX.Graph.setIocStatus(r.kind, r.value, 'confirmed'); if (NX.Graph.detected) renderRings(NX.Graph.detect()); }
  NX.toast('Реквизит подтверждён аналитиком', dispIoc(r) + ' · две подписи', 'ok', 'shieldCheck');
  renderImmunity(false);
  return 'confirmed';
}
// Снятие реквизита. Запись, подтверждённую аналитиком в четыре глаза, снимают тоже две подписи
// (pending 'ioc_revoke'); на проверке / корреляция — решение одного аналитика.
function revokeIoc(r, why) {
  const key = iocKey(r), role = roleOf();
  const st = effSt(r);
  const pr = B.pending.find((x) => x.kind === 'ioc_revoke' && x.ref === key);
  const reason = why || (pr && pr.why) || '';
  if (!reason) { NX.toast('Укажите основание', 'Для снятия реквизита нужна причина — она попадёт в журнал', 'warn', 'info'); return false; }
  let by = signer(role);
  if (st === 'confirmed') {
    if (!pr) {
      B.pending.push({ id: NX.uid('ap'), kind: 'ioc_revoke', ref: key, label: dispIoc(r), role, by: signer(role), ts: Date.now(), why: reason });
      audit('ioc_revoke_request', key, dispIoc(r), reason);
      NX.toast('Подпись 1 из 2', 'Снятие подтверждённого реквизита ждёт второй подписи: ' + ROLES[otherRole(role)].title.toLowerCase(), 'info', 'users');
      renderImmunity(false);
      return 'requested';
    }
    if (pr.role === role) { NX.toast('Нужна вторая подпись', 'Снять подтверждённый реквизит должен другой сотрудник — переключите роль на «' + ROLES[otherRole(role)].title + '»', 'warn', 'users'); return 'same'; }
    by = pr.by + ' + ' + signer(role);
  }
  const res = NX.iocs.revoke(r.value, by, reason, r.kind);
  if (!res) { NX.toast('Не удалось снять', 'Запись реквизита не найдена — повторите через секунду', 'warn', 'info'); return false; }
  remember(res);
  B.pending = B.pending.filter((p) => !((p.kind === 'ioc_confirm' || p.kind === 'ioc_revoke') && p.ref === key));
  audit('ioc_revoke', key, dispIoc(r), reason + (st === 'confirmed' ? ' · ' + by : ''), { dup: true });
  const rel = releaseHolds(res, reason);
  if (NX.Graph) { NX.Graph.setIocStatus(r.kind, r.value, 'revoked'); if (NX.Graph.detected) renderRings(NX.Graph.detect()); }
  NX.toast('Реквизит снят', dispIoc(r) + ' · ложное срабатывание, ограничения не применяются' + (rel.n ? ' · снято удержаний: ' + rel.n + ' (' + NX.fmt(rel.sum) + ')' : ''), 'info', 'check');
  renderImmunity(false);
  render();
  if (liveState.hold) renderLive();
  return true;
}
// Реквизит признан ложным срабатыванием: его удержания больше не «предотвращённое мошенничество».
function releaseHolds(r, why) {
  const out = { n: 0, sum: 0 };
  if (!r || !r.kind) return out;
  const key = iocKey(r), now = Date.now();
  const incIds = [];
  B.holds.forEach((h) => {
    if (h.released || h.kind !== r.kind || h.value !== r.value) return;
    h.released = true; h.releasedAt = now; h.releaseWhy = String(why || '');
    out.n++; out.sum += Number(h.amount) || 0;
    if (h.incidentId) incIds.push(h.incidentId);
  });
  if (out.n) {
    B.stats.iocHeld = Math.max(0, B.stats.iocHeld - out.n);
    B.stats.iocPrevented = Math.max(0, B.stats.iocPrevented - out.sum);
    B.stats.falseHeld += out.n;
    B.stats.falseHeldSum += out.sum;
    audit('hold_release', key, dispIoc(r), cnt(out.n, F.tr) + ' · ' + NX.fmt(out.sum) + (why ? ' · ' + why : ''), { dup: true });
  }
  incIds.forEach((id) => {
    const inc = B.incidents.find((i) => i.id === id);
    if (inc && inc.status !== 'false_positive') setStatus(inc, 'false_positive', 'Реквизит получателя снят как ложное срабатывание — удержание перевода снято');
  });
  // ручное удержание счёта по этому реквизиту тоже снимается
  B.held = B.held.filter((acc) => {
    if (accKey(acc) !== key) return true;
    const nd = NX.Graph ? NX.Graph.byAccount(acc) : null;
    if (nd) { nd.manualHold = false; if (!nd.iocValue) nd.blocked = false; }
    return false;
  });
  if (NX.Graph) { const nd = NX.Graph.findIoc(r.kind, r.value); if (nd) nd.manualHold = false; }
  if (liveState.hold && liveState.hold.iocId === r.id) liveState.hold.released = true;
  saveB();
  return out;
}
function approve(id) {
  const p = B.pending.find((x) => x.id === id);
  if (!p) return;
  if (p.kind === 'ioc_confirm') {
    const r = findIocByKey(p.ref);
    if (r) confirmIocStep(r, p.why);
    else { B.pending = B.pending.filter((x) => x !== p); saveB(); NX.toast('Запрос снят', 'Реквизит больше не найден в стоп-листе', 'info', 'info'); }
  } else if (p.kind === 'ioc_revoke') {
    const r = findIocByKey(p.ref);
    if (r) revokeIoc(r, p.why);
    else { B.pending = B.pending.filter((x) => x !== p); saveB(); NX.toast('Запрос снят', 'Реквизит больше не найден в стоп-листе', 'info', 'info'); }
  } else if (p.kind === 'ring_hold') {
    if (NX.Graph && !NX.Graph.detected) renderRings(NX.Graph.detect());
    ringHoldStep(p.ref.slice(5));
  }
  renderImmunity(false);
  if (modalRefresh && NX.isModalOpen()) modalRefresh();
}

let modalRefresh = null;
const IOC_ACTION_RU = { suspected: 'Получен, на проверке', corroborate: 'Корреляция', corroborated: 'Статус: подтверждён корреляцией', confirmed: 'Подтверждён аналитиком', revoked: 'Снят: ложное срабатывание', expired: 'Срок проверки истёк', hold: 'Удержание счёта аналитиком (одна подпись)' };
const POLICY = {
  suspected: 'Один источник: переводы на реквизит проходят усиленную проверку (подтверждение, пауза, звонок клиенту), без удержания. Удержание — после корреляции или решения аналитика.',
  corroborated: 'Подтверждён корреляцией: переводы на реквизит удерживаются для проверки (hold до 72 ч). Окончательное решение — аналитик в четыре глаза.',
  confirmed: 'Подтверждён аналитиком (две подписи): переводы удерживаются, реквизит можно передать в Антифрод-центр НБРК.',
  revoked: 'Снят как ложное срабатывание: ограничения не применяются. Владелец счёта может обжаловать решение через отделение или колл-центр.',
  expired: 'Срок проверки истёк: реквизит не влияет на решения, пока его снова не назовёт мошенник.',
};
function openIoc(ref) {
  const r = findIoc(ref) || findIocByKey(ref);
  if (!r) { NX.toast('Реквизит не найден', 'Возможно, стоп-лист был сброшен', 'info', 'info'); return; }
  const st = effSt(r), key = iocKey(r), role = roleOf();
  const m = B.iocMeta[key] || {};
  const node = NX.Graph ? NX.Graph.findIoc(r.kind, r.value) : null;
  const path = node && NX.Graph.hub ? NX.Graph.explainPath(node, NX.Graph.hub) : null;
  const allHolds = B.holds.filter((h) => h.kind === r.kind && h.value === r.value);
  const holds = allHolds.filter((h) => !h.released);
  const released = allHolds.length - holds.length;
  const heldSum = holds.reduce((a, h) => a + (h.amount || 0), 0);
  const pend = B.pending.find((x) => x.kind === 'ioc_confirm' && x.ref === key);
  const pendRev = B.pending.find((x) => x.kind === 'ioc_revoke' && x.ref === key);
  const synth = !!(node && NX.Graph.isSynthetic && NX.Graph.isSynthetic(node));
  let revokeBtn = '';
  if (st !== 'revoked') {
    if (st !== 'confirmed') revokeBtn = '<button type="button" class="btn" id="iocRevoke">' + NX.icon('x') + 'Снять (ложное срабатывание)</button>';
    else if (!pendRev) revokeBtn = '<button type="button" class="btn" id="iocRevoke">' + NX.icon('x') + 'Снять · подпись 1 из 2</button>';
    else if (pendRev.role === role) revokeBtn = '<button type="button" class="btn" disabled>Снятие ждёт второй подписи: ' + esc(ROLES[otherRole(role)].title.toLowerCase()) + '</button>';
    else revokeBtn = '<button type="button" class="btn" id="iocRevoke">' + NX.icon('x') + 'Утвердить снятие · подпись 2 из 2</button>';
  }
  const hist = (r.history || []).map((h) => ({ ts: h.ts, t: (IOC_ACTION_RU[h.action] || h.action) + (h.why ? ': ' + h.why : ''), by: h.by }));
  B.audit.filter((a) => a.ref === key && !a.dup).forEach((a) => hist.push({ ts: a.ts, t: (AUDIT_RU[a.action] || a.action) + (a.why ? ': ' + a.why : ''), by: a.who + (a.role ? ' (' + String(a.role).toLowerCase() + ')' : '') }));
  hist.sort((a, b) => a.ts - b.ts);
  const quote = quoteOf(r);
  let confirmBtn;
  if (st === 'confirmed') confirmBtn = '<button type="button" class="btn ok" disabled>Подтверждён (две подписи)</button>';
  else if (!active(st)) confirmBtn = '';
  else if (!pend) confirmBtn = '<button type="button" class="btn danger" id="iocConfirm">' + NX.icon('users') + 'Подтвердить · подпись 1 из 2</button>';
  else if (pend.role === role) confirmBtn = '<button type="button" class="btn" disabled>Ждёт второй подписи: ' + esc(ROLES[otherRole(role)].title.toLowerCase()) + '</button>';
  else confirmBtn = '<button type="button" class="btn danger" id="iocConfirm">' + NX.icon('shieldCheck') + 'Утвердить · подпись 2 из 2</button>';
  const conf = typeof r.conf === 'number' ? r.conf : (r.alpha || 1) / ((r.alpha || 1) + (r.beta || 3));
  // стандартное окно: подтвердить (primary) · показать в графе (secondary) · снять (ghost); АФЦ — в «Ещё ▾»
  const ghostRevoke = revokeBtn.replace('class="btn"', 'class="btn ghost"');
  const primConfirm = confirmBtn.replace('class="btn danger"', 'class="btn primary"');
  const box = stdModal({
    title: 'Реквизит в стоп-листе', type: NX.IOC_KIND[r.kind] || r.kind, statusHtml: stChip(st),
    body: '<div class="mono" style="font-size:16px;word-break:break-all">' + esc(dispIoc(r)) + '</div>' +
      sec('Что произошло', '<dl class="kv">' +
        '<dt>Источники</dt><dd>' + esc(srcText(r)) + '</dd>' +
        '<dt>Получен</dt><dd>' + esc(NX.dateTime(r.firstSeen || r.ts)) + ' · ' + esc(NX.ago(r.firstSeen || r.ts)) + '</dd>' +
        '<dt>Удержано переводов</dt><dd>' + holds.length + (heldSum ? ' · ' + NX.fmt(heldSum) : '') + (released ? ' · снято как ложные: ' + released : '') + '</dd>' +
        '<dt>Проверка до</dt><dd>' + (r.expiresAt ? esc(NX.dateTime(r.expiresAt)) : '—') + '</dd></dl>' +
        (quote ? '<div class="small mt-s">«' + esc(quote) + '» <span class="tiny muted">— фраза мошенника</span></div>' : '')) +
      sec('Что это значит', '<div class="notice' + (st === 'suspected' ? ' warn' : '') + '">' + esc(r.kind === 'merchant' && NX.LeakRadar && NX.LeakRadar.iocPolicy ? NX.LeakRadar.iocPolicy(st, r.value) : POLICY[st] || '') + '</div>' +
        (!strong(st) && NX.iocHeld && NX.iocHeld(r) ? '<div class="notice warn mt-s">Счёт удержан аналитиком (hold до ' + esc(NX.dateTime(r.hold.until)) + ', ' + esc(r.hold.by || 'аналитик') + '): переводы клиентов на реквизит удерживаются. Это решение одного аналитика — статус «подтверждён аналитиком» требует второй подписи.</div>' : '') +
        (path ? '<div class="small mt-s"><span class="muted">Путь в графе:</span> ' + esc(path.text) + '</div>' : r.kind === 'domain' ? '<div class="small muted mt-s">Сайт не участвует в денежных потоках — корреляция по графу невозможна, нужен второй независимый источник.</div>' : '') +
        (pendRev ? '<div class="notice mt-s">Снятие запрошено: ' + esc(pendRev.by) + ' · основание: ' + esc(pendRev.why || '—') + '. Вторую подпись ставит другой сотрудник.</div>' : '') +
        (pend ? '<div class="notice mt-s">Подпись 1: ' + esc(pend.by) + ' · ' + esc(NX.ago(pend.ts)) + '. Вторую подпись ставит другой сотрудник.</div>' : '')) +
      sec('Журнал', '<div class="list small" style="max-height:200px;overflow:auto">' + (hist.map((h) => '<div class="li"><span class="mono tiny muted">' + NX.time(h.ts) + '</span><div class="grow"><div>' + esc(h.t) + '</div><div class="tiny muted">' + esc(h.by || '') + '</div></div></div>').join('') || '<span class="muted">Пока пусто</span>') + '</div>' +
        '<div class="row wrap between mt-s" style="align-items:flex-end"><div>' + roleSwitchHTML() + '</div><div class="field grow" style="min-width:min(220px,100%);margin:0"><input class="input" id="iocWhy" placeholder="Основание решения (для снятия — обязательно)…" aria-label="Основание решения"></div></div>') +
      NX.ui.details('<dl class="kv"><dt>Доставка в банк</dt><dd>' + (m.lat != null ? m.lat + ' мс · ' + esc(m.via || TRANSPORT) : '—') + '</dd>' +
        '<dt>Доверие</dt><dd>' + String(Math.round(conf * 100) / 100).replace('.', ',') + ' · Beta(α=' + (r.alpha || 1) + ', β=' + (r.beta || 3) + ')</dd></dl>' +
        (synth ? '<p class="tiny muted mt-s">Корреляция по графу: ' + esc(SYNTH_NOTE) + '.</p>' : '')),
    primary: primConfirm, secondary: node ? '<button type="button" class="btn" id="iocGraph">' + NX.icon('graph') + 'Показать в графе</button>' : '', ghost: ghostRevoke,
    more: ['<button type="button" class="btn ghost sm bm-mi" id="iocAfc">' + NX.icon('send') + 'Реквизит в АФЦ (симуляция)</button>'],
    onClose: () => { modalRefresh = null; },
  });
  modalRefresh = () => openIoc(r.id);
  const why = () => { const el = $('#iocWhy', box); return el ? el.value.trim() : ''; };
  const bg = $('#iocGraph', box); if (bg) bg.onclick = () => { NX.closeModal(); focusGraphOnIoc(r); };
  const ba = $('#iocAfc', box); if (ba) ba.onclick = () => openAfc(r, null);
  const br = $('#iocRevoke', box); if (br) br.onclick = () => { if (revokeIoc(r, why())) openIoc(r.id); };
  const bc = $('#iocConfirm', box); if (bc) bc.onclick = () => { confirmIocStep(r, why()); openIoc(r.id); };
}

/* ---------- передача в АФЦ НБРК и STR (симуляция) ---------- */
function afcPackage(r, inc) {
  const iso = (t) => (t ? new Date(t).toISOString() : null);
  const st = r ? effSt(r) : null;
  const node = r && NX.Graph ? NX.Graph.findIoc(r.kind, r.value) : null;
  const path = node ? NX.Graph.explainPath(node, NX.Graph.hub) : null;
  const ppr = node ? NX.Graph.ppr(node, { top: 5 }) : [];
  const holds = r ? B.holds.filter((h) => h.kind === r.kind && h.value === r.value && !h.released) : [];
  const parsed = !r && inc ? safeParse(inc.account) : null;
  const synth = !!(node && NX.Graph.isSynthetic && NX.Graph.isSynthetic(node));
  return {
    format: 'nexus.ioc-share · демо-формат (симуляция)',
    created_at: new Date().toISOString(),
    sender: 'Fraud Fusion Center банка-участника (концепт команды)',
    recipient: 'Антифрод-центр НБРК — симуляция, ничего не отправляется',
    prepared_by: signer(),
    ioc: r
      ? { type: r.kind, value: dispIoc(r), normalized: r.value, status: st, status_label: stLabel(st), confidence: r.conf, sources: srcList(r), first_seen: iso(r.firstSeen || r.ts), last_seen: iso(r.lastSeen), review_until: iso(r.expiresAt) }
      : { type: parsed ? parsed.kind : 'unknown', value: inc ? dispAcc(inc.account) : '', normalized: parsed ? parsed.value : null, status: 'not_in_stoplist', status_label: 'нет в стоп-листе NEXUS' },
    evidence: {
      incident: inc ? { id: inc.id, type: inc.type, amount_kzt: inc.amount || 0, risk_index_0_100: Number(inc.score) || 0, created_at: iso(inc.ts), source: inc.source } : null,
      graph_path: path ? path.text : null,
      graph_history: synth ? 'synthetic_demo — ' + SYNTH_NOTE : node ? 'graph' : null,
      related_accounts_ppr: ppr.map((x) => ({ label: x.node.label, account: NX.Graph.disp(x.node), relative_score: x.rel })),
      held_transfers: holds.length,
      held_amount_kzt: holds.reduce((a, h) => a + (h.amount || 0), 0),
    },
    approvals: r ? (r.history || []).filter((h) => h.action === 'confirmed' || h.action === 'corroborated').map((h) => ({ at: iso(h.ts), by: h.by, why: h.why })) : [],
    note: 'Синтетические данные демо. В проде — обмен по регламенту АФЦ НБРК через комплаенс банка.',
  };
}
function copyText(s) {
  const done = () => NX.toast('Скопировано', 'Текст в буфере обмена', 'ok', 'check');
  const fallback = () => {
    try {
      const ta = document.createElement('textarea');
      ta.value = s; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      const ok = document.execCommand && document.execCommand('copy');
      document.body.removeChild(ta);
      if (ok) done(); else NX.toast('Не удалось скопировать', 'Выделите текст и скопируйте вручную', 'warn', 'info');
    } catch (e) { NX.toast('Не удалось скопировать', 'Выделите текст и скопируйте вручную', 'warn', 'info'); }
  };
  try { if (navigator.clipboard && navigator.clipboard.writeText) { navigator.clipboard.writeText(s).then(done, fallback); return; } } catch (e) { /* ignore */ }
  fallback();
}
function openAfc(r, inc) {
  const pkg = afcPackage(r, inc);
  const json = JSON.stringify(pkg, null, 2);
  const ref = r ? iocKey(r) : inc ? 'inc:' + inc.id : '';
  audit('afc_package', ref, r ? dispIoc(r) : inc ? inc.title : '', 'симуляция, не отправлен');
  if (inc) { inc.notes = inc.notes || []; inc.notes.push({ ts: Date.now(), t: 'Сформирован пакет для АФЦ НБРК (симуляция, не отправлен)', by: signer() }); saveB(); }
  const st = r ? effSt(r) : null;
  const box = bmodal('<h3>Передача в Антифрод-центр НБРК</h3><p class="small muted">Симуляция: пакет формируется, но никуда не отправляется. В проде — обмен через комплаенс банка по регламенту АФЦ.</p>' +
    (st === 'suspected' ? '<div class="notice warn mt-s">Реквизит на проверке (один источник). Передавать рекомендуем после корреляции или подтверждения аналитиком.</div>' : '') +
    (!r ? '<div class="notice warn mt-s">Реквизита нет в стоп-листе NEXUS — в пакете только данные инцидента.</div>' : '') +
    '<pre class="mono" id="afcJson" style="white-space:pre-wrap;word-break:break-word;font-size:12px;max-height:48vh;overflow:auto;background:var(--bg2);border:1px solid var(--line);border-radius:10px;padding:12px;margin-top:12px">' + esc(json) + '</pre>' +
    '<div class="row wrap mt" style="justify-content:flex-end">' + (r ? '<button type="button" class="btn" id="afcBack">← К карточке реквизита</button>' : inc ? '<button type="button" class="btn" id="afcBack">← К инциденту</button>' : '') + '<button type="button" class="btn" id="afcCopy">Скопировать JSON</button><button type="button" class="btn primary" data-close>Готово</button></div>', { wide: true });
  const bb = $('#afcBack', box); if (bb) bb.onclick = () => (r ? openIoc(r.id) : openIncident(inc.id));
  const bc = $('#afcCopy', box); if (bc) bc.onclick = () => copyText(json);
  NX.toast('Пакет для АФЦ НБРК сформирован', 'Симуляция: ничего не отправлено', 'info', 'send');
}
function openStr(i) {
  const hit = iocForAccount(i.account);
  const lines = [
    'ЧЕРНОВИК · сообщение о подозрительной операции · не отправлено',
    'Адресат: АФМ РК — через подразделение комплаенса банка (ПОД/ФТ)',
    'Подготовлен: ' + NX.dateTime(Date.now()) + ' · ' + signer(),
    '',
    '1. Операция',
    '   Дата и время: ' + NX.dateTime(i.ts),
    '   Сумма: ' + (i.amount ? NX.fmt(i.amount) : 'нет (попытка без суммы)'),
    '   Клиент-инициатор: ' + String(i.client || ''),
    '   Реквизит получателя: ' + dispAcc(i.account),
    '2. Основания подозрения',
    '   Схема: ' + String(i.type || ''),
    '   Источник сигнала: ' + String(i.source || ''),
    '   Индекс риска NEXUS: ' + (Number(i.score) || 0) + ' из 100',
  ].concat((i.factors || []).map((f) => '   — ' + factorText(f)))
    .concat(['3. Хронология'])
    .concat((i.chain || []).map((c) => '   ' + NX.time(c.ts) + ' — ' + String(c.t)))
    .concat([
      '4. Стоп-лист NEXUS: ' + (hit ? stLabel(effSt(hit)) + ' · источники: ' + srcText(hit) : 'реквизит не в стоп-листе'),
      '5. Меры банка: ' + (i.status === 'resolved' ? 'операции по счёту получателя приостановлены (hold), реквизит на проверке' : 'операция удержана для проверки; дальнейшие меры — по решению комплаенса'),
      '',
      'Данные синтетические (демо). Форма упрощена; итоговая — по требованиям АФМ.',
    ]);
  const text = lines.join('\n');
  i.notes = i.notes || [];
  i.notes.push({ ts: Date.now(), t: 'Сформирован черновик сообщения в АФМ (не отправлен)', by: signer() });
  audit('str_draft', 'inc:' + i.id, i.title, 'черновик, не отправлен');
  const box = bmodal('<h3>Черновик сообщения в АФМ</h3><p class="small muted">Сообщение о подозрительной операции для комплаенса. В прототипе ничего не отправляется; текст можно отредактировать и скопировать.</p>' +
    '<textarea class="input mono" id="strText" rows="16" style="width:100%;font-size:12px;margin-top:12px;resize:vertical">' + esc(text) + '</textarea>' +
    '<div class="row wrap mt" style="justify-content:flex-end"><button type="button" class="btn" id="strBack">← К инциденту</button><button type="button" class="btn" id="strCopy">Скопировать</button><button type="button" class="btn primary" data-close>Готово</button></div>', { wide: true });
  const bb = $('#strBack', box); if (bb) bb.onclick = () => openIncident(i.id);
  const bc = $('#strCopy', box); if (bc) bc.onclick = () => { const ta = $('#strText', box); copyText(ta ? ta.value : text); };
}

// импорт ESM только для чтения: другие модули меняют эти переменные через сеттеры
function setModalRefresh(v) { modalRefresh = v; }

export { approve, auditLine, confirmIocStep, corroborateFromGraph, handleIocUpdate, handleIocs, handleSeen, immForce,
  modalRefresh, openAfc, openAudit, openIoc, openStr, renderImmunity, roleSwitchHTML, scheduleReplayCorrelation,
  setModalRefresh };
