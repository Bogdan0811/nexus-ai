/* [bcc] Ранняя «заслонка» client.html / bank.html: страница скрыта, пока server.js не подтвердит вход
   (иначе на долю секунды был бы виден чужой или демо-кабинет). В режиме сцены (?embed=1) не действует.
   Если server.js по какой-то причине не снял заслонку за 15 с — показываем сообщение со ссылкой. */
(function () {
  'use strict';
  if (/[?&]embed(=|&|$)/.test(window.location.search)) return;
  var d = document.documentElement;
  d.classList.add('bcc-wait');
  var boot = document.createElement('div');
  boot.id = 'bccBoot';
  boot.setAttribute('role', 'status');
  boot.innerHTML = '<div class="bcc-boot-in"><div class="bcc-spin" aria-hidden="true"></div><div id="bccBootMsg">Проверяем вход…</div></div>';
  d.appendChild(boot);
  setTimeout(function () {
    if (!d.classList.contains('bcc-wait')) return;
    var m = document.getElementById('bccBootMsg');
    if (m) m.innerHTML = 'Кабинет не загрузился. <a href="' + window.location.pathname.split('/').pop() + '">Обновить страницу</a> или <a href="login.html">войти заново</a>.';
  }, 15000);
})();
