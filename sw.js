// オフラインでも動くようにするための仕組み（Service Worker）
// __V__ は、サイトに出すときに自動で版の番号に置きかわります（.github/workflows/pages.yml）。
const V = '__V__', VERSION = 'w1900-' + V, KEEP = ['w1900-audio', 'w1900-lib'];   // 音声と声のプログラムは、版が変わっても残す
const CORE = ['./', 'index.html', ...['app.css', 'app.js', 'icons.js', 'words.js', 'examples.js', 'etym.js', 'origins.js', 'notes.js', 'cloud.js'].map(f => f + '?v=' + V), 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png', 'tts-worker.js'];
const MORE = ['audio/list.txt', 'audio/j.txt', 'sents.txt'];   // 録音と例文の一覧。取れなくてもアプリは動く
self.addEventListener('install', e => { e.waitUntil(caches.open(VERSION).then(c => c.addAll(CORE.map(u => new Request(u, { cache: 'reload' }))).then(() => Promise.all(MORE.map(u => c.add(new Request(u, { cache: 'reload' })).catch(() => {}))))).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION && !KEEP.includes(k) && !k.startsWith('transformers')).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
const first = (name, req) => caches.open(name).then(c => c.match(req).then(r => r || fetch(req).then(res => { if (res.ok) c.put(req, res.clone()); return res; })));
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  // 高品質の声のプログラム（cdn.jsdelivr.net）は一度読んだら保存して、オフラインでも使えるようにする
  if (url.hostname === 'cdn.jsdelivr.net') { e.respondWith(first('w1900-lib', e.request)); return; }
  if (url.origin !== location.origin || url.pathname.endsWith('/version.json')) return;
  // 音声は一度聞いたら保存。それ以外はネット優先（毎回新しいか確かめる）で、つながらない時は保存した物
  if (url.pathname.includes('/audio/') && /\.(mp3|bin)$/.test(url.pathname)) { e.respondWith(first('w1900-audio', e.request)); return; }
  // ページ本体（navigate）は、元の要求に設定を足せないので、アドレスから取り直す
  const net = e.request.mode === 'navigate' ? fetch(url.href, { cache: 'no-cache', credentials: 'same-origin' }) : fetch(e.request, { cache: 'no-cache' });
  e.respondWith(net.then(res => { if (res.ok) { const cp = res.clone(); caches.open(VERSION).then(c => c.put(e.request, cp)); } return res; })
    .catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || caches.match('index.html'))));
});
