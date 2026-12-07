'use strict';
/* 오프라인용: 사이트 파일만 저장 (데이터 요청은 안 건드림). 인터넷 되면 늘 새 파일 → 옛 파일이 남는 문제 없음 */
const C = 'matjip-v15', FILES = ['./', 'index.html', 'style.css?v=15', 'search.js?v=15', 'app.js?v=15', 'taste.js?v=15', 'trip.js?v=15'];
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
