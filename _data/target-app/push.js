/* Orient Cure — تنبيهات تطبيق التارجت.
   بيسأل المندوب أول ما يفتح التطبيق (شريط تحت الهيدر + زرار «تنبيهات» في الهيدر)،
   وبيسجل الجهاز في target-subs بنفس الشكل اللي tools/push/target-push.mjs بيقراه.
   كل حاجة داخل try/catch: لو أي خطوة فشلت، التطبيق بيفضل شغال عادي. */
(function () {
  "use strict";

  var CFG = window.OC_PUSH_CONFIG || {};
  var FS = "https://firestore.googleapis.com/v1/projects/" + CFG.projectId +
    "/databases/(default)/documents";
  var K_OFF = "oc_target_push_off";        /* آخر مرة قال «مش دلوقتي» */
  var K_ON = "oc_target_push";             /* "on" لما الاشتراك يتم */
  var K_REGION = "oc_target_push_region";  /* المنطقة اللي اتسجل بيها */
  var K_CREATED = "oc_target_push_created";
  var ASK_AGAIN_AFTER = 30 * 24 * 3600 * 1000;

  var reg = null, sub = null, busy = false, bar = null;

  function ls(k) { try { return localStorage.getItem(k) || ""; } catch (e) { return ""; } }
  function lss(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  function toast(m) { try { if (window.TG && TG.toast) TG.toast(m); } catch (e) {} }
  function region() { try { return (window.TG && TG.pushRegion && TG.pushRegion()) || ""; } catch (e) { return ""; } }

  function b64ToBytes(b64) {
    var pad = "====".slice(0, (4 - (b64.length % 4)) % 4);
    var s = atob((b64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
    var out = new Uint8Array(s.length);
    for (var i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    return out;
  }

  /* مستند واحد لكل جهاز: الاسم من هاش الـendpoint، ففتح التطبيق تاني
     بيكتب على نفس المستند مش على واحد جديد. */
  function docId(endpoint) {
    var fallback = function () {
      var h = 0, s = String(endpoint);
      for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
      return "t" + (h >>> 0).toString(16) + s.length.toString(16);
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

  /* نفس حقول المستند اللي target-push.mjs بيقراها: region + sub.endpoint +
     sub.keys.p256dh + sub.keys.auth. */
  function save(regionId) {
    if (!sub) return Promise.reject(new Error("no-sub"));
    var j = sub.toJSON ? sub.toJSON() : { endpoint: sub.endpoint, keys: {} };
    var keys = j.keys || {};
    var rid = regionId || "any";
    var created = ls(K_CREATED) || new Date().toISOString();
    lss(K_CREATED, created);
    return docId(j.endpoint).then(function (id) {
      var url = FS + "/target-subs/" + id + "?key=" + CFG.apiKey;
      return fetch(url, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fields: {
          region: { stringValue: rid },
          sub: { mapValue: { fields: {
            endpoint: { stringValue: j.endpoint },
            keys: { mapValue: { fields: {
              p256dh: { stringValue: keys.p256dh || "" },
              auth: { stringValue: keys.auth || "" }
            } } }
          } } },
          v: { integerValue: 1 },
          created: { timestampValue: created }
        } })
      }).then(function (r) {
        if (!r.ok) throw new Error("save " + r.status);
        lss(K_ON, "on");
        lss(K_REGION, rid);
      });
    });
  }

  /* لو المندوب فعّل التنبيهات وهو على شاشة الكود، المستند بيتسجل بمنطقة
     "any". أول ما يفتح بكوده بنكتب منطقته على نفس المستند عشان الرسائل
     تبقى بأرقامه. */
  function syncRegion(regionId) {
    if (!sub) return Promise.resolve();
    var rid = regionId || "any";
    if (ls(K_REGION) === rid) return Promise.resolve();
    return save(rid).catch(function () {});
  }

  /* ------------------------------------------------------------- الشكل */
  function stylesOnce() {
    if (document.getElementById("tg-push-css")) return;
    var css =
      ".tg-pushbar{background:var(--oc-green-900,#072b25);color:#f4f8f6}" +
      ".tg-pushbar[hidden]{display:none}" +
      ".tg-pushbar__in{padding-block:12px}" +
      ".tg-pushbar__txt{margin:0 0 10px;font-size:14px;line-height:1.7;text-align:start}" +
      ".tg-pushbar__btns{display:flex;align-items:center;gap:10px;flex-wrap:wrap}" +
      ".tg-pushbar__go{font:inherit;font-size:14px;font-weight:700;color:#072b25;background:#fff;border:0;border-radius:999px;padding:8px 18px;min-height:36px;cursor:pointer}" +
      ".tg-pushbar__no{font:inherit;font-size:13px;color:#cfe3dc;background:none;border:0;padding:8px 6px;min-height:36px;cursor:pointer;text-decoration:underline}" +
      "@media(max-width:520px){.tg-pushbar__txt{font-size:13.5px}}" +
      ".tg-ioshint{background:#fff;border-bottom:1px solid var(--oc-line,#e3dfd5)}" +
      ".tg-ioshint[hidden]{display:none}" +
      ".tg-ioshint .oc-wrap{max-width:588px;padding-block:12px}" +
      ".tg-ioshint__h{margin:0 0 8px;font-size:14px;font-weight:700;line-height:1.6;color:var(--oc-green-900,#072b25)}" +
      ".tg-ioshint__steps{margin:0 0 8px;padding:0;list-style:none;counter-reset:ioss;font-size:13.5px;line-height:1.75;color:var(--oc-ink,#0a2a25)}" +
      ".tg-ioshint__steps li{counter-increment:ioss;position:relative;margin:0 0 2px;padding-inline-start:22px}" +
      ".tg-ioshint__steps li::before{content:counter(ioss) \".\";position:absolute;inset-inline-start:0;top:0;font-weight:700;color:var(--oc-teal-600,#16695e)}" +
      ".tg-ioshint__ic{margin-inline:2px;vertical-align:-3px;color:var(--oc-teal-600,#16695e)}" +
      ".tg-ioshint__note{margin:0 0 10px;font-size:13px;font-weight:600;line-height:1.7;color:var(--oc-bronze,#a9762f)}" +
      ".tg-ioshint__no{font:inherit;font-size:13px;color:var(--oc-green-900,#072b25);background:#fff;border:1px solid var(--oc-line,#e3dfd5);border-radius:999px;padding:6px 16px;min-height:36px;cursor:pointer}";
    var el = document.createElement("style");
    el.id = "tg-push-css";
    el.appendChild(document.createTextNode(css));
    document.head.appendChild(el);
  }

  function makeBar() {
    if (bar) return bar;
    stylesOnce();
    bar = document.createElement("div");
    bar.className = "tg-pushbar";
    bar.id = "pushbar";
    bar.hidden = true;
    bar.setAttribute("role", "region");
    bar.setAttribute("aria-label", "تفعيل التنبيهات");
    bar.innerHTML = '<div class="oc-wrap tg-pushbar__in">' +
      '<p class="tg-pushbar__txt" id="pushtxt"></p>' +
      '<div class="tg-pushbar__btns">' +
      '<button class="tg-pushbar__go" id="pushgo" type="button">فعّل</button>' +
      '<button class="tg-pushbar__no" id="pushno" type="button">مش دلوقتي</button>' +
      "</div></div>";
    var head = document.querySelector(".oc-head");
    if (head && head.parentNode) head.parentNode.insertBefore(bar, head.nextSibling);
    else (document.body || document.documentElement).appendChild(bar);
    document.getElementById("pushno").addEventListener("click", dismiss);
    return bar;
  }

  function setBar(text, label, action) {
    var b = makeBar();
    document.getElementById("pushtxt").textContent = text;
    var go = document.getElementById("pushgo");
    var no = document.getElementById("pushno");
    if (label) {
      go.hidden = false; no.hidden = false;
      go.textContent = label;
      go.onclick = action;
    } else {
      go.hidden = true; no.hidden = false;
      no.textContent = "تمام";
    }
    b.hidden = false;
  }

  function hideBar() { if (bar) bar.hidden = true; }

  function setBell(on) {
    var b = document.getElementById("pushbtn");
    if (b) b.hidden = !on;
  }

  function dismiss() {
    lss(K_OFF, String(Date.now()));
    hideBar();
    setBell(true); /* الزرار بيفضل في الهيدر لو حب يفعّلها بعدين */
  }

  /* ------------------------------------------------------------- المنطق */
  function supported() {
    return !!(CFG.projectId && CFG.vapid &&
      "serviceWorker" in navigator && "PushManager" in window && "Notification" in window &&
      window.isSecureContext);
  }

  function isIOS() {
    var ua = navigator.userAgent || "";
    return /iPad|iPhone|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  }
  function standalone() {
    return (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) ||
      navigator.standalone === true;
  }

  /* ------------------------------------------- تثبيت على الآيفون
     الآيفون مفيش فيه زرار تثبيت زي أندرويد، والتنبيهات مش بتشتغل
     غير والتطبيق مضاف من الشاشة الرئيسية. فالشريط ده بيشرح الخطوات
     بنفسه جوه التطبيق، وبيظهر في تاب المتصفح بس: لا على أندرويد
     ولا والتطبيق متثبت. بيتقفل بزرار، وبعدها مش بيرجع تاني. */
  var K_IOS = "oc_target_ios_hint";
  var iosBar = null;

  function iosOtherBrowser() {
    var ua = navigator.userAgent || "";
    if (/CriOS/i.test(ua)) return "كروم";
    if (/EdgiOS/i.test(ua)) return "إيدج";
    if (/FxiOS/i.test(ua)) return "فايرفوكس";
    if (/OPiOS/i.test(ua)) return "أوبرا";
    return "";
  }

  function iosHintWanted() {
    if (!isIOS()) return false;
    if (standalone()) return false;
    return ls(K_IOS) !== "off";
  }

  function hideIosHint() {
    lss(K_IOS, "off");
    if (iosBar) iosBar.hidden = true;
  }

  function initIosHint() {
    if (!iosHintWanted() || document.getElementById("ioshint")) return;
    stylesOnce();
    var other = iosOtherBrowser();
    var ic = '<svg class="tg-ioshint__ic" viewBox="0 0 24 24" width="17" height="17" aria-hidden="true" focusable="false">' +
      '<path d="M12 3.5v10.5M12 3.5 8.6 6.9M12 3.5l3.4 3.4M5.5 12.5V19a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2v-6.5" ' +
      'fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    var head = other
      ? "التثبيت على الآيفون من سفاري بس: افتح اللينك في سفاري الأول، وبعدها:"
      : "ثبّت التطبيق على الآيفون عشان التنبيهات تشتغل:";
    iosBar = document.createElement("div");
    iosBar.className = "tg-ioshint";
    iosBar.id = "ioshint";
    iosBar.setAttribute("role", "region");
    iosBar.setAttribute("aria-label", "تثبيت التطبيق على الآيفون");
    iosBar.innerHTML = '<div class="oc-wrap">' +
      '<p class="tg-ioshint__h">' + head + "</p>" +
      '<ol class="tg-ioshint__steps">' +
      "<li>اضغط زرار المشاركة " + ic + " اللي تحت.</li>" +
      "<li>اختار «إضافة إلى الشاشة الرئيسية».</li>" +
      "<li>سيب «فتح كتطبيق ويب» شغال، متقفلوش.</li>" +
      "<li>اضغط «إضافة».</li>" +
      "</ol>" +
      '<p class="tg-ioshint__note">التنبيهات على الآيفون مش هتشتغل غير لما تضيف التطبيق كده وتفعّلها من جواه.</p>' +
      '<button class="tg-ioshint__no" id="ioshintno" type="button">تمام، بعدين</button>' +
      "</div>";
    var h = document.querySelector(".oc-head");
    if (h && h.parentNode) h.parentNode.insertBefore(iosBar, h.nextSibling);
    else (document.body || document.documentElement).appendChild(iosBar);
    document.getElementById("ioshintno").addEventListener("click", hideIosHint);
  }

  function eligible() {
    if (!supported()) return false;
    if (Notification.permission === "denied") return false;
    if (sub) return false;
    var offAt = Number(ls(K_OFF) || 0);
    if (offAt && Date.now() - offAt < ASK_AGAIN_AFTER) return false;
    return true;
  }

  function showAsk() {
    /* في تاب على الآيفون الاشتراك مش هينفع أصلًا: شريط التثبيت
       (initIosHint) هو اللي بيشرح الخطوات، فمفيش شريط تنبيهات هنا. */
    if (isIOS() && !standalone()) return;
    setBar("فعّل التنبيهات: ٤ رسائل في اليوم (٩ الصبح، ١ الضهر، ٥ العصر، ٩ بالليل)، وتقرير الأسبوع الخميس بالليل. مفيش رسائل يوم الجمعة.", "فعّل التنبيهات", ask);
    setBell(false);
  }

  function showBlocked() {
    setBar("الإشعارات مقفولة من المتصفح. اضغط علامة القفل جنب العنوان، اسمح بالإشعارات، وبعدها اضغط «تنبيهات» تاني.", null, null);
  }

  function ask() {
    if (busy) return;
    if (Notification.permission === "denied") { showBlocked(); return; }
    busy = true;
    Notification.requestPermission().then(function (perm) {
      if (perm !== "granted") {
        lss(K_OFF, String(Date.now()));
        hideBar();
        setBell(true);
        toast("مفيش مشكلة، تقدر تفعّلها في أي وقت.");
        return null;
      }
      var ready = reg ? Promise.resolve(reg) : navigator.serviceWorker.ready;
      return ready.then(function (r) {
        reg = r;
        return r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(CFG.vapid) });
      }).then(function (s) {
        sub = s;
        return save(region());
      }).then(function () {
        hideBar();
        setBell(false);
        toast("تم. هتوصلك ٤ رسائل في اليوم، السبت–الخميس.");
      });
    }).catch(function () {
      toast("مش عارفين نفعلها دلوقتي. جرّب تاني بعدين.");
    }).then(function () { busy = false; });
  }

  function start() {
    if (!supported()) return;
    stylesOnce();
    var bell = document.getElementById("pushbtn");
    if (bell) bell.addEventListener("click", function () {
      if (Notification.permission === "denied") { showBlocked(); return; }
      ask();
    });
    navigator.serviceWorker.register(new URL("sw.js", location.href).href).then(function (r) {
      reg = r;
      return r.pushManager.getSubscription();
    }).then(function (s) {
      sub = s;
      if (sub && Notification.permission === "granted") {
        lss(K_ON, "on");
        setBell(false);
        hideBar();
        syncRegion(region());
        return;
      }
      if (Notification.permission === "denied") { setBell(false); return; }
      if (!eligible()) { setBell(true); return; }
      showAsk();
    }).catch(function () {});
  }

  window.OCPush = { enable: ask, syncRegion: syncRegion, state: function () { return { on: !!sub, region: ls(K_REGION) }; } };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", function () {
      try { initIosHint(); } catch (e) {}
      try { start(); } catch (e) {}
    });
  } else {
    try { initIosHint(); } catch (e) {}
    try { start(); } catch (e) {}
  }
})();
