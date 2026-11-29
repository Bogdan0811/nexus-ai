/* NEXUS Bank API · общие мелочи страниц: меню, вкладки с кодом, копирование, оглавление документации */
(function () {
  'use strict';
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));

  // меню на телефоне
  const burger = document.querySelector('[data-burger]');
  const nav = document.getElementById('topnav');
  if (burger && nav) {
    burger.addEventListener('click', () => nav.classList.toggle('open'));
    nav.addEventListener('click', (e) => { if (e.target.closest('a')) nav.classList.remove('open'); });
  }

  // вкладки с кодом
  $$('[data-tabs]').forEach((t) => {
    const btns = $$(':scope > .tl > button', t);
    const panes = $$(':scope > .tp', t);
    btns.forEach((b, i) => {
      b.type = 'button';
      b.addEventListener('click', () => {
        btns.forEach((x, j) => x.classList.toggle('on', j === i));
        panes.forEach((p, j) => p.classList.toggle('on', j === i));
      });
    });
  });

  function copy(text, el) {
    const done = () => { if (!el) return; const o = el.textContent; el.textContent = 'Скопировано'; setTimeout(() => { el.textContent = o; }, 1300); };
    if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(text).then(done, () => {});
    else { const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select(); try { document.execCommand('copy'); done(); } catch (e) { /* ignore */ } ta.remove(); }
  }
  window.nxCopy = copy;

  // кнопка «Копировать» у блоков кода
  $$('.pre-wrap').forEach((w) => {
    const pre = w.querySelector('pre');
    if (!pre) return;
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'cp'; b.textContent = 'Копировать';
    b.addEventListener('click', () => copy(pre.innerText, b));
    w.appendChild(b);
  });
  $$('[data-copy]').forEach((el) => el.addEventListener('click', () => {
    copy(el.textContent.trim()); el.classList.add('copied'); setTimeout(() => el.classList.remove('copied'), 1400);
  }));

  // оглавление документации: подсветка текущего раздела, поиск, кнопка на телефоне
  const toc = document.getElementById('toc');
  if (toc) {
    const links = $$('a[href^="#"]', toc);
    const secs = links.map((a) => document.getElementById(a.getAttribute('href').slice(1))).filter(Boolean);
    const spy = () => {
      let cur = secs[0];
      for (const s of secs) if (s.getBoundingClientRect().top < 120) cur = s;
      links.forEach((a) => a.classList.toggle('on', cur && a.getAttribute('href') === '#' + cur.id));
    };
    addEventListener('scroll', spy, { passive: true }); spy();
    const q = document.getElementById('docSearch');
    if (q) q.addEventListener('input', () => {
      const v = q.value.trim().toLowerCase();
      links.forEach((a) => {
        const sec = document.getElementById(a.getAttribute('href').slice(1));
        const hay = (a.textContent + ' ' + (sec ? sec.textContent : '')).toLowerCase();
        a.style.display = !v || hay.includes(v) ? '' : 'none';
      });
    });
    const tb = document.getElementById('tocBtn');
    if (tb) tb.addEventListener('click', () => toc.classList.toggle('open'));
    toc.addEventListener('click', (e) => { if (e.target.closest('a')) toc.classList.remove('open'); });
  }
})();
