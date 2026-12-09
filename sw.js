/* Orient Cure — push only service worker.
   Deliberately no fetch handler, no install cache, no offline layer: this
   worker cannot serve, delay or replace a page. Remove it and the site is
   exactly as it was. */
"use strict";

self.addEventListener("install", function () {
  self.skipWaiting();
});

self.addEventListener("activate", function (event) {
  event.waitUntil(self.clients.claim());
});

/* The two تارجت apps live under /target/ and /target/admin/. Each installs and
   opens as its own app, so this worker declines every request under /target/:
   it never calls respondWith for one, and never answers a navigation there.
   Nothing in this file can serve, delay or replace a تارجت page. */
self.addEventListener("fetch", function (event) {
  var url;
  try { url = new URL(event.request.url); } catch (e) { return; }
  if (url.origin !== self.location.origin) return;
  if (url.pathname.indexOf("/target/") !== -1 || /\/target\/?$/.test(url.pathname)) return;
  /* Everything else: no respondWith. The network answers, exactly as before. */
});

function absolute(path) {
  try {
    return new URL(path, self.registration.scope).href;
  } catch (e) {
    return path;
  }
}

self.addEventListener("push", function (event) {
  var data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch (e) {
    try {
      data = { body: event.data ? event.data.text() : "" };
    } catch (e2) {
      data = {};
    }
  }
  var title = data.title || "أورينت كيور";
  var opts = {
    body: data.body || "",
    icon: data.icon ? absolute(data.icon) : absolute("assets/img/icons/icon-192.png"),
    badge: absolute("assets/img/icons/icon-192.png"),
    dir: data.dir === "ltr" ? "ltr" : "rtl",
    lang: data.lang || "ar",
    data: { url: data.url || self.registration.scope }
  };
  if (data.tag) {
    opts.tag = data.tag;
    opts.renotify = true;
  }
  event.waitUntil(self.registration.showNotification(title, opts));
});

self.addEventListener("notificationclick", function (event) {
  event.notification.close();
  var target = (event.notification.data && event.notification.data.url) || self.registration.scope;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(function (list) {
      for (var i = 0; i < list.length; i++) {
        var c = list[i];
        if (c.url.indexOf(self.registration.scope) === 0) {
          var focused = c.focus();
          if ("navigate" in c) {
            return Promise.resolve(focused).then(function () {
              return c.navigate(target);
            }).catch(function () {});
          }
          return focused;
        }
      }
      return self.clients.openWindow(target);
    })
  );
});

/* The browser rotated the subscription. The page re-subscribes on its next
   visit; nothing is stored here. */
self.addEventListener("pushsubscriptionchange", function () {});
