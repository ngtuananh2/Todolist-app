const CACHE_NAME = 'taskflow-shell-v3';
const APP_SHELL = [
  '/',
  '/index.html',
  '/dashboard.html',
  '/habit.html',
  '/brain.html',
  '/english.html',
  '/schedule.html',
  '/journal.html',
  '/chart.html',
  '/chart.css',
  '/chart.js',
  '/settings.html',
  '/auth.html',
  '/auth.js',
  '/style.css',
  '/journal.css',
  '/journal.js',
  '/global-utils.css',
  '/global-utils.js',
  '/pwa.js',
  '/manifest.webmanifest',
  '/pwa-icon.svg',
  '/offline.html'
];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.addAll(APP_SHELL)));
  self.skipWaiting();
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys => Promise.all(
      keys.filter(key => key !== CACHE_NAME).map(key => caches.delete(key))
    ))
  );
  self.clients.claim();
});

self.addEventListener('sync', event => {
  if (event.tag === 'taskflow-offline-sync') {
    event.waitUntil(self.clients.matchAll().then(clients => clients.forEach(client => client.postMessage({ type: 'taskflow-sync' }))));
  }
});

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET' || !event.request.url.startsWith(self.location.origin)) return;

  const request = event.request;
  const isNavigation = request.mode === 'navigate';
  if (new URL(request.url).pathname.startsWith('/api/')) return;
  event.respondWith(
    fetch(request).then(response => {
      if (response.ok && request.destination !== 'document') {
        const copy = response.clone();
        caches.open(CACHE_NAME).then(cache => cache.put(request, copy));
      }
      return response;
    }).catch(() => caches.match(request).then(cached => {
      if (cached) return cached;
      return isNavigation ? caches.match('/offline.html') : Response.error();
    }))
  );
});
