/* [bcc] Ранние CSS-хуки (?embed=1 / ?demo=1 / ?full=1 / ?present=1) до первой отрисовки.
   Раньше — inline-<script> в <head> страниц; вынесено в файл, чтобы CSP разрешала только script-src 'self'.
   core.js ставит те же классы повторно. */
(function () { try { var q = window.location.search, d = document.documentElement; ['demo', 'full', 'embed', 'present'].forEach(function (k) { if (new RegExp('[?&]' + k + '(=(1|true|on|yes)?)?(&|$)').test(q)) d.classList.add('nx-' + k); }); } catch (e) { /* ignore */ } })();
