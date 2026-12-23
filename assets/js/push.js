/* Orient Cure — notification opt-in.
   Loaded by site.js after the page is up. Everything is wrapped in try/catch
   and every network call is best effort: if any of this fails the site behaves
   exactly as it did before. No dependencies.

   Config below is public by design (a Firebase web API key and a VAPID public
   key are meant to be shipped to the browser). */
(function () {
  "use strict";

  /* Captured while this file is still the running script. */
  var SELF = (document.currentScript && document.currentScript.src) || "";
  var ROOT = SELF ? SELF.replace(/assets\/js\/push\.js.*$/, "") : "./";

  function boot() {
    try {
      run();
    } catch (e) {
      /* never break the page for a notification ask */
    }
  }

  function publishOffer(available) {
    window.OCNotificationOffer = !!available;
    window.dispatchEvent(new Event("oc-notification-offer"));
  }

  /* The entry prompt needs to know whether this visitor is already covered,
     not only whether we can ask again. Kept separate from publishOffer so the
     older call sites keep working unchanged. */
  function publishState(subscribed) {
    window.OCPushState = {
      subscribed: !!subscribed,
      supported: "Notification" in window && "serviceWorker" in navigator && "PushManager" in window,
      denied: "Notification" in window && Notification.permission === "denied"
    };
    window.dispatchEvent(new Event("oc-push-state"));
  }

  function run() {
    var CFG = window.OC_PUSH_CONFIG || {};

    /* ------------------------------------------------------- install count */
    /* Counted only when the site is opened as an installed app, which is the
       honest meaning of "installed and used": a browser tab never counts, and a
       repeat open cannot count twice because the document id is fixed per
       device. Nothing personal is sent: a random id, one coarse platform word
       and the first time. Deferred, silent, and never on the render path. */
    function countInstall() {
      try {
        if (!CFG.projectId) return;
        var standalone =
          (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) ||
          navigator.standalone === true;
        if (!standalone) return;
        /* Counting is for people, so three things that are only ever true of
           our own checks are refused here. Each one has written a record that
           was not a customer before: an automated browser reports itself on
           navigator.webdriver; a local preview is not served over https; and a
           page opened with ?ocverify=1 says out loud that it is a check. */
        if (navigator.webdriver) return;
        if (location.protocol !== "https:") return;
        if (/[?&]ocverify=1(&|$)/.test(location.search || "")) return;
        var id = null;
        try { id = localStorage.getItem("oc_dev"); } catch (e) { return; }
        if (!id) {
          try {
            var buf = new Uint8Array(16);
            (window.crypto || window.msCrypto).getRandomValues(buf);
            id = Array.prototype.map
              .call(buf, function (n) { return ("0" + n.toString(16)).slice(-2); })
              .join("");
            localStorage.setItem("oc_dev", id);
          } catch (e2) { return; }
        }
        var ua = navigator.userAgent || "";
        var platform = /Android/i.test(ua) ? "android" : /iPad|iPhone|iPod/.test(ua) ? "ios" : "other";
        var url =
          "https://firestore.googleapis.com/v1/projects/" + CFG.projectId +
          "/databases/(default)/documents/" + (CFG.installs || "installs") +
          "?documentId=" + id + "&key=" + CFG.apiKey;
        fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          keepalive: true,
          body: JSON.stringify({
            fields: {
              first: { timestampValue: new Date().toISOString() },
              platform: { stringValue: platform }
            }
          })
        }).catch(function () {});
      } catch (e) {
        /* counting is never allowed to affect the page */
      }
    }

    try {
      if (window.requestIdleCallback) {
        window.requestIdleCallback(function () { countInstall(); }, { timeout: 4000 });
      } else {
        setTimeout(countInstall, 1500);
      }
    } catch (e) {}

    if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return;
    if (!window.isSecureContext) return;
    if (!CFG.projectId || !CFG.vapid) return;

    try {
      var AR = (document.documentElement.getAttribute("lang") || "ar").slice(0, 2) === "ar";
      var T = function (ar, en) { return AR ? ar : en; };
      var ua = navigator.userAgent || "";
      var isIOS = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
      var standalone =
        (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) ||
        navigator.standalone === true;
      var FS = "https://firestore.googleapis.com/v1/projects/" + CFG.projectId + "/databases/(default)/documents/" + CFG.collection;

      var reg = null;
      var card = null;

      /* ------------------------------------------------------------ style */
      function styles() {
        if (document.getElementById("oc-push-css")) return;
        var css =
          ".oc-pushcard-wrap{position:fixed;inset:0;z-index:9998;display:flex;align-items:center;justify-content:center;padding:24px;background:rgba(7,43,37,.42)}" +
          ".oc-pushcard-wrap[hidden]{display:none}" +
          ".oc-pushcard{position:relative;width:100%;max-width:320px;background:#fff;color:var(--oc-ink,#12241f);border-radius:18px;box-shadow:0 18px 50px rgba(0,0,0,.28);padding:24px 20px 18px;text-align:start;animation:ocPushIn .22s ease-out}" +
          "@keyframes ocPushIn{from{opacity:0;transform:translateY(10px) scale(.97)}to{opacity:1;transform:none}}" +
          ".oc-pushcard__x{position:absolute;inset-block-start:8px;inset-inline-end:8px;width:40px;height:40px;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.045);border:0;border-radius:50%;color:var(--oc-ink,#12241f);font-size:25px;line-height:1;cursor:pointer;opacity:.85}" +
          ".oc-pushcard__x:hover{opacity:1;background:rgba(0,0,0,.1)}" +
          ".oc-pushcard__ico{display:flex;align-items:center;justify-content:center;width:46px;height:46px;margin-block-end:12px;border-radius:14px;background:var(--oc-green-050,#eaf4ef);font-size:22px;line-height:1}" +
          ".oc-pushcard__t{margin:0 0 6px;font-size:17px;font-weight:700;line-height:1.4}" +
          ".oc-pushcard__p{margin:0 0 16px;font-size:14.5px;line-height:1.7;color:var(--oc-ink-2,#4a5c56)}" +
          ".oc-pushcard__go{display:block;width:100%}" +
          ".oc-pushcard__later{display:block;width:100%;margin-block-start:6px;padding:10px;background:none;border:0;font-family:inherit;font-size:14px;color:var(--oc-ink-2,#4a5c56);cursor:pointer}" +
          ".oc-pushcard__later:hover{color:var(--oc-green-800,#0d5c4a)}" +
          ".oc-pushbar{background:var(--oc-green-900,#072b25);color:#f4f8f6;font-size:15px;line-height:1.6}" +
          ".oc-pushbar[hidden]{display:none}" +
          ".oc-pushbar__in{display:flex;align-items:center;gap:10px;flex-wrap:wrap;padding:9px 0}" +
          ".oc-pushbar__txt{margin:0;flex:1 1 220px;min-width:0}" +
          ".oc-nav__push{display:inline-block;padding:10px;font-size:14px;font-weight:500;font-family:inherit;color:var(--oc-ink-2);background:none;border:0;border-block-end:2px solid transparent;white-space:nowrap;cursor:pointer}" +
          ".oc-nav__push:hover{color:var(--oc-green-800);border-block-end-color:var(--oc-bronze-200)}" +
          ".oc-mobilenav__push{display:flex;align-items:center;min-block-size:48px;padding-inline:6px;font-family:inherit;font-size:15.5px;font-weight:500;color:inherit;background:none;border:0;border-block-end:1px solid var(--oc-line-soft);text-align:start;cursor:pointer}" +
          ".oc-pushbar--ok{background:var(--oc-teal-600,#16695e)}" +
          ".oc-pushbar--toast{position:fixed;inset-block-end:16px;inset-inline:12px;z-index:9999;border-radius:12px;box-shadow:0 10px 30px rgba(0,0,0,.28)}" +
          "@media(max-width:520px){.oc-pushbar{font-size:14px}.oc-pushbar__in{padding:8px 0;gap:8px}}" +
          "@media(prefers-reduced-motion:reduce){.oc-pushcard{animation:none}}";
        var el = document.createElement("style");
        el.id = "oc-push-css";
        el.appendChild(document.createTextNode(css));
        document.head.appendChild(el);
      }

      /* -------------------------------------------------------------- ui */
      /* A centred card, comfortably narrower than a phone screen, with the
         page still visible behind it. Never a full-screen takeover and never
         a scroll lock: the page keeps working exactly as before. */
      function makeCard() {
        if (card) return card;
        styles();
        card = document.createElement("div");
        card.className = "oc-pushcard-wrap";
        card.hidden = true;
        card.innerHTML =
          '<div class="oc-pushcard" role="dialog" aria-labelledby="oc-pushcard-t" aria-describedby="oc-pushcard-p">' +
          '<button class="oc-pushcard__x" type="button" data-ocpush-x aria-label="' + T("إغلاق", "Close") + '">×</button>' +
          '<span class="oc-pushcard__ico" aria-hidden="true">🔔</span>' +
          '<p class="oc-pushcard__t" id="oc-pushcard-t" data-ocpush-t></p>' +
          '<p class="oc-pushcard__p" id="oc-pushcard-p" data-ocpush-p></p>' +
          '<button class="oc-btn oc-btn--primary oc-pushcard__go" type="button" data-ocpush-btn></button>' +
          '<button class="oc-pushcard__later" type="button" data-ocpush-later></button>' +
          "</div>";
        (document.body || document.documentElement).appendChild(card);
        card.querySelector("[data-ocpush-x]").addEventListener("click", dismiss);
        card.querySelector("[data-ocpush-later]").addEventListener("click", dismiss);
        card.addEventListener("click", function (ev) {
          if (ev.target === card) dismiss();
        });
        return card;
      }

      function dismiss() {
        hideCard();
        try { localStorage.setItem("oc_push_off", String(Date.now())); } catch (e) {}
      }

      function hideCard() {
        if (card) card.hidden = true;
      }

      /* title, body, button label, action. A null label means the card is
         purely informational and shows only the close control. */
      function setCard(title, text, label, action) {
        var c = makeCard();
        c.querySelector("[data-ocpush-t]").textContent = title;
        c.querySelector("[data-ocpush-p]").textContent = text;
        var btn = c.querySelector("[data-ocpush-btn]");
        var later = c.querySelector("[data-ocpush-later]");
        if (!label) {
          btn.hidden = true;
          later.hidden = true;
        } else {
          btn.hidden = false;
          later.hidden = false;
          btn.textContent = label;
          btn.onclick = action;
          later.textContent = T("مش دلوقتي", "Not now");
        }
        c.hidden = false;
      }

      /* A status message that is always on screen: fixed to the bottom of the
         viewport, never appended to the end of a long page. */
      function toast(text) {
        styles();
        var t = document.createElement("div");
        t.className = "oc-pushbar oc-pushbar--ok oc-pushbar--toast";
        t.setAttribute("role", "status");
        t.innerHTML = '<div class="oc-wrap oc-pushbar__in"><p class="oc-pushbar__txt"></p></div>';
        t.querySelector(".oc-pushbar__txt").textContent = text;
        (document.body || document.documentElement).appendChild(t);
        setTimeout(function () { if (t.parentNode) t.parentNode.removeChild(t); }, 8000);
      }

      function menuItem() {
        var nav = document.querySelector(".oc-nav");
        var mob = document.querySelector(".oc-mobilenav__in");
        if (!nav && !mob) return;
        styles();
        var make = function (cls) {
          var b = document.createElement("button");
          b.type = "button";
          b.className = cls;
          b.textContent = T("الإشعارات", "Notifications");
          b.addEventListener("click", function () { ask(); });
          return b;
        };
        if (nav) nav.appendChild(make("oc-nav__push"));
        if (mob) mob.insertBefore(make("oc-mobilenav__push"), mob.lastElementChild);
      }

      /* --------------------------------------------------------- storage */
      function b64ToBytes(b64) {
        var pad = "=".repeat((4 - (b64.length % 4)) % 4);
        var s = (b64 + pad).replace(/-/g, "+").replace(/_/g, "/");
        var raw = atob(s);
        var out = new Uint8Array(raw.length);
        for (var i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
        return out;
      }

      function docId(endpoint) {
        var fallback = function () {
          var h = 0, s = String(endpoint);
          for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
          return "e" + (h >>> 0).toString(16) + s.length.toString(16);
        };
        try {
          var bytes = new TextEncoder().encode(endpoint);
          return crypto.subtle.digest("SHA-256", bytes).then(function (buf) {
            var arr = Array.prototype.slice.call(new Uint8Array(buf));
            return arr.map(function (n) { return ("0" + n.toString(16)).slice(-2); }).join("");
          }).catch(fallback);
        } catch (e) {
          return Promise.resolve(fallback());
        }
      }

      function save(sub) {
        var json = sub.toJSON ? sub.toJSON() : { endpoint: sub.endpoint, keys: {} };
        var keys = json.keys || {};
        return docId(json.endpoint).then(function (id) {
          var body = {
            fields: {
              endpoint: { stringValue: json.endpoint },
              p256dh: { stringValue: keys.p256dh || "" },
              auth: { stringValue: keys.auth || "" },
              lang: { stringValue: AR ? "ar" : "en" },
              created: { timestampValue: new Date().toISOString() },
              /* The rules only allow a fixed set of fields, so the one thing we
                 need for honest counting rides at the end of ua: whether this
                 subscription came from the installed app or a browser tab. */
              ua: { stringValue: ua.slice(0, 170) + (standalone ? " ·app" : " ·tab") },
              test: { booleanValue: /[?&]ocpush=test/.test(location.search) }
            }
          };
          return fetch(FS + "?documentId=" + id + "&key=" + CFG.apiKey, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body)
          }).then(function (r) {
            if (r.ok || r.status === 409) return true;
            throw new Error("save " + r.status);
          });
        });
      }

      function forget(endpoint) {
        return docId(endpoint).then(function (id) {
          return fetch(FS + "/" + id + "?key=" + CFG.apiKey, { method: "DELETE" });
        });
      }

      /* ----------------------------------------------------------- flow */
      /* One ask at a time. Two quick taps, or the same tap reaching two
         handlers, used to race two subscribe() calls and leave two endpoints
         for one browser, which inflated the subscriber list. */
      var asking = false;
      var lastAsk = 0;

      function ask() {
        if (isIOS && !standalone) {
          setCard(
            T("فعّل إشعارات أورينت كيور", "Turn on Orient Cure notifications"),
            T(
              "على الآيفون: اضغط زر المشاركة، اختار «إضافة إلى الشاشة الرئيسية»، وبعدها افتح الموقع من الأيقونة الجديدة واضغط تفعيل الإشعارات.",
              "On iPhone: tap Share, choose Add to Home Screen, then open the site from the new icon and turn notifications on."
            ),
            null,
            null
          );
          return;
        }
        if (!reg) return;
        if (Notification.permission === "denied") {
          /* Only ever shown after an explicit tap: the browser will not prompt
             again for this site until the block is cleared, so the card says how,
             where the person can actually see it. */
          setCard(
            T("الإشعارات مقفولة", "Notifications are blocked"),
            T(
              "المتصفح مانع إشعارات الموقع. اضغط علامة القفل جنب العنوان، اختار الإشعارات، واسمح بها. لو مش لاقيها: إعدادات كروم، إعدادات المواقع، الإشعارات، امسح orientcure.github.io وجرّب تاني.",
              "Your browser is blocking this site. Tap the icon next to the address, choose Notifications and allow. If it is not there: Chrome settings, Site settings, Notifications, remove orientcure.github.io and try again."
            ),
            null,
            null
          );
          return;
        }
        if (asking || Date.now() - lastAsk < 3000) return;
        asking = true;
        lastAsk = Date.now();
        Notification.requestPermission()
          .then(function (perm) {
            if (perm !== "granted") {
              if (perm === "denied") { publishOffer(false); publishState(false); }
              toast(T("مفيش مشكلة، تقدر تفعّلها في أي وقت.", "No problem, you can turn them on any time."));
              return null;
            }
            /* Reuse the subscription this browser already has instead of
               creating a second one with a new endpoint. */
            return reg.pushManager
              .getSubscription()
              .then(function (existing) {
                if (existing) return existing;
                return reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(CFG.vapid) });
              })
              .then(function (sub) { return save(sub); })
              .then(function () {
                publishOffer(false);
                publishState(true);
                hideCard();
                toast(
                  T(
                    "تم تفعيل الإشعارات. هتوصلك البورصة والأخبار والعروض.",
                    "Notifications are on. You will get the market, news and offers."
                  )
                );
              });
          })
          .catch(function () {
            toast(T("مش عارفين نفعلها دلوقتي. جرّب تاني بعدين.", "Could not turn notifications on right now."));
          })
          .then(function () { asking = false; }, function () { asking = false; });
      }

      function off() {
        if (!reg) return;
        /* An explicit stop is remembered, so the quiet re-subscribe on a later
           visit can never switch notifications back on for this person. */
        try { localStorage.setItem("oc_push_off", String(Date.now())); } catch (e) {}
        reg.pushManager
          .getSubscription()
          .then(function (sub) {
            if (!sub) return null;
            var ep = sub.endpoint;
            return forget(ep).then(function () { return sub.unsubscribe(); });
          })
          .then(function () {
            publishState(false);
            toast(T("الإشعارات متوقفة.", "Notifications are off."));
          })
          .catch(function () {});
      }

      function start() {
        menuItem();
        navigator.serviceWorker
          .register(ROOT + "sw.js", { scope: ROOT })
          .then(function (r) {
            reg = r;
            return r.pushManager.getSubscription();
          })
          .then(function (sub) {
            var on = sub && Notification.permission === "granted";
            publishState(on);
            if (on) return;
            /* Already answered no in the browser: asking again is pointless and
               the prompt cannot even be shown. */
            if (Notification.permission === "denied") return;
            var offAt = 0;
            try { offAt = Number(localStorage.getItem("oc_push_off") || 0); } catch (e) {}
            /* Permission is still granted but the subscription is gone: the
               browser dropped or rotated it. Re-subscribe quietly and write the
               record again, so notifications do not end without the person
               knowing. Someone who turned them off by hand (oc_push_off) is
               never re-subscribed here, not even after the 30 days: after that
               window they simply see the normal ask again. */
            if (!sub && Notification.permission === "granted" && !offAt) {
              reg.pushManager
                .subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(CFG.vapid) })
                .then(function (fresh) { return save(fresh); })
                .then(function () { publishState(true); })
                .catch(function () { publishOffer(true); });
              return;
            }
            if (offAt && Date.now() - offAt < 30 * 24 * 3600 * 1000) return;
            if (isIOS && !standalone) return;
            publishOffer(true);
          })
          .catch(function () {});
      }

      window.OCPush = { enable: ask, disable: off };

      if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", function () { try { start(); } catch (e) {} });
      } else {
        start();
      }
    } catch (e) {
      /* never break the page for a notification ask */
    }
  }

  /* The project values live in their own tiny file, so switching them on is a
     one file change that does not touch the rest of the site. */
  if (window.OC_PUSH_CONFIG) {
    boot();
  } else {
    try {
      var cfgScript = document.createElement("script");
      cfgScript.src = ROOT + "assets/js/push-config.js";
      cfgScript.onload = boot;
      cfgScript.onerror = function () {};
      (document.head || document.documentElement).appendChild(cfgScript);
    } catch (e) {}
  }
})();
