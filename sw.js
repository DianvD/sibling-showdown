/* Offline support: always try the network first so updates show up, fall back to the saved copy. */
const PREFIX = 'sibling-showdown-';
const CACHE = PREFIX + 'v5';
const ASSETS = ['./', 'index.html', 'style.css', 'game.js', 'art.js', 'guide.js', 'sync.js', 'app.js', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png'];
const KNOWN = new Set(ASSETS.map((path) => new URL(path, self.location).href));

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  // Other sites on the same address keep their own caches: only clear this app's old ones.
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith(PREFIX) && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  const key = url.origin + url.pathname;         // ignore any ?query when saving and looking up
  if (!KNOWN.has(key)) return;                    // not one of this app's files: leave it to the browser
  const saved = () => caches.open(CACHE).then((c) => c.match(key));
  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok && !url.search) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(key, copy));
        }
        // The host is up but the game behind it is not (a 5xx error page): the saved copy is better.
        if (res.status >= 500) return saved().then((hit) => hit || res);
        return res;
      })
      .catch(() => saved().then((hit) => hit || Response.error()))
  );
});
