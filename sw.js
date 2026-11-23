/* NEXUS AI — минимальный service worker: нужен, чтобы клиент можно было установить на главный экран
   и получать сообщения через «Поделиться» (share_target в manifest.webmanifest).
   Ничего не кэширует: все запросы идут в сеть как обычно. */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', () => { /* сеть по умолчанию */ });
