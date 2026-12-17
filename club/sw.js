// Bella Club service worker: uygulama kabuğunu önbelleğe alır (hızlı açılış).
// Puan, kupon gibi canlı veriler her zaman Firebase'den gelir; önbelleğe alınmaz.
const SURUM = 'bella-club-v10';
const KABUK = ['./', './index.html', './style.css', './app.js', './firebase.js', './islemler.js', './kurallar.js', './manifest.webmanifest', './ikon-192.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(SURUM).then((c) => c.addAll(KABUK)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((k) => Promise.all(k.filter((x) => x !== SURUM).map((x) => caches.delete(x)))).then(() => self.clients.claim()));
});

// Önce ağ, olmazsa önbellek (yalnızca kendi sitemizdeki GET istekleri)
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith(
    fetch(e.request)
      .then((yanit) => {
        const kopya = yanit.clone();
        caches.open(SURUM).then((c) => c.put(e.request, kopya));
        return yanit;
      })
      .catch(() => caches.match(e.request))
  );
});
