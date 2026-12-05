/* Service worker PWA ekipy: zapamiętuje powłokę aplikacji, żeby działała po przeładowaniu bez sieci.
 * Zapytania do /api i /ui nigdy nie trafiają do pamięci podręcznej. */
const PAMIEC = "heartbeat-ekipa-v1";
const START = "/ekipa/";

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(PAMIEC);
      const odp = await fetch(START, { cache: "no-store" });
      const html = await odp.clone().text();
      await cache.put(START, odp);
      // Zasoby wskazane w HTML (skrypty, style, modulepreload, manifest, ikony).
      const zasoby = new Set();
      for (const m of html.matchAll(/(?:src|href)="(\/[^"]+)"/g)) zasoby.add(m[1]);
      await cache.addAll([...zasoby]);
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const klucz of await caches.keys()) if (klucz !== PAMIEC) await caches.delete(klucz);
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api") || url.pathname.startsWith("/ui")) return;

  if (req.mode === "navigate") {
    // Najpierw sieć (świeża wersja), bez sieci — zapamiętana powłoka.
    event.respondWith(
      fetch(req)
        .then((odp) => {
          const kopia = odp.clone();
          void caches.open(PAMIEC).then((c) => c.put(START, kopia));
          return odp;
        })
        .catch(async () => (await caches.match(START)) ?? Response.error()),
    );
    return;
  }

  // Zasoby z hashem w nazwie: najpierw pamięć podręczna.
  event.respondWith(
    caches.match(req).then(
      (zapisane) =>
        zapisane ??
        fetch(req).then((odp) => {
          if (odp.ok) {
            const kopia = odp.clone();
            void caches.open(PAMIEC).then((c) => c.put(req, kopia));
          }
          return odp;
        }),
    ),
  );
});
