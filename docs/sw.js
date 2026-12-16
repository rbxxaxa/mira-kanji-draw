// VERSION and FILES are filled in by tools/build.mjs. A change to any file gives a new version, saved whole before it takes over.
const VERSION = '682572312d', FILES = ["./","app.js","helper.js","icon-180.png","icon-192.png","icon-512.png","index.html","info-00.json","info-01.json","info-02.json","info-03.json","info-04.json","info-05.json","info-06.json","info-07.json","info-08.json","info-09.json","info-10.json","info-11.json","info-12.json","info-13.json","info-14.json","info-15.json","info-16.json","info-17.json","info-18.json","info-19.json","info-20.json","info-21.json","info-22.json","info-23.json","info-24.json","info-25.json","info-26.json","info-27.json","info-28.json","info-29.json","info-30.json","info-31.json","info-32.json","kanji.json","manifest.webmanifest","recogniser.js","simd.js","style.css","worker.js"], CACHE = 'kanji-draw-' + VERSION;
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
