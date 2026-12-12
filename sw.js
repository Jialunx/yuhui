// 网页版的离线缓存（App 里不用：自定义协议下浏览器不启用 service worker）。
// 三维地形、建筑这些大文件：先用缓存、后台再更新，第二次打开不用再下 100 MB；
// 页面和脚本：先上网取新的，没网再用缓存；天气预报和卫星图不缓存（页面自己有 12 小时的本地备份）。
const V = 'yuhui-v1';
const NO_CACHE = ['open-meteo.com', 'eumetsat.int', 'workers.dev'];

self.addEventListener('install', e => { self.skipWaiting(); });
self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== V) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (NO_CACHE.some(h => url.hostname.endsWith(h))) return;
  const big = url.pathname.includes('/mesh/') || url.pathname.includes('/models/') || url.hostname === 'unpkg.com';
  e.respondWith(big ? staleWhileRevalidate(e, req) : networkFirst(req));
});

async function staleWhileRevalidate(e, req) {
  const cache = await caches.open(V);
  const hit = await cache.match(req);
  const fresh = fetch(req).then(r => { if (r.ok) cache.put(req, r.clone()); return r; }).catch(() => null);
  if (hit) { e.waitUntil(fresh); return hit; }
  return (await fresh) || new Response('offline', { status: 503 });
}

async function networkFirst(req) {
  const cache = await caches.open(V);
  try {
    const r = await fetch(req);
    if (r.ok) cache.put(req, r.clone());
    return r;
  } catch (err) {
    return (await cache.match(req, { ignoreSearch: true })) || new Response('offline', { status: 503 });
  }
}
