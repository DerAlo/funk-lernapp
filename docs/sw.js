// Service Worker: App-Hülle offline verfügbar, Inhalte netzwerk-zuerst.
// App-Code: aus dem Cache, im Hintergrund aktualisiert (neue Version ab dem nächsten Start).
// data/*.enc und users.json: immer zuerst aus dem Netz, damit eine neue Inhaltsversion sofort ankommt.
const CACHE = 'funk-a-v10';
const SHELL = ['./', 'index.html', 'css/app.css', 'js/app.js', 'vendor/katex/katex.min.js', 'vendor/katex/katex.min.css', 'vendor/katex/contrib/auto-render.min.js', 'manifest.webmanifest', 'icons/icon.svg'];
const NETWORK_FIRST = /\/data\/(content\.enc|config\.enc|users\.json|formelsammlung\/index\.json)$/;

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()),
  );
});

async function networkFirst(request) {
  const cache = await caches.open(CACHE);
  try {
    const response = await fetch(request, { cache: 'no-cache' });
    if (response.ok) cache.put(request, response.clone());
    return response;
  } catch (err) {
    const cached = await cache.match(request, { ignoreSearch: true });
    if (cached) return cached;
    throw err;
  }
}

async function staleWhileRevalidate(request) {
  const cache = await caches.open(CACHE);
  const cached = await cache.match(request, { ignoreSearch: true });
  const update = fetch(request)
    .then((response) => {
      if (response.ok) cache.put(request, response.clone());
      return response;
    })
    .catch(() => cached);
  return cached ?? update;
}

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin) return; // z. B. GitHub-API
  event.respondWith(NETWORK_FIRST.test(url.pathname) ? networkFirst(event.request) : staleWhileRevalidate(event.request));
});
