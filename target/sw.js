/* Service worker for the تارجت app: exists so the page is installable.
   It caches nothing and answers nothing: every request goes to the network,
   so the app can never serve a stale version. */
self.addEventListener("install", function () { self.skipWaiting(); });
self.addEventListener("activate", function (e) { e.waitUntil(self.clients.claim()); });
self.addEventListener("fetch", function () { /* network passthrough */ });

/* إشعارات التارجت: الرسالة بتيجي من البوت، والضغط عليها بيفتح التطبيق. */
self.addEventListener("push", function (e) {
  var d = {};
  try { d = e.data ? e.data.json() : {}; } catch (err) { d = { body: e.data ? e.data.text() : "" }; }
  e.waitUntil(self.registration.showNotification(d.title || "تارجت أورينت كيور", {
    body: d.body || "",
    tag: d.tag || "target",
    icon: "../assets/img/icons/icon-192.png",
    badge: "../assets/img/icons/icon-192.png",
    dir: "rtl",
    lang: "ar",
    data: { url: d.url || "./" }
  }));
});
self.addEventListener("notificationclick", function (e) {
  e.notification.close();
  var url = (e.notification.data && e.notification.data.url) || "./";
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(function (list) {
    for (var i = 0; i < list.length; i++) { if ("focus" in list[i]) return list[i].focus(); }
    return self.clients.openWindow(url);
  }));
});
