const prefix = "coffee-log-web:" + self.registration.scope + ":";
const cacheName = prefix + "shell-v7";
const appFiles = [
  "./", "./styles.css", "./app.mjs", "./dates.mjs", "./data.mjs", "./recipes.mjs", "./unspecialty.mjs",
  "./manifest.webmanifest", "./icon-180.png", "./icon-192.png", "./icon-512.png",
].map((path) => new URL(path, self.registration.scope).href);

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName);
    await cache.addAll(appFiles.map((url) => new Request(url, { cache: "reload" })));
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((key) => key.startsWith(prefix) && key !== cacheName)
      .map((key) => caches.delete(key)));
    await self.clients.claim();
  })());
});

async function networkFirst(request, resource) {
  let response;
  try {
    response = await fetch(request, { cache: "no-cache" });
  } catch {
    return (await caches.match(resource, { cacheName })) ?? Response.error();
  }

  if (response.ok) {
    try {
      const cache = await caches.open(cacheName);
      await cache.put(resource, response.clone());
    } catch {
      // A storage error should not hide a successful online response.
    }
  }
  return response;
}

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;

  const url = new URL(event.request.url);
  const address = url.origin + url.pathname;
  const index = appFiles[0];
  const resource = address === index + "index.html" ? index : address;
  if (appFiles.includes(resource)) event.respondWith(networkFirst(event.request, resource));
});
