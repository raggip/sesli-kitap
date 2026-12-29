/* Çevrimdışı çalışma: uygulama dosyaları ve yazı tanıma kütüphanesi önbellekte tutulur.
   Türkçe dil verisini Tesseract kendisi tarayıcıda (IndexedDB) saklar. */
var SURUM = "sesli-kitap-2";
var DOSYALAR = ["./", "index.html", "stil.css", "uygulama.js", "manifest.webmanifest", "simge-192.png", "simge-512.png"];

self.addEventListener("install", function (e) {
  e.waitUntil(caches.open(SURUM).then(function (c) { return c.addAll(DOSYALAR); }));
  self.skipWaiting();
});
self.addEventListener("activate", function (e) {
  e.waitUntil(caches.keys().then(function (k) {
    return Promise.all(k.filter(function (x) { return x !== SURUM; }).map(function (x) { return caches.delete(x); }));
  }));
  self.clients.claim();
});
self.addEventListener("fetch", function (e) {
  if (e.request.method !== "GET") return;
  var url = e.request.url;
  var cdn = url.indexOf("cdn.jsdelivr.net") >= 0 || url.indexOf("unpkg.com") >= 0;
  if (url.indexOf(self.location.origin) !== 0 && !cdn) return;
  // önce ağ (güncel sürüm), ağ yoksa önbellek
  e.respondWith(fetch(e.request).then(function (r) {
    if (r && (r.ok || r.type === "opaque")) {
      var kopya = r.clone();
      caches.open(SURUM).then(function (c) { c.put(e.request, kopya); });
    }
    return r;
  }).catch(function () {
    return caches.match(e.request, {ignoreSearch: true}).then(function (r) { return r || caches.match("index.html"); });
  }));
});
