// Service Worker：アプリの骨組みをキャッシュして、電波がなくても開けるようにする。
// ファイルを変えたら CACHE の版を上げる（古いキャッシュを消すため）。
// 方針：同じオリジンのファイルは「ネット優先・失敗したらキャッシュ」。更新がすぐ反映されることを優先した。

const CACHE = 'okane-no-shitsuji-v29';
const SHELL = [
  './', './index.html', './manifest.webmanifest', './css/style.css',
  './favicon.ico', './icons/favicon-16.png', './icons/favicon-32.png', './icons/favicon-48.png', './icons/apple-touch-icon.png', './icons/icon-192.png', './icons/icon-512.png',
  './js/main.js', './js/dom.js', './js/schedule.js', './js/ics.js', './js/money.js', './js/plan.js', './js/state.js', './js/dates.js',
  './js/lifeplan.js', './js/deduction.js', './js/pension.js', './js/plan-summary.js', './js/sieve.js', './js/intake.js', './js/household.js', './js/onboarding.js',
  './data/templates.js', './data/diagnosis.js', './data/intake.js', './data/holidays.js', './data/lifeplan.js',
  './data/params/index.js', './data/params/2026.js', './data/params/2027.js',
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith(
    fetch(e.request)
      .then(res => {
        const copy = res.clone();
        caches.open(CACHE).then(c => c.put(e.request, copy));
        return res;
      })
      .catch(() => caches.match(e.request).then(r => r || caches.match('./index.html'))),
  );
});
