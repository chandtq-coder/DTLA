// Service worker: lưu sẵn toàn bộ ứng dụng để chạy ngoại tuyến. Đổi VERSION khi phát hành bản mới.
const VERSION = "dtla-v2";
const ASSETS = [
  "./", "./index.html", "./styles.css", "./manifest.webmanifest",
  "./admin.html", "./js/app.js", "./js/admin.js", "./js/api.js", "./js/config.js", "./js/content.js", "./js/util.js", "./js/data.js", "./js/due.js", "./js/vendor/supabase.js",
  "./icons/icon.svg", "./icons/icon-192.png", "./icons/icon-512.png", "./icons/icon-maskable-512.png", "./icons/apple-touch-icon.png",
];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("dtla-") && k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET" || new URL(req.url).origin !== location.origin) return;
  e.respondWith(
    caches.open(VERSION).then((cache) => cache.match(req, { ignoreSearch: true }).then((hit) => {
      const net = fetch(req).then((res) => {
        if (res.ok) cache.put(req, res.clone());
        return res;
      });
      if (hit) { net.catch(() => {}); return hit; }
      return net.catch(() => (req.mode === "navigate" ? cache.match("./index.html") : Response.error()));
    })),
  );
});
