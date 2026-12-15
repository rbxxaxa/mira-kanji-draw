// VERSION and FILES are filled in by tools/build.mjs. A change to any file gives a new version, saved whole before it takes over.
const VERSION = '__VERSION__', FILES = __FILES__, CACHE = 'kanji-draw-' + VERSION;
const tell = async m => { for (const c of await clients.matchAll({ includeUncontrolled: true })) c.postMessage(m); };
self.addEventListener('install', e => e.waitUntil((async () => {
  try {
    const cache = await caches.open(CACHE); let saved = 0; const queue = [...FILES];
    await Promise.all(Array.from({ length: 6 }, async () => { for (let f; (f = queue.shift());) { const r = await fetch(f, { cache: 'no-cache' }); if (!r.ok) throw new Error(f + ' ' + r.status); await cache.put(f, r); tell({ saved: ++saved, of: FILES.length }); } }));
    await self.skipWaiting();
  } catch (err) { tell({ failed: String(err) }); throw err; }
})()));
self.addEventListener('activate', e => e.waitUntil((async () => { for (const k of await caches.keys()) if (k.startsWith('kanji-draw-') && k !== CACHE) await caches.delete(k); await clients.claim(); })()));
self.addEventListener('fetch', e => { if (e.request.method === 'GET' && new URL(e.request.url).origin === location.origin) e.respondWith(caches.open(CACHE).then(c => c.match(e.request, { ignoreSearch: true })).then(r => r || fetch(e.request))); });
