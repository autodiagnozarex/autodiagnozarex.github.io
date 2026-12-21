"use strict";

const CACHE_NAME = "rex-admin-v1";

self.addEventListener("install", event => {
  self.skipWaiting();
});

self.addEventListener("activate", event => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("push", event => {
  let data = {};

  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = {
      title: "REX ADMIN",
      body: event.data ? event.data.text() : "Keni një njoftim të ri."
    };
  }

  const title = data.title || "AUTODIAGNOZA.REX";
  const options = {
    body: data.body || "Keni një porosi të re!",
    icon: "/images/rex-logo.png",
    badge: "/images/rex-logo.png",
    tag: data.tag || "rex-new-order",
    data: {
      url: data.url || "/admin.html"
    },
    vibrate: [200, 100, 200]
  };

  event.waitUntil(
    self.registration.showNotification(title, options)
  );
});

self.addEventListener("notificationclick", event => {
  event.notification.close();

  const targetUrl = new URL(
    event.notification.data?.url || "/admin.html",
    self.location.origin
  ).href;

  event.waitUntil(
    clients.matchAll({
      type: "window",
      includeUncontrolled: true
    }).then(clientList => {
      for (const client of clientList) {
        if (client.url.startsWith(self.location.origin) &&
            "focus" in client) {
          return client.focus();
        }
      }

      return clients.openWindow(targetUrl);
    })
  );
});