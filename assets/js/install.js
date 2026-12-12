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
    if (standalone) buildInvite();

    function updateOffer() {
      if (document.hidden || !document.body) return;
      var dismissed = consumed;
      try { dismissed = dismissed || sessionStorage.getItem("oc-welcome-dismissed") === "1"; } catch (e) {}
      var push = window.OCNotificationOffer === true && window.OCPush && Notification.permission !== "denied";
      var manual = isIOSBrowser && !installed;
      var install = !installed && (deferred || manual);
      updateStrip(dismissed, push, install);
      if (dismissed || (!push && !install)) {
        if (currentOffer && currentOffer.open) currentOffer.close();
        return;
      }
      if (!currentOffer) currentOffer = makeOffer();
      if (!currentOffer) return;
      currentOffer.querySelector("[data-notify]").hidden = !push;
      currentOffer.querySelector("[data-install]").hidden = !install;
      currentOffer.querySelector("[data-description]").textContent = AR ?
        (push ? "فعّل الإشعارات عشان توصلك أسعار بورصة الدواجن والأخبار والعروض." :
          (manual ? "ثبّت أورينت كيور من قائمة المشاركة. بعد التثبيت، افتح التطبيق من الشاشة الرئيسية لتفعيل الإشعارات إذا كان جهازك يدعمها." : "افتح بورصة الدواجن والأخبار والمنتجات من أيقونة أورينت كيور على جهازك.")) :
        (push ? "Get poultry market updates, news and offers with notifications." :
          (manual ? "Install Orient Cure from the Share menu. Then open it from your Home Screen to turn on notifications if supported." : "Open the poultry market, news and products from the Orient Cure icon on your device."));
      if (!currentOffer.open) {
        currentOffer.showModal();
        document.documentElement.classList.add("oc-entry-lock");
      }
    }

    function updateStrip(dismissed, push, install) {
      if (!dismissed || (!push && !install)) {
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
        strip.innerHTML = '<button type="button" data-strip-notify>' + (AR ? 'فعّل الإشعارات' : 'Turn on notifications') + '</button>' +
          '<button type="button" data-strip-install>' + (AR ? 'ثبّت التطبيق' : 'Install the app') + '</button>' +
          '<p data-strip-help hidden role="status"></p>';
        strip.querySelector("[data-strip-notify]").onclick = function () { window.OCPush.enable(); };
        strip.querySelector("[data-strip-install]").onclick = function () {
          if (deferred) { promptInstall(); return; }
          var tip = strip.querySelector("[data-strip-help]");
          tip.hidden = !tip.hidden;
          tip.textContent = AR ? "من زر المشاركة، اختار «إضافة إلى الشاشة الرئيسية»." : "From the Share menu, choose Add to Home Screen.";
        };
        var css = document.createElement("style");
        css.textContent = ".oc-entry-strip{display:flex;align-items:center;justify-content:center;gap:8px;padding:6px 12px;background:#e9f3ed;color:#0c4939;border-bottom:1px solid #bfdbcd;flex-wrap:wrap}.oc-entry-strip[hidden],.oc-entry-strip [hidden]{display:none!important}.oc-entry-strip button{min-height:44px;padding:3px 12px;background:#fff;border:1px solid #a3c5b5;border-radius:9px;color:#0c4939;font:inherit;font-size:13px;font-weight:700;cursor:pointer}.oc-entry-strip button[data-strip-notify]{background:#0c5744;color:#fff;border-color:#0c5744}.oc-entry-strip p{flex-basis:100%;text-align:center;margin:0 0 4px;font-size:13px}";
        document.head.appendChild(css);
        head.insertAdjacentElement("afterend", strip);
      }
      strip.hidden = false;
      strip.querySelector("[data-strip-notify]").hidden = !push;
      strip.querySelector("[data-strip-install]").hidden = !install;
      if (!install) strip.querySelector("[data-strip-help]").hidden = true;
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
        ".oc-entry-close{position:absolute;inset-block-start:14px;right:10px;width:48px;border:0;border-radius:50%;background:transparent;color:#143f35;font-size:18px!important;line-height:1!important}" +
        ".oc-entry-mark{margin-inline:auto;width:50px;height:50px;display:grid;place-items:center;background:#e7f3eb;border-radius:15px;color:#145644;margin-block-end:14px}" +
        ".oc-entry-offer h2{font-size:24px;line-height:1.35;margin:0 0 8px;color:#092f26}" +
        ".oc-entry-offer p{font-size:15px;margin:0 0 18px;color:#38564e}" +
        ".oc-entry-actions{display:grid;gap:9px}" +
        ".oc-entry-actions button{border-radius:12px;padding:8px 14px;font-weight:700}" +
        ".oc-entry-enable{background:#0c5744;border:1px solid #0c5744;color:#fff}" +
        ".oc-entry-install{background:#f3f8f5;border:1px solid #97b8a8;color:#0e513f}" +
        ".oc-entry-close:hover{background:#edf4f0}";
      document.head.appendChild(style);
      d.innerHTML = '<button type="button" class="oc-entry-close" data-close autofocus aria-label="' + (AR ? 'إغلاق' : 'Close') + '">×</button>' +
        '<span class="oc-entry-mark" aria-hidden="true"><svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/></svg></span>' +
        '<h2 id="oc-entry-title">' + (AR ? 'خليك متابع أورينت كيور' : 'Stay up to date with Orient Cure') + '</h2>' +
        '<p id="oc-entry-description" data-description></p><div class="oc-entry-actions">' +
        '<button type="button" class="oc-entry-enable" data-notify hidden>' + (AR ? 'فعّل الإشعارات' : 'Turn on notifications') + '</button>' +
        '<button type="button" class="oc-entry-install" data-install hidden>' + (AR ? 'ثبّت التطبيق' : 'Install the app') + '</button>' +
        '</div>';
      function dismiss() {
        consumed = true;
        try { sessionStorage.setItem("oc-welcome-dismissed", "1"); } catch (e) {}
        d.close();
        updateOffer();
      }
      d.addEventListener("close", function () { document.documentElement.classList.remove("oc-entry-lock"); });
      d.querySelector("[data-close]").onclick = dismiss;
      d.addEventListener("cancel", function (e) { e.preventDefault(); dismiss(); });
      d.querySelector("[data-notify]").onclick = function () { window.OCPush.enable(); };
      d.querySelector("[data-install]").onclick = function () {
        if (deferred) { promptInstall(); return; }
        d.querySelector("[data-description]").textContent = AR ?
          "اضغط «مشاركة»، ثم «إضافة إلى الشاشة الرئيسية». بعد التثبيت، افتح التطبيق من الأيقونة لتفعيل الإشعارات إذا كانت مدعومة." :
          "Tap Share, then Add to Home Screen. Open the app from its icon to turn on notifications if supported.";
      };
      document.body.appendChild(d);
      return d;
    }
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", updateOffer);
    document.addEventListener("visibilitychange", updateOffer);
    updateOffer();
  } catch (e) { /* never break the page for an install affordance */ }
})();
