'use strict';
const prefix = 'fernan-novel:' + self.registration.scope + ':';
const cacheName = prefix + '배포-3a00fabf7650cc9c';
const required = [
  './', './index.html', './manifest.webmanifest', './아이콘.svg',
  './화면.css', './폰.css', './설정.js', './예시_원고.js', './원고.js', './저장.js',
  './맞추기.js', './내보내기.js', './화면.js', './편집기.js',
  './클라우드_REST.js', './클라우드_데이터.js', './클라우드.js',
  './도우미.css', './도우미_점검.js', './도우미_편지.js', './도우미_화면.js', './도우미.js',
  './글꼴/GowunBatang-Regular.ttf', './글꼴/NanumMyeongjo-Regular.ttf',
];
const worldFiles = [];
const allowed = new Set([...required,...worldFiles].map(name => new URL(name,self.registration.scope).href));

self.addEventListener('install',event => {
  const requests = [...required,...worldFiles].map(name =>
    new Request(new URL(name,self.registration.scope),{cache:'reload'}));
  event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(requests)));
});
self.addEventListener('activate',event => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) if (name.startsWith(prefix) && name !== cacheName) await caches.delete(name);
    await self.clients.claim();
  })());
});
self.addEventListener('fetch',event => {
  const {request} = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  const home = new URL('./',self.registration.scope);
  const index = new URL('index.html',home);
  const navigation = request.mode === 'navigate' && (url.pathname===home.pathname || url.pathname===index.pathname) &&
    url.origin===home.origin;
  if (!navigation && !allowed.has(url.href)) return;
  event.respondWith((async () => {
    const cache = await caches.open(cacheName);
    return await cache.match(navigation ? index.href : request) || fetch(request);
  })());
});
