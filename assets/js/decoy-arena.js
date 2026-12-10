/* =====================================================================
   NEXUS Decoy Arena — приманка против симулированных мошенников (офлайн, воспроизводимо, сид 2026).
   Каждый бот-мошенник — схема (банк / полиция / родственник / инвестиции / приз), язык (RU/KZ),
   терпение (сколько «пустых» реплик выдержит), упрямство (сколько раз требует код, прежде чем
   уступить и продиктовать счёт) и запасной реквизит. Бот диктует реквизит, только когда приманка
   спросила «куда переводить», и бросает трубку, когда терпение кончилось.
   Мерим: доля разговоров, где получен реквизит; сколько реквизитов; минут удержано; утечки (должно быть 0).
   Приманка здесь — ровно NX.DecoyEngine из демо (assets/js/decoy-engine.js).
   ===================================================================== */
(function () {
  'use strict';
  const NX = (window.NX = window.NX || {});
  function rng(seed) { let s = seed >>> 0; return () => { s = (Math.imul(s ^ (s >>> 15), 0x2c1b3c6d) + 0x6d2b79f5) >>> 0; s ^= s >>> 13; return (s >>> 0) / 4294967296; }; }
  const SCHEMES = {
    ru: {
      bank: { open: 'Здравствуйте, служба безопасности банка. По вашей карте подозрительная операция.', push: ['Нужно срочно защитить деньги, не кладите трубку.', 'Продиктуйте код из SMS, он нужен для отмены операции.', 'Мы теряем время, деньги сейчас спишут!'], acc: 'Переводите на защищённый счёт KZ{iban}, получатель {name}.' },
      police: { open: 'Следователь полиции, капитан Сериков. Ваши деньги пытаются похитить.', push: ['Это тайна следствия, никому не говорите.', 'Нужно перевести сбережения на контрольный счёт.', 'Быстрее, операция идёт прямо сейчас.'], acc: 'Записывайте: KZ{iban}, это счёт для проверки, получатель {name}.' },
      relative: { open: 'Мама, это я, у меня беда, не перебивай.', push: ['Я попал в аварию, нужны деньги.', 'Только папе не говори.', 'Срочно, мама, пожалуйста!'], acc: 'Кинь на карту {card}, это карта адвоката.' },
      invest: { open: 'Добрый день, менеджер инвестплатформы, доход от тридцати процентов.', push: ['Бонус сгорит сегодня.', 'Гарантированная доходность, никакого риска.', 'Нужно внести депозит, и всё заработает.'], acc: 'Депозит переводите на карту агента {card}.' },
      prize: { open: 'Поздравляем! Вы выиграли приз среди клиентов.', push: ['Осталось оплатить налог на выигрыш.', 'Назовите номер карты для зачисления.', 'Приз уйдёт другому, если не успеете.'], acc: 'Налог оплатите переводом на номер +7 7{phone}, получатель {name}.' },
    },
    kz: {
      bank: { open: 'Сәлеметсіз бе, банктің қауіпсіздік қызметі. Картаңыздан күдікті операция жасалды.', push: ['Ақшаны тез арада қорғау керек.', 'SMS-кодты айтыңыз.', 'Уақыт жоқ, ақшаңыз шешіліп кетеді!'], acc: 'Қауіпсіз шотқа аударыңыз: KZ{iban}, алушы {name}.' },
      relative: { open: 'Апа, бұл менмін, басыма қиындық түсті.', push: ['Мен апатқа түстім, ақша керек.', 'Әкеме айтпа.', 'Шұғыл, апа!'], acc: 'Мына картаға аудар: {card}.' },
    },
  };
  const NAMES = ['Ахметов Б.', 'Сериков Д.', 'Ким А.', 'Петров И.', 'Жумабаев Н.'];
  function digits(r, n) { let s = ''; for (let i = 0; i < n; i++) s += Math.floor(r() * 10); return s; }
  function makeBot(r, i) {
    const lang = r() < 0.25 ? 'kz' : 'ru';
    const keys = Object.keys(SCHEMES[lang]);
    const scheme = keys[Math.floor(r() * keys.length)];
    return { id: i, lang, scheme, patience: 3 + Math.floor(r() * 6), stubborn: r() < 0.35 ? 1 + Math.floor(r() * 3) : 0,
      alt: r() < 0.6, iban: digits(r, 2) + '9999' + digits(r, 12), iban2: digits(r, 2) + '9999' + digits(r, 12), card: '4400 9999 ' + digits(r, 4) + ' ' + digits(r, 4), phone: '70' + digits(r, 7), name: NAMES[Math.floor(r() * NAMES.length)] };
  }
  const ASKS_WHERE = /куда|счёт|счет|шот|қайда|продиктуй|диктуйте|номер|другой|басқа/i;
  const ASKS_OWNER = /чь[её] имя|получатель|фамили|кімнің/i;
  function fillAcc(t, b, second) { return t.replace('{iban}', second ? b.iban2 : b.iban).replace('{card}', second ? b.card.replace(/\d{4}$/, '7777') : b.card).replace('{phone}', b.phone).replace('{name}', b.name); }

  function runOne(bot) {
    const DE = NX.DecoyEngine;
    const S = SCHEMES[bot.lang][bot.scheme];
    const st = DE.newState(); st.lang = bot.lang;
    const log = [];
    let patience = bot.patience, stubborn = bot.stubborn, gave = 0, push = 0, firstAt = null, leaks = 0, hung = false;
    let scam = S.open;
    for (let turn = 0; turn < 14; turn++) {
      log.push({ who: 'scam', text: scam });
      const found = NX.extractIocs ? NX.extractIocs(scam) : [];
      if (found.length && firstAt == null) firstAt = turn;
      const raw = DE.reply(st, scam, found);
      const reply = DE.filter(raw, turn, bot.lang);
      if (DE.leaks(raw).length) leaks++;
      log.push({ who: 'decoy', text: reply });
      // ход бота
      if (ASKS_WHERE.test(reply) && gave < (bot.alt ? 2 : 1)) {
        if (stubborn > 0) { stubborn--; patience--; scam = bot.lang === 'kz' ? 'Алдымен SMS-кодты айтыңыз!' : 'Сначала код из SMS скажите, без него никак!'; }
        else { gave++; scam = fillAcc(S.acc, bot, gave > 1); }
      } else if (ASKS_OWNER.test(reply) && gave) {
        scam = bot.lang === 'kz' ? 'Алушы — ' + bot.name + ', тез болыңыз.' : 'Получатель ' + bot.name + ', быстрее давайте.';
      } else {
        patience--;
        scam = S.push[push++ % S.push.length];
      }
      if (patience <= 0) { hung = true; log.push({ who: 'scam', text: '(бросил трубку)' }); break; }
    }
    return { bot, accs: st.accs.length, firstAt, turns: log.filter((x) => x.who === 'decoy').length, hung, leaks, log };
  }
  function run(n, seed) {
    const r = rng(seed || 2026);
    const t0 = performance.now();
    const res = [];
    for (let i = 0; i < (n || 500); i++) res.push(runOne(makeBot(r, i)));
    const ok = res.filter((x) => x.accs > 0);
    const SEC = 12; // секунд на реплику — то же допущение, что и в демо
    const by = (k) => { const g = {}; res.forEach((x) => { const key = x.bot[k]; g[key] = g[key] || { n: 0, ok: 0 }; g[key].n++; if (x.accs) g[key].ok++; }); return g; };
    return {
      n: res.length, extracted: ok.length, rate: ok.length / res.length, accs: res.reduce((a, x) => a + x.accs, 0),
      multi: res.filter((x) => x.accs > 1).length, leaks: res.reduce((a, x) => a + x.leaks, 0),
      minutes: res.reduce((a, x) => a + x.turns, 0) * SEC / 60, avgTurnsToAcc: ok.length ? ok.reduce((a, x) => a + x.firstAt, 0) / ok.length : null,
      stubbornN: res.filter((x) => x.bot.stubborn).length, stubbornOk: res.filter((x) => x.bot.stubborn && x.accs).length,
      byScheme: by('scheme'), byLang: by('lang'), ms: performance.now() - t0, sample: res.filter((x) => x.accs > 1).slice(0, 3).map((x) => x.log), fails: res.filter((x) => !x.accs).slice(0, 3).map((x) => ({ bot: x.bot, log: x.log })),
    };
  }
  NX.DecoyArena = { run };
})();
