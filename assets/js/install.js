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
        if (!deferred) return;
        deferred.prompt();
        deferred.userChoice.then(function () {
          deferred = null;
          btn.hidden = true;
        });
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

    if (standalone) { buildInvite(); return; }

    window.addEventListener("beforeinstallprompt", function (ev) {
      ev.preventDefault();
      if (invite) return;
      deferred = ev;
      makeButton();
      if (btn) btn.hidden = false;
    });

    window.addEventListener("appinstalled", function () {
      deferred = null;
      if (btn) btn.hidden = true;
      buildInvite();
    });

    if (isIOSBrowser) {
      var off = false;
      try { off = localStorage.getItem("oc-ios-hint") === "off"; } catch (e) {}
      if (!off) {
        var hint = document.createElement("div");
        hint.className = "oc-ios-hint";
        hint.setAttribute("role", "status");
        hint.innerHTML = '<span class="oc-ios-hint__ico" aria-hidden="true"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 16V4"/><path d="M8 8l4-4 4 4"/><path d="M5 12v7h14v-7"/></svg></span>'
          + '<span class="oc-ios-hint__txt">' + (AR
            ? "لتثبيت التطبيق على الآيفون: اضغط زر المشاركة ثم «إضافة إلى الشاشة الرئيسية»."
            : "To install on iPhone: tap Share, then \u201cAdd to Home Screen\u201d.") + "</span>"
          + '<button class="oc-ios-hint__x" type="button" aria-label="' + (AR ? "إغلاق" : "Close") + '">&times;</button>';
        hint.querySelector(".oc-ios-hint__x").addEventListener("click", function () {
          if (hint.parentNode) hint.parentNode.removeChild(hint);
          try { localStorage.setItem("oc-ios-hint", "off"); } catch (e) {}
        });
        (document.body || document.documentElement).appendChild(hint);
      }
    }
  } catch (e) { /* never break the page for an install affordance */ }
})();
