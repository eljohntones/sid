// Guarda la app para que abra sin conexión. Los temas y el catálogo los guarda la propia app.
const VERSION = "sid-v2.10.0";
const CORE = ["./", "index.html", "ayuda.html", "app.js", "worker.js", "worker-cpc.js", "manifest.webmanifest", "portadas.json",
  "cpc/catalogo.json", "cpc/portadas.json", "vendor/cpc/cpc.js", "vendor/cpc/cpc.wasm", "icons/icon-192.png", "icons/icon-512.png",
  "vendor/libsidplayfp/index.js", "vendor/libsidplayfp/player.js", "vendor/libsidplayfp/songlengths.js",
  "vendor/libsidplayfp/upstream-versions.js", "vendor/libsidplayfp/libsidplayfp.js", "vendor/libsidplayfp/libsidplayfp.wasm",
  "vendor/libsidplayfp/sidlite/libsidplayfp.js", "vendor/libsidplayfp/sidlite/libsidplayfp.wasm",
  "componer.html", "componer.js", "componer-tracker.js", "guia-componer.html", "worker-cancion.js", "rayos.js", "tracker/compartir.js", "tracker/generador.js", "worker-tracker.js", "tracker/secuenciador.js", "tracker/instrumentos.js", "tracker/salida.js",
  "vendor/tracker/motor.js", "vendor/tracker/motor.wasm"];
self.addEventListener("install", (e) => { e.waitUntil(caches.open(VERSION).then((c) => c.addAll(CORE)).then(() => self.skipWaiting())); });
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith("sid-v") && k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin) return;
  e.respondWith(fetch(e.request).then((r) => {
    if (r.ok) { const copia = r.clone(); caches.open(VERSION).then((c) => c.put(e.request, copia)); }
    return r;
  }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
