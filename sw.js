// オフラインでも動くようにするための仕組み（Service Worker）
// アプリを更新したら VERSION の数字を1つ上げてください。
const VERSION = 'w1900-v11';
const CORE = ['./', 'index.html', 'app.css', 'app.js', 'icons.js', 'words.js', 'examples.js', 'etym.js', 'origins.js', 'notes.js', 'cloud.js', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png', 'tts-worker.js'];
self.addEventListener('install', e => { e.waitUntil(caches.open(VERSION).then(c => c.addAll(CORE)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION && k !== VERSION + '-lib' && !k.startsWith('transformers')).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  // 高品質の声のプログラム（cdn.jsdelivr.net）は一度読んだら保存して、オフラインでも使えるようにする
  if (url.hostname === 'cdn.jsdelivr.net') { e.respondWith(caches.open(VERSION + '-lib').then(c => c.match(e.request).then(r => r || fetch(e.request).then(res => { if (res.ok) c.put(e.request, res.clone()); return res; })))); return; }
  if (url.origin !== location.origin) return;
  // 音声は一度聞いたら保存（cache first）、それ以外はネット優先で、つながらない時は保存した物
  if (url.pathname.includes('/audio/')) {
    e.respondWith(caches.open(VERSION).then(c => c.match(e.request).then(r => r || fetch(e.request).then(res => { if (res.ok) c.put(e.request, res.clone()); return res; }))));
  } else {
    e.respondWith(fetch(e.request).then(res => { if (res.ok) caches.open(VERSION).then(c => c.put(e.request, res.clone())); return res; }).catch(() => caches.match(e.request).then(r => r || caches.match('index.html'))));
  }
});
