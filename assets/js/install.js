/* Orient Cure — installable app: install button (Android/desktop), iOS hint,
   and the invite control that appears once the app is installed.
   Kept in its own file on purpose: if this file fails to load or throws, the
   rest of the site keeps working exactly as before. No dependencies. */
(function () {
  "use strict";
  try {
    var standalone = (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) || window.navigator.standalone === true;

    var AR = ((document.documentElement.getAttribute("lang") || "ar").slice(0, 2) === "ar");
    var ua = navigator.userAgent || "";
    var isIOS = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    var isIOSBrowser = isIOS && !/CriOS|FxiOS|EdgiOS|OPiOS|GSA/.test(ua);
    var deferred = null;
    var btn = null;
    var invite = null;
    var consumed = false;
    var installed = standalone;
    var currentOffer = null;
    var strip = null;

    var SHARE_TITLE = AR ? "اورينت كيور" : "Orient Cure";
    var SHARE_TEXT = AR
      ? "ثبّت تطبيق اورينت كيور — بورصة الدواجن والأسعار والمقالات."
      : "Install the Orient Cure app - poultry market prices, our products and articles.";

    function makeButton() {
      var actions = document.querySelector(".oc-head__actions");
      if (!actions || btn) return;
      btn = document.createElement("button");
      btn.type = "button";
      btn.className = "oc-install";
      btn.hidden = true;
      btn.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3.5v10.5"/><path d="M8 10.5l4 4 4-4"/><path d="M5 20h14"/></svg>'
        + '<span class="oc-install__label">' + (AR ? "تثبيت" : "Install") + "</span>";
      btn.setAttribute("aria-label", AR ? "ثبّت التطبيق على جهازك" : "Install the app on your device");
      btn.addEventListener("click", function () {
        promptInstall();
      });
      actions.insertBefore(btn, actions.firstChild);
    }

    function siteRoot() {
      var link = document.querySelector('link[rel="manifest"]');
      if (link && link.href) return link.href.replace(/[^\/]*$/, "");
      var path = location.pathname;
      var at = path.indexOf("/orientcure-site/");
      if (at !== -1) return location.origin + path.slice(0, at + "/orientcure-site/".length);
      return location.origin + "/";
    }

    function openWhatsApp(url) {
      var wa = "https://wa.me/?text=" + encodeURIComponent(SHARE_TEXT + " " + url);
      var win = window.open(wa, "_blank", "noopener");
      if (!win && navigator.clipboard && navigator.clipboard.writeText) {
        try { navigator.clipboard.writeText(SHARE_TEXT + " " + url); } catch (e) {}
      }
    }

    function buildInvite() {
      if (invite) return;
      if (btn && !btn.hidden) return;
      var canShare = typeof navigator.share === "function";
      var canCopy = !!(navigator.clipboard && navigator.clipboard.writeText);
      if (!canShare && !canCopy) return;
      var actions = document.querySelector(".oc-head__actions");
      if (!actions) return;
      var url = siteRoot();
      invite = document.createElement("button");
      invite.type = "button";
      invite.className = "oc-install oc-invite";
      invite.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 16V4"/><path d="M8 8l4-4 4 4"/><path d="M5 12v7h14v-7"/></svg>'
        + '<span class="oc-install__label oc-invite__long">' + (AR ? "ادعُ صديق" : "Invite a friend") + "</span>"
        + '<span class="oc-install__label oc-invite__short">' + (AR ? "ادعُ" : "Invite") + "</span>";
      invite.setAttribute("aria-label", AR ? "ادعُ صديقاً لتثبيت التطبيق" : "Invite a friend to install the app");
      invite.addEventListener("click", function () {
        if (!canShare) { openWhatsApp(url); return; }
        var settled = false;
        try {
          navigator.share({ title: SHARE_TITLE, text: SHARE_TEXT, url: url }).then(function () {}, function (err) {
            if (settled) return;
            settled = true;
            if (err && err.name === "AbortError") return;
            openWhatsApp(url);
          });
        } catch (e) {
          openWhatsApp(url);
        }
      });
      actions.insertBefore(invite, actions.firstChild);
    }

    function promptInstall() {
      if (!deferred) return;
      var choice = deferred;
      deferred = null;
      if (btn) btn.hidden = true;
      try {
        Promise.resolve(choice.prompt()).then(function () { return choice.userChoice; }).then(function (result) {
          if (result && result.outcome === "accepted") markInstalled();
        }).catch(function () {});
      } catch (e) {}
      updateOffer();
    }

    function markInstalled() {
      installed = true;
      deferred = null;
      if (btn) btn.hidden = true;
      buildInvite();
      updateOffer();
    }

    window.addEventListener("beforeinstallprompt", function (ev) {
      if (installed) return;
      ev.preventDefault();
      deferred = ev;
      makeButton();
      if (btn) btn.hidden = false;
      updateOffer();
    });
    window.addEventListener("appinstalled", markInstalled);
    window.addEventListener("oc-notification-offer", updateOffer);
    window.addEventListener("oc-push-state", updateOffer);
    if (standalone) buildInvite();

    /* Entry prompt settings. The large prompt appears on the first page of a
       visit, and a bar follows on every page until the visitor has both turned
       notifications on and installed the app.
       marketStripOnly:true keeps the price board readable the moment it opens:
       on /market/ pages the bar appears instead of the large prompt, because
       covering the numbers is the one thing Mostafa's own customers come for. */
    var ENTRY = { marketStripOnly: false };
    var stripClosedHere = false;

    function pushState() {
      var st = window.OCPushState || {};
      var supported = st.supported !== false && !!window.OCPush;
      var denied = st.denied === true || (typeof Notification !== "undefined" && Notification.permission === "denied");
      return { subscribed: st.subscribed === true, supported: supported, denied: denied };
    }

    /* "This visit" is one session of browsing. The dismissal is remembered only
       for the current tab and only while the person keeps moving inside the
       site: coming back from another site, a new tab, or a return after a long
       idle gap counts as a new visit, and the prompt appears again. */
    var DISMISS_KEY = "oc-welcome-dismissed";
    var VISIT_GAP_MS = 30 * 60 * 1000;

    function dismissedThisVisit() {
      if (consumed) return true;
      var raw = null;
      try { raw = sessionStorage.getItem(DISMISS_KEY); } catch (e) {}
      if (!raw) return false;
      var at = parseInt(raw, 10) || 0;
      var ref = document.referrer || "";
      var fromOutside = ref ? ref.indexOf(location.origin) !== 0 : true;
      if (fromOutside || !at || Date.now() - at > VISIT_GAP_MS) {
        try { sessionStorage.removeItem(DISMISS_KEY); } catch (e) {}
        return false;
      }
      try { sessionStorage.setItem(DISMISS_KEY, String(Date.now())); } catch (e) {}
      return true;
    }

    function updateOffer() {
      if (document.hidden || !document.body) return;
      var dismissed = dismissedThisVisit();

      var st = pushState();
      /* On an iPhone browser notifications cannot be turned on at all until the
         app is installed, so there the prompt asks for install only. */
      var needNotify = !st.subscribed && st.supported && !st.denied && !(isIOSBrowser && !installed);
      /* Always offered while the app is not installed, so the prompt looks the
         same on every page. Where the browser has no native install dialog the
         tap shows the manual steps instead of doing nothing. */
      var canInstall = !installed;
      var anythingLeft = !st.subscribed || !installed;
      var stripOnly = ENTRY.marketStripOnly && /\/market\//.test(location.pathname);
      /* Two dead ends are never rendered: someone whose browser already blocks
         notifications (they could not get past it), and someone already
         subscribed (nothing left to ask). */
      var showModal = !st.subscribed && !st.denied && !dismissed && !stripOnly && (needNotify || canInstall);

      updateStrip(!showModal && anythingLeft && (dismissed || stripOnly), needNotify, canInstall, st.denied && !st.subscribed);

      if (!showModal) {
        if (currentOffer && currentOffer.open) currentOffer.close();
        return;
      }
      if (!currentOffer) currentOffer = makeOffer();
      if (!currentOffer) return;
      var notifyBtn = currentOffer.querySelector("[data-notify]");
      var installBtn = currentOffer.querySelector("[data-install]");
      notifyBtn.hidden = !needNotify;
      installBtn.hidden = !canInstall;
      /* iPhone: install comes first, because notifications only exist for an
         installed app there. Everywhere else notifications lead. */
      var first = isIOSBrowser ? installBtn : notifyBtn;
      var second = isIOSBrowser ? notifyBtn : installBtn;
      if (isIOSBrowser) {
        installBtn.className = "oc-entry-enable";
        notifyBtn.className = "oc-entry-install";
      }
      currentOffer.querySelector(".oc-entry-actions").appendChild(first);
      currentOffer.querySelector(".oc-entry-actions").appendChild(second);
      currentOffer.querySelector("[data-description]").textContent = AR ?
        (isIOSBrowser && !installed ? "ثبّت أورينت كيور من زر المشاركة، وبعدها فعّل الإشعارات من الأيقونة على الشاشة الرئيسية."
          : (needNotify ? "فعّل الإشعارات عشان توصلك أسعار بورصة الدواجن والأخبار والعروض أول بأول."
            : "ثبّت أورينت كيور عشان تفتح البورصة والأسعار من غير ما تدوّر على الموقع.")) :
        (isIOSBrowser && !installed ? "Install Orient Cure from the Share menu, then turn notifications on from the icon on your Home Screen."
          : (needNotify ? "Turn on notifications to get poultry prices, news and offers as they happen."
            : "Install Orient Cure so the market and prices are one tap away."));
      if (!currentOffer.open) {
        currentOffer.showModal();
        document.documentElement.classList.add("oc-entry-lock");
      }
    }

    function updateStrip(show, notify, install, blocked) {
      if (!show) {
        if (strip) strip.hidden = true;
        return;
      }
      if (!strip) {
        var head = document.querySelector(".oc-head");
        if (!head) return;
        strip = document.createElement("div");
        strip.className = "oc-entry-strip";
        strip.setAttribute("role", "group");
        strip.setAttribute("aria-label", AR ? "خيارات أورينت كيور" : "Orient Cure options");
        strip.innerHTML = '<span class="oc-entry-strip__text">' + (AR ? "خليك متابع:" : "Stay updated:") + '</span>' +
          '<button type="button" data-strip-notify>' + (AR ? 'فعّل الإشعارات' : 'Turn on notifications') + '</button>' +
          '<button type="button" data-strip-install>' + (AR ? 'ثبّت التطبيق' : 'Install the app') + '</button>' +
          '<button type="button" class="oc-entry-strip__x" data-strip-close aria-label="' + (AR ? 'إغلاق الشريط' : 'Close this bar') + '">×</button>' +
          '<p data-strip-help hidden role="status"></p>';
        strip.querySelector("[data-strip-notify]").onclick = function () { window.OCPush.enable(); };
        strip.querySelector("[data-strip-install]").onclick = function () {
          if (deferred) { promptInstall(); return; }
          var tip = strip.querySelector("[data-strip-help]");
          tip.hidden = !tip.hidden;
          tip.textContent = AR ? "من زر المشاركة، اختار «إضافة إلى الشاشة الرئيسية»." : "From the Share menu, choose Add to Home Screen.";
        };
        strip.querySelector("[data-strip-close]").onclick = function () { stripClosedHere = true; strip.hidden = true; };
        var css = document.createElement("style");
        css.textContent = ".oc-entry-strip{display:flex;align-items:center;justify-content:center;gap:8px;padding:6px 10px;background:#e9f3ed;color:#0c4939;border-bottom:1px solid #bfdbcd;flex-wrap:wrap}.oc-entry-strip[hidden],.oc-entry-strip [hidden]{display:none!important}.oc-entry-strip__text{font-size:13px;font-weight:700}.oc-entry-strip button{min-height:44px;padding:3px 12px;background:#fff;border:1px solid #a3c5b5;border-radius:9px;color:#0c4939;font:inherit;font-size:13px;font-weight:700;cursor:pointer}.oc-entry-strip button[data-strip-notify]{background:#0c5744;color:#fff;border-color:#0c5744}.oc-entry-strip__x{background:transparent!important;border:0!important;font-size:17px!important;line-height:1!important;min-height:36px!important;padding:0 6px!important}.oc-entry-strip p{flex-basis:100%;text-align:center;margin:0 0 4px;font-size:13px}";
        document.head.appendChild(css);
        head.insertAdjacentElement("afterend", strip);
      }
      strip.hidden = stripClosedHere;
      strip.querySelector("[data-strip-notify]").hidden = !notify;
      strip.querySelector("[data-strip-install]").hidden = !install;
      if (!install) strip.querySelector("[data-strip-help]").hidden = true;
      if (blocked && !notify && !install) strip.hidden = true;
    }

    function makeOffer() {
      var d = document.createElement("dialog");
      if (typeof d.showModal !== "function") return null;
      d.className = "oc-entry-offer";
      d.setAttribute("aria-labelledby", "oc-entry-title");
      d.setAttribute("aria-describedby", "oc-entry-description");
      var style = document.createElement("style");
      style.textContent =
        ".oc-entry-offer{box-sizing:border-box;width:min(440px,calc(100% - 32px));max-height:calc(100% - 36px);margin:auto;padding:25px;border:0;border-radius:22px;background:#fff;color:#102f27;box-shadow:0 18px 52px #052c2a50;overscroll-behavior:contain;line-height:1.6;text-align:start}" +
        "html.oc-entry-lock,html.oc-entry-lock body{overflow:hidden;overscroll-behavior:none}" +
        ".oc-entry-offer::backdrop{background:#062b24a8}" +
        ".oc-entry-offer [hidden]{display:none!important}" +
        ".oc-entry-offer button{font:inherit;cursor:pointer;min-height:48px}" +
        ".oc-entry-offer button:focus-visible{outline:3px solid #a17536;outline-offset:3px}" +
        ".oc-entry-close:focus-visible{outline:none!important;opacity:.55}" +
        ".oc-entry-mark{margin-inline:auto;width:50px;height:50px;display:grid;place-items:center;background:#e7f3eb;border-radius:15px;color:#145644;margin-block-end:14px}" +
        ".oc-entry-offer h2{font-size:24px;line-height:1.35;margin:0 0 8px;color:#092f26}" +
        ".oc-entry-offer p{font-size:15px;margin:0 0 18px;color:#38564e}" +
        ".oc-entry-actions{display:grid;gap:9px}" +
        ".oc-entry-close{position:absolute;inset-block-start:4px;right:4px;width:44px;height:44px;min-height:44px;display:grid;place-items:center;padding:0;border:0;background:transparent;color:#0f3f34;opacity:.22;font-size:11px!important;line-height:1!important}" +
        ".oc-entry-close:hover,.oc-entry-close:focus-visible{opacity:.55}" +
        ".oc-entry-actions button{border-radius:12px;padding:8px 14px;font-weight:700}" +
        ".oc-entry-enable{background:#0c5744;border:1px solid #0c5744;color:#fff}" +
        ".oc-entry-install{background:#f3f8f5;border:1px solid #97b8a8;color:#0e513f}";
      document.head.appendChild(style);
      d.innerHTML = '<button type="button" class="oc-entry-close" data-close aria-label="' + (AR ? 'إغلاق' : 'Close') + '">×</button>' +
        '<span class="oc-entry-mark" aria-hidden="true"><svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/></svg></span>' +
        '<h2 id="oc-entry-title">' + (AR ? 'خليك متابع أورينت كيور' : 'Stay up to date with Orient Cure') + '</h2>' +
        '<p id="oc-entry-description" data-description></p><div class="oc-entry-actions">' +
        '<button type="button" class="oc-entry-enable" data-notify hidden>' + (AR ? 'فعّل الإشعارات' : 'Turn on notifications') + '</button>' +
        '<button type="button" class="oc-entry-install" data-install hidden>' + (AR ? 'ثبّت التطبيق' : 'Install the app') + '</button>' +
        '</div>';
      /* The close control is deliberately tiny and faint: the obvious way out of
         the card is turning notifications on. Closing it leaves a bar on every
         page instead, so the ask is still there without blocking the site. */
      function dismiss() {
        consumed = true;
        try { sessionStorage.setItem(DISMISS_KEY, String(Date.now())); } catch (e) {}
        d.close();
        updateOffer();
      }
      d.addEventListener("close", function () { document.documentElement.classList.remove("oc-entry-lock"); });
      d.querySelector("[data-close]").onclick = dismiss;
      d.addEventListener("cancel", function (e) { e.preventDefault(); dismiss(); });
      d.querySelector("[data-notify]").onclick = function () { window.OCPush.enable(); };
      d.querySelector("[data-install]").onclick = function () {
        if (deferred) { promptInstall(); return; }
        d.querySelector("[data-description]").textContent = isIOSBrowser ? (AR ?
          "اضغط «مشاركة»، ثم «إضافة إلى الشاشة الرئيسية». بعد التثبيت، افتح التطبيق من الأيقونة لتفعيل الإشعارات إذا كانت مدعومة." :
          "Tap Share, then Add to Home Screen. Open the app from its icon to turn on notifications if supported.") : (AR ?
          "من قائمة المتصفح (⋮) اختار «تثبيت التطبيق» أو «إضافة إلى الشاشة الرئيسية»." :
          "From the browser menu (⋮) choose Install app or Add to Home screen.");
      };
      document.body.appendChild(d);
      return d;
    }
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", updateOffer);
    document.addEventListener("visibilitychange", updateOffer);
    updateOffer();
  } catch (e) { /* never break the page for an install affordance */ }
})();
