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

// A new version takes over straight away instead of waiting for every tab to close.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));
