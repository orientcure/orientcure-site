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
  var cfg = null;
  var unlock = loadUnlock();
  var week = 1;
  var view = { screen: "main", tab: "home", editRegion: null, reportMonth: 0, err: null, msg: null, busy: false, pending: null };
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
  function yearNum() { return Number((cfg && cfg.year) || 2027); }
  /* السنة المالية: 1 ديسمبر - 30 نوفمبر. */
  function periodStart() {
    var s = (cfg && cfg.period && cfg.period.start) || "2026-12-01";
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
    return fetch("data/targets.json?t=" + Date.now(), { cache: "no-store" }).then(function (r) {
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r.json();
    }).then(function (j) { cfg = j; return j; });
  }
  function regionById(id) {
    for (var i = 0; i < cfg.regions.length; i++) if (cfg.regions[i].id === id) return cfg.regions[i];
    return null;
  }
  function targetOf(regionId, pid) {
    var t = (cfg.targets && cfg.targets[regionId]) || {};
    var v = Number(t[pid]);
    return v > 0 ? v : 0;
  }
  function regionTotal(id) {
    var s = 0;
    cfg.products.forEach(function (p) { s += targetOf(id, p.id); });
    return s;
  }
  function companyTotal() {
    var s = 0;
    cfg.products.forEach(function (p) { s += Number(p.company) || 0; });
    return s;
  }
  function assignedOf(pid) {
    var s = 0;
    cfg.regions.forEach(function (r) { s += targetOf(r.id, pid); });
    return s;
  }
  function collectTarget(regionId) {
    var c = (cfg.collection && cfg.collection[regionId]) || {};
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
  }
  function setCollected(regionId, w, v) {
    var a = allEntries();
    a[regionId] = a[regionId] || {};
    var e = a[regionId][String(w)] || {};
    if (v > 0) e.c = v; else delete e.c;
    if (e.q || Number(e.c) > 0) a[regionId][String(w)] = e; else delete a[regionId][String(w)];
    lsSet(K_ENTRIES, JSON.stringify(a));
  }
  /* شهري: مصفوفة 12 شهر فيها كمية كل منتج والفلوس المحصّلة */
  function agg(regionId) {
    var a = allEntries()[regionId] || {};
    var months = [];
    for (var i = 0; i < 12; i++) months.push({ qty: {}, money: 0 });
    for (var k in a) {
      if (!a.hasOwnProperty(k)) continue;
      var w = Number(k);
      if (!w || w < 1 || w > 52) continue;
      var m = monthOfWeek(w);
      var e = a[k] || {};
      var q = e.q || {};
      for (var pid in q) if (q.hasOwnProperty(pid)) months[m].qty[pid] = (months[m].qty[pid] || 0) + (Number(q[pid]) || 0);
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
  function weekQtyTotal(regionId, w) {
    var e = weekEntry(regionId, w);
    if (!e || !e.q) return 0;
    var s = 0;
    for (var pid in e.q) if (e.q.hasOwnProperty(pid)) s += Number(e.q[pid]) || 0;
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

  function sortedProducts(regionId) {
    var list = cfg.products.slice();
    if (regionId) list.sort(function (a, b) { return targetOf(regionId, b.id) - targetOf(regionId, a.id); });
    else list.sort(function (a, b) { return (Number(b.company) || 0) - (Number(a.company) || 0); });
    return list;
  }

  /* ---------- unlock ---------- */
  function loadUnlock() {
    try {
      var u = JSON.parse(lsGet(K_UNLOCK) || "null");
      if (u && (u.role === "manager" || u.role === "region")) return u;
    } catch (e) {}
    return null;
  }
  function setUnlock(u) {
    unlock = u;
    payState = null;
    lsSet(K_UNLOCK, JSON.stringify(u));
    view.screen = "main";
    view.tab = "home";
    view.err = null;
    view.msg = null;
    view.reportMonth = defaultReportMonth();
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
  function encryptPay(code, regionId, obj) {
    var iv = window.crypto.getRandomValues(new Uint8Array(12));
    return payKey(code, regionId).then(function (k) {
      return window.crypto.subtle.encrypt({ name: "AES-GCM", iv: iv }, k, new TextEncoder().encode(JSON.stringify(obj)));
    }).then(function (buf) { return { v: 1, iv: bytesToB64(iv), ct: bytesToB64(buf) }; });
  }
  function payBlob(regionId) { return (cfg && cfg.pay && cfg.pay[regionId]) || null; }
  function payTiers(p) {
    return ((p && p.bonus) || []).filter(function (t) { return Number(t.at) > 0; })
      .sort(function (a, b) { return Number(a.at) - Number(b.at); });
  }
  /* جملة البونص في الرسالة اليومية، على أرقام المندوب نفسه. */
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
      return "أنت فوق أعلى شريحة في البونص: " + money(last.amount) + basic + " — حافظ على التحصيل لحد آخر الشهر.";
    }
    var left = Math.max(0, Number(next.at) - collected);
    return "لو حصّلت " + money(next.at) + " الشهر ده، البونص بتاعك يبقى " + money(next.amount) + basic +
      (left > 0 ? "، فاضل عليك " + money(left) + " تحصيل." : ".");
  }

  function tryUnlock(code) {
    var c = String(code || "").trim().toUpperCase().replace(/\s+/g, "");
    if (!c) { view.err = "اكتب الكود الأول."; render(); return; }
    view.err = null;
    sha256hex(c).then(function (h) {
      if (cfg.manager && cfg.manager.codeHash === h) { setUnlock({ role: "manager" }); return; }
      for (var i = 0; i < cfg.regions.length; i++) {
        if (cfg.regions[i].codeHash === h) {
          var rid = cfg.regions[i].id;
          setUnlock({ role: "region", region: rid });
          decryptPay(c, rid, payBlob(rid)).then(function (p) { payState = p; render(); });
          return;
        }
      }
      view.err = "الكود مش مظبوط. راجعه مع الإدارة.";
      render();
    }).catch(function () {
      view.err = "المتصفح مش قادر يتحقق من الكود. افتح الصفحة من لينك https.";
      render();
    });
  }

  /* ---------- github ---------- */
  function b64enc(str) {
    var b = new TextEncoder().encode(str), s = "";
    for (var i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
    return btoa(s);
  }
  function b64dec(b64) {
    var s = atob(String(b64).replace(/\s/g, "")), a = new Uint8Array(s.length);
    for (var i = 0; i < s.length; i++) a[i] = s.charCodeAt(i);
    return new TextDecoder().decode(a);
  }
  function gh(method, path, body) {
    return fetch(API + path, {
      method: method,
      cache: "no-store",
      headers: {
        "Authorization": "Bearer " + lsGet(TK),
        "Accept": "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "Content-Type": "application/json"
      },
      body: body ? JSON.stringify(body) : undefined
    }).then(function (r) {
      return r.text().then(function (t) {
        var j = null;
        try { j = JSON.parse(t); } catch (e) {}
        if (!r.ok) { var err = new Error("gh"); err.status = r.status; throw err; }
        return j;
      });
    }, function () { var err = new Error("net"); err.status = 0; throw err; });
  }
  function errText(e) {
    var st = e && e.status;
    if (st === 0) return "مفيش اتصال بالإنترنت. اتأكد من النت وجرّب تاني.";
    if (st === 401) return "المفتاح مش مقبول أو انتهت صلاحيته. امسحه وأنشئ واحد جديد من جيت هاب.";
    if (st === 403) return "المفتاح معندوش صلاحية كتابة، أو وصلنا للحد الأقصى للطلبات. جرّب بعد دقيقة.";
    if (st === 404) return "المشروع أو الملف مش ظاهر للمفتاح ده. اتأكد إن المفتاح مخصص لمشروع orientcure-site.";
    if (st === 409) return "فيه تعديل تاني حصل في نفس الوقت. جرّب تنشر تاني.";
    return "النشر مامشيش. جرّب تاني، ولو كررت، كلّم الإدارة.";
  }
  function publishRegion(regionId, targets, collect, payBlobNew, touchPay) {
    if (!lsGet(TK)) {
      view.pending = { regionId: regionId, targets: targets, collect: collect, pay: payBlobNew || null, touchPay: !!touchPay };
      view.screen = "key";
      view.err = null;
      render();
      return;
    }
    view.busy = true;
    view.err = null;
    view.msg = "بننشر…";
    render();
    gh("GET", "/contents/" + FILE + "?ref=" + BRANCH).then(function (j) {
      var doc = JSON.parse(b64dec(j.content));
      doc.targets = doc.targets || {};
      doc.targets[regionId] = targets;
      doc.collection = doc.collection || {};
      doc.collection[regionId] = collect;
      if (touchPay) { doc.pay = doc.pay || {}; doc.pay[regionId] = payBlobNew || null; }
      doc.updated = new Date().toISOString().slice(0, 10);
      return gh("PUT", "/contents/" + FILE, {
        message: "target: تحديث تارجت " + regionId,
        content: b64enc(JSON.stringify(doc, null, 2) + "\n"),
        sha: j.sha,
        branch: BRANCH
      });
    }).then(function () {
      view.busy = false;
      view.pending = null;
      view.screen = "main";
      view.msg = null;
      return loadConfig();
    }).then(function () {
      render();
      toast("اتنشر. التارجت الجديد بيظهر على كل الأجهزة في خلال دقيقة.");
    }).catch(function (e) {
      view.busy = false;
      view.msg = null;
      view.err = errText(e);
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
    document.body.classList.toggle("tg-gate-on", !unlock);
    outBtn.hidden = !unlock;
    if (!cfg) return;
    if (!unlock) return renderGate();
    if (unlock.role === "manager") return renderManager();
    return renderRep(unlock.region);
  }

  function renderGate() {
    app.innerHTML =
      '<div class="tg-gate">' +
        '<h1>تارجت أورينت كيور</h1>' +
        '<p class="tg-muted">كل مندوب بيشوف تارجت منطقته هو بس، ويسجل اللي اتباع واللي اتحصّل.</p>' +
        '<div class="tg-gate__box">' +
          '<label for="code">كود الدخول</label>' +
          '<input id="code" class="tg-input" type="password" dir="ltr" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="••••••••">' +
          (view.err ? '<p class="tg-err">' + esc(view.err) + '</p>' : '') +
          '<button class="tg-btn tg-btn--full" id="go" type="button">دخول</button>' +
          '<p class="tg-hint">الكود من إدارة الشركة. بيتحفظ على الجهاز ده بس، ومش بيتبعت لحد.</p>' +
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

    html += tabs(view.tab);

    if (view.tab === "home") {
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

    if (view.tab === "home") {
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

    if (view.tab === "entry") {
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
        html += '<div class="tg-p"><div class="tg-inrow">' +
          '<div class="tg-inrow__t">' +
            '<div class="tg-p__top"><b>' + esc(p.name) + '</b><span>' + esc(p.unit) + '</span></div>' +
            (t > 0 ? '<div class="tg-p__sub">تارجت الشهر ' + fmt(t / 12) + ' ' + esc(p.unit) + '</div>' : '<div class="tg-p__sub">التارجت مش متحدد</div>') +
          '</div>' +
          '<input class="tg-input tg-input--num" type="text" inputmode="decimal" dir="ltr" data-p="' + p.id + '" value="' + (cur || "") + '" placeholder="0" aria-label="اتباع ' + esc(p.name) + '">' +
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
      html += '<p class="tg-hint">كل رقم بتكتبه بيتحفظ على جهازك على طول، من غير زرار حفظ. الأرقام على جهازك بس، فلو غيّرت الموبايل كلّم الإدارة.</p>';
    }

    if (view.tab === "report") {
      var m = view.reportMonth;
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
        html += '<h2 class="tg-h2">راتبك وبونصك</h2><div class="tg-rows">';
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

  function wireRep(regionId) {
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
        view.tab = btn.getAttribute("data-tab");
        render();
      });
    });
    if ($("#wprev")) $("#wprev").addEventListener("click", function () { if (week > 1) { week -= 1; render(); } });
    if ($("#wnext")) $("#wnext").addEventListener("click", function () { if (week < 52) { week += 1; render(); } });
    if ($("#mprev")) $("#mprev").addEventListener("click", function () { if (view.reportMonth > 0) { view.reportMonth -= 1; render(); } });
    if ($("#mnext")) $("#mnext").addEventListener("click", function () { if (view.reportMonth < 11) { view.reportMonth += 1; render(); } });
    if ($("#goentry")) $("#goentry").addEventListener("click", function () { view.tab = "entry"; render(); });
    if ($("#goprev")) $("#goprev").addEventListener("click", function () {
      view.reportMonth = Math.max(0, view.reportMonth - 1);
      render();
    });
    if ($("#share")) $("#share").addEventListener("click", function () {
      shareText(view.tab === "report" ? reportText(regionId, view.reportMonth) : reportText(regionId, currentMonth()));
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

  /* ---------- manager ---------- */
  function renderManager() {
    if (view.screen === "edit" && view.editRegion) return renderEdit(view.editRegion);
    if (view.screen === "key") return renderKey();

    var company = companyTotal();
    var assigned = 0;
    cfg.regions.forEach(function (r) { assigned += regionTotal(r.id); });
    var gap = Math.max(0, company - assigned);
    var cc = cfg.collectionCompany || {};
    var html = "";

    html += '<div class="tg-region"><div class="tg-region__name">لوحة الإدارة</div>' +
      '<p class="tg-muted">تارجت الشركة وتوزيعه على المناطق. الأرقام دي بتظهرلك انت بس. السنة المالية من 1 ديسمبر 2026 لـ 30 نوفمبر 2027.</p></div>';

    html += '<div class="tg-big">' +
      '<div class="tg-box"><span class="tg-box__k">تارجت الشركة</span><strong class="tg-box__v">' + fmt(company) + '</strong>' +
        '<span class="tg-box__s">وحدة في السنة</span></div>' +
      '<div class="tg-box"><span class="tg-box__k">غير موزع</span><strong class="tg-box__v ' + (gap > 0 ? "tg-box__v--left" : "") + '">' + fmt(gap) + '</strong>' +
        '<span class="tg-box__s">وحدة من غير منطقة</span></div>' +
    "</div>";
    html += '<div class="tg-big">' +
      '<div class="tg-box"><span class="tg-box__k">تحصيل الشركة</span><strong class="tg-box__v" style="font-size:21px">' + fmt(cc.month) + '</strong>' +
        '<span class="tg-box__s">جنيه في الشهر · ' + fmt(cc.year) + ' في السنة</span></div>' +
      '<div class="tg-box"><span class="tg-box__k">تحصيل متوزع</span><strong class="tg-box__v" style="font-size:21px">' + fmt((function () {
        var s = 0; cfg.regions.forEach(function (r) { s += collectTarget(r.id).month; }); return s;
      })()) + '</strong><span class="tg-box__s">جنيه في الشهر على المناطق</span></div>' +
    "</div>";

    if (view.err) html += '<p class="tg-err">' + esc(view.err) + '</p>';
    if (view.msg) html += '<p class="tg-ok">' + esc(view.msg) + '</p>';

    html += '<h2 class="tg-h2">المناطق</h2><div class="tg-rows">';
    cfg.regions.forEach(function (r) {
      var t = regionTotal(r.id);
      var c = collectTarget(r.id);
      html += '<button class="tg-row tg-row--tap" type="button" data-region="' + r.id + '">' +
        '<span class="tg-row__main"><b>' + esc(r.name) + '</b>' +
        '<small>' + (t > 0 ? fmt(t) + ' وحدة · تحصيل ' + money(c.month) + '/شهر' : 'التارجت فاضي — اضغط تحدده') + (payBlob(r.id) ? ' · راتب متسجل' : '') + '</small></span>' +
        '<span class="tg-row__v' + (t > 0 ? "" : " tg-row__v--off") + '">' + (t > 0 ? fmt(t) : "—") + '</span>' +
      "</button>";
    });
    html += "</div>";

    html += '<h2 class="tg-h2">الشركة لكل منتج</h2><div class="tg-rows">';
    sortedProducts(null).forEach(function (p) {
      var comp = Number(p.company) || 0;
      var asg = assignedOf(p.id);
      var rest = Math.max(0, comp - asg);
      html += '<div class="tg-row"><span class="tg-row__main"><b>' + esc(p.name) + '</b><small>' + esc(p.unit) +
        ' · متوزع ' + fmt(asg) + '</small></span>' +
        '<span class="tg-row__v">' + fmt(comp) + (rest > 0 ? ' <small style="font-weight:400;color:var(--oc-muted)">(' + fmt(rest) + ' فاضي)</small>' : '') + '</span></div>';
    });
    html += "</div>";

    html += '<div class="tg-note"><b>اللي المندوبين بيدخلوه مش بيظهر هنا.</b> الموقع ساكن من غير سيرفر، فكل مندوب أرقامه على جهازه. عشان تشوف المناطق كلها في مكان واحد، خلي المندوب يبعتلك تقرير الشهر من زرار «شارك التقرير».</div>';

    app.innerHTML = html;
    all("button[data-region]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        view.editRegion = btn.getAttribute("data-region");
        view.screen = "edit";
        view.err = null;
        view.msg = null;
        render();
      });
    });
  }

  function renderEdit(regionId) {
    var region = regionById(regionId);
    var ct = collectTarget(regionId);
    var html = "";
    html += '<div class="tg-region"><div class="tg-region__name">تارجت ' + esc(region.name) + '</div>' +
      '<p class="tg-muted">كميات المنتجات وتارجت التحصيل. اللي تسيبه فاضي يبقى صفر، والنشر بيغيّر الأرقام لكل الأجهزة.</p></div>';
    if (view.err) html += '<p class="tg-err">' + esc(view.err) + '</p>';
    if (view.msg) html += '<p class="tg-ok">' + esc(view.msg) + '</p>';

    html += '<h2 class="tg-h2">التحصيل</h2><div class="tg-list"><div class="tg-p">' +
      '<div class="tg-p__top"><b>تارجت التحصيل</b><span>جنيه</span></div>' +
      '<label class="tg-p__in"><span>في الشهر</span><input class="tg-input" type="text" inputmode="decimal" dir="ltr" id="cm" value="' + (ct.month > 0 ? ct.month : "") + '" placeholder="0"></label>' +
      '<label class="tg-p__in"><span>في السنة</span><input class="tg-input" type="text" inputmode="decimal" dir="ltr" id="cy" value="' + (ct.year > 0 ? ct.year : "") + '" placeholder="0"></label>' +
    "</div></div>";

    html += '<h2 class="tg-h2">كميات المنتجات في السنة</h2><div class="tg-list">';
    sortedProducts(null).forEach(function (p) {
      var cur = targetOf(regionId, p.id);
      html += '<div class="tg-p">' +
        '<div class="tg-p__top"><b>' + esc(p.name) + '</b><span>' + esc(p.unit) + '</span></div>' +
        '<label class="tg-p__in"><span>التارجت</span>' +
        '<input class="tg-input" type="text" inputmode="decimal" dir="ltr" data-t="' + p.id + '" value="' + (cur > 0 ? cur : "") + '" placeholder="0"></label></div>';
    });
    html += "</div>";

    var pcode = payCodes[regionId] || "";
    if (pcode && payBlob(regionId) && !editPayCache[regionId]) {
      decryptPay(pcode, regionId, payBlob(regionId)).then(function (p) { editPayCache[regionId] = p || {}; render(); });
    }
    var pv = editPayCache[regionId] || {};
    html += '<h2 class="tg-h2">الراتب والبونص</h2><div class="tg-list"><div class="tg-p">' +
      '<div class="tg-p__top"><b>راتب الشهر</b><span>جنيه</span></div>' +
      '<div class="tg-tiers"><label class="tg-p__in"><span>راتب</span><input class="tg-input" type="text" inputmode="decimal" dir="ltr" id="pbasic" value="' + (Number(pv.basic) > 0 ? pv.basic : "") + '" placeholder="0"></label>' +
      '<label class="tg-p__in"><span>بدل سيارة</span><input class="tg-input" type="text" inputmode="decimal" dir="ltr" id="pcar" value="' + (Number(pv.car) > 0 ? pv.car : "") + '" placeholder="0"></label></div>' +
    "</div></div>";
    html += '<div class="tg-list">';
    for (var bi = 0; bi < 4; bi++) {
      var bt = payTiers(pv)[bi] || {};
      html += '<div class="tg-p"><div class="tg-p__top"><b>بونص ' + (bi + 1) + '</b><span>لو حصّل / البونص / النسبة</span></div>' +
        '<div class="tg-tiers">' +
        '<label class="tg-p__in"><span>لو حصّل</span><input class="tg-input" type="text" inputmode="decimal" dir="ltr" data-bt="' + bi + '" value="' + (Number(bt.at) > 0 ? bt.at : "") + '" placeholder="0"></label>' +
        '<label class="tg-p__in"><span>البونص</span><input class="tg-input" type="text" inputmode="decimal" dir="ltr" data-ba="' + bi + '" value="' + (Number(bt.amount) > 0 ? bt.amount : "") + '" placeholder="0"></label>' +
        '<label class="tg-p__in"><span>نسبة %</span><input class="tg-input" type="text" inputmode="decimal" dir="ltr" data-bp="' + bi + '" value="' + (Number(bt.pct) > 0 ? bt.pct : "") + '" placeholder="0"></label></div></div>';
    }
    html += "</div>";
    html += '<div class="tg-list"><div class="tg-p">' +
      '<div class="tg-p__top"><b>كود المنطقة</b><span>للتشفير</span></div>' +
      '<label class="tg-p__in"><span>الكود</span><input class="tg-input" type="text" dir="ltr" id="pcode" autocomplete="off" spellcheck="false" value="' + esc(pcode) + '" placeholder="كود المنطقة"></label>' +
    "</div></div>";
    html += '<p class="tg-hint">الراتب والبونص بيتخزنوا مشفرين بكود المنطقة، عشان محدش غير مندوبها يشوفهم. الكود بيتحفظ على الجهاز ده، ومش بيظهر في الصفحة.</p>';

    html += '<div class="tg-actions">' +
      '<button class="tg-btn" id="pub" type="button"' + (view.busy ? " disabled" : "") + '>' + (view.busy ? "بننشر…" : "حفظ ونشر") + '</button>' +
      '<button class="tg-btn tg-btn--o" id="back" type="button">رجوع</button></div>';
    html += '<p class="tg-hint">النشر بيتم على جيت هاب بحساب الشركة، والصفحة بتتحدث في خلال دقيقة.</p>';

    app.innerHTML = html;
    $("#back").addEventListener("click", function () {
      view.screen = "main"; view.editRegion = null; view.err = null; view.msg = null; render();
    });
    $("#pub").addEventListener("click", function () {
      var targets = {};
      all("input[data-t]").forEach(function (input) {
        var v = parseQty(input.value);
        if (v > 0) targets[input.getAttribute("data-t")] = v;
      });
      var month = parseQty($("#cm").value);
      var year = parseQty($("#cy").value) || month * 12;
      var collect = month > 0 || year > 0 ? { month: month, year: year } : {};
      var pcodeNow = String($("#pcode").value || "").trim().toUpperCase().replace(/\s+/g, "");
      var payObj = { basic: parseQty($("#pbasic").value), car: parseQty($("#pcar").value), bonus: [] };
      all("input[data-bt]").forEach(function (inp) {
        var idx = inp.getAttribute("data-bt");
        var at = parseQty(inp.value);
        var am = parseQty($('[data-ba="' + idx + '"]').value);
        var pc = parseQty($('[data-bp="' + idx + '"]').value);
        if (at > 0 || am > 0) payObj.bonus.push({ at: at, amount: am, pct: pc > 0 ? pc : null });
      });
      var hasPay = payObj.basic > 0 || payObj.car > 0 || payObj.bonus.length > 0;
      if (hasPay && !pcodeNow) { view.err = "اكتب كود المنطقة الأول عشان نقدر نشفر الراتب والبونص."; render(); return; }
      if (hasPay && !(window.crypto && window.crypto.subtle)) { view.err = "المتصفح مش قادر يشفر. افتح الصفحة من لينك https."; render(); return; }
      if (hasPay) payObj.bonus = payTiers(payObj);
      var touchPay = hasPay || !!pcodeNow;
      view.busy = true;
      render();
      (hasPay ? encryptPay(pcodeNow, regionId, payObj) : Promise.resolve(null)).then(function (blob) {
        if (pcodeNow) { payCodes[regionId] = pcodeNow; lsSet(K_PAYCODES, JSON.stringify(payCodes)); editPayCache[regionId] = hasPay ? payObj : {}; }
        publishRegion(regionId, targets, collect, blob, touchPay);
      }).catch(function () {
        view.busy = false;
        view.err = "مش قادر أشفر الراتب. جرّب تاني.";
        render();
      });
    });
  }

  function renderKey() {
    var html = "";
    html += '<div class="tg-region"><div class="tg-region__name">مفتاح النشر</div>' +
      '<p class="tg-muted">عشان تنشر التارجت على الموقع، محتاج مفتاح جيت هاب بتاع الشركة. بيتحفظ على الجهاز ده بس.</p></div>';
    if (view.err) html += '<p class="tg-err">' + esc(view.err) + '</p>';
    html += '<div class="tg-gate__box">' +
      '<label for="tok">المفتاح</label>' +
      '<input id="tok" class="tg-input" type="password" dir="ltr" autocomplete="off" spellcheck="false" placeholder="github_pat_…">' +
      '<button class="tg-btn tg-btn--full" id="savekey" type="button">حفظ ونشر</button>' +
      '<p class="tg-hint">لو المفتاح محفوظ عندك من صفحة تحرير الموقع، هيتقرا لوحده.</p></div>' +
      '<div class="tg-actions"><button class="tg-btn tg-btn--o" id="back" type="button">رجوع</button></div>';
    app.innerHTML = html;
    $("#back").addEventListener("click", function () {
      view.screen = "main"; view.pending = null; view.err = null; render();
    });
    $("#savekey").addEventListener("click", function () {
      var v = String($("#tok").value || "").trim();
      if (!v) { view.err = "الصق المفتاح الأول."; render(); return; }
      lsSet(TK, v);
      var p = view.pending;
      if (p) publishRegion(p.regionId, p.targets, p.collect, p.pay, p.touchPay);
      else { view.screen = "main"; render(); }
    });
  }

  /* ---------- boot ---------- */
  outBtn.addEventListener("click", function () {
    if (!window.confirm("تخرج من الحساب على الجهاز ده؟")) return;
    lsDel(K_UNLOCK);
    unlock = null;
    payState = null;
    editPayCache = {};
    view.screen = "main";
    view.tab = "home";
    view.editRegion = null;
    view.pending = null;
    view.err = null;
    render();
  });

  function devPreview() {
    var host = location.hostname;
    if (host !== "localhost" && host !== "127.0.0.1") return;
    var m = /[?&]preview=(region|manager)/.exec(location.search);
    var t = /[?&]tab=(home|entry|report)/.exec(location.search);
    var rr = /[?&]r=([a-z]+)/.exec(location.search);
    var ed = /[?&]edit=([a-z]+)/.exec(location.search);
    var pc = /[?&]paycode=([A-Za-z0-9]+)/.exec(location.search);
    if (t) view.tab = t[1];
    var rid = (rr && rr[1]) || (cfg.regions && cfg.regions.length ? cfg.regions[0].id : "");
    /* أرقام تجربة على الجهاز المحلي بس، عشان نتأكد إن النسب بتتحسب صح. */
    if (/[?&]seed=1/.test(location.search) && rid) {
      var sample = {};
      sample[rid] = {
        "1": { q: { orionil: 120, livoro: 90, toxano: 40 }, c: 250000 },
        "2": { q: { orionil: 110, kinalectin: 60 }, c: 300000 },
        "3": { q: { orionil: 90, multivit: 70 }, c: 180000 }
      };
      lsSet(K_ENTRIES, JSON.stringify(sample));
      var nm = {};
      nm[rid] = "مندوب تجربة";
      lsSet(K_NAME, JSON.stringify(nm));
    }
    if (!m) return;
    if (m[1] === "manager") {
      unlock = { role: "manager" };
      if (ed && ed[1]) {
        if (pc) { payCodes[ed[1]] = pc[1].toUpperCase(); editPayCache = {}; }
        view.editRegion = ed[1];
        view.screen = "edit";
      }
      return;
    }
    unlock = { role: "region", region: rid };
    if (pc) decryptPay(pc[1].toUpperCase(), rid, payBlob(rid)).then(function (p) { payState = p; render(); });
  }

  /* ---------- install (تثبيت) ---------- */
  (function () {
    var btn = document.getElementById("install");
    if (!btn) return;
    var standalone = (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) || window.navigator.standalone === true;
    if (standalone) { btn.hidden = true; return; }
    var evt = null;
    window.addEventListener("beforeinstallprompt", function (e) {
      e.preventDefault();
      evt = e;
      btn.hidden = false;
    });
    window.addEventListener("appinstalled", function () {
      evt = null;
      btn.hidden = true;
    });
    btn.addEventListener("click", function () {
      if (!evt) { btn.hidden = true; return; }
      var e = evt;
      evt = null;
      btn.hidden = true;
      try { e.prompt(); } catch (x) {}
      if (e.userChoice && e.userChoice.then) e.userChoice.then(function () {}, function () {});
    });
  })();

  week = 1;
  loadConfig().then(function () {
    week = currentWeek();
    view.reportMonth = defaultReportMonth();
    devPreview();
    render();
  }).catch(function () {
    app.innerHTML = '<div class="tg-gate__box"><p class="tg-err">مش قادر أحمّل بيانات التارجت. اتأكد من النت وحدّث الصفحة.</p></div>';
  });
})();
