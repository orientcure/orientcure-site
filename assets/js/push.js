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

  function run() {
    var CFG = window.OC_PUSH_CONFIG || {};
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
      var bar = null;

      /* ------------------------------------------------------------ style */
      function styles() {
        if (document.getElementById("oc-push-css")) return;
        var css =
          ".oc-pushbar{background:var(--oc-green-900,#072b25);color:#f4f8f6;font-size:15px;line-height:1.6}" +
          ".oc-pushbar[hidden]{display:none}" +
          ".oc-pushbar__in{display:flex;align-items:center;gap:10px;flex-wrap:wrap;padding:9px 0}" +
          ".oc-pushbar__txt{margin:0;flex:1 1 220px;min-width:0}" +
          ".oc-pushbar__ico{flex:0 0 auto;font-size:17px;line-height:1}" +
          ".oc-pushbar .oc-btn{flex:0 0 auto}" +
          ".oc-pushbar__x{flex:0 0 auto;background:none;border:0;color:#f4f8f6;font-size:22px;line-height:1;padding:0 4px;cursor:pointer;opacity:.75}" +
          ".oc-pushbar__x:hover{opacity:1}" +
          ".oc-nav__push{display:inline-block;padding:10px;font-size:14px;font-weight:500;font-family:inherit;color:var(--oc-ink-2);background:none;border:0;border-block-end:2px solid transparent;white-space:nowrap;cursor:pointer}" +
          ".oc-nav__push:hover{color:var(--oc-green-800);border-block-end-color:var(--oc-bronze-200)}" +
          ".oc-mobilenav__push{display:flex;align-items:center;min-block-size:48px;padding-inline:6px;font-family:inherit;font-size:15.5px;font-weight:500;color:inherit;background:none;border:0;border-block-end:1px solid var(--oc-line-soft);text-align:start;cursor:pointer}" +
          ".oc-pushbar--ok{background:var(--oc-teal-600,#16695e)}" +
          "@media(max-width:520px){.oc-pushbar{font-size:14px}.oc-pushbar__in{padding:8px 0;gap:8px}}";
        var el = document.createElement("style");
        el.id = "oc-push-css";
        el.appendChild(document.createTextNode(css));
        document.head.appendChild(el);
      }

      /* -------------------------------------------------------------- ui */
      function makeBar() {
        var head = document.querySelector(".oc-head");
        if (!head || bar) return null;
        styles();
        bar = document.createElement("div");
        bar.className = "oc-pushbar";
        bar.setAttribute("role", "region");
        bar.setAttribute("aria-label", T("الإشعارات", "Notifications"));
        bar.innerHTML =
          '<div class="oc-wrap oc-pushbar__in">' +
          '<span class="oc-pushbar__ico" aria-hidden="true">🔔</span>' +
          '<p class="oc-pushbar__txt" data-ocpush-txt></p>' +
          '<button class="oc-btn oc-btn--primary oc-btn--sm" type="button" data-ocpush-btn></button>' +
          '<button class="oc-pushbar__x" type="button" aria-label="' + T("إغلاق", "Close") + '">×</button>' +
          "</div>";
        head.parentNode.insertBefore(bar, head.nextSibling);
        bar.querySelector(".oc-pushbar__x").addEventListener("click", function () {
          bar.hidden = true;
          try { localStorage.setItem("oc_push_off", String(Date.now())); } catch (e) {}
        });
        return bar;
      }

      function setBar(text, label, action, ok) {
        var b = makeBar();
        if (!b) return;
        b.hidden = false;
        b.className = "oc-pushbar" + (ok ? " oc-pushbar--ok" : "");
        b.querySelector("[data-ocpush-txt]").textContent = text;
        var btn = b.querySelector("[data-ocpush-btn]");
        if (!label) { btn.hidden = true; return; }
        btn.hidden = false;
        btn.textContent = label;
        btn.onclick = action;
      }

      function toast(text) {
        styles();
        var t = document.createElement("div");
        t.className = "oc-pushbar oc-pushbar--ok";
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
              ua: { stringValue: ua.slice(0, 180) },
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
      function ask() {
        if (isIOS && !standalone) {
          setBar(
            T(
              "على الآيفون: ضيف الموقع للشاشة الرئيسية الأول، وبعدها افتحه من الأيقونة وفعّل الإشعارات.",
              "On iPhone: add the site to your Home Screen first, then open it from the icon and turn notifications on."
            ),
            null,
            null,
            false
          );
          return;
        }
        if (!reg) return;
        if (Notification.permission === "denied") {
          toast(
            T(
              "الإشعارات مقفولة من إعدادات المتصفح. افتح إعدادات الموقع وفعّلها.",
              "Notifications are blocked in your browser settings. Allow them there and try again."
            )
          );
          return;
        }
        Notification.requestPermission()
          .then(function (perm) {
            if (perm !== "granted") {
              toast(T("مفيش مشكلة، تقدر تفعّلها في أي وقت.", "No problem, you can turn them on any time."));
              return null;
            }
            return reg.pushManager
              .subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(CFG.vapid) })
              .then(function (sub) { return save(sub); })
              .then(function () {
                setBar(
                  T("تم تفعيل الإشعارات. هتوصلك البورصة والأخبار والعروض.", "Notifications are on."),
                  T("إيقاف", "Turn off"),
                  function () { off(); },
                  true
                );
              });
          })
          .catch(function () {
            toast(T("مش عارفين نفعلها دلوقتي. جرّب تاني بعدين.", "Could not turn notifications on right now."));
          });
      }

      function off() {
        if (!reg) return;
        reg.pushManager
          .getSubscription()
          .then(function (sub) {
            if (!sub) return null;
            var ep = sub.endpoint;
            return forget(ep).then(function () { return sub.unsubscribe(); });
          })
          .then(function () {
            setBar(T("الإشعارات متوقفة.", "Notifications are off."), null, null, true);
            setTimeout(function () { if (bar) bar.hidden = true; }, 6000);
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
            if (on) return;
            var offAt = 0;
            try { offAt = Number(localStorage.getItem("oc_push_off") || 0); } catch (e) {}
            if (offAt && Date.now() - offAt < 30 * 24 * 3600 * 1000) return;
            if (isIOS && !standalone) {
              setBar(
                T(
                  "عايز إشعارات البورصة والأخبار والعروض؟ ضيف الموقع للشاشة الرئيسية وافتحه من الأيقونة.",
                  "Want market, news and offer alerts? Add the site to your Home Screen and open it from there."
                ),
                null,
                null,
                false
              );
              return;
            }
            setBar(
              T(
                "فعّل الإشعارات يوصلك البورصة والأخبار والعروض أول ما تنزل.",
                "Turn on notifications to get the market board, news and offers as they land."
              ),
              T("فعّل الإشعارات", "Turn on"),
              ask,
              false
            );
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
