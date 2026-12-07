/* Undercard service worker: shows push notifications and opens the right page when one is tapped. */
self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch (e) {
    data = { title: "Undercard", body: event.data ? event.data.text() : "" };
  }
  event.waitUntil(
    Promise.all([
      self.registration.showNotification(data.title || "Undercard", {
        body: data.body || "",
        // One notification per fight (or page), and a new one buzzes again instead of replacing the old one silently.
        tag: data.link || data.tag || undefined,
        renotify: true,
        data: { link: data.link || "/inbox" },
        icon: "/icon.svg",
        badge: "/icon.svg",
      }),
      // Any open Undercard page refreshes itself, even if its live connection went to sleep.
      self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
        for (const c of list) c.postMessage({ type: "push", link: data.link || null });
      }),
    ]),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const link = (event.notification.data && event.notification.data.link) || "/inbox";
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
      for (const c of list) {
        if ("focus" in c) {
          c.navigate(link);
          return c.focus();
        }
      }
      return self.clients.openWindow(link);
    }),
  );
});

/*
 * App shell. Only things that are the same for every player are cached: the
 * offline page, the icons and Next's build files (their names change with every
 * build, so a cached copy is never stale). Pages, API calls and anything that
 * depends on who is signed in always come from the network; when there is no
 * network, a page load shows the offline page instead of the browser's error.
 * Bump SHELL when the offline page or icons change.
 */
const SHELL = "undercard-shell-v1";
const STATIC = "undercard-static-v1";
const SHELL_FILES = ["/offline.html", "/icon.svg", "/icon-192.png", "/icon-512.png", "/icon-maskable-512.png", "/apple-touch-icon.png"];

// A new version takes over straight away instead of waiting for every tab to close.
self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(SHELL)
      .then((c) => c.addAll(SHELL_FILES))
      .catch(() => {})
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("undercard-") && k !== SHELL && k !== STATIC).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Page loads: always the live page; the offline page only when the network fails.
  if (req.mode === "navigate") {
    event.respondWith(fetch(req).catch(() => caches.match("/offline.html", { cacheName: SHELL })));
    return;
  }

  // Build files are content-hashed and never change: cache first.
  if (url.pathname.startsWith("/_next/static/")) {
    event.respondWith(
      caches.open(STATIC).then((c) =>
        c.match(req).then(
          (hit) =>
            hit ||
            fetch(req).then((res) => {
              // Old builds' files pile up otherwise: keep the newest 300.
              if (res.ok) c.put(req, res.clone()).then(() => c.keys()).then((k) => Promise.all(k.slice(0, Math.max(0, k.length - 300)).map((r) => c.delete(r))));
              return res;
            }),
        ),
      ),
    );
    return;
  }

  // Shell files: network first so a new icon shows up, cache when offline.
  if (SHELL_FILES.includes(url.pathname)) {
    event.respondWith(fetch(req).catch(() => caches.match(req, { cacheName: SHELL })));
  }
});
