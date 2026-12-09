/* Service worker for the تارجت app: exists so the page is installable.
   It caches nothing and answers nothing: every request goes to the network,
   so the app can never serve a stale version. */
self.addEventListener("install", function () { self.skipWaiting(); });
self.addEventListener("activate", function (e) { e.waitUntil(self.clients.claim()); });
self.addEventListener("fetch", function () { /* network passthrough */ });
