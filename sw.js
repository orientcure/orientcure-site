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

/* The browser rotated the subscription. Re-subscribe here and write the new
   record, so a rotation does not silently end someone's notifications. The
   config file is the same one the page uses; it publishes onto self when it is
   not running in a window. */
self.addEventListener("pushsubscriptionchange", function (event) {
  event.waitUntil(
    (function () {
      try {
        if (!self.OC_PUSH_CONFIG) importScripts("assets/js/push-config.js");
      } catch (e) {}
      var CFG = self.OC_PUSH_CONFIG || {};
      if (!CFG.projectId || !CFG.vapid) return Promise.resolve();
      var FS = "https://firestore.googleapis.com/v1/projects/" + CFG.projectId +
        "/databases/(default)/documents/" + (CFG.collection || "subs");
      function b64ToBytes(b64) {
        var pad = "=".repeat((4 - (b64.length % 4)) % 4);
        var s = (b64 + pad).replace(/-/g, "+").replace(/_/g, "/");
        var raw = atob(s);
        var out = new Uint8Array(raw.length);
        for (var i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
        return out;
      }
      function docId(endpoint) {
        var bytes = new TextEncoder().encode(endpoint);
        return crypto.subtle.digest("SHA-256", bytes).then(function (buf) {
          return Array.prototype.slice.call(new Uint8Array(buf))
            .map(function (n) { return ("0" + n.toString(16)).slice(-2); })
            .join("");
        });
      }
      var sub = event.newSubscription;
      var get = sub ? Promise.resolve(sub)
        : self.registration.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: b64ToBytes(CFG.vapid)
          });
      return get.then(function (s) {
        var json = s.toJSON ? s.toJSON() : { endpoint: s.endpoint, keys: {} };
        var keys = json.keys || {};
        return docId(json.endpoint).then(function (id) {
          var lang = (self.navigator && /^en/i.test(self.navigator.language || "")) ? "en" : "ar";
          return fetch(FS + "?documentId=" + id + "&key=" + CFG.apiKey, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              fields: {
                endpoint: { stringValue: json.endpoint },
                p256dh: { stringValue: keys.p256dh || "" },
                auth: { stringValue: keys.auth || "" },
                lang: { stringValue: lang },
                created: { timestampValue: new Date().toISOString() },
                /* A worker cannot see display-mode, so this record says it came
                   from a worker re-subscribe instead of guessing app or tab. */
                ua: { stringValue: String((self.navigator && self.navigator.userAgent) || "").slice(0, 170) + " \u00b7sw" },
                test: { booleanValue: false }
              }
            })
          });
        });
      }).catch(function () {});
    })()
  );
});
