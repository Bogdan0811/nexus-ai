/* NEXUS AI · tts.js — один модуль озвучки для всего демо.
   Задача: звучать как живой человек, а не «робот».
   1) Выбираем лучший голос, который есть в браузере:
      нейросетевые «Natural / Online / Neural» (Microsoft Edge: Светлана, Дария, Дмитрий; казахские Айгуль, Даулет)
      → голоса Google → остальные. Старые системные голоса Windows (Irina, Pavel) — только если других нет.
   2) Роль задаёт голос и манеру: 'granny' — робот-приманка (женский, медленнее, с паузами),
      'scammer' — звонящий (мужской, если есть, чуть быстрее), 'calm' — «голос из спокойного времени».
   3) Текст режется на фразы, между фразами — короткие паузы, как в живой речи.
      Нейросетевым голосам высоту не трогаем: искажение высоты и делает голос «роботом».
   API:
     NX.tts.ready()                      → Promise, когда список голосов загружен
     NX.tts.pick(role, lang)             → SpeechSynthesisVoice | null
     NX.tts.speak(text, {role, lang})    → Promise<{ok, voice, quality}>; lang 'ru' | 'kz' (по умолчанию — по тексту)
     NX.tts.cancel()
     NX.tts.info(lang)                   → {voice, name, quality:'natural'|'good'|'basic'|'none', hint}
     NX.tts.speaking()                   → boolean
*/
(function () {
  'use strict';
  const NX = (window.NX = window.NX || {});
  const ss = window.speechSynthesis;
  const KZ_RE = /[әғқңөұүһі]/i;

  let voices = [];
  let readyP = null;
  function load() {
    try { voices = (ss && ss.getVoices()) || []; } catch (e) { voices = []; }
    return voices;
  }
  function ready() {
    if (readyP && voices.length) return readyP;
    readyP = new Promise((res) => {
      if (!ss) { res([]); return; }
      if (load().length) { res(voices); return; }
      let done = false;
      const fin = () => { if (done) return; done = true; res(load()); };
      try { ss.addEventListener('voiceschanged', fin, { once: true }); } catch (e) { ss.onvoiceschanged = fin; }
      setTimeout(fin, 1500);
    });
    return readyP;
  }
  if (ss) { load(); try { ss.addEventListener('voiceschanged', load); } catch (e) { /* ignore */ } }

  const FEMALE = /svetlana|dariya|daria|aigul|irina|ekaterina|alena|alyona|milena|katya|anna|elena|google|female|жен/i;
  const MALE = /dmitry|dmitri|pavel|daulet|maxim|yuri|male|муж/i;

  function quality(v) {
    if (!v) return 'none';
    const n = v.name || '';
    if (/natural|neural|online|premium|enhanced/i.test(n)) return 'natural';
    if (/google|siri|yandex/i.test(n) || v.localService === false) return 'good';
    return 'basic';
  }
  function score(v, role) {
    const q = quality(v);
    let s = q === 'natural' ? 100 : q === 'good' ? 60 : 10;
    const n = v.name || '';
    const fem = FEMALE.test(n) && !MALE.test(n);
    const male = MALE.test(n);
    if (role === 'scammer') { if (male) s += 20; }
    else { if (fem) s += 20; if (male) s -= 15; }
    if (/svetlana/i.test(n) && role !== 'scammer') s += 6; // мягкий тембр, лучше всего подходит «бабушке»
    if (/dariya/i.test(n) && role === 'calm') s += 6;
    if (v.default) s += 1;
    return s;
  }
  function langOf(text, lang) {
    if (lang === 'kz' || lang === 'kk') return 'kk';
    if (lang === 'ru') return 'ru';
    return KZ_RE.test(text || '') ? 'kk' : 'ru';
  }
  function pick(role, lang) {
    const want = lang === 'kz' || lang === 'kk' ? 'kk' : 'ru';
    const list = voices.length ? voices : load();
    const of = (code) => list.filter((v) => new RegExp('^' + code + '([-_]|$)', 'i').test(v.lang || ''));
    let cand = of(want);
    if (!cand.length && want === 'kk') cand = of('ru'); // казахского голоса нет — читает русский
    if (!cand.length) return null;
    return cand.slice().sort((a, b) => score(b, role) - score(a, role))[0];
  }
  function info(lang) {
    const v = pick('granny', lang || 'ru');
    const q = quality(v);
    const hint = q === 'natural' ? 'Естественный нейросетевой голос'
      : q === 'good' ? 'Хороший голос. Самый живой — в браузере Microsoft Edge (голоса Natural)'
      : q === 'basic' ? 'Простой системный голос. Для живого голоса откройте демо в Microsoft Edge'
      : 'Нет русского голоса — демо идёт текстом';
    return { voice: v, name: v ? v.name : '', quality: q, hint };
  }

  // манера речи по роли; нейросетевым голосам высоту не меняем
  function style(role, q) {
    const nat = q === 'natural';
    if (role === 'granny') return { rate: nat ? 1.05 : 1.02, pitch: nat ? 1 : 1.05, gap: 120 };
    if (role === 'scammer') return { rate: nat ? 1.04 : 1.05, pitch: nat ? 1 : 0.9, gap: 140 };
    return { rate: nat ? 0.95 : 0.95, pitch: 1, gap: 220 };
  }
  // фразы: по . ! ? … и по длинным запятым — так интонация естественнее
  function chunks(text) {
    const t = String(text || '').replace(/\s+/g, ' ').trim();
    if (!t) return [];
    const parts = t.match(/[^.!?…]+[.!?…]+["»)]*|[^.!?…]+$/g) || [t];
    const out = [];
    parts.forEach((p) => {
      p = p.trim(); if (!p) return;
      if (p.length > 160) { const xs = p.split(/,\s+/); xs.forEach((x, k) => { x = x.trim(); if (x) out.push(k < xs.length - 1 ? x + ',' : x); }); }
      else out.push(p);
    });
    return out;
  }

  let run = 0;
  let busy = false;
  let audio = null;
  let gen = 0; // поколение озвучки из нескольких кусков: новая фраза или cancel() обрывает старую очередь
  function cancel() { run++; gen++; busy = false; stopAudio(); try { if (ss) ss.cancel(); } catch (e) { /* ignore */ } }
  function speaking() { try { return busy || !!(ss && ss.speaking); } catch (e) { return busy; } }

  // Заранее записанные живые голоса (ElevenLabs): assets/data/voice-manifest.js → window.NX_VOICE[текст] = {src, role}
  const normKey = (t) => String(t || '').replace(/\s+/g, ' ').trim();
  function recorded(text) {
    const m = window.NX_VOICE;
    return (m && m[normKey(text)]) || null;
  }
  // Один плеер на всю страницу. Safari на iPhone разрешает звук без нажатия только элементу, который уже
  // играл во время касания: при первом касании «будим» его тишиной, дальше все реплики идут через него.
  let player = null;
  function getPlayer() {
    if (!player) { try { player = new Audio(); player.preload = 'auto'; player.setAttribute('playsinline', ''); } catch (e) { player = null; } }
    return player;
  }
  // 0,1 с тишины в WAV (8 кГц, 8 бит) — собираем на месте
  let silentUrl = null;
  function silent() {
    if (silentUrl) return silentUrl;
    const n = 800, buf = new ArrayBuffer(44 + n), v = new DataView(buf);
    const w = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
    w(0, 'RIFF'); v.setUint32(4, 36 + n, true); w(8, 'WAVE'); w(12, 'fmt '); v.setUint32(16, 16, true);
    v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, 8000, true); v.setUint32(28, 8000, true);
    v.setUint16(32, 1, true); v.setUint16(34, 8, true); w(36, 'data'); v.setUint32(40, n, true);
    for (let i = 0; i < n; i++) v.setUint8(44 + i, 128);
    try { silentUrl = URL.createObjectURL(new Blob([buf], { type: 'audio/wav' })); } catch (e) { silentUrl = ''; }
    return silentUrl;
  }
  let unlocked = false;
  function unlockAudio() {
    const a = getPlayer();
    // не трогаем плеер, если он уже играет реплику
    if (a && !unlocked && (a.paused || !a.src)) {
      try { a.src = silent(); const p = a.play(); unlocked = true; if (p && p.catch) p.catch(() => { unlocked = false; }); } catch (e) { /* ignore */ }
    }
    try { if (ss && !ss.speaking) { const u = new SpeechSynthesisUtterance(' '); u.volume = 0; ss.speak(u); } } catch (e) { /* ignore */ }
  }
  // слушаем касания, пока звук не разблокирован (первая попытка может не пройти)
  ['pointerdown', 'touchend', 'keydown', 'click'].forEach((ev) => {
    try { window.addEventListener(ev, function h() { if (unlocked) { window.removeEventListener(ev, h, true); return; } unlockAudio(); }, true); } catch (e) { /* ignore */ }
  });
  function stopAudio() {
    if (audio) { try { audio.onended = audio.onerror = null; audio.pause(); } catch (e) { /* ignore */ } audio = null; }
  }
  function playRecorded(rec) {
    const my = ++run;
    try { if (ss) ss.cancel(); } catch (e) { /* ignore */ }
    stopAudio();
    busy = true;
    return new Promise((resolve) => {
      let fin = false;
      let guard = null;
      const done = (ok) => { if (fin) return; fin = true; clearTimeout(guard); if (my === run) { busy = false; audio = null; } resolve(ok); };
      try {
        const a = getPlayer() || new Audio();
        audio = a;
        a.onended = () => done(true);
        a.onerror = () => done(false);
        a.src = rec.src;
        // зависший плеер (сеть, декодер) не должен держать очередь реплик бесконечно
        a.onloadedmetadata = () => { clearTimeout(guard); guard = setTimeout(() => done(true), ((isFinite(a.duration) ? a.duration : 30) + 3) * 1000); };
        guard = setTimeout(() => done(false), 15000);
        const p = a.play();
        if (p && p.catch) p.catch(() => done(false)); // автозапуск заблокирован — вернёмся к голосу браузера
      } catch (e) { done(false); }
    });
  }

  // Живая озвучка новых реплик (ответы нейросети и т. п.) тем же голосом ElevenLabs через сервер: api/tts.php.
  // Ключ — только на сервере. Если сервер не настроен или не ответил — голос браузера, как раньше.
  const SERVER_ROLES = { granny: 'granny', scammer: 'scammer', bank: 'bank' };
  let serverTts = null; // Promise<boolean>
  let serverDown = false; // сервер ответил, что озвучка сейчас невозможна
  function serverReady() {
    if (serverDown) return Promise.resolve(false);
    if (serverTts) return serverTts;
    if (typeof fetch !== 'function' || (NX.flags && (NX.flags.mute || NX.flags.llmOff))) return (serverTts = Promise.resolve(false));
    serverTts = fetch('api/tts.php', { headers: { Accept: 'application/json' }, cache: 'no-store' })
      .then((r) => r.json()).then((j) => !!(j && j.ok)).catch(() => false);
    return serverTts;
  }
  const blobCache = new Map(); // текст → objectURL (повтор фразы не идёт на сервер)
  // казахский (eleven_v3) генерируется заметно дольше русского — ждём дольше
  const KK_RE = /[әғқңөұүһі]/i;
  function fetchAudio(text, role) {
    let ctrl = null;
    try { ctrl = new AbortController(); } catch (e) { ctrl = null; }
    const timer = setTimeout(() => { try { if (ctrl) ctrl.abort(); } catch (e) { /* ignore */ } }, KK_RE.test(text) ? 25000 : 18000);
    return fetch('api/tts.php', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: normKey(text).slice(0, 300), role }), signal: ctrl ? ctrl.signal : undefined })
      .then((r) => {
        if (r.ok && /audio/i.test(r.headers.get('Content-Type') || '')) return r.blob();
        // ElevenLabs отказал (кончились кредиты, неверный ключ) или исчерпан лимит сайта: до перезагрузки страницы
        // сразу говорим голосом браузера, без запроса и повтора на каждую реплику
        if (r.status === 502 || r.status === 503 || r.status === 429) {
          return r.json().then((j) => { if (j && /^(upstream_4|not_configured|no_curl|daily_limit|rate_limited)/.test(j.error || '')) serverDown = true; return null; }, () => null);
        }
        return null;
      })
      .then((b) => (b && b.size >= 500 ? b : null))
      .catch(() => null)
      .finally(() => clearTimeout(timer));
  }
  function serverAudio(text, role) {
    const k = role + '|' + normKey(text);
    if (blobCache.has(k)) return Promise.resolve(blobCache.get(k));
    // сбой сети или сервера — одна повторная попытка, прежде чем переходить на голос браузера
    return fetchAudio(text, role)
      .then((b) => b || serverDown ? b : new Promise((res) => setTimeout(res, 400)).then(() => fetchAudio(text, role)))
      .then((b) => { if (!b) return null; const u = URL.createObjectURL(b); blobCache.set(k, u); return u; });
  }

  function speak(text, opts) {
    const o = opts || {};
    const role = o.role || 'granny';
    const rec = !(NX.flags && NX.flags.mute) && recorded(text);
    if (rec) {
      return playRecorded(rec).then((ok) => ok ? { ok: true, voice: 'ElevenLabs · ' + rec.role, quality: 'recorded' } : speakBrowser(text, o, role));
    }
    const srvRole = SERVER_ROLES[role];
    const len = normKey(text).length;
    if (srvRole && len >= 2 && len <= 900 && !(NX.flags && NX.flags.mute) && o.server !== false) {
      const my = ++run; // новая фраза отменяет ожидание предыдущей
      const g = ++gen;
      busy = true;
      // сервер озвучивает до 300 символов за раз: длинную реплику режем по фразам и играем куски подряд тем же голосом.
      // Первый кусок короткий, чтобы голос начинался быстро; все куски запрашиваются сразу, а играют по мере готовности —
      // пока звучит первый, следующие уже готовятся (раньше ждали все куски, и длинная реплика начиналась с паузой).
      const parts = groupParts(text, 280, 140);
      return serverReady().then(async (okSrv) => {
        if (my !== run || g !== gen) return { ok: false, voice: null, quality: 'cancelled' };
        if (!okSrv) { busy = false; return speakBrowser(text, o, role); }
        const pending = parts.map((p) => serverAudio(p, srvRole));
        for (let i = 0; i < pending.length; i++) {
          const url = await pending[i];
          if (g !== gen) return { ok: false, voice: null, quality: 'cancelled' };
          const ok = url ? await playRecorded({ src: url, role: srvRole }) : false;
          if (!ok) return g === gen ? speakBrowser(parts.slice(i).join(' '), o, role) : { ok: false, voice: null, quality: 'cancelled' };
        }
        return { ok: true, voice: 'ElevenLabs · ' + srvRole, quality: 'recorded' };
      });
    }
    return speakBrowser(text, o, role);
  }
  // фразы склеиваем в куски не длиннее max (короткая реплика — один кусок, как раньше)
  // firstMax — предел для первого куска (короче, чтобы голос начинался быстрее)
  function groupParts(text, max, firstMax) {
    const out = [];
    const lim = () => (out.length <= 1 && firstMax ? firstMax : max);
    chunks(text).forEach((p) => {
      while (p.length > max) { const cut = p.lastIndexOf(' ', max); const k = cut > 40 ? cut : max; out.push(p.slice(0, k).trim()); p = p.slice(k).trim(); }
      const last = out.length - 1;
      if (last >= 0 && out[last].length + 1 + p.length <= lim()) out[last] += ' ' + p; else if (p) out.push(p);
    });
    return out.length ? out : [normKey(text)];
  }
  function speakBrowser(text, o, role) {
    return ready().then(() => {
      const lang = langOf(text, o.lang);
      const v = pick(role, lang);
      const q = quality(v);
      if (!ss || !v || (NX.flags && NX.flags.mute)) return { ok: false, voice: null, quality: q };
      const st = style(role, q);
      if (o.rate) st.rate = o.rate;
      const parts = chunks(text);
      const my = ++run;
      try { ss.cancel(); } catch (e) { /* ignore */ }
      busy = true;
      return new Promise((resolve) => {
        let i = 0;
        const done = (ok) => { if (my === run) busy = false; resolve({ ok, voice: v.name, quality: q }); };
        const next = () => {
          if (my !== run) return done(false);
          if (i >= parts.length) return done(true);
          const p = parts[i++];
          let fin = false;
          const end = () => { if (fin) return; fin = true; clearTimeout(guard); if (my !== run) return done(false); setTimeout(next, i < parts.length ? st.gap : 0); };
          const guard = setTimeout(end, 2500 + p.length * 110);
          try {
            const u = new SpeechSynthesisUtterance(p);
            u.voice = v; u.lang = v.lang; u.rate = st.rate; u.pitch = st.pitch; u.volume = 1;
            u.onend = end; u.onerror = end;
            ss.speak(u);
          } catch (e) { end(); }
        };
        next();
      });
    });
  }

  NX.tts = { ready, pick, speak, cancel, info, speaking, quality, chunks, recorded, hasRecordings: () => !!(window.NX_VOICE && Object.keys(window.NX_VOICE).length) };
})();
