/* Orient Cure — تارجت 2027.
   Static app, no backend. Targets come from data/targets.json, the rep's own
   numbers stay on their device, and the manager publishes new targets to the
   repo through the GitHub Contents API with a token kept in this browser only. */
(function () {
  "use strict";

  var OWNER = "orientcure", REPO = "orientcure-site", BRANCH = "main";
  var API = "https://api.github.com/repos/" + OWNER + "/" + REPO;
  var FILE = "target/data/targets.json";
  var TK = "oc_edit_token_v1";
  var K_UNLOCK = "oc_target_unlock_v1";
  var K_ENTRIES = "oc_target_entries_v2";
  var K_NAME = "oc_target_name_v1";
  var K_PAYCODES = "oc_target_paycodes_v1";
  var MONTHS = ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"];
  var DAY = 86400000;

  var app = document.getElementById("app");
  var outBtn = document.getElementById("out");
  var SCRIPT_URL = (document.currentScript && document.currentScript.src) || location.href;
  var DATA_URL = new URL("data/targets.json", SCRIPT_URL).href;
  var CODE_KEY = "oc_target_code_";
  var WKEY_KEY = "oc_target_wkey_";   /* هاش كود المنطقة اللي بيتحط مع كل كتابة */
  var K_PENDING = "oc_target_pending_v1";
  /* نفس مشروع Firebase بتاع الموقع. المفتاح عام بطبيعته. */
  var FS_KEY = "AIzaSyA-0rBoT0PoOE2qcgmddPjQ3_u4tZ2Koi0";
  var FS_URL = "https://firestore.googleapis.com/v1/projects/orient-cure-97333/databases/(default)/documents/entries";
  var REPS_URL = "https://firestore.googleapis.com/v1/projects/orient-cure-97333/databases/(default)/documents/reps";
  var ADMIN = null;
  var unlock = loadUnlock();
  var REP_ID = (unlock && unlock.rep) || "";   /* هاش كود المندوب، ومعرّف مستنداته */
  var week = 1;
  var S = { cfg: null, view: { screen: "main", tab: "home", editRegion: null, reportMonth: 0, err: null, msg: null, busy: false, pending: null } };
  var payState = null;      /* راتب المندوب الحالي، بعد فك التشفير على جهازه */
  var editPayCache = {};    /* راتب المنطقة اللي المدير بيفتحها */
  var payCodes = (function () {
    try { return JSON.parse(lsGet("oc_target_paycodes_v1") || "{}") || {}; } catch (e) { return {}; }
  })();

  /* ---------- tiny helpers ---------- */
  function $(q, c) { return (c || document).querySelector(q); }
  function all(q, c) { return Array.prototype.slice.call((c || document).querySelectorAll(q)); }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function fmt(n) { return Number(n || 0).toLocaleString("en-US", { maximumFractionDigits: 2 }); }
  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  function lsDel(k) { try { localStorage.removeItem(k); } catch (e) {} }
  function toast(m) {
    var t = document.getElementById("toast");
    t.textContent = m;
    t.hidden = false;
    clearTimeout(toast.t);
    toast.t = setTimeout(function () { t.hidden = true; }, 4200);
  }

  /* ---------- time ---------- */
  function yearNum() { return Number((S.cfg && S.cfg.year) || 2027); }
  /* السنة المالية: 1 ديسمبر - 30 نوفمبر. */
  function periodStart() {
    var s = (S.cfg && S.cfg.period && S.cfg.period.start) || "2026-12-01";
    return Date.UTC(Number(s.slice(0, 4)), Number(s.slice(5, 7)) - 1, 1);
  }
  function yearStart() { return periodStart(); }
  function fiscalEnd() { return periodStart() + 365 * DAY - 1; }
  function monthIndexOf(ts) {
    var d = new Date(ts), s = new Date(periodStart());
    var diff = (d.getUTCFullYear() - s.getUTCFullYear()) * 12 + (d.getUTCMonth() - s.getUTCMonth());
    return Math.min(11, Math.max(0, diff));
  }
  function mLabel(i) {
    var s = new Date(periodStart());
    var d = new Date(Date.UTC(s.getUTCFullYear(), s.getUTCMonth() + i, 1));
    return MONTHS[d.getUTCMonth()] + " " + d.getUTCFullYear();
  }
  function todayUTC() { var d = new Date(); return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()); }
  function currentWeek() {
    var start = yearStart(), t = todayUTC();
    if (t < start) return 1;
    return Math.min(52, Math.max(1, Math.floor((t - start) / DAY / 7) + 1));
  }
  function weekStartUTC(w) { return yearStart() + (w - 1) * 7 * DAY; }
  function weekEndUTC(w) { return w >= 52 ? fiscalEnd() : weekStartUTC(w) + 6 * DAY; }
  function weekRange(w) {
    var s = new Date(weekStartUTC(w)), e = new Date(weekEndUTC(w));
    if (s.getUTCMonth() === e.getUTCMonth()) return s.getUTCDate() + " – " + e.getUTCDate() + " " + MONTHS[e.getUTCMonth()];
    return s.getUTCDate() + " " + MONTHS[s.getUTCMonth()] + " – " + e.getUTCDate() + " " + MONTHS[e.getUTCMonth()];
  }
  /* الأسبوع بيتحسب على الشهر اللي نصه فيه. */
  function monthOfWeek(w) { return monthIndexOf(weekStartUTC(w) + 3 * DAY); }
  function currentMonth() {
    var t = todayUTC();
    if (t < periodStart()) return 0;
    return monthIndexOf(t);
  }
  function defaultReportMonth() {
    var m = currentMonth();
    var d = new Date(todayUTC()).getUTCDate();
    if (d <= 3 && m > 0) return m - 1;
    return m;
  }

  /* ---------- config ---------- */
  function loadConfig() {
    return fetch(DATA_URL + "?t=" + Date.now(), { cache: "no-store" }).then(function (r) {
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r.json();
    }).then(function (j) { S.cfg = j; return j; });
  }
  function regionById(id) {
    for (var i = 0; i < S.cfg.regions.length; i++) if (S.cfg.regions[i].id === id) return S.cfg.regions[i];
    return null;
  }
  function targetOf(regionId, pid) {
    var t = (S.cfg.targets && S.cfg.targets[regionId]) || {};
    var v = Number(t[pid]);
    return v > 0 ? v : 0;
  }
  function regionTotal(id) {
    var s = 0;
    S.cfg.products.forEach(function (p) { s += targetOf(id, p.id); });
    return s;
  }
  function companyTotal() {
    var s = 0;
    S.cfg.products.forEach(function (p) { s += Number(p.company) || 0; });
    return s;
  }
  function assignedOf(pid) {
    var s = 0;
    S.cfg.regions.forEach(function (r) { s += targetOf(r.id, pid); });
    return s;
  }
  function collectTarget(regionId) {
    var c = (S.cfg.collection && S.cfg.collection[regionId]) || {};
    var m = Number(c.month) || 0;
    var y = Number(c.year) || m * 12;
    return { month: m, year: y };
  }

  /* ---------- stored numbers ---------- */
  function allEntries() {
    try { return JSON.parse(lsGet(K_ENTRIES) || "{}") || {}; } catch (e) { return {}; }
  }
  function weekEntry(regionId, w) {
    var a = allEntries();
    return ((a[regionId] || {})[String(w)]) || null;
  }
  function setQty(regionId, w, pid, v) {
    var a = allEntries();
    a[regionId] = a[regionId] || {};
    var e = a[regionId][String(w)] || {};
    e.q = e.q || {};
    if (v > 0) e.q[pid] = v; else delete e.q[pid];
    if (!Object.keys(e.q).length) delete e.q;
    if (e.q || Number(e.c) > 0) a[regionId][String(w)] = e; else delete a[regionId][String(w)];
    lsSet(K_ENTRIES, JSON.stringify(a));
    syncWeek(regionId, w);
  }
  function setCollected(regionId, w, v) {
    var a = allEntries();
    a[regionId] = a[regionId] || {};
    var e = a[regionId][String(w)] || {};
    if (v > 0) e.c = v; else delete e.c;
    if (e.q || Number(e.c) > 0) a[regionId][String(w)] = e; else delete a[regionId][String(w)];
    lsSet(K_ENTRIES, JSON.stringify(a));
    syncWeek(regionId, w);
  }
  /* شهري: مصفوفة 12 شهر فيها كمية كل منتج والفلوس المحصّلة */
  function agg(regionId) { return aggFrom(allEntries(), regionId); }
  function aggFrom(store, regionId) {
    var a = (store || {})[regionId] || {};
    var months = [];
    for (var i = 0; i < 12; i++) months.push({ qty: {}, money: 0 });
    for (var k in a) {
      if (!a.hasOwnProperty(k)) continue;
      var w = Number(k);
      if (!w || w < 1 || w > 52) continue;
      var m = monthOfWeek(w);
      var e = a[k] || {};
      var q = e.q || {};
      for (var pid in q) {
        if (!q.hasOwnProperty(pid)) continue;
        var val = Number(q[pid]) || 0;
        if (pid.slice(-4) === ":alt") {
          var base = pid.slice(0, -4);
          months[m].qty[base] = (months[m].qty[base] || 0) + val * altFactor(base);
        } else {
          months[m].qty[pid] = (months[m].qty[pid] || 0) + val;
        }
      }
      months[m].money += Number(e.c) || 0;
    }
    return months;
  }
  function monthQty(months, m, pid) { return (months[m].qty[pid] || 0); }
  function monthQtyAll(months, m) {
    var s = 0;
    for (var pid in months[m].qty) if (months[m].qty.hasOwnProperty(pid)) s += months[m].qty[pid];
    return s;
  }
  function ytdQty(months, upto, pid) {
    var s = 0;
    for (var i = 0; i <= upto; i++) s += (months[i].qty[pid] || 0);
    return s;
  }
  function ytdQtyAll(months, upto) {
    var s = 0;
    for (var i = 0; i <= upto; i++) s += monthQtyAll(months, i);
    return s;
  }
  function ytdMoney(months, upto) {
    var s = 0;
    for (var i = 0; i <= upto; i++) s += months[i].money;
    return s;
  }
  function weekQtyTotal(regionId, w) { return weekQtyFrom(allEntries(), regionId, w); }
  function weekQtyFrom(store, regionId, w) {
    var e = ((store || {})[regionId] || {})[String(w)];
    if (!e || !e.q) return 0;
    var s = 0;
    for (var pid in e.q) {
      if (!e.q.hasOwnProperty(pid)) continue;
      var val = Number(e.q[pid]) || 0;
      if (pid.slice(-4) === ":alt") s += val * altFactor(pid.slice(0, -4));
      else s += val;
    }
    return s;
  }

  /* ---------- percentages ---------- */
  function pct(part, whole) {
    if (!whole || whole <= 0) return null;
    return (part / whole) * 100;
  }
  function pctText(p) {
    if (p === null || p === undefined) return "—";
    if (p <= 0) return "0%";
    if (p < 0.1) return "أقل من 0.1%";
    if (p < 10) return (Math.round(p * 10) / 10) + "%";
    return Math.round(p) + "%";
  }
  function barW(p) {
    if (p === null || p === undefined || p <= 0) return 0;
    return Math.min(100, Math.max(1.5, p));
  }
  function money(n) { return fmt(Math.round(n || 0)) + " جنيه"; }

  /* صنف ليه عبوة تانية (أورديار: لتر ونص لتر). الأرقام بتتخزن في الوحدة الأساسية،
     والعبوة التانية بتتخزن بمفتاح "<كود الصنف>:alt" وبتتحوّل للتر وقت الجمع. */
  function altOf(pid) {
    if (!S.cfg || !S.cfg.products) return null;
    for (var i = 0; i < S.cfg.products.length; i++) {
      if (S.cfg.products[i].id === pid && S.cfg.products[i].alt) return S.cfg.products[i].alt;
    }
    return null;
  }
  function altFactor(pid) {
    var a = altOf(pid);
    var sz = a ? Number(a.size) : 0;
    return sz > 0 ? sz : 0.5;
  }

  function sortedProducts(regionId) {
    var list = S.cfg.products.slice();
    if (regionId) list.sort(function (a, b) { return targetOf(regionId, b.id) - targetOf(regionId, a.id); });
    else list.sort(function (a, b) { return (Number(b.company) || 0) - (Number(a.company) || 0); });
    return list;
  }

  /* ---------- المزامنة مع Firestore ----------
     كل أسبوع بيتخزن مستند واحد باسم "<المنطقة>_<رقم الأسبوع>"، فالكتابة
     المتكررة بتستبدل نفس المستند ومستحيل تتكرر. لو مفيش نت، المستند بيفضل
     في قائمة الانتظار على الجهاز وبيتبعت أول ما النت يرجع. */
  function fsFields(q, c, regionId, w) {
    var f = {};
    for (var k in q) {
      if (!q.hasOwnProperty(k)) continue;
      var n = Math.round(Number(q[k]) || 0);
      if (n > 0) f[k] = { integerValue: String(n) };
    }
    return {
      fields: {
        region: { stringValue: regionId },
        week: { integerValue: String(w) },
        c: { integerValue: String(Math.round(Number(c) || 0)) },
        q: { mapValue: { fields: f } },
        v: { integerValue: "1" },
        k: { stringValue: REP_ID },
        updated: { timestampValue: new Date().toISOString() }
      }
    };
  }
  function pendingList() {
    try { return JSON.parse(lsGet(K_PENDING) || "[]") || []; } catch (e) { return []; }
  }
  function markPending(id, on) {
    var list = pendingList().filter(function (x) { return x !== id; });
    if (on) list.push(id);
    lsSet(K_PENDING, JSON.stringify(list));
  }
  /* هاش كود المنطقة: بيتبني مرة واحدة وقت الفتح وبيتبعت مع كل كتابة،
     والقواعد على السيرفر بترفض أي كتابة من غيره. */
  function ensureWkey(regionId) {
    if (lsGet(WKEY_KEY + regionId)) return Promise.resolve(true);
    var code = lsGet(CODE_KEY + regionId);
    if (!code) return Promise.resolve(false);
    return sha256hex("oc-target-write:" + String(code).toUpperCase())
      .then(function (h) { lsSet(WKEY_KEY + regionId, h); return true; })
      .catch(function () { return false; });
  }
  function syncWeek(regionId, w) {
    if (!REP_ID) return;                                   /* من غير كود مندوب مفيش كتابة */
    if (!FS_URL || !navigator.onLine) { markPending(REP_ID + "_" + w, true); return; }
    syncWeekNow(regionId, w);
  }
  function syncWeekNow(regionId, w) {
    var e = weekEntry(regionId, w) || {};
    var id = REP_ID + "_" + w;
    markPending(id, true);
    fetch(FS_URL + "/" + id + "?key=" + FS_KEY, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(fsFields(e.q || {}, e.c, regionId, w))
    }).then(function (r) {
      if (!r.ok) throw new Error("HTTP " + r.status);
      markPending(id, false);
    }).catch(function () { /* هيفضل في القائمة وبيتبعت تاني */ });
  }
  function syncPending() {
    if (!navigator.onLine) return;
    pendingList().forEach(function (id) {
      var i = id.lastIndexOf("_");
      if (i < 1) return;
      syncWeek(id.slice(0, i), Number(id.slice(i + 1)));
    });
  }
  window.addEventListener("online", function () { syncPending(); });

  /* ---------- unlock ---------- */
  function unlockKey() { return ADMIN ? "oc_target_unlock_admin_v1" : K_UNLOCK; }
  function loadUnlock() {
    try {
      var u = JSON.parse(lsGet(unlockKey()) || "null");
      if (u && (u.role === "manager" || u.role === "region")) return u;
    } catch (e) {}
    return null;
  }
  function setUnlock(u) {
    unlock = u;
    payState = null;
    lsSet(unlockKey(), JSON.stringify(u));
    S.view.screen = "main";
    S.view.tab = "home";
    S.view.err = null;
    S.view.msg = null;
    S.view.reportMonth = defaultReportMonth();
    week = currentWeek();
    render();
  }
  function sha256hex(text) {
    if (!(window.crypto && window.crypto.subtle)) return Promise.reject(new Error("no crypto"));
    return window.crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)).then(function (buf) {
      var out = "", arr = new Uint8Array(buf);
      for (var i = 0; i < arr.length; i++) out += ("00" + arr[i].toString(16)).slice(-2);
      return out;
    });
  }
  /* ---------- الراتب والبونص ----------
     بيتخزنوا مشفرين بمفتاح مشتق من كود المنطقة نفسها، فمندوب منطقة تانية
     ميشوفهمش حتى لو فتح بيانات الصفحة. المدير بيدخلهم بكود المنطقة. */
  function b64ToBytes(b64) {
    var s = atob(b64), a = new Uint8Array(s.length);
    for (var i = 0; i < s.length; i++) a[i] = s.charCodeAt(i);
    return a;
  }
  function bytesToB64(bytes) {
    var s = "", a = new Uint8Array(bytes);
    for (var i = 0; i < a.length; i++) s += String.fromCharCode(a[i]);
    return btoa(s);
  }
  function payKey(code, regionId) {
    var enc = new TextEncoder();
    return window.crypto.subtle.importKey("raw", enc.encode(code), { name: "PBKDF2" }, false, ["deriveKey"])
      .then(function (base) {
        return window.crypto.subtle.deriveKey(
          { name: "PBKDF2", salt: enc.encode("oc-target-pay:" + regionId), iterations: 100000, hash: "SHA-256" },
          base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
      });
  }
  function decryptPay(code, regionId, blob) {
    if (!blob || !blob.iv || !blob.ct || !(window.crypto && window.crypto.subtle)) return Promise.resolve(null);
    return payKey(code, regionId).then(function (k) {
      return window.crypto.subtle.decrypt({ name: "AES-GCM", iv: b64ToBytes(blob.iv) }, k, b64ToBytes(blob.ct));
    }).then(function (buf) {
      return JSON.parse(new TextDecoder().decode(buf));
    }).catch(function () { return null; });
  }
  function payBlob(regionId) { return (S.cfg && S.cfg.pay && S.cfg.pay[regionId]) || null; }
  function payTiers(p) {
    return ((p && p.bonus) || []).filter(function (t) { return Number(t.at) > 0; })
      .sort(function (a, b) { return Number(a.at) - Number(b.at); });
  }
  /* جملة البانص في الرسالة اليومية، على أرقام المندوب نفسه. */
  function paySentence(collected) {
    var p = payState;
    if (!p) return "";
    var tiers = payTiers(p);
    if (!tiers.length) return "";
    var next = null;
    for (var i = 0; i < tiers.length; i++) { if (collected < Number(tiers[i].at)) { next = tiers[i]; break; } }
    var basic = Number(p.basic) > 0 ? " فوق راتبك " + money(p.basic) : "";
    if (!next) {
      var last = tiers[tiers.length - 1];
      return "أنت فوق أعلى شريحة في البانص: " + money(last.amount) + basic + " — حافظ على التحصيل لحد آخر الشهر.";
    }
    var left = Math.max(0, Number(next.at) - collected);
    return "لو حصّلت " + money(next.at) + " الشهر ده، البانص بتاعك يبقى " + money(next.amount) + basic +
      (left > 0 ? "، فاضل عليك " + money(left) + " تحصيل." : ".");
  }

  /* صفحة المندوبين بتقبل أكواد المناطق بس. كود الإدارة بيترفض هنا،
     وصفحة الإدارة (admin.js) هي الوحيدة اللي بتعرف كود الإدارة. */
  function tryUnlock(code) {
    var c = String(code || "").trim().toUpperCase().replace(/\s+/g, "");
    if (!c) { S.view.err = "اكتب الكود الأول."; render(); return; }
    S.view.err = null;
    if (ADMIN && ADMIN.tryUnlock) { ADMIN.tryUnlock(c); return; }
    if (!(window.crypto && window.crypto.subtle)) {
      S.view.err = "المتصفح مش قادر يتحقق من الكود. افتح الصفحة من لينك https.";
      render();
      return;
    }
    sha256hex(c).then(function (h) {
      /* كود الإدارة بيترفض هنا من غير ما نروح للسيرفر */
      if (S.cfg.manager && S.cfg.manager.codeHash === h) throw new Error("bad");
      /* كود منطقة قديم: ليه رسالة واضحة بدل "الكود مش مظبوط" */
      for (var i = 0; i < S.cfg.regions.length; i++) {
        if (S.cfg.regions[i].codeHash === h) throw new Error("old");
      }
      return sha256hex("oc-target-rep:" + c);
    }).then(function (repId) {
      return fetch(REPS_URL + "/" + repId + "?key=" + FS_KEY, { cache: "no-store" })
        .then(function (r) {
          if (!r.ok) throw new Error("bad");
          return r.json().then(function (d) { return { repId: repId, doc: d }; });
        });
    }).then(function (x) {
      var f = (x.doc && x.doc.fields) || {};
      var region = (f.region && f.region.stringValue) || "";
      var name = (f.name && f.name.stringValue) || "";
      if (f.active && f.active.booleanValue === false) throw new Error("off");
      if (!region || !regionById(region)) throw new Error("bad");
      REP_ID = x.repId;
      lsSet(CODE_KEY + region, c);        /* لسه بيتستخدم لفك تشفير الراتب */
      lsDel(WKEY_KEY + region);
      if (name) {
        try {
          var nm = JSON.parse(lsGet(K_NAME) || "{}") || {};
          if (!nm[region]) { nm[region] = name; lsSet(K_NAME, JSON.stringify(nm)); }
        } catch (e2) {}
      }
      setUnlock({ role: "region", region: region, rep: x.repId, name: name });
      /* الراتب بقى مربوط بالمندوب ومشفر بكوده هو. لو مفيش، بنجرب راتب
         المنطقة القديم (أسيوط) عشان اللي اتسجل قبل كده مايضيعش. */
      var payMap = f.pay && f.pay.mapValue && f.pay.mapValue.fields;
      var blob = (payMap && payMap.iv && payMap.ct)
        ? { v: 1, iv: payMap.iv.stringValue, ct: payMap.ct.stringValue } : null;
      decryptPay(c, x.repId, blob).then(function (p) {
        if (p) { payState = p; render(); return; }
        decryptPay(c, region, payBlob(region)).then(function (q) { payState = q; render(); });
      });
    }).catch(function (e) {
      S.view.err = (e && e.message === "off") ? "الكود ده متوقف. كلّم الإدارة."
        : (e && e.message === "old") ? "الكود ده كود منطقة قديم. كل مندوب بقى ليه كود خاص بيه، اطلب كودك من الإدارة."
        : "الكود مش مظبوط. راجعه مع الإدارة.";
      render();
    });
  }


  /* ---------- share ---------- */
  function reportText(regionId, m) {
    var region = regionById(regionId);
    var months = agg(regionId);
    var total = regionTotal(regionId);
    var ct = collectTarget(regionId);
    var name = repName(regionId);
    var L = [];
    L.push("تارجت 2027 — " + region.name);
    if (name) L.push("المندوب: " + name);
    L.push("تقرير " + mLabel(m));
    L.push("مبيعات " + mLabel(m) + ": " + pctText(pct(monthQtyAll(months, m), total / 12)));
    L.push("مبيعات من أول السنة: " + pctText(pct(ytdQtyAll(months, m), total)));
    L.push("تحصيل " + mLabel(m) + ": " + pctText(pct(months[m].money, ct.month)) + " (" + money(months[m].money) + ")");
    L.push("تحصيل من أول السنة: " + pctText(pct(ytdMoney(months, m), ct.year)) + " (" + money(ytdMoney(months, m)) + ")");
    var parts = [];
    sortedProducts(regionId).forEach(function (p) {
      var t = targetOf(regionId, p.id);
      if (t <= 0) return;
      var mp = pct(monthQty(months, m, p.id), t / 12);
      var yp = pct(ytdQty(months, m, p.id), t);
      parts.push(p.name + ": " + pctText(mp) + " الشهر · " + pctText(yp) + " السنة");
    });
    if (parts.length) { L.push("—"); L = L.concat(parts); }
    return L.join("\n");
  }
  function shareText(text) {
    if (navigator.share) { navigator.share({ text: text }).catch(function () {}); return; }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { toast("اتنسخ."); }, function () { toast("مش قادر أنسخ من المتصفح ده."); });
      return;
    }
    toast("مش قادر أشارك من المتصفح ده.");
  }
  function monthLen(i) {
    var s = new Date(periodStart());
    var y = s.getUTCFullYear() + Math.floor((s.getUTCMonth() + i) / 12);
    var m = (s.getUTCMonth() + i) % 12;
    return new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  }
  function dayOfMonth() { return new Date(todayUTC()).getUTCDate(); }
  function daysLeftInMonth(i) {
    if (i !== currentMonth()) return monthLen(i);
    return Math.max(0, monthLen(i) - dayOfMonth() + 1);
  }
  /* الأسبوع شغل من السبت للخميس، والجمعة إجازة مفيش رسايل خالص.
     الرسالة اليومية 9 الصبح، ومفيش حاجة بتتبعت بين 10 بالليل و6 الصبح. */
  function weekday() { return new Date(todayUTC()).getUTCDay(); }
  function isFriday() { return weekday() === 5; }
  function hourNow() { return new Date().getHours(); }
  function dailyAllowed() { var h = hourNow(); return !isFriday() && h >= 9 && h < 22; }
  function weeklyReady() {
    var d = weekday();
    if (d === 5) return true;
    if (d === 4 && hourNow() >= 18) return true;
    return false;
  }

  var NUDGES = [
    "يوم واحد مش هيفرق لوحده، بس 30 يوم بيفرقوا كل حاجة.",
    "العميل اللي هتكلمه النهارده هو اللي بيكمّل التارجت.",
    "التحصيل قبل أي بيعة جديدة.",
    "راجع كمياتك وأسعارك قبل ما تنزل.",
    "قيس نفسك على الأسبوع اللي فات، مش على حد تاني.",
    "الفرق بين اللي بيوصل واللي لأ هو المتابعة اليومية."
  ];

  function dailyText(regionId, months, cm) {
    var total = regionTotal(regionId);
    var ct = collectTarget(regionId);
    var name = repName(regionId);
    var label = mLabel(cm);
    if (total <= 0) return "تارجت منطقتك لسه مش متحدد. كلّم الإدارة عشان تعرف تارجتك.";
    var sold = monthQtyAll(months, cm);
    var mt = total / 12;
    var p = pct(sold, mt);
    var left = Math.max(0, Math.round(mt - sold));
    var days = daysLeftInMonth(cm);
    var perDay = days > 0 ? Math.ceil(left / days) : left;
    var cp = pct(months[cm].money, ct.month);
    var hello = name ? "صباح الخير يا " + name + "." : "صباح الخير.";
    var tail = NUDGES[Math.floor(todayUTC() / DAY) % NUDGES.length];
    if (p !== null && p >= 100) {
      return hello + " عدّيت تارجت " + label + " — " + pctText(p) + ". فاضل " + days + " يوم في الشهر، وكل وحدة زيادة بتحسب.";
    }
    var expected = (mt * dayOfMonth()) / monthLen(cm);
    var diff = Math.round(sold - expected);
    var line = hello + " " + label + ": " + pctText(p) + " من التارجت، فاضل " + fmt(left) + " وحدة في " + days + " يوم";
    if (days > 0 && left > 0) line += " — يعني " + fmt(perDay) + " وحدة كل يوم.";
    else line += ".";
    if (diff < -0.5) line += " أنت متأخر عن وتيرة الشهر بـ " + fmt(Math.abs(diff)) + " وحدة.";
    else if (diff > 0.5) line += " أنت سابق وتيرة الشهر بـ " + fmt(diff) + " وحدة، كمّل.";
    if (ct.month > 0) line += " التحصيل " + pctText(cp) + " من تارجت الشهر.";
    var pl = paySentence(months[cm].money);
    if (pl) line += " " + pl;
    return line + " " + tail;
  }

  function weekCardHtml(regionId) {
    var e = weekEntry(regionId, week);
    var q = weekQtyTotal(regionId, week);
    var c = e && e.c ? Number(e.c) : 0;
    var logged = q > 0 || c > 0;
    var h = '<div class="tg-msg">';
    h += '<div class="tg-msg__k">' + (weeklyReady() ? "تقرير الأسبوع جاهز" : "تقرير الأسبوع") + ' · الأسبوع ' + week + " · " + weekRange(week) + "</div>";
    h += '<p class="tg-msg__t">' + (logged
      ? "سجّلت الأسبوع ده: " + fmt(q) + " وحدة، وتحصيل " + money(c) + "."
      : "لسه مسجلتش الأسبوع ده. سجّل مبيعاتك وتحصيله قبل ما يخلص.") + "</p>";
    h += '<p class="tg-msg__n">راجع تقارير الشهور اللي فاتت عشان تشوف أنت ماشي إزاي.</p>';
    h += '<div class="tg-msg__b">' +
      '<button class="tg-btn tg-btn--o" id="goentry" type="button">' + (logged ? "عدّل الأسبوع" : "سجّل الأسبوع") + "</button>" +
      '<button class="tg-btn tg-btn--o" id="goprev" type="button">شهر فات</button>' +
      "</div></div>";
    return h;
  }

  function repName(regionId) {
    try { return (JSON.parse(lsGet(K_NAME) || "{}") || {})[regionId] || ""; } catch (e) { return ""; }
  }

  /* ---------- render ---------- */
  function render() {
    if (unlock && unlock.role === "manager" && !ADMIN) { unlock = null; lsDel(unlockKey()); }
    if (unlock && unlock.role === "region" && ADMIN) { unlock = null; lsDel(unlockKey()); }
    document.body.classList.toggle("tg-gate-on", !unlock);
    outBtn.hidden = !unlock;
    if (!S.cfg) return;
    if (!unlock) return renderGate();
    if (unlock.role === "manager") return ADMIN.render();
    return renderRep(unlock.region);
  }

  function renderGate() {
    var g = ADMIN
      ? { h: "تارجت — الإدارة", s: "لوحة الإدارة: تارجت المناطق، الكميات، التحصيل، الرواتب والنشر.", l: "كود الإدارة", n: "الكود بيتحفظ على الجهاز ده بس." }
      : { h: "تارجت أورينت كيور", s: "كل مندوب بيشوف تارجت منطقته هو بس، ويسجل اللي اتباع واللي اتحصّل.", l: "كود الدخول", n: "الكود من إدارة الشركة. بيتحفظ على الجهاز ده بس، ومش بيتبعت لحد." };
    app.innerHTML =
      '<div class="tg-gate">' +
        '<h1>' + g.h + '</h1>' +
        '<p class="tg-muted">' + g.s + '</p>' +
        '<div class="tg-gate__box">' +
          '<label for="code">' + g.l + '</label>' +
          '<input id="code" class="tg-input" type="password" dir="ltr" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="••••••••">' +
          (S.view.err ? '<p class="tg-err">' + esc(S.view.err) + '</p>' : '') +
          '<button class="tg-btn tg-btn--full" id="go" type="button">دخول</button>' +
          '<p class="tg-hint">' + g.n + '</p>' +
        '</div>' +
      '</div>';
    $("#go").addEventListener("click", function () { tryUnlock($("#code").value); });
    $("#code").addEventListener("keydown", function (e) {
      if (e.key === "Enter") { e.preventDefault(); tryUnlock($("#code").value); }
    });
  }

  function tabs(active) {
    var items = [["home", "الرئيسية"], ["entry", "الإدخال"], ["report", "التقرير"]];
    var h = '<div class="tg-tabs" role="tablist">';
    items.forEach(function (it) {
      h += '<button class="tg-tab' + (active === it[0] ? " is-on" : "") + '" type="button" data-tab="' + it[0] + '">' + it[1] + "</button>";
    });
    return h + "</div>";
  }

  function box(k, p, sub, tone, id) {
    return '<div class="tg-box"><span class="tg-box__k">' + esc(k) + '</span>' +
      '<strong class="tg-box__v tg-box__v--' + tone + '"' + (id ? ' id="' + id + '"' : "") + '>' + pctText(p) + '</strong>' +
      '<span class="tg-box__s">' + esc(sub) + '</span>' +
      '<span class="tg-bar"><i style="width:' + barW(p) + '%"></i></span></div>';
  }

  function renderRep(regionId) {
    var region = regionById(regionId);
    var months = agg(regionId);
    var total = regionTotal(regionId);
    var cm = currentMonth();
    var ct = collectTarget(regionId);
    var mSales = pct(monthQtyAll(months, cm), total / 12);
    var ySales = pct(ytdQtyAll(months, cm), total);
    var mColl = pct(months[cm].money, ct.month);
    var yColl = pct(ytdMoney(months, cm), ct.year);
    var html = "";

    html += '<div class="tg-region"><div class="tg-region__name">' + esc(region.name) + '</div></div>';
    html += '<div class="tg-namecard"><label class="tg-name"><span>اسم المندوب</span>' +
      '<input id="repname" class="tg-input" type="text" autocomplete="off" placeholder="اكتب اسمك" value="' + esc(repName(regionId)) + '"></label></div>';

    html += tabs(S.view.tab);

    if (S.view.tab === "home") {
      if (dailyAllowed()) {
        html += '<div class="tg-msg">' +
          '<div class="tg-msg__k">رسالة النهارده · 9 الصبح</div>' +
          '<p class="tg-msg__t">' + esc(dailyText(regionId, months, cm)) + '</p>' +
        '</div>';
      } else if (!isFriday() && hourNow() < 9) {
        html += '<div class="tg-msg"><div class="tg-msg__k">رسالة النهارده</div>' +
          '<p class="tg-msg__n">الرسالة اليومية بتوصل 9 الصبح أيام العمل.</p></div>';
      }
    }

    if (total <= 0 && ct.month <= 0) {
      html += '<div class="tg-note"><b>تارجت المنطقة لسه مش متحدد.</b> الإدارة لسه محطتش كميات ولا تحصيل للمنطقة دي. اللي بتدخله بيتحفظ على جهازك، والنسب هتظهر أول ما التارجت يتحدد.</div>';
    }

    if (S.view.tab === "home") {
      html += '<h2 class="tg-h2">مبيعات ' + mLabel(cm) + ' ومن أول السنة</h2>';
      html += '<div class="tg-big">' +
        box("مبيعات " + mLabel(cm), mSales, total > 0 ? fmt(monthQtyAll(months, cm)) + " من " + fmt(total / 12) + " وحدة" : "التارجت مش متحدد", "done", "b-ms") +
        box("مبيعات من أول السنة", ySales, total > 0 ? fmt(ytdQtyAll(months, cm)) + " من " + fmt(total) + " وحدة" : "التارجت مش متحدد", "done", "b-ys") +
      "</div>";
      html += '<div class="tg-big">' +
        box("تحصيل " + mLabel(cm), mColl, ct.month > 0 ? fmt(Math.round(months[cm].money)) + " من " + money(ct.month) : "التارجت مش متحدد", "left", "b-mc") +
        box("تحصيل من أول السنة", yColl, ct.year > 0 ? fmt(Math.round(ytdMoney(months, cm))) + " من " + money(ct.year) : "التارجت مش متحدد", "left", "b-yc") +
      "</div>";
      html += '<p class="tg-hint">النسبة دي من تارجت الفترة: تارجت الشهر = تارجت السنة ÷ 12. السنة المالية من 1 ديسمبر 2026 لـ 30 نوفمبر 2027.</p>';

      html += '<h2 class="tg-h2">المنتجات — ' + mLabel(cm) + '</h2><div class="tg-list">';
      sortedProducts(regionId).forEach(function (p) {
        var t = targetOf(regionId, p.id);
        var mp = pct(monthQty(months, cm, p.id), t / 12);
        var yp = pct(ytdQty(months, cm, p.id), t);
        html += '<div class="tg-p">' +
          '<div class="tg-p__top"><b>' + esc(p.name) + '</b><span>' + esc(p.unit) + '</span>' +
            '<strong class="tg-p__pct">' + pctText(mp) + '</strong></div>' +
          '<span class="tg-bar"><i style="width:' + barW(mp) + '%"></i></span>' +
          '<div class="tg-p__sub">من أول السنة <b>' + pctText(yp) + '</b>' +
            (t > 0 ? ' · اتباع ' + fmt(monthQty(months, cm, p.id)) + ' من ' + fmt(t / 12) + ' ' + esc(p.unit) : '') +
          '</div></div>';
      });
      html += "</div>";
    }

    if (S.view.tab === "entry") {
      html += '<h2 class="tg-h2">إدخال الأسبوع</h2>';
      html += '<div class="tg-week">' +
        '<button class="tg-week__btn" id="wprev" type="button"' + (week <= 1 ? " disabled" : "") + ' aria-label="الأسبوع اللي قبله">›</button>' +
        '<div class="tg-week__mid"><b>الأسبوع ' + week + '</b><span>' + weekRange(week) + '</span></div>' +
        '<button class="tg-week__btn" id="wnext" type="button"' + (week >= 52 ? " disabled" : "") + ' aria-label="الأسبوع اللي بعده">‹</button>' +
      "</div>";

      html += '<div class="tg-list">';
      sortedProducts(regionId).forEach(function (p) {
        var t = targetOf(regionId, p.id);
        var e = weekEntry(regionId, week);
        var cur = e && e.q && e.q[p.id] ? e.q[p.id] : "";
        var alt = altOf(p.id);
        var altCur = alt && e && e.q && e.q[p.id + ":alt"] ? e.q[p.id + ":alt"] : "";
        var field = alt
          ? '<div class="tg-dual">' +
              '<label><span>' + esc(p.unit) + '</span>' +
                '<input class="tg-input tg-input--num" type="text" inputmode="decimal" dir="ltr" data-p="' + p.id + '" value="' + (cur || "") + '" placeholder="0" aria-label="اتباع ' + esc(p.name) + ' ' + esc(p.unit) + '"></label>' +
              '<label><span>' + esc(alt.unit) + '</span>' +
                '<input class="tg-input tg-input--num" type="text" inputmode="decimal" dir="ltr" data-p="' + p.id + ':alt" value="' + (altCur || "") + '" placeholder="0" aria-label="اتباع ' + esc(p.name) + ' ' + esc(alt.unit) + '"></label>' +
            '</div>'
          : '<input class="tg-input tg-input--num" type="text" inputmode="decimal" dir="ltr" data-p="' + p.id + '" value="' + (cur || "") + '" placeholder="0" aria-label="اتباع ' + esc(p.name) + '">';
        html += '<div class="tg-p"><div class="tg-inrow">' +
          '<div class="tg-inrow__t">' +
            '<div class="tg-p__top"><b>' + esc(p.name) + '</b><span>' + esc(p.unit) + '</span></div>' +
            (t > 0 ? '<div class="tg-p__sub">تارجت الشهر ' + fmt(t / 12) + ' ' + esc(p.unit) + (alt ? ' · العبوتين بيتجمعوا باللتر' : '') + '</div>' : '<div class="tg-p__sub">التارجت مش متحدد</div>') +
          '</div>' + field +
        "</div></div>";
      });
      html += "</div>";

      var ce = weekEntry(regionId, week);
      var curC = ce && ce.c ? ce.c : "";
      html += '<h2 class="tg-h2">التحصيل</h2>' +
        '<div class="tg-p"><div class="tg-inrow">' +
        '<div class="tg-inrow__t"><div class="tg-p__top"><b>المحصّل الأسبوع ده</b><span>جنيه</span></div>' +
        (ct.month > 0 ? '<div class="tg-p__sub">تارجت الشهر ' + money(ct.month) + '</div>' : '<div class="tg-p__sub">التارجت مش متحدد</div>') +
        '</div>' +
        '<input class="tg-input tg-input--num" type="text" inputmode="decimal" dir="ltr" id="collected" value="' + (curC || "") + '" placeholder="0" aria-label="المحصّل الأسبوع ده"></div></div>';
      html += '<p class="tg-hint">التحصيل منفصل عن المنتجات: بتكتب اللي اتحصّل في الأسبوع، والنسبة بتتحسب على تارجت تحصيل المنطقة.</p>';

      html += '<div class="tg-actions"><button class="tg-btn tg-btn--o" id="share" type="button">شارك ملخص الأسبوع</button></div>';
      html += '<p class="tg-hint">كل رقم بتكتبه بيتحفظ على جهازك على طول، من غير زرار حفظ، وبيتبعت للإدارة أوتوماتيك أول ما النت يشتغل.</p>';
      html += notifCardHtml();
    }

    if (S.view.tab === "report") {
      var m = S.view.reportMonth;
      html += weekCardHtml(regionId);
      html += '<h2 class="tg-h2">تقرير ' + mLabel(m) + '</h2>';
      html += '<div class="tg-week">' +
        '<button class="tg-week__btn" id="mprev" type="button"' + (m <= 0 ? " disabled" : "") + ' aria-label="الشهر اللي قبله">›</button>' +
        '<div class="tg-week__mid"><b>' + mLabel(m) + '</b><span>من أول السنة لحد آخر ' + mLabel(m) + '</span></div>' +
        '<button class="tg-week__btn" id="mnext" type="button"' + (m >= 11 ? " disabled" : "") + ' aria-label="الشهر اللي بعده">‹</button>' +
      "</div>";
      html += '<div class="tg-big">' +
        box("مبيعات " + mLabel(m), pct(monthQtyAll(months, m), total / 12), total > 0 ? fmt(monthQtyAll(months, m)) + " من " + fmt(total / 12) + " وحدة" : "التارجت مش متحدد", "done") +
        box("مبيعات من أول السنة", pct(ytdQtyAll(months, m), total), total > 0 ? fmt(ytdQtyAll(months, m)) + " من " + fmt(total) + " وحدة" : "التارجت مش متحدد", "done") +
      "</div>";
      html += '<div class="tg-big">' +
        box("تحصيل " + mLabel(m), pct(months[m].money, ct.month), ct.month > 0 ? fmt(Math.round(months[m].money)) + " من " + money(ct.month) : "التارجت مش متحدد", "left") +
        box("تحصيل من أول السنة", pct(ytdMoney(months, m), ct.year), ct.year > 0 ? fmt(Math.round(ytdMoney(months, m))) + " من " + money(ct.year) : "التارجت مش متحدد", "left") +
      "</div>";

      html += '<h2 class="tg-h2">المنتجات</h2><div class="tg-rows">';
      sortedProducts(regionId).forEach(function (p) {
        var t = targetOf(regionId, p.id);
        var mp = pct(monthQty(months, m, p.id), t / 12);
        var yp = pct(ytdQty(months, m, p.id), t);
        html += '<div class="tg-row"><span class="tg-row__main"><b>' + esc(p.name) + '</b><small>' + esc(p.unit) +
          ' · ' + fmt(monthQty(months, m, p.id)) + ' من ' + (t > 0 ? fmt(t / 12) : "—") + '</small></span>' +
          '<span class="tg-row__v">' + pctText(mp) + ' <small style="font-weight:400;color:var(--oc-muted)">· ' + pctText(yp) + '</small></span></div>';
      });
      html += "</div>";
      html += '<p class="tg-hint">الرقم الكبير نسبة ' + mLabel(m) + '، واللي جنبه نسبة من أول السنة لحد آخر ' + mLabel(m) + '.</p>';

      html += '<h2 class="tg-h2">التحصيل</h2><div class="tg-rows">' +
        '<div class="tg-row"><span class="tg-row__main"><b>محصّل ' + mLabel(m) + '</b><small>تارجت الشهر ' + (ct.month > 0 ? money(ct.month) : "—") + '</small></span>' +
          '<span class="tg-row__v">' + money(months[m].money) + '</span></div>' +
        '<div class="tg-row"><span class="tg-row__main"><b>محصّل من أول السنة</b><small>تارجت السنة ' + (ct.year > 0 ? money(ct.year) : "—") + '</small></span>' +
          '<span class="tg-row__v">' + money(ytdMoney(months, m)) + '</span></div>' +
      "</div>";

      var pb = payState;
      if (pb && (Number(pb.basic) > 0 || Number(pb.car) > 0 || payTiers(pb).length)) {
        html += '<h2 class="tg-h2">راتبك وبانصك</h2><div class="tg-rows">';
        if (Number(pb.basic) > 0) html += '<div class="tg-row"><span class="tg-row__main"><b>راتبك الشهري</b><small>بيظهرلك انت بس</small></span>' +
          '<span class="tg-row__v">' + money(pb.basic) + '</span></div>';
        if (Number(pb.car) > 0) html += '<div class="tg-row"><span class="tg-row__main"><b>بدل السيارة</b><small>شهري</small></span>' +
          '<span class="tg-row__v">' + money(pb.car) + '</span></div>';
        var collectedNow = months[m].money;
        payTiers(pb).forEach(function (tier) {
          var hit = collectedNow >= Number(tier.at);
          html += '<div class="tg-row"><span class="tg-row__main"><b>لو حصّلت ' + fmt(Number(tier.at) / 1000) + ' ألف في الشهر</b>' +
            '<small>' + (tier.pct ? tier.pct + '% · ' : '') + (hit ? 'وصلتها في ' + mLabel(m) : 'لسه') + '</small></span>' +
            '<span class="tg-row__v">' + money(tier.amount) + '</span></div>';
        });
        html += "</div>";
        if (pb.note) html += '<p class="tg-hint">' + esc(pb.note) + '</p>';
        html += '<p class="tg-hint">الراتب والبونص بيتفتحوا بكود منطقتك، ومحدش غيرك بيشوفهم.</p>';
      }

      html += '<div class="tg-actions"><button class="tg-btn tg-btn--o" id="share" type="button">شارك التقرير</button></div>';
      html += '<p class="tg-hint">الأسبوع بيتحسب على الشهر اللي نصه فيه. تقرير الشهر بيبقى جاهز لوحده في أول كل شهر.</p>';
    }

    app.innerHTML = html;
    wireRep(regionId);
  }

  /* ---------- تنبيهات المندوب ---------- */
  function pushCfg() { return window.OC_PUSH_CONFIG || null; }
  function b64ToBytes(b64) {
    var pad = "====".slice(0, (4 - (b64.length % 4)) % 4);
    var s = atob((b64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
    var out = new Uint8Array(s.length);
    for (var i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    return out;
  }
  function pushOn() { return lsGet("oc_target_push", "") === "on"; }
  function notifCardHtml() {
    var cfg = pushCfg();
    if (!cfg || !cfg.vapid || !("serviceWorker" in navigator) || !("PushManager" in window)) return "";
    return '<h2 class="tg-h2">تنبيهات</h2><div class="tg-p">' +
      '<div class="tg-p__top"><b>' + (pushOn() ? "التنبيهات شغالة" : "تنبيهات التارجت") + '</b><span>مجاني</span></div>' +
      '<div class="tg-p__sub">رسالة كل صبح (السبت–الخميس)، تقرير الأسبوع الخميس بالليل، وتقرير الشهر أول الشهر. مفيش رسائل يوم الجمعة ولا بالليل.</div>' +
      '<div class="tg-actions" style="margin-top:8px"><button class="tg-btn tg-btn--o" id="notif" type="button">' +
      (pushOn() ? "اقفل التنبيهات" : "فعّل التنبيهات") + '</button></div></div>';
  }
  function wireNotif(regionId) {
    var b = $("#notif");
    if (!b) return;
    b.addEventListener("click", function () {
      var cfg = pushCfg();
      if (pushOn()) {
        navigator.serviceWorker.getRegistration("./")
          .then(function (r) { return r ? r.pushManager.getSubscription() : null; })
          .then(function (sub) { return sub ? sub.unsubscribe() : null; })
          .then(function () { lsSet("oc_target_push", ""); toast("التنبيهات اتقفلت."); render(); })
          .catch(function () { toast("مش عارفين نقفلها دلوقتي."); });
        return;
      }
      if (Notification.permission === "denied") {
        toast("المتصفح مانع الإشعارات. اسمح بها من إعدادات الموقع وجرّب تاني.");
        return;
      }
      Notification.requestPermission().then(function (perm) {
        if (perm !== "granted") { toast("مفيش مشكلة، تقدر تفعّلها في أي وقت."); return null; }
        return navigator.serviceWorker.register("sw.js", { scope: "./" })
          .then(function (r) {
            return r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(cfg.vapid) });
          })
          .then(function (sub) {
            var j = sub.toJSON ? sub.toJSON() : { endpoint: sub.endpoint, keys: {} };
            var keys = j.keys || {};
            var id = regionId + "_" + j.endpoint.replace(/[^A-Za-z0-9]/g, "").slice(-24);
            var url = "https://firestore.googleapis.com/v1/projects/" + cfg.projectId +
              "/databases/(default)/documents/target-subs/" + id + "?key=" + cfg.apiKey;
            return fetch(url, {
              method: "PATCH",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ fields: {
                region: { stringValue: regionId },
                sub: { mapValue: { fields: {
                  endpoint: { stringValue: j.endpoint },
                  keys: { mapValue: { fields: {
                    p256dh: { stringValue: keys.p256dh || "" },
                    auth: { stringValue: keys.auth || "" }
                  } } }
                } } },
                v: { integerValue: 1 },
                created: { timestampValue: new Date().toISOString() }
              } })
            });
          })
          .then(function (r) { if (!r.ok) throw new Error("save " + r.status); lsSet("oc_target_push", "on"); toast("تم. هتوصلك رسالة كل صباح."); render(); });
      }).catch(function () { toast("مش عارفين نفعلها دلوقتي. جرّب تاني بعدين."); });
    });
  }

  function wireRep(regionId) {
    wireNotif(regionId);
    var nameInput = $("#repname");
    if (nameInput) {
      nameInput.addEventListener("input", function () {
        var all = {};
        try { all = JSON.parse(lsGet(K_NAME) || "{}") || {}; } catch (e) { all = {}; }
        var v = nameInput.value.trim();
        if (v) all[regionId] = v; else delete all[regionId];
        lsSet(K_NAME, JSON.stringify(all));
      });
    }
    all("button[data-tab]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        S.view.tab = btn.getAttribute("data-tab");
        render();
      });
    });
    if ($("#wprev")) $("#wprev").addEventListener("click", function () { if (week > 1) { week -= 1; render(); } });
    if ($("#wnext")) $("#wnext").addEventListener("click", function () { if (week < 52) { week += 1; render(); } });
    if ($("#mprev")) $("#mprev").addEventListener("click", function () { if (S.view.reportMonth > 0) { S.view.reportMonth -= 1; render(); } });
    if ($("#mnext")) $("#mnext").addEventListener("click", function () { if (S.view.reportMonth < 11) { S.view.reportMonth += 1; render(); } });
    if ($("#goentry")) $("#goentry").addEventListener("click", function () { S.view.tab = "entry"; render(); });
    if ($("#goprev")) $("#goprev").addEventListener("click", function () {
      S.view.reportMonth = Math.max(0, S.view.reportMonth - 1);
      render();
    });
    if ($("#share")) $("#share").addEventListener("click", function () {
      shareText(S.view.tab === "report" ? reportText(regionId, S.view.reportMonth) : reportText(regionId, currentMonth()));
    });
    all("input[data-p]").forEach(function (input) {
      input.addEventListener("input", function () {
        setQty(regionId, week, input.getAttribute("data-p"), parseQty(input.value));
        flashSaved();
      });
    });
    var col = $("#collected");
    if (col) col.addEventListener("input", function () {
      setCollected(regionId, week, parseQty(col.value));
      flashSaved();
    });
  }
  var savedTimer = null;
  function flashSaved() {
    var t = document.getElementById("toast");
    if (!t) return;
    clearTimeout(savedTimer);
    savedTimer = setTimeout(function () { toast("اتحفظ على جهازك."); }, 700);
  }

  function parseQty(raw) {
    var s = String(raw || ""), ar = "٠١٢٣٤٥٦٧٨٩", fa = "۰۱۲۳۴۵۶۷۸۹", out = "";
    for (var i = 0; i < s.length; i++) {
      var ch = s.charAt(i), a = ar.indexOf(ch), f = fa.indexOf(ch);
      if (a >= 0) out += String(a);
      else if (f >= 0) out += String(f);
      else out += ch;
    }
    out = out.replace(/[,\s]/g, "").replace(/[^\d.]/g, "");
    var n = Number(out);
    return isFinite(n) && n > 0 ? Math.round(n * 1000) / 1000 : 0;
  }




  /* ---------- boot ---------- */
  var BOOTED = false;
  var deferredPrompt = null;
  window.addEventListener("beforeinstallprompt", function (e) {
    e.preventDefault();
    deferredPrompt = e;
    var b = document.getElementById("install");
    if (b) b.hidden = false;
    document.body.classList.add("tg-has-install");
  });
  window.addEventListener("appinstalled", function () {
    var b = document.getElementById("install");
    if (b) b.hidden = true;
    document.body.classList.remove("tg-has-install");
    deferredPrompt = null;
  });
  (function () {
    var ib = document.getElementById("install");
    if (!ib) return;
    ib.addEventListener("click", function () {
      if (deferredPrompt) { deferredPrompt.prompt(); deferredPrompt = null; ib.hidden = true; return; }
      toast("من سفاري: زرار المشاركة، وبعدها إضافة إلى الشاشة الرئيسية.");
    });
  })();
  var LOCALDEV = location.hostname === "localhost" || location.hostname === "127.0.0.1";
  if ("serviceWorker" in navigator && (location.protocol === "https:" || LOCALDEV)) {
    try { navigator.serviceWorker.register(new URL("sw.js", location.href).href); } catch (e) {}
  }

  outBtn.addEventListener("click", function () {
    if (!window.confirm("تخرج من الحساب على الجهاز ده؟")) return;
    if (unlock && unlock.region) lsDel(CODE_KEY + unlock.region);
    lsDel(unlockKey());
    unlock = null;
    payState = null;
    editPayCache = {};
    S.view.screen = "main";
    S.view.tab = "home";
    S.view.editRegion = null;
    S.view.pending = null;
    S.view.err = null;
    render();
  });

  /* الراتب مشفّر بكود المنطقة، فبعد إعادة تحميل الصفحة بنفك التشفير بالكود
     اللي اتحفظ على الجهاز ده وقت الدخول. */
  function restorePay(rid) {
    var code = lsGet(CODE_KEY + rid);
    if (!code) return;
    decryptPay(code, rid, payBlob(rid)).then(function (p) { payState = p; render(); });
  }

  /* ---------- معاينة محلية للمطورين، على localhost بس ---------- */
  function devPreview() {
    var host = location.hostname;
    if (host !== "localhost" && host !== "127.0.0.1") return;
    if (ADMIN) return;
    var m = /[?&]preview=region/.exec(location.search);
    var t = /[?&]tab=(home|entry|report)/.exec(location.search);
    var rr = /[?&]r=([a-z]+)/.exec(location.search);
    var pc = /[?&]paycode=([A-Za-z0-9]+)/.exec(location.search);
    if (t) S.view.tab = t[1];
    var rid = (rr && rr[1]) || (S.cfg.regions && S.cfg.regions.length ? S.cfg.regions[0].id : "");
    if (/[?&]seed=1/.test(location.search) && rid) {
      var sample = {};
      sample[rid] = {
        "1": { q: { orionil: 120, livoro: 90, toxano: 40, ordiar: 30, "ordiar:alt": 40 }, c: 250000 },
        "2": { q: { orionil: 110, kinalectin: 60 }, c: 300000 },
        "3": { q: { orionil: 90, multivit: 70 }, c: 180000 }
      };
      lsSet(K_ENTRIES, JSON.stringify(sample));
      var nm = {};
      nm[rid] = "مندوب تجربة";
      lsSet(K_NAME, JSON.stringify(nm));
    }
    if (!m) return;
    unlock = { role: "region", region: rid };
    if (pc) decryptPay(pc[1].toUpperCase(), rid, payBlob(rid)).then(function (p) { payState = p; render(); });
  }

  /* الواجهة المشتركة اللي admin.js بيستخدمها. الصفحة دي لوحدها مفيهاش أي
     مسار إدارة: مفيش نشر، مفيش تعديل تارجت، ومفيش كود إدارة. */
  window.TG = {
    S: S, $: $, all: all, esc: esc, fmt: fmt, money: money, toast: toast,
    lsGet: lsGet, lsSet: lsSet, lsDel: lsDel, sha256hex: sha256hex,
    payKey: payKey, decryptPay: decryptPay, payBlob: payBlob, payTiers: payTiers, payCodes: payCodes,
    parseQty: parseQty, regionById: regionById, targetOf: targetOf, regionTotal: regionTotal,
    collectTarget: collectTarget, companyTotal: companyTotal, assignedOf: assignedOf,
    sortedProducts: sortedProducts, setUnlock: setUnlock, render: render, loadConfig: loadConfig,
    aggFrom: aggFrom, weekQtyFrom: weekQtyFrom, currentWeek: function () { return currentWeek(); },
    currentMonth: function () { return currentMonth(); }, monthQtyAll: monthQtyAll, ytdQtyAll: ytdQtyAll,
    ytdMoney: ytdMoney, monthQty: monthQty, mLabel: mLabel,
    K_PAYCODES: K_PAYCODES,
    FS_KEY: FS_KEY, FS_URL: FS_URL, REPS_URL: REPS_URL,
    attachAdmin: function (a) {
      ADMIN = a;
      if (!BOOTED) return;
      unlock = loadUnlock();
      payState = null;
      S.view.screen = "main";
      S.view.tab = "home";
      S.view.err = null;
      if (ADMIN.init) ADMIN.init();
      if (unlock && unlock.role === "region") restorePay(unlock.region);
      render();
    }
  };

  week = 1;
  loadConfig().then(function () {
    week = currentWeek();
    S.view.reportMonth = defaultReportMonth();
    unlock = loadUnlock();
    if (unlock && unlock.role === "region") {
      restorePay(unlock.region);
      syncWeek(unlock.region, currentWeek());
      syncPending();
    }
    if (ADMIN && ADMIN.init) ADMIN.init();
    devPreview();
    BOOTED = true;
    render();
  }).catch(function () {
    app.innerHTML = '<div class="tg-gate__box"><p class="tg-err">مش قادر أحمّل بيانات التارجت. اتأكد من النت وحدّث الصفحة.</p></div>';
  });
})();
