// VERSION and FILES (name: SHA-256) are filled in by tools/build.mjs. A change to any file gives a new version, saved whole
// before it takes over. Only the files that changed are downloaded, and an update that was cut off goes on where it stopped.
const VERSION = '__VERSION__', FILES = __FILES__, CACHE = 'kanji-draw-' + VERSION;
const tell = async m => { for (const c of await clients.matchAll({ includeUncontrolled: true })) c.postMessage(m); };
const isRight = async (file, r) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', await r.clone().arrayBuffer()))].map(b => b.toString(16).padStart(2, '0')).join('') === FILES[file];
async function get(file, saved) {
  for (const cache of saved) { const r = await cache.match(file); if (r && await isRight(file, r)) return r; }
  const r = await fetch(file, { cache: 'no-cache' }); if (!r.ok) throw new Error(file + ' ' + r.status);
  if (!await isRight(file, r)) throw new Error(file + ' is from another version'); return r; // the server is still changing over
}
self.addEventListener('install', e => e.waitUntil((async () => {
  try {
    const cache = await caches.open(CACHE), saved = [cache], queue = Object.keys(FILES), of = queue.length; let n = 0; for (const k of await caches.keys()) if (k.startsWith('kanji-draw-') && k !== CACHE) saved.push(await caches.open(k));
    const done = await Promise.allSettled(Array.from({ length: 6 }, async () => { for (let f; (f = queue.shift());) { await cache.put(f, await get(f, saved)); tell({ saved: ++n, of }); } }));
    const failed = done.find(d => d.reason); if (failed) throw failed.reason;
    await self.skipWaiting();
  } catch (err) { tell({ failed: String(err) }); throw err; }
})()));
self.addEventListener('activate', e => e.waitUntil((async () => { for (const k of await caches.keys()) if (k.startsWith('kanji-draw-') && k !== CACHE) await caches.delete(k); await clients.claim(); })()));
self.addEventListener('fetch', e => { if (e.request.method === 'GET' && new URL(e.request.url).origin === location.origin) e.respondWith(caches.open(CACHE).then(c => c.match(e.request, { ignoreSearch: true })).then(r => r || fetch(e.request))); });
