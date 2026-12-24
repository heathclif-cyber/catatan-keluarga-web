// Menyimpan berkas aplikasi supaya bisa dibuka tanpa internet. Data keuangan tidak lewat sini.
const VERSION = 'catatan-3668dceb716b';
const FILES = ["gaya.css","ikon-180.png","ikon-192.png","ikon-512.png","./","js/art.js","js/bill.js","js/budget.js","js/card.js","js/client.js","js/config.js","js/dates.js","js/debt.js","js/dom.js","js/entry.js","js/family.js","js/health.js","js/icons.js","js/ids.js","js/ledger.js","js/main.js","js/money.js","js/numbered.js","js/parser.js","js/prices.js","js/receipt.js","js/screens.js","js/shopping.js","js/store.js","js/summary.js","manifest.webmanifest","manrope.woff2"];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(VERSION)
    .then((cache) => cache.addAll(FILES.map((file) => new Request(file, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys()
    .then((names) => Promise.all(names.filter((it) => it.startsWith('catatan-') && it !== VERSION).map((it) => caches.delete(it))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || new URL(request.url).origin !== location.origin) return;
  event.respondWith(caches.open(VERSION)
    .then((cache) => cache.match(request.mode === 'navigate' ? './' : request, { ignoreSearch: true }))
    .then((found) => found ?? fetch(request)));
});
