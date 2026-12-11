/* 장기 · 楚漢 — service worker
 * 내비게이션은 네트워크 우선(최신 index.html 확보), 나머지는 캐시 우선.
 * GitHub Pages 처럼 응답 헤더를 못 넣는 호스팅에서도 WASM 스레드(SharedArrayBuffer)가
 * 돌도록 COOP/COEP 를 붙여 내보낸다.
 */
var CACHE = 'janggi-mobile-v8';

var ASSETS = [
  './',
  './index.html',
  './styles.css',
  './janggi-rules.js',
  './engine.js',
  './engine-fairy.js',
  './coi-serviceworker.js',
  './app.js',
  './manifest.json',
  './vendor/stockfish.js',
  './vendor/stockfish.wasm',
  './vendor/stockfish.worker.js',
  './icons/icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png'
];

/* 교차 출처 격리 헤더를 덧씌운 응답 */
function isolated(res) {
  try {
    var h = new Headers(res.headers);
    h.set('Cross-Origin-Opener-Policy', 'same-origin');
    h.set('Cross-Origin-Embedder-Policy', 'require-corp');
    h.set('Cross-Origin-Resource-Policy', 'same-origin');
    return new Response(res.body, {
      status: res.status,
      statusText: res.statusText,
      headers: h
    });
  } catch (e) {
    return res;
  }
}

self.addEventListener('install', function (e) {
  e.waitUntil(
    caches.open(CACHE).then(function (c) {
      /* HTTP 캐시(옛 판)를 건너뛰고 네트워크에서 새 파일을 받아 둔다 */
      return Promise.all(ASSETS.map(function (url) {
        return fetch(new Request(url, { cache: 'reload' })).then(function (res) {
          if (res && res.status === 200) return c.put(url, res);
        }).catch(function () {
          /* 일부 자산이 없어도 설치 진행 */
        });
      }));
    }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (e) {
  e.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (k) {
        if (k !== CACHE) return caches.delete(k);
      }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;

  var url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req).then(function (res) {
        var copy = res.clone();
        caches.open(CACHE).then(function (c) { c.put(req, copy); });
        return isolated(res);
      }).catch(function () {
        return caches.match(req).then(function (r) {
          return isolated(r || caches.match('./index.html') || caches.match('./'));
        });
      })
    );
    return;
  }

  e.respondWith(
    caches.match(req).then(function (hit) {
      if (hit) return isolated(hit);
      return fetch(req).then(function (res) {
        if (res && res.status === 200 && res.type === 'basic') {
          var copy = res.clone();
          caches.open(CACHE).then(function (c) { c.put(req, copy); });
        }
        return isolated(res);
      });
    })
  );
});
