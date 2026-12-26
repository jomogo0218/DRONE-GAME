/* 資安修補：快取升版 v51 → v52（語音修正＋移除語音按鈕、修正版面遮擋）。
   其餘行為與 v49 相同（下方功能面板避瀏海、JS/CSS networkFirst）。 */
var CACHE = 'drone-score-v54';

var APP_FILES = [
  './',
  './index.html',
  './rank.html',
  './css/scoreboard.css',
  './css/brush-redesign.css',
  './css/rank.css',
  './js/roster.js',
  './js/security.js',
  './js/scoreboard.js',
  './js/old-ui-compat.js',
  './js/rank.js',
  './assets/voice/male.mp3',
  './assets/voice/female.mp3',
  './assets/voice/cartoon.mp3',
  './assets/voice/kid.mp3',
  './assets/voice/robot.mp3',
  './assets/voice/deep.mp3',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png'
];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE).then(function (cache) {
      return cache.addAll(APP_FILES);
    }).then(function () {
      return self.skipWaiting();
    })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (key) {
        return key !== CACHE;
      }).map(function (key) {
        return caches.delete(key);
      }));
    }).then(function () {
      return self.clients.claim();
    })
  );
});

self.addEventListener('fetch', function (event) {
  if (event.request.method !== 'GET') return;
  var url = new URL(event.request.url);
  var sameOrigin = url.origin === self.location.origin;

  if (event.request.mode === 'navigate') {
    event.respondWith(networkFirst(event.request));
    return;
  }

  if (sameOrigin && /\.(?:js|css|html)$/.test(url.pathname)) {
    event.respondWith(networkFirst(event.request));
    return;
  }

  if (sameOrigin) {
    event.respondWith(cacheFirst(event.request));
    return;
  }

  event.respondWith(staleWhileRevalidate(event.request));
});

function networkFirst(request) {
  return fetch(request).then(function (response) {
    var copy = response.clone();
    caches.open(CACHE).then(function (cache) {
      cache.put(request, copy);
    });
    return response;
  }).catch(function () {
    return caches.match(request).then(function (cached) {
      return cached || caches.match('./index.html');
    });
  });
}

function cacheFirst(request) {
  return caches.match(request).then(function (cached) {
    if (cached) return cached;
    return fetch(request).then(function (response) {
      var copy = response.clone();
      caches.open(CACHE).then(function (cache) {
        cache.put(request, copy);
      });
      return response;
    });
  });
}

function staleWhileRevalidate(request) {
  return caches.match(request).then(function (cached) {
    var refreshed = fetch(request).then(function (response) {
      if (response && response.ok) {
        var copy = response.clone();
        caches.open(CACHE).then(function (cache) {
          cache.put(request, copy);
        });
      }
      return response;
    }).catch(function () {
      return cached;
    });
    return cached || refreshed;
  });
}
