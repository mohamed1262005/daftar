/* Daftar (دفتر) — service worker
   Keeps the app shell and the font on the device so the shop owner can
   open the ledger with no signal. Assets are served from cache and
   refreshed in the background (stale-while-revalidate). */
'use strict';

var CACHE = 'daftar-v2';
var SHELL = [
  './',
  './index.html',
  './css/app.css',
  './js/db.js',
  './js/domain.js',
  './js/cache.js',
  './js/repo.js',
  './js/services.js',
  './js/demo.js',
  './js/views.js',
  './js/app.js',
  './icon.svg',
  './icon-192.png',
  './icon-512.png',
  './manifest.webmanifest'
];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE)
      .then(function (cache) { return cache.addAll(SHELL); })
      .then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys()
      .then(function (keys) {
        return Promise.all(keys.filter(function (key) { return key !== CACHE; })
          .map(function (key) { return caches.delete(key); }));
      })
      .then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (event) {
  var request = event.request;
  if (request.method !== 'GET') return;

  var url = new URL(request.url);
  var isFont = url.hostname.indexOf('fonts.googleapis.com') !== -1 || url.hostname.indexOf('fonts.gstatic.com') !== -1;
  var isSameOrigin = url.origin === self.location.origin;
  if (!isSameOrigin && !isFont) return;

  event.respondWith(
    caches.open(CACHE).then(function (cache) {
      return cache.match(request).then(function (cached) {
        var network = fetch(request)
          .then(function (response) {
            if (response && (response.ok || response.type === 'opaque')) {
              cache.put(request, response.clone());
            }
            return response;
          })
          .catch(function () { return cached; });
        return cached || network;
      });
    })
  );
});
