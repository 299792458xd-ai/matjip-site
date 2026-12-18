'use strict';
/* 오프라인용: 사이트 파일만 저장 (데이터 요청은 안 건드림). 인터넷 되면 늘 새 파일 → 옛 파일이 남는 문제 없음 */
const C = 'matjip-v126', V = '?v=126';
const FILES = ['./', 'index.html', 'manifest.json', 'icon-192.png', 'app.css' + V, 'motion-tokens.css' + V, 'theme.js' + V, 'icons.js' + V, 'core.js' + V, 'local.js' + V, 'search.js' + V, 'mine.js' + V, 'list.js' + V, 'detail.js' + V, 'trip.js' + V, 'app.js' + V];
self.addEventListener('install', e => { e.waitUntil(caches.open(C).then(c => c.addAll(FILES)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== C).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;   // 구글 웹 앱 요청(POST)은 그대로 통과
  e.respondWith(fetch(e.request).then(r => {
    if (r.ok) { const cp = r.clone(); caches.open(C).then(c => c.put(e.request, cp)); }
    return r;
  }).catch(() => caches.match(e.request).then(r => r || caches.match('./'))));
});
