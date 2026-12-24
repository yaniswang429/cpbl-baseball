// 離線快取：有網路時抓最新版（順便更新快取），沒網路或太慢時用快取
// 只處理本站檔案；Firebase 連線對戰等外部網址不經過這裡
const CACHE = 'cpbl-baseball-v1';
const FILES = ['./', 'index.html', 'core.js', 'net.js', 'game.js', 'manifest.webmanifest',
  'icon-180.png', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png'];
const TIMEOUT = 3000; // 網路超過 3 秒沒回應就先用快取

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const net = fetch(req, { cache: 'no-cache' }).then(res => {
      if (res.ok) cache.put(req, res.clone());
      return res;
    });
    net.catch(() => {}); // 沒網路時不要在主控台報錯
    e.waitUntil(net.catch(() => {})); // 逾時改用快取後，仍讓背景下載完成並更新快取
    const cached = () => cache.match(req, { ignoreSearch: true })
      .then(r => r || (req.mode === 'navigate' ? cache.match('index.html') : undefined));
    try {
      return await Promise.race([net, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), TIMEOUT))]);
    } catch (err) {
      const r = await cached();
      if (r) return r;
      return net; // 快取也沒有，就等網路
    }
  })());
});
