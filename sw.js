/* ============================================================
   一卷磁带 · 断网也能打开网站（v0.17）
   ------------------------------------------------------------
   只存网页本身（index.html、style.css、app.js、config.js、图标、supabase 程序），不碰日记内容。
   永远先去网上拿最新的，网络不通或太慢时才用上次存下的，所以更新网站后不会一直看到旧版。
   新版本要“整套”都下载好才换上，避免新页面配旧程序。
   ============================================================ */
const CACHE = 'a-tape-shell';
const PAGE = self.registration.scope;
const CDN = 'https://cdn.jsdelivr.net/';

const timed = (p, ms) => !ms ? p : Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error('太慢了')), ms))]);

// 把这一版页面和它用到的文件一起存下来；缺一个都不算数
async function keep(res) {
  const html = await res.clone().text();
  if (!html.includes('app.js?v=')) throw new Error('不是网站的页面');   // 比如公共 Wi-Fi 的登录页
  const urls = [...html.matchAll(/(?:src|href)="([^"]+)"/g)].map(m => new URL(m[1], PAGE).href)
    .filter(u => (u.startsWith(PAGE) && u !== PAGE && !u.startsWith(PAGE + 'dev/')) || u.startsWith(CDN));
  const files = await Promise.all(urls.map(async u => {
    const r = await fetch(u);
    if (!r.ok) throw new Error('没能下载 ' + u);
    return [u, r];
  }));
  const cache = await caches.open(CACHE);
  for (const [u, r] of files) await cache.put(u, r);
  await cache.put(PAGE, res);
  for (const k of await cache.keys()) if (k.url !== PAGE && !urls.includes(k.url)) await cache.delete(k);   // 旧版本的文件
}

async function openPage(req) {
  const old = await (await caches.open(CACHE)).match(PAGE);
  try {
    const res = await timed(fetch(req), old && 5000);
    if (!res.ok) return old && res.status >= 500 ? old : res;
    const same = old && await old.clone().text() === await res.clone().text();
    if (!same) {
      try { await timed(keep(res.clone()), old && 10000); }
      catch (err) { if (old) return old; }   // 新版本没下载全：这次先用旧的一整套
    }
    return res;
  } catch (err) { if (old) return old; throw err; }
}
async function openFile(req) {
  const cache = await caches.open(CACHE);
  const old = await cache.match(req.url);
  if (old && req.url.startsWith(CDN)) return old;   // 网址里写死了版本，不会变
  try {
    const res = await timed(fetch(req), old && 4000);
    if (old && res.ok) await cache.put(req.url, res.clone());
    return old && !res.ok ? old : res;
  } catch (err) { if (old) return old; throw err; }
}
// 字体的样式表会挡住整个页面：网络太慢时先不等它，用系统字体
const openFont = req => timed(fetch(req), 4000).catch(() => new Response('', { headers: { 'Content-Type': 'text/css' } }));

self.addEventListener('install', ev => { self.skipWaiting(); ev.waitUntil(fetch(PAGE).then(keep)); });
self.addEventListener('activate', ev => ev.waitUntil(self.clients.claim()));
self.addEventListener('fetch', ev => {
  const req = ev.request, url = new URL(req.url);
  if (req.method !== 'GET') return;
  const path = url.origin + url.pathname;
  if (req.mode === 'navigate') { if (path === PAGE || path === PAGE + 'index.html') ev.respondWith(openPage(req)); return; }
  if (path.startsWith(PAGE) || path.startsWith(CDN)) ev.respondWith(openFile(req));
  else if (url.hostname === 'fonts.googleapis.com') ev.respondWith(openFont(req));
});
