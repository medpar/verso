// Served as /sw.js. The build fills in the two constants.
const VERSION = __VERSION__;
const SHELL = __SHELL__;

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(VERSION)
      .then((cache) => cache.addAll(SHELL))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      // Keep the version before this one: a page that is loading right now may still ask for its files.
      // "verso-models" belongs to the on-device engine and outlives versions of the app.
      const old = (await caches.keys()).filter(
        (name) => name.startsWith("verso-") && name !== VERSION && name !== "verso-models",
      );
      for (const name of old.slice(0, -1)) await caches.delete(name);
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== location.origin || url.pathname.startsWith("/api/")) return;

  // The page: answer from the cache at once and refresh it behind the scenes.
  if (request.mode === "navigate") {
    if (url.pathname !== "/") return;
    const fresh = fetch(request).then(async (response) => {
      if (response.ok) await (await caches.open(VERSION)).put("/", response.clone());
      return response;
    });
    event.waitUntil(fresh.catch(() => undefined));
    event.respondWith(
      caches
        .open(VERSION)
        .then((cache) => cache.match("/"))
        .then((cached) => cached ?? fresh),
    );
    return;
  }

  // Everything else that is ours has a hash in its name or never changes.
  if (/^\/(assets|fonts)\//.test(url.pathname))
    event.respondWith(
      caches.match(request).then(
        (cached) =>
          cached ??
          fetch(request).then(async (response) => {
            if (response.ok) await (await caches.open(VERSION)).put(request, response.clone());
            return response;
          }),
      ),
    );
});
