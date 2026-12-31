// Service Worker：版本化快取 App 外殼，離線可開。只快取程式與圖檔，不碰使用者資料（IndexedDB）。
const VERSION = '1.10.0';
const CACHE = 'lbl-shell-' + VERSION;
const SHELL = [
  './', 'index.html', 'manifest.webmanifest', 'css/app.css',
  'js/app.js', 'js/core.js', 'js/date.js', 'js/logic.js', 'js/importer.js', 'js/store.js', 'js/ui.js', 'js/sheets.js', 'js/version.js',
  'js/views/today.js', 'js/views/pool.js', 'js/views/plan.js', 'js/views/record.js',
  'assets/cat-b-sprite.png', 'assets/paper.jpg', 'fonts/manman-hand.woff', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png', 'icons/icon-maskable-512.png', 'icons/favicon-32.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' })))));
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k.startsWith('lbl-shell-') && k !== CACHE).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', (e) => { if (e.data && e.data.type === 'SKIP_WAITING') self.skipWaiting(); });

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  if (req.mode === 'navigate') {
    // 頁面：先用快取的 index.html（離線也能開），背景不重抓，更新由新版 SW 負責
    e.respondWith(caches.match('index.html', { ignoreSearch: true }).then((r) => r || fetch(req)));
    return;
  }
  e.respondWith(caches.match(req, { ignoreSearch: true }).then((r) => r || fetch(req)));
});
