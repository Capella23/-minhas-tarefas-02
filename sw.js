/* Minhas Tarefas - service worker. 20261222181438 is replaced by build.sh (cache version). */
'use strict';
const BUILD = '20261222181438';
const CACHE = 'mt-v' + BUILD;
const PRECACHE = ['./', './index.html', './manifest.webmanifest', './vendor/supabase.js',
  './icons/icon-192.png', './icons/icon-512.png', './icons/icon-maskable-512.png', './icons/apple-touch-icon.png', './icons/favicon-32.png'];
const NAV_TIMEOUT = 4000;

self.addEventListener('install', e => {
  e.waitUntil((async () => {
    const c = await caches.open(CACHE);
    await Promise.all(PRECACHE.map(async u => {
      try { await c.add(new Request(u, { cache: 'reload' })); } catch (err) { if (u === './' || u === './index.html') throw err; }
    }));
  })());
});

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k.startsWith('mt-v') && k !== CACHE).map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', e => {
  if (e.data === 'SKIP_WAITING' || (e.data && e.data.type === 'SKIP_WAITING')) self.skipWaiting();
});

const sameOrigin = url => url.origin === self.location.origin;

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  let url;
  try { url = new URL(req.url); } catch (err) { return; }
  if (!sameOrigin(url)) return; // Supabase, Google Fonts, ...: never touched by the SW
  if (req.mode === 'navigate') { e.respondWith(navigate(req)); return; }
  e.respondWith(swr(req));
});

async function navigate(req) {
  const cache = await caches.open(CACHE);
  const fallback = async () => (await cache.match(req, { ignoreSearch: true })) || (await cache.match('./index.html')) || (await cache.match('./')) || Response.error();
  try {
    const net = fetch(req).then(async res => {
      if (res && res.ok) { try { await cache.put('./index.html', res.clone()); } catch (err) { /* ignore */ } }
      return res;
    });
    const timeout = new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), NAV_TIMEOUT));
    return await Promise.race([net, timeout]);
  } catch (err) {
    return fallback();
  }
}

async function swr(req) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(req);
  const refresh = fetch(req).then(res => {
    if (res && res.ok && res.type === 'basic') cache.put(req, res.clone()).catch(() => {});
    return res;
  });
  if (hit) { refresh.catch(() => {}); return hit; }
  try { return await refresh; } catch (err) { return Response.error(); }
}

/* ---- Web Push: iOS requires a visible notification for every push; the tag de-duplicates ---- */
self.addEventListener('push', e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (err) { try { d = { body: e.data.text() }; } catch (e2) { d = {}; } }
  const title = String(d.title || 'Minhas Tarefas').slice(0, 120);
  const opts = {
    body: String(d.body || '').slice(0, 300),
    icon: './icons/icon-192.png',
    badge: './icons/favicon-32.png',
    data: { url: typeof d.url === 'string' ? d.url : './#calendar' }
  };
  if (d.tag) { opts.tag = String(d.tag); opts.renotify = true; } // v27: substitui a anterior e ainda avisa
  e.waitUntil(self.registration.showNotification(title, opts));
});

self.addEventListener('notificationclick', e => {
  e.notification.close();
  const raw = (e.notification.data && e.notification.data.url) || './#calendar';
  let target;
  try { target = new URL(raw, self.registration.scope); } catch (err) { target = new URL('./#calendar', self.registration.scope); }
  if (target.origin !== self.location.origin) target = new URL('./#calendar', self.registration.scope);
  e.waitUntil((async () => {
    const list = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const mine = list.find(c => { try { return new URL(c.url).origin === self.location.origin; } catch (err) { return false; } });
    if (mine) {
      try { await mine.focus(); } catch (err) { /* ignore */ }
      mine.postMessage({ type: 'NAVIGATE', hash: target.hash || '#calendar' });
      return;
    }
    await self.clients.openWindow(target.href);
  })());
});
