/* Orient Cure — تارجت 2027.
   Static app, no backend. The public file (data/targets.json) carries the product
   list and the fiscal year only: every region's numbers, the collection target
   and the salary live in Firestore, where the rules let the manager read them all
   and a rep read his own document (its id is the hash of his code). No hash of
   any code ships in a public asset. */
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
  var K_REPCFG = "oc_target_repcfg_v1";   /* آخر تارجت معروف للمندوب، عشان الشاشة تفتح من غير نت */
  var K_UNLOCK_ADMIN = "oc_target_unlock_admin_v1";
  /* نفس مشروع Firebase بتاع الموقع. المفتاح عام بطبيعته. */
  var FS_KEY = "AIzaSyA-0rBoT0PoOE2qcgmddPjQ3_u4tZ2Koi0";
  var FS_URL = "https://firestore.googleapis.com/v1/projects/orient-cure-97333/databases/(default)/documents/entries";
  var REPS_URL = "https://firestore.googleapis.com/v1/projects/orient-cure-97333/databases/(default)/documents/reps";
  var REGIONS_URL = "https://firestore.googleapis.com/v1/projects/orient-cure-97333/databases/(default)/documents/regions";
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
  /* الملف العام: المنتجات والسنة المالية بس. مفيش فيه تارجت ولا تحصيل
     ولا أكواد ولا راتب — كل ده في Firestore. */
  function loadConfig() {
    return fetch(DATA_URL + "?t=" + Date.now(), { cache: "no-store" }).then(function (r) {
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r.json();
    }).then(function (j) {
      S.cfg = j || {};
      S.cfg.products = S.cfg.products || [];
      S.cfg.regions = [];
      S.cfg.targets = {};
      S.cfg.collection = {};
      S.cfg.payRegion = {};
      S.cfg.company = {};
      S.cfg.collectionCompany = {};
      return S.cfg;
    });
  }

  /* مناطق Firestore: الإدارة بس اللي بتقراها (القواعد بترفض أي حد تاني)،
     والمندوب بياخد أرقام منطقته من مستنده هو في reps. */
  function mergeRegions(docs) {
    (docs || []).forEach(function (d) {
      var id = String(d.name || "").split("/").pop();
      var f = d.fields || {};
      var name = (f.name && f.name.stringValue) || "";
      var sheet = (f.sheet && f.sheet.stringValue) || "";
      if (!id || !name) return;
      var r = regionById(id);
      if (!r) {
        r = { id: id, name: name, sheet: sheet };
        S.cfg.regions.push(r);
      }
      r.name = name;
      r.sheet = sheet;
      var t = {};
      var tf = (f.targets && f.targets.mapValue && f.targets.mapValue.fields) || {};
      Object.keys(tf).forEach(function (pid) {
        var n = Number(tf[pid].integerValue || 0);
        if (n > 0) t[pid] = n;
      });
      S.cfg.targets[id] = t;
      var cm = Number((f.collectionMonth || {}).integerValue || 0);
      var cy = Number((f.collectionYear || {}).integerValue || 0) || cm * 12;
      S.cfg.collection[id] = { month: cm, year: cy };
      /* راتب المنطقة مشفر بكود المنطقة: الإدارة بس اللي بتقراه. */
      var pf = (f.pay && f.pay.mapValue && f.pay.mapValue.fields) || {};
      S.cfg.payRegion = S.cfg.payRegion || {};
      S.cfg.payRegion[id] = (pf.iv && pf.ct)
        ? { v: 1, iv: pf.iv.stringValue, ct: pf.ct.stringValue } : null;
    });
  }

  /* تارجت الشركة (لكل منتج والتحصيل) في meta/company، وللإدارة بس. */
  function mergeCompany(fields) {
    var f = fields || {};
    var tf = (f.targets && f.targets.mapValue && f.targets.mapValue.fields) || {};
    S.cfg.company = {};
    Object.keys(tf).forEach(function (pid) {
      var n = Number(tf[pid].integerValue || 0);
      if (n > 0) S.cfg.company[pid] = n;
    });
    var cm = Number((f.collectionMonth || {}).integerValue || 0);
    var cy = Number((f.collectionYear || {}).integerValue || 0) || cm * 12;
    S.cfg.collectionCompany = { month: cm, year: cy };
  }

  function loadRegionsFromFS(authToken) {
    if (!authToken) return Promise.resolve();
    S.cfg.regions = [];
    S.cfg.targets = {};
    S.cfg.collection = {};
    S.cfg.payRegion = {};
    return fetch(REGIONS_URL + "?pageSize=300", { cache: "no-store", headers: { Authorization: "Bearer " + authToken } })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) { mergeRegions((j && j.documents) || []); })
      .catch(function () {});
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
    S.cfg.products.forEach(function (p) { s += Number((S.cfg.company || {})[p.id]) || 0; });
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
    if (e.q || e.r || Number(e.c) > 0) { e.u = new Date().toISOString(); a[regionId][String(w)] = e; }
    else delete a[regionId][String(w)];
    lsSet(K_ENTRIES, JSON.stringify(a));
    syncWeek(regionId, w);
  }
  /* المرتجع بيتسجل في نفس مستند الأسبوع، في خريطة لوحدها (r) منفصلة عن
     المبيعات (q). */
  function setReturns(regionId, w, pid, v) {
    var a = allEntries();
    a[regionId] = a[regionId] || {};
    var e = a[regionId][String(w)] || {};
    e.r = e.r || {};
    if (v > 0) e.r[pid] = v; else delete e.r[pid];
    if (!Object.keys(e.r).length) delete e.r;
    if (e.q || e.r || Number(e.c) > 0) { e.u = new Date().toISOString(); a[regionId][String(w)] = e; }
    else delete a[regionId][String(w)];
    lsSet(K_ENTRIES, JSON.stringify(a));
    syncWeek(regionId, w);
  }
  function setCollected(regionId, w, v) {
    var a = allEntries();
    a[regionId] = a[regionId] || {};
    var e = a[regionId][String(w)] || {};
    if (v > 0) e.c = v; else delete e.c;
    if (e.q || e.r || Number(e.c) > 0) { e.u = new Date().toISOString(); a[regionId][String(w)] = e; }
    else delete a[regionId][String(w)];
    lsSet(K_ENTRIES, JSON.stringify(a));
    syncWeek(regionId, w);
  }
  /* بيجيب أسابيع الشهر الأخير من Firestore ويدمجها مع اللي على الجهاز.
     اللي أحدث بيكسب، عشان لو المدير سجل حاجة للمندوب تظهر عنده. */
  function pullRemote(repId, region) {
    if (!navigator.onLine || !FS_URL) return Promise.resolve();
    var w1 = currentWeek(), w0 = Math.max(1, w1 - 5), jobs = [];
    for (var w = w0; w <= w1; w++) jobs.push(w);
    return Promise.all(jobs.map(function (w) {
      return fetch(FS_URL + "/" + repId + "_" + w + "?key=" + FS_KEY, { cache: "no-store" })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (d) {
          if (!d || !d.fields) return;
          var f = d.fields;
          var u = (f.updated && f.updated.timestampValue) || "";
          var q = {}, qf = (f.q && f.q.mapValue && f.q.mapValue.fields) || {};
          for (var pid in qf) { var n = Number(qf[pid].integerValue || 0); if (n > 0) q[pid] = n; }
          var rr = {}, rf2 = (f.r && f.r.mapValue && f.r.mapValue.fields) || {};
          for (var rpid in rf2) { var rn2 = Number(rf2[rpid].integerValue || 0); if (rn2 > 0) rr[rpid] = rn2; }
          var c = Number((f.c && f.c.integerValue) || 0);
          var a = allEntries();
          a[region] = a[region] || {};
          var cur = a[region][String(w)];
          if (cur && cur.u && u && cur.u >= u) return;
          var e = {};
          if (Object.keys(q).length) e.q = q;
          if (Object.keys(rr).length) e.r = rr;
          if (c > 0) e.c = c;
          if (!e.q && !e.c && !e.r) return;
          e.u = u || new Date().toISOString();
          a[region][String(w)] = e;
          lsSet(K_ENTRIES, JSON.stringify(a));
        })
        .catch(function () {});
    }));
  }
  /* شهري: مصفوفة 12 شهر فيها كمية كل منتج والفلوس المحصّلة */
  function agg(regionId) { return aggFrom(allEntries(), regionId); }
  function aggFrom(store, regionId) {
    var a = (store || {})[regionId] || {};
    var months = [];
    for (var i = 0; i < 12; i++) months.push({ qty: {}, ret: {}, money: 0 });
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
      /* المرتجع بيتخصم من المبيعات: الصافي هو اللي بيتحسب في النسب. */
      var r = e.r || {};
      for (var rid in r) {
        if (!r.hasOwnProperty(rid)) continue;
        var rv = Number(r[rid]) || 0;
        if (rv <= 0) continue;
        if (rid.slice(-4) === ":alt") {
          var rbase = rid.slice(0, -4);
          months[m].qty[rbase] = (months[m].qty[rbase] || 0) - rv * altFactor(rbase);
          months[m].ret[rbase] = (months[m].ret[rbase] || 0) + rv * altFactor(rbase);
        } else {
          months[m].qty[rid] = (months[m].qty[rid] || 0) - rv;
          months[m].ret[rid] = (months[m].ret[rid] || 0) + rv;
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

  /* أرقام أسبوع واحد بس للمنطقة: كميات المنتجات والمحصّل في الأسبوع ده. */
  function weekAggFrom(store, regionId, w) {
    var e = (((store || {})[regionId] || {})[String(w)]) || {};
    var qty = {};
    var q = e.q || {};
    for (var pid in q) {
      if (!q.hasOwnProperty(pid)) continue;
      var val = Number(q[pid]) || 0;
      if (pid.slice(-4) === ":alt") {
        var base = pid.slice(0, -4);
        qty[base] = (qty[base] || 0) + val * altFactor(base);
      } else {
        qty[pid] = (qty[pid] || 0) + val;
      }
    }
    var r = e.r || {};
    for (var rp in r) {
      if (!r.hasOwnProperty(rp)) continue;
      var rval = Number(r[rp]) || 0;
      if (rval <= 0) continue;
      if (rp.slice(-4) === ":alt") {
        var rb = rp.slice(0, -4);
        qty[rb] = (qty[rb] || 0) - rval * altFactor(rb);
      } else {
        qty[rp] = (qty[rp] || 0) - rval;
      }
    }
    return { qty: qty, money: Number(e.c) || 0 };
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
    else list.sort(function (a, b) {
      return (Number((S.cfg.company || {})[b.id]) || 0) - (Number((S.cfg.company || {})[a.id]) || 0);
    });
    return list;
  }

  /* ---------- المزامنة مع Firestore ----------
     كل أسبوع بيتخزن مستند واحد باسم "<المنطقة>_<رقم الأسبوع>"، فالكتابة
     المتكررة بتستبدل نفس المستند ومستحيل تتكرر. لو مفيش نت، المستند بيفضل
     في قائمة الانتظار على الجهاز وبيتبعت أول ما النت يرجع. */
  function fsFields(q, c, regionId, w, r) {
    var f = {};
    for (var k in q) {
      if (!q.hasOwnProperty(k)) continue;
      var n = Math.round(Number(q[k]) || 0);
      if (n > 0) f[k] = { integerValue: String(n) };
    }
    var rf = {};
    for (var rk in (r || {})) {
      if (!(r || {}).hasOwnProperty(rk)) continue;
      var rn = Math.round(Number(r[rk]) || 0);
      if (rn > 0) rf[rk] = { integerValue: String(rn) };
    }
    return {
      fields: {
        region: { stringValue: regionId },
        week: { integerValue: String(w) },
        c: { integerValue: String(Math.round(Number(c) || 0)) },
        q: { mapValue: { fields: f } },
        r: { mapValue: { fields: rf } },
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
      body: JSON.stringify(fsFields(e.q || {}, e.c, regionId, w, e.r || {}))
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
  /* كل نوع جلسة ليه مفتاحه: جلسة المندوب وجودها مابيمسحش جلسة الإدارة
     والعكس، وكل واحدة بتفضل على الجهاز لحد ما صاحبها يدوس «خروج». */
  function unlockKeyFor(role) { return role === "manager" ? K_UNLOCK_ADMIN : K_UNLOCK; }
  function loadUnlock() {
    var rep = null, mgr = null;
    try { rep = JSON.parse(lsGet(K_UNLOCK) || "null"); } catch (e) { rep = null; }
    try { mgr = JSON.parse(lsGet(K_UNLOCK_ADMIN) || "null"); } catch (e) { mgr = null; }
    /* ترحيل: الجلسة القديمة كانت بتتكتب في مفتاح الإدارة مهما كان نوعها. */
    if (mgr && mgr.role === "region") {
      if (!rep) { rep = mgr; lsSet(K_UNLOCK, JSON.stringify(mgr)); }
      lsDel(K_UNLOCK_ADMIN);
      mgr = null;
    }
    if (rep && rep.role !== "region") rep = null;
    if (mgr && mgr.role !== "manager") mgr = null;
    var all = [];
    if (rep) all.push(rep);
    if (mgr) all.push(mgr);
    if (!all.length) return null;
    /* اللي دخل آخر مرة هو اللي بيفتح. ولو مفيش وقت مسجل، المندوب الأول. */
    all.sort(function (x, y) { return (Number(y.ts) || 0) - (Number(x.ts) || 0); });
    return all[0];
  }
  function setUnlock(u) {
    unlock = u;
    payState = null;
    u.ts = Date.now();
    lsSet(unlockKeyFor(u.role), JSON.stringify(u));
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
  function payTiers(p) {
    return ((p && p.bonus) || []).filter(function (t) { return Number(t.at) > 0; })
      .sort(function (a, b) { return Number(a.at) - Number(b.at); });
  }
  /* جملة البونص في الرسالة اليومية، على أرقام المندوب نفسه. */
  function paySentence(collected) {
    var p = payState;
    if (!p) {
      if (unlock && unlock.region === AGREE_REGION) {
        return "نسبتك على اتفاق الشركة: 10% لتحصيل لحد 12 مليون، 15% بعد كده وانت أقل من 80% من المبيعات، و20% عند 80% — من صافي الربح بعد مصاريف الشركة والزكاة.";
      }
      return "";
    }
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

  /* صفحة المندوبين بتقبل أكواد المناطق بس. كود الإدارة بيترفض هنا،
     وصفحة الإدارة (admin.js) هي الوحيدة اللي بتعرف كود الإدارة. */
  function tryUnlock(code) {
    var c = String(code || "").trim().toUpperCase().replace(/\s+/g, "");
    if (!c) { S.view.err = "اكتب الكود الأول."; render(); return; }
    S.view.err = null;
    if (ADMIN && ADMIN.tryUnlock) { ADMIN.tryUnlock(c); return; }
    unlockRep(c);
  }
  /* كود المندوب: بنجيب مستنده من Firestore بهاش الكود. */
  /* أرقام المنطقة بتيجي من مستند المندوب: نسخة من تارجت منطقته وتحصيلها
     اتحطت في المستند وقت ما الإدارة تحفظ المنطقة. كده المندوب مش محتاج
     يقرا مجموع المناطق ولا أي حاجة تانية. */
  function repCfgCache() {
    try { return JSON.parse(lsGet(K_REPCFG) || "{}") || {}; } catch (e) { return {}; }
  }
  /* أول ما الصفحة تفتح من غير نت أو قبل ما Firestore يرد: بنفتح الشاشة
     بآخر تارجت معروف للمندوب من الجهاز بدل ما تفضل على شاشة الكود. */
  function hydrateRepCfg(u) {
    if (!u || u.role !== "region") return false;
    var c = repCfgCache()[u.region];
    if (!c) return false;
    S.cfg.regions = [{ id: u.region, name: c.name || u.regionName || u.region, sheet: "" }];
    S.cfg.targets = {};
    S.cfg.targets[u.region] = c.targets || {};
    S.cfg.collection = {};
    S.cfg.collection[u.region] = c.collection || { month: 0, year: 0 };
    return true;
  }
  function applyRepCfg(f, region) {
    var cfgF = (f.cfg && f.cfg.mapValue && f.cfg.mapValue.fields) || {};
    var t = {};
    var tf = (cfgF.targets && cfgF.targets.mapValue && cfgF.targets.mapValue.fields) || {};
    Object.keys(tf).forEach(function (pid) {
      var n = Number(tf[pid].integerValue || 0);
      if (n > 0) t[pid] = n;
    });
    var cm = Number((cfgF.collectionMonth || {}).integerValue || 0);
    var cy = Number((cfgF.collectionYear || {}).integerValue || 0) || cm * 12;
    var regionName = (f.regionName && f.regionName.stringValue) || region;
    S.cfg.regions = [{ id: region, name: regionName, sheet: "" }];
    S.cfg.targets = {};
    S.cfg.targets[region] = t;
    S.cfg.collection = {};
    S.cfg.collection[region] = { month: cm, year: cy };
    try {
      var cc = repCfgCache();
      cc[region] = { name: regionName, targets: t, collection: { month: cm, year: cy } };
      lsSet(K_REPCFG, JSON.stringify(cc));
    } catch (e) {}
    /* بنحدّث اسم المنطقة في الجلسة عشان الشاشة تفتح بيه من غير ما نسأل. */
    if (unlock && unlock.role === "region" && unlock.region === region && unlock.regionName !== regionName) {
      unlock.regionName = regionName;
      try { lsSet(unlockKeyFor("region"), JSON.stringify(unlock)); } catch (e2) {}
    }
  }
  function repPayBlob(f) {
    var payMap = f.pay && f.pay.mapValue && f.pay.mapValue.fields;
    return (payMap && payMap.iv && payMap.ct)
      ? { v: 1, iv: payMap.iv.stringValue, ct: payMap.ct.stringValue } : null;
  }
  /* راتب قديم اتسجل على المنطقة قبل ما الراتب يبقى لكل مندوب. النسخة دي
     بتتحط على مستند المندوب وقت النقل، وبتتفك بكوده هو — زي الأول بالظبط. */
  function repLegacyPay(f) {
    var m = f.payLegacy && f.payLegacy.mapValue && f.payLegacy.mapValue.fields;
    return (m && m.iv && m.ct)
      ? { v: 1, iv: m.iv.stringValue, ct: m.ct.stringValue } : null;
  }

  /* كود المندوب: بنحسب هاشه وبنقرا مستنده من reps. اسم المستند هو الهاش نفسه،
     فمفيش أي هاش لأي كود في الملف العام. */
  function unlockRep(c) {
    if (!(window.crypto && window.crypto.subtle)) {
      S.view.err = "المتصفح مش قادر يتحقق من الكود. افتح الصفحة من لينك https.";
      render();
      return;
    }
    sha256hex("oc-target-rep:" + c).then(function (repId) {
      return fetch(REPS_URL + "/" + repId, { cache: "no-store" })
        .then(function (r) {
          if (!r.ok) throw new Error("bad");
          return r.json().then(function (d) { return { repId: repId, doc: d }; });
        });
    }).then(function (x) {
      var f = (x.doc && x.doc.fields) || {};
      var region = (f.region && f.region.stringValue) || "";
      var name = (f.name && f.name.stringValue) || "";
      if (f.active && f.active.booleanValue === false) throw new Error("off");
      if (!region) throw new Error("bad");
      applyRepCfg(f, region);
      REP_ID = x.repId;
      lsSet(CODE_KEY + region, c);
      lsDel(WKEY_KEY + region);
      if (name) {
        try {
          var nm = JSON.parse(lsGet(K_NAME) || "{}") || {};
          if (!nm[region]) { nm[region] = name; lsSet(K_NAME, JSON.stringify(nm)); }
        } catch (e2) {}
      }
      setUnlock({ role: "region", region: region, rep: x.repId, name: name, regionName: (S.cfg.regions[0] || {}).name || region });
      pushSync(region);
      pullRemote(x.repId, region).then(function () { render(); });
      decryptPay(c, x.repId, repPayBlob(f)).then(function (p) {
        if (p) { payState = p; render(); return; }
        decryptPay(c, region, repLegacyPay(f)).then(function (q) { payState = q; render(); });
      });
    }).catch(function (e) {
      S.view.err = (e && e.message === "off") ? "الكود ده متوقف. كلّم الإدارة." : "الكود مش مظبوط. راجعه مع الإدارة.";
      render();
    });
  }

  /* أول ما الصفحة تفتح بكود محفوظ: بنجيب مستند المندوب تاني عشان ناخد
     أحدث نسخة من تارجت منطقته والراتب. */
  function refreshRep() {
    if (!REP_ID) return Promise.resolve();
    return fetch(REPS_URL + "/" + REP_ID, { cache: "no-store" })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) {
        if (!d) return;
        var f = d.fields || {};
        if (f.active && f.active.booleanValue === false) return;
        var region = (f.region && f.region.stringValue) || (unlock && unlock.region) || "";
        if (!region) return;
        applyRepCfg(f, region);
        var code = lsGet(CODE_KEY + region);
        if (code) {
          decryptPay(code, REP_ID, repPayBlob(f)).then(function (p) {
            if (p) { payState = p; render(); return; }
            decryptPay(code, region, repLegacyPay(f)).then(function (q) { payState = q; render(); });
          });
        }
        render();
      }).catch(function () {});
  }

  /* التنبيهات بتتسجل في target-subs، والمنطقة بتتكتب على المستند أول ما
     نعرفها. لو التنبيهات مش مفعّلة، الدالة دي مابتعملش حاجة. */
  function pushSync(regionId) {
    try {
      if (window.OCPush && window.OCPush.syncRegion) window.OCPush.syncRegion(regionId || "");
    } catch (e) {}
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
    L.push("تقرير " + region.name + " — " + mLabel(m));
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

  /* رسايل النهارده: أربع مرات في اليوم (٩ الصبح، ١ الضهر، ٥ العصر، ٩ بالليل)،
     والرسالة اللي بتوصل بتفضل ظاهرة جوه التطبيق مش بس إشعار. */
  function msgSlot() { return hourNow() >= 13 ? 1 : 0; }
  function msgSlotLabel() {
    var h = hourNow();
    if (h < 13) return "9 الصبح";
    if (h < 17) return "1 الضهر";
    if (h < 21) return "5 العصر";
    return "9 بالليل";
  }
  var MSG_SCHEDULE = "الرسايل بتيجي 9 الصبح و1 الضهر و5 العصر و9 بالليل، السبت–الخميس.";
  function dailyText(regionId, months, cm, slot) {
    slot = slot ? 1 : 0;
    var total = regionTotal(regionId);
    var ct = collectTarget(regionId);
    var name = repName(regionId);
    var label = mLabel(cm);
    var hello = name ? (slot ? "مساء الخير يا " + name + "." : "صباح الخير يا " + name + ".") : (slot ? "مساء الخير." : "صباح الخير.");
    if (total <= 0) return hello + " تارجت منطقتك لسه مش متحدد. كلّم الإدارة عشان تعرف تارجتك.";
    var sold = monthQtyAll(months, cm);
    var mt = total / 12;
    var p = pct(sold, mt);
    var left = Math.max(0, Math.round(mt - sold));
    var days = daysLeftInMonth(cm);
    var perDay = days > 0 ? Math.ceil(left / days) : left;
    var cp = pct(months[cm].money, ct.month);
    var tail = NUDGES[Math.floor(todayUTC() / DAY) % NUDGES.length];
    var pl = paySentence(months[cm].money);
    if (p !== null && p >= 100) {
      return hello + " عدّيت تارجت " + label + " — " + pctText(p) + ". فاضل " + days + " يوم في الشهر، وكل وحدة زيادة بتحسب." + (pl ? " " + pl : "");
    }
    var expected = (mt * dayOfMonth()) / monthLen(cm);
    var diff = Math.round(sold - expected);
    var line = label + ": " + pctText(p) + " من التارجت، فاضل " + fmt(left) + " وحدة في " + days + " يوم";
    if (days > 0 && left > 0) line += " — يعني " + fmt(perDay) + " وحدة كل يوم.";
    else line += ".";
    if (diff < -0.5) line += " أنت متأخر عن وتيرة الشهر بـ " + fmt(Math.abs(diff)) + " وحدة.";
    else if (diff > 0.5) line += " أنت سابق وتيرة الشهر بـ " + fmt(diff) + " وحدة، كمّل.";
    if (ct.month > 0) line += " التحصيل " + pctText(cp) + " من تارجت الشهر.";
    if (slot && pl) return hello + " " + pl + " " + line + " " + tail;
    return hello + " " + line + (pl ? " " + pl : "") + " " + tail;
  }

  /* اتفاق النسبة (صفحة الشركة في ملف التارجت 2027): 10% لتحصيل لحد 12 مليون
     للشركة كلها، 15% لتحصيل من 12 مليون وانت أقل من 80% من إجمالي المبيعات،
     20% عند 80% من إجمالي المبيعات. كلها من صافي الربح بعد مصاريف الشركة والزكاة.
     ده راتب منطقة الفيوم وبني سويف وراتب تارجت الشركة (كلامه هو). */
  var AGREE_REGION = "fayoum";
  var PCT_AGREE = {
    upTo: 12000000,
    sales: 80,
    bands: [
      { pct: 10, cond: "تحصيل لحد 12 مليون" },
      { pct: 15, cond: "تحصيل من 12 مليون وانت أقل من 80% من المبيعات" },
      { pct: 20, cond: "عند 80% من إجمالي المبيعات" }
    ],
    note: "النسبة على الشركة كلها، من صافي الربح بعد مصاريف الشركة والزكاة."
  };
  function agreeBarHtml(months, cm) {
    var collected = Number(months[cm].money) || 0;
    var fill = Math.min(100, (collected / PCT_AGREE.upTo) * 100);
    var band = collected >= PCT_AGREE.upTo ? 1 : 0;
    var h = '<div class="tg-bonus">';
    h += '<div class="tg-bonus__k">' + ic("percent", 13) + ' طريقك للنسبة · ' + mLabel(cm) + '</div>';
    h += '<p class="tg-bonus__sal">' + esc(PCT_AGREE.note) + '</p>';
    h += '<div class="tg-bonus__top"><b>' + money(collected) + '</b><span>من ' + money(PCT_AGREE.upTo) + '</span></div>';
    h += '<div class="tg-bonus__bar"><i style="width:' + fill.toFixed(1) + '%"></i></div>';
    h += '<div class="tg-agree">';
    PCT_AGREE.bands.forEach(function (b, i) {
      var on = i === band;
      h += '<span class="tg-agree__i' + (on ? " is-on" : "") + '"><b>' + b.pct + '%</b><small>' + esc(b.cond) + '</small></span>';
    });
    h += '</div>';
    h += '</div>';
    return h;
  }

  /* شريط البونص على الرئيسية، زي شريط مساحة الموبايل: بيمتلئ بالتحصيل لحد
     أول شريحة، وبعدها التانية، وهكذا. الأرقام من راتب المنطقة المسجل نفسه،
     ولو مفيش راتب متسجل مفيش شريط خالص. */
  function bonusBarHtml(months, cm) {
    var p = payState;
    /* اتفاق النسبة لمنطقة الفيوم وبني سويف بس. لو راتب المنطقة لسه مجاش
       (أول فتحة أو من غير نت) مانعرضش اتفاق حد تاني مكانه. */
    if (!p) {
      if (unlock && unlock.region === AGREE_REGION) return agreeBarHtml(months, cm);
      return "";
    }
    var tiers = payTiers(p);
    if (!tiers.length) return "";
    var collected = Number(months[cm].money) || 0;
    var top = Number(tiers[tiers.length - 1].at) || 0;
    if (top <= 0) return "";
    var fill = Math.min(100, (collected / top) * 100);
    var hit = 0;
    tiers.forEach(function (t) { if (collected >= Number(t.at)) hit++; });
    var next = tiers[hit] || null;
    var left = next ? Math.max(0, Number(next.at) - collected) : 0;
    var h = '<div class="tg-bonus">';
    h += '<div class="tg-bonus__k">' + ic("wallet", 13) + ' طريقك للبونص · ' + mLabel(cm) + '</div>';
    var sal = [];
    if (Number(p.basic) > 0) sal.push("راتبك " + money(p.basic));
    if (Number(p.car) > 0) sal.push("مواصلات " + money(p.car));
    if (sal.length) h += '<p class="tg-bonus__sal">' + esc(sal.join(" · ")) + '</p>';
    h += '<div class="tg-bonus__top"><b>' + money(collected) + '</b><span>من ' + money(top) + '</span></div>';
    h += '<div class="tg-bonus__bar"><i style="width:' + fill.toFixed(1) + '%"></i>';
    var acc = 0;
    tiers.forEach(function (t, i) {
      acc = (Number(t.at) / top) * 100;
      if (i < tiers.length - 1) h += '<span class="tg-bonus__div" style="inset-inline-start:' + acc.toFixed(1) + '%"></span>' +
        '<span class="tg-bonus__tick" style="inset-inline-start:' + acc.toFixed(1) + '%"></span>';
    });
    h += '</div>';
    h += '<div class="tg-bonus__leg">';
    tiers.forEach(function (t, i) {
      var prevAt = i ? Number(tiers[i - 1].at) : 0;
      var w = ((Number(t.at) - prevAt) / top) * 100;
      var cls = collected >= Number(t.at) ? " is-hit" : (next && Number(next.at) === Number(t.at) ? " is-next" : "");
      h += '<span class="tg-bonus__seg' + cls + '" style="width:' + w.toFixed(1) + '%">' +
        '<b>' + fmt(Number(t.at) / 1000) + ' ألف</b><small>' + fmt(t.amount) + '</small></span>';
    });
    h += '</div>';
    if (next) {
      h += '<p class="tg-bonus__n">فاضل ' + money(left) + ' تحصيل وتوصل شريحة ' + money(next.at) + ' — البونص بتاعها ' + money(next.amount) + '.</p>';
    } else {
      h += '<p class="tg-bonus__n">وصلت أعلى شريحة: ' + money(tiers[tiers.length - 1].amount) + ' بونص. حافظ على التحصيل لحد آخر الشهر.</p>';
    }
    h += '</div>';
    return h;
  }

  function weekCardHtml(regionId) {
    var e = weekEntry(regionId, week);
    var q = weekQtyTotal(regionId, week);
    var c = e && e.c ? Number(e.c) : 0;
    var logged = q > 0 || c > 0;
    var h = '<div class="tg-msg">';
    h += '<div class="tg-msg__k">' + ic("calendar", 13) + ' ' + (weeklyReady() ? "تقرير الأسبوع جاهز" : "تقرير الأسبوع") + ' · الأسبوع ' + week + " · " + weekRange(week) + "</div>";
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
    /* تطبيق واحد بقى: كود الإدارة وكود المندوب بيفتحوا من نفس الشاشة. */
    document.body.classList.toggle("tg-gate-on", !unlock);
    outBtn.hidden = !unlock;
    if (!S.cfg) return;
    if (!unlock) return renderGate();
    if (unlock.role === "manager") return ADMIN.render();
    return renderRep(unlock.region);
  }

  function renderGate() {
    var g = { h: "تارجت أورينت كيور", s: "اكتب الكود اللي جالك من الإدارة. كود الإدارة بيفتح لوحة الإدارة، وكود المندوب بيفتح أرقامه هو بس.", l: "كود الدخول", n: "الكود بيتحفظ على الجهاز ده بس، ومش بيتبعت لحد." };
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

  /* ---------- أيقونات صغيرة ----------
     نفس ستايل أيقونات الموقع: خط رفيع، من غير تعبئة، وبتاخد لون النص. */
  var ICONS = {
    home: '<path d="M4 10.5 12 4l8 6.5"/><path d="M6 10v9h12v-9"/><path d="M10 19v-5h4v5"/>',
    box: '<path d="M12 3.4 20 7.2v9.6L12 20.6 4 16.8V7.2z"/><path d="M4 7.2 12 11l8-3.8M12 11v9.6"/>',
    money: '<rect x="3" y="7" width="18" height="10" rx="2"/><circle cx="12" cy="12" r="2.3"/><path d="M6.4 10.2v3.6M17.6 10.2v3.6"/>',
    target: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3.6"/>',
    chart: '<path d="M4 19h16"/><path d="M7.5 19v-5.5M12 19v-9M16.5 19v-3.5"/>',
    doc: '<path d="M7 3.5h7l4 4V20.5H7z"/><path d="M14 3.5V8h4"/><path d="M9.6 12.5h5.2M9.6 16h3.6"/>',
    calendar: '<rect x="3.5" y="5.5" width="17" height="15" rx="2"/><path d="M3.5 10h17M8 3.5v4M16 3.5v4"/>',
    person: '<circle cx="12" cy="8.5" r="3.2"/><path d="M5.5 20c.9-3.4 3.4-5 6.5-5s5.6 1.6 6.5 5"/>',
    pin: '<path d="M12 21s6.5-6 6.5-11a6.5 6.5 0 1 0-13 0C5.5 15 12 21 12 21z"/><circle cx="12" cy="10" r="2.3"/>',
    key: '<circle cx="8.2" cy="12" r="3.4"/><path d="M11.6 12H20M17 12v3M14.4 12v2.4"/>',
    clipboard: '<rect x="5.5" y="5" width="13" height="15.5" rx="2"/><path d="M9 5V3.6h6V5"/><path d="M9 11h6M9 15h4"/>',
    pencil: '<path d="M4.5 19.5h4L19 9a2.1 2.1 0 0 0-3-3L5.5 16.5z"/><path d="M14.4 7.6 16.9 10"/>',
    wallet: '<rect x="3.5" y="6.5" width="17" height="12" rx="2.5"/><path d="M3.5 10.2h17"/><circle cx="16.8" cy="14.4" r="1.1"/>',
    car: '<path d="M4 16.6h16"/><path d="M5.6 16.6v-2.1l1.8-4.1h9.2l1.8 4.1v2.1"/><circle cx="8.2" cy="17.8" r="1.3"/><circle cx="15.8" cy="17.8" r="1.3"/>',
    split: '<path d="M12 4v5.5"/><path d="M12 9.5 6.5 15M12 9.5 17.5 15"/><path d="M4.2 18.5h4.6M15.2 18.5h4.6"/>',
    percent: '<path d="M6.5 18 17.5 6"/><circle cx="7.6" cy="7.6" r="2"/><circle cx="16.4" cy="16.4" r="2"/>',
    undo: '<path d="M9.5 5 4 10l5.5 5"/><path d="M4 10h9.5a6 6 0 0 1 0 12H8"/>'
  };
  function ic(name, size) {
    var p = ICONS[name];
    if (!p) return "";
    var d = size || 15;
    return '<svg class="tg-ic" viewBox="0 0 24 24" width="' + d + '" height="' + d + '" fill="none" stroke="currentColor" ' +
      'stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + p + '</svg>';
  }

  function tabs(active) {
    var items = [["home", "الرئيسية", "home"], ["entry", "الإدخال", "pencil"], ["returns", "مرتجع", "undo"], ["report", "التقرير", "chart"]];
    var h = '<div class="tg-tabs" role="tablist">';
    items.forEach(function (it) {
      h += '<button class="tg-tab' + (active === it[0] ? " is-on" : "") + '" type="button" data-tab="' + it[0] + '">' +
        ic(it[2], 14) + " " + it[1] + "</button>";
    });
    return h + "</div>";
  }

  function box(k, p, sub, tone, id, iconName) {
    return '<div class="tg-box"><span class="tg-box__k">' + ic(iconName || "") + esc(k) + '</span>' +
      '<strong class="tg-box__v tg-box__v--' + tone + '"' + (id ? ' id="' + id + '"' : "") + '>' + pctText(p) + '</strong>' +
      '<span class="tg-box__s">' + esc(sub) + '</span>' +
      '<span class="tg-bar"><i style="width:' + barW(p) + '%"></i></span></div>';
  }

  function renderRep(regionId) {
    var region = regionById(regionId);
    if (!region) {
      /* المنطقة لسه مجتش من السحابة: بنعرض اللي معانا من الجهاز بدل ما الشاشة تقع. */
      var known = repCfgCache()[regionId];
      region = { id: regionId, name: (known && known.name) || (unlock && unlock.regionName) || "" };
      if (!known) {
        app.innerHTML = '<div class="tg-region"><div class="tg-region__name">' + esc(region.name || "تارجت أورينت كيور") + '</div></div>' +
          '<p class="tg-hint">بنجيب أرقام المنطقة من السحابة…</p>';
        return;
      }
    }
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
      /* شريط البونص أول حاجة في الرئيسية، قبل الرسالة. */
      html += bonusBarHtml(months, cm);
      /* الرسالة بتفضل ظاهرة في التطبيق طول اليوم، مش بس وقت ما الإشعار بيوصل. */
      if (!isFriday() && hourNow() >= 9) {
        var mslot = msgSlot();
        html += '<div class="tg-msg">' +
          '<div class="tg-msg__k">' + ic("calendar", 13) + ' رسالة النهارده · ' + msgSlotLabel() + '</div>' +
          '<p class="tg-msg__t">' + esc(dailyText(regionId, months, cm, mslot)) + '</p>' +
          '<p class="tg-msg__n">' + MSG_SCHEDULE + '</p>' +
        '</div>';
      } else if (!isFriday()) {
        html += '<div class="tg-msg"><div class="tg-msg__k">رسالة النهارده</div>' +
          '<p class="tg-msg__n">' + MSG_SCHEDULE + '</p></div>';
      }
    }

    if (total <= 0 && ct.month <= 0) {
      html += '<div class="tg-note"><b>تارجت المنطقة لسه مش متحدد.</b> الإدارة لسه محطتش كميات ولا تحصيل للمنطقة دي. اللي بتدخله بيتحفظ على جهازك، والنسب هتظهر أول ما التارجت يتحدد.</div>';
    }

    if (S.view.tab === "home") {
      html += '<h2 class="tg-h2">' + ic("chart") + ' مبيعات ' + mLabel(cm) + ' ومن أول السنة</h2>';
      html += '<div class="tg-big">' +
        box("مبيعات " + mLabel(cm), mSales, total > 0 ? fmt(monthQtyAll(months, cm)) + " من " + fmt(total / 12) + " وحدة" : "التارجت مش متحدد", "done", "b-ms", "box") +
        box("مبيعات من أول السنة", ySales, total > 0 ? fmt(ytdQtyAll(months, cm)) + " من " + fmt(total) + " وحدة" : "التارجت مش متحدد", "done", "b-ys", "chart") +
      "</div>";
      html += '<div class="tg-big">' +
        box("تحصيل " + mLabel(cm), mColl, ct.month > 0 ? fmt(Math.round(months[cm].money)) + " من " + money(ct.month) : "التارجت مش متحدد", "left", "b-mc", "money") +
        box("تحصيل من أول السنة", yColl, ct.year > 0 ? fmt(Math.round(ytdMoney(months, cm))) + " من " + money(ct.year) : "التارجت مش متحدد", "left", "b-yc", "wallet") +
      "</div>";
      html += '<p class="tg-hint">النسبة دي من تارجت الفترة: تارجت الشهر = تارجت السنة ÷ 12. السنة المالية من 1 ديسمبر 2026 لـ 30 نوفمبر 2027.</p>';

      html += '<h2 class="tg-h2">' + ic("box") + ' المنتجات — ' + mLabel(cm) + '</h2><div class="tg-list">';
      sortedProducts(regionId).forEach(function (p) {
        var t = targetOf(regionId, p.id);
        var mp = pct(monthQty(months, cm, p.id), t / 12);
        var yp = pct(ytdQty(months, cm, p.id), t);
        html += '<div class="tg-p">' +
          '<div class="tg-p__top"><b>' + ic("box") + ' ' + esc(p.name) + '</b><span>' + esc(p.unit) + '</span>' +
            '<strong class="tg-p__pct">' + pctText(mp) + '</strong></div>' +
          '<span class="tg-bar"><i style="width:' + barW(mp) + '%"></i></span>' +
          '<div class="tg-p__sub">من أول السنة <b>' + pctText(yp) + '</b>' +
            (t > 0 ? ' · اتباع ' + fmt(monthQty(months, cm, p.id)) + ' من ' + fmt(t / 12) + ' ' + esc(p.unit) : '') +
          '</div></div>';
      });
      html += "</div>";
    }

    if (S.view.tab === "entry") {
      html += '<h2 class="tg-h2">' + ic("pencil") + ' إدخال الأسبوع</h2>';
      html += '<div class="tg-week">' +
        '<button class="tg-week__btn" id="wprev" type="button"' + (week <= 1 ? " disabled" : "") + ' aria-label="الأسبوع اللي قبله">›</button>' +
        '<div class="tg-week__mid"><b>' + ic("calendar", 14) + ' الأسبوع ' + week + '</b><span>' + weekRange(week) + '</span></div>' +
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
            '<div class="tg-p__top"><b>' + ic("box") + ' ' + esc(p.name) + '</b><span>' + esc(p.unit) + '</span></div>' +
            (t > 0 ? '<div class="tg-p__sub">تارجت الشهر ' + fmt(t / 12) + ' ' + esc(p.unit) + (alt ? ' · العبوتين بيتجمعوا باللتر' : '') + '</div>' : '<div class="tg-p__sub">التارجت مش متحدد</div>') +
          '</div>' + field +
        "</div></div>";
      });
      html += "</div>";

      var ce = weekEntry(regionId, week);
      var curC = ce && ce.c ? ce.c : "";
      html += '<h2 class="tg-h2">' + ic("money") + ' التحصيل</h2>' +
        '<div class="tg-p"><div class="tg-inrow">' +
        '<div class="tg-inrow__t"><div class="tg-p__top"><b>' + ic("money") + ' المحصّل الأسبوع ده</b><span>جنيه</span></div>' +
        (ct.month > 0 ? '<div class="tg-p__sub">تارجت الشهر ' + money(ct.month) + '</div>' : '<div class="tg-p__sub">التارجت مش متحدد</div>') +
        '</div>' +
        '<input class="tg-input tg-input--num" type="text" inputmode="decimal" dir="ltr" id="collected" value="' + (curC || "") + '" placeholder="0" aria-label="المحصّل الأسبوع ده"></div></div>';
      html += '<p class="tg-hint">التحصيل منفصل عن المنتجات: بتكتب اللي اتحصّل في الأسبوع، والنسبة بتتحسب على تارجت تحصيل المنطقة.</p>';

      html += '<div class="tg-actions"><button class="tg-btn tg-btn--o" id="share" type="button">شارك ملخص الأسبوع</button></div>';
      html += '<p class="tg-hint">كل رقم بتكتبه بيتحفظ على جهازك على طول، من غير زرار حفظ، وبيتبعت للإدارة أوتوماتيك أول ما النت يشتغل.</p>';
    }

    if (S.view.tab === "returns") {
      var re = weekEntry(regionId, week) || {};
      html += '<h2 class="tg-h2">' + ic("undo") + ' مرتجع الأسبوع</h2>';
      html += '<div class="tg-week">' +
        '<button class="tg-week__btn" id="wprev" type="button"' + (week <= 1 ? " disabled" : "") + ' aria-label="الأسبوع اللي قبله">›</button>' +
        '<div class="tg-week__mid"><b>' + ic("calendar", 14) + ' الأسبوع ' + week + '</b><span>' + weekRange(week) + '</span></div>' +
        '<button class="tg-week__btn" id="wnext" type="button"' + (week >= 52 ? " disabled" : "") + ' aria-label="الأسبوع اللي بعده">‹</button>' +
      "</div>";
      html += '<p class="tg-hint">المرتجع اللي رجع من العميل. اكتب الكمية قدام المنتج، وهي بتتخصم من مبيعاتك فالفاضي في التارجت بيرجع يزيد.</p>';
      html += '<div class="tg-list">';
      sortedProducts(regionId).forEach(function (p) {
        var t = targetOf(regionId, p.id);
        var alt = altOf(p.id);
        var sold = Number((re.q || {})[p.id] || 0) + (alt ? Number((re.q || {})[p.id + ":alt"] || 0) * altFactor(p.id) : 0);
        var ret = Number((re.r || {})[p.id] || 0) + (alt ? Number((re.r || {})[p.id + ":alt"] || 0) * altFactor(p.id) : 0);
        var cur = (re.r || {})[p.id] || "";
        var altCur = alt ? ((re.r || {})[p.id + ":alt"] || "") : "";
        var field = alt
          ? '<div class="tg-dual">' +
              '<label><span>' + esc(p.unit) + '</span>' +
                '<input class="tg-input tg-input--num" type="text" inputmode="decimal" dir="ltr" data-r="' + p.id + '" value="' + (cur || "") + '" placeholder="0" aria-label="مرتجع ' + esc(p.name) + ' ' + esc(p.unit) + '"></label>' +
              '<label><span>' + esc(alt.unit) + '</span>' +
                '<input class="tg-input tg-input--num" type="text" inputmode="decimal" dir="ltr" data-r="' + p.id + ':alt" value="' + (altCur || "") + '" placeholder="0" aria-label="مرتجع ' + esc(p.name) + ' ' + esc(alt.unit) + '"></label>' +
            '</div>'
          : '<input class="tg-input tg-input--num" type="text" inputmode="decimal" dir="ltr" data-r="' + p.id + '" value="' + (cur || "") + '" placeholder="0" aria-label="مرتجع ' + esc(p.name) + '">';
        html += '<div class="tg-p"><div class="tg-inrow">' +
          '<div class="tg-inrow__t">' +
            '<div class="tg-p__top"><b>' + ic("undo") + ' ' + esc(p.name) + '</b><span>' + esc(p.unit) + '</span></div>' +
            (t > 0
              ? '<div class="tg-p__sub">' + ['تارجت الشهر ' + fmt(t / 12), 'بعت ' + fmt(sold), 'رجع ' + fmt(ret), 'الصافي ' + fmt(sold - ret)].map(function (x) { return x.replace(' ', '\u00A0'); }).join(' · ') + '</div>'
              : '<div class="tg-p__sub">التارجت مش متحدد</div>') +
          '</div>' + field +
        "</div></div>";
      });
      html += "</div>";
      html += '<p class="tg-hint">المرتجع بيتحفظ في نفس مستند الأسبوع بس في خانة لوحدها، ومبيلمسش أرقام المبيعات اللي كتبتها.</p>';
    }

    if (S.view.tab === "report") {
      var m = S.view.reportMonth;
      html += weekCardHtml(regionId);
      html += '<h2 class="tg-h2">' + ic("doc") + ' تقرير ' + esc(region.name) + ' — ' + mLabel(m) + '</h2>';
      html += '<div class="tg-week">' +
        '<button class="tg-week__btn" id="mprev" type="button"' + (m <= 0 ? " disabled" : "") + ' aria-label="الشهر اللي قبله">›</button>' +
        '<div class="tg-week__mid"><b>' + ic("calendar", 14) + ' ' + mLabel(m) + '</b><span>من أول السنة لحد آخر ' + mLabel(m) + '</span></div>' +
        '<button class="tg-week__btn" id="mnext" type="button"' + (m >= 11 ? " disabled" : "") + ' aria-label="الشهر اللي بعده">‹</button>' +
      "</div>";
      html += '<div class="tg-big">' +
        box("مبيعات " + mLabel(m), pct(monthQtyAll(months, m), total / 12), total > 0 ? fmt(monthQtyAll(months, m)) + " من " + fmt(total / 12) + " وحدة" : "التارجت مش متحدد", "done", null, "box") +
        box("مبيعات من أول السنة", pct(ytdQtyAll(months, m), total), total > 0 ? fmt(ytdQtyAll(months, m)) + " من " + fmt(total) + " وحدة" : "التارجت مش متحدد", "done", null, "chart") +
      "</div>";
      html += '<div class="tg-big">' +
        box("تحصيل " + mLabel(m), pct(months[m].money, ct.month), ct.month > 0 ? fmt(Math.round(months[m].money)) + " من " + money(ct.month) : "التارجت مش متحدد", "left", null, "money") +
        box("تحصيل من أول السنة", pct(ytdMoney(months, m), ct.year), ct.year > 0 ? fmt(Math.round(ytdMoney(months, m))) + " من " + money(ct.year) : "التارجت مش متحدد", "left", null, "wallet") +
      "</div>";

      html += '<h2 class="tg-h2">' + ic("box") + ' المنتجات</h2><div class="tg-rows">';
      /* سطر واحد لكل منتج: الصافي بعد البيع والمرتجع، ونسبته من تارجت
         المنتج الكامل. من غير ما نفصل المبيعات عن المرتجع في سطرين. */
      sortedProducts(regionId).forEach(function (p) {
        var t = targetOf(regionId, p.id);
        var net = ytdQty(months, m, p.id);
        html += '<div class="tg-row"><span class="tg-row__main"><b>' + esc(p.name) + '</b><small>' + esc(p.unit) +
          ' · ' + fmt(net) + ' من ' + (t > 0 ? fmt(t) : "—") + '</small></span>' +
          '<span class="tg-row__v">' + (t > 0 ? pctText(pct(net, t)) : "—") + '</span></div>';
      });
      html += "</div>";
      html += '<p class="tg-hint">كل منتج في سطر واحد: الكمية الصافية بعد البيع والمرتجع من أول السنة لحد آخر ' + mLabel(m) + '، ونسبتها من تارجت المنتج الكامل.</p>';

      html += '<h2 class="tg-h2">' + ic("money") + ' التحصيل</h2><div class="tg-rows">' +
        '<div class="tg-row"><span class="tg-row__main"><b>' + ic("money") + ' محصّل ' + mLabel(m) + '</b><small>تارجت الشهر ' + (ct.month > 0 ? money(ct.month) : "—") + '</small></span>' +
          '<span class="tg-row__v">' + money(months[m].money) + (ct.month > 0 ? ' <small style="font-weight:400;color:var(--oc-muted)">· ' + pctText(pct(months[m].money, ct.month)) + '</small>' : '') + '</span></div>' +
        '<div class="tg-row"><span class="tg-row__main"><b>' + ic("money") + ' محصّل من أول السنة</b><small>تارجت السنة ' + (ct.year > 0 ? money(ct.year) : "—") + '</small></span>' +
          '<span class="tg-row__v">' + money(ytdMoney(months, m)) + (ct.year > 0 ? ' <small style="font-weight:400;color:var(--oc-muted)">· ' + pctText(pct(ytdMoney(months, m), ct.year)) + '</small>' : '') + '</span></div>' +
      "</div>";

      var pb = payState;
      if (pb && (Number(pb.basic) > 0 || Number(pb.car) > 0 || payTiers(pb).length)) {
        html += '<h2 class="tg-h2">' + ic("wallet") + ' راتبك وبونصك</h2><div class="tg-rows">';
        if (Number(pb.basic) > 0) html += '<div class="tg-row"><span class="tg-row__main"><b>' + ic("wallet") + ' راتبك الشهري</b><small>بيظهرلك انت بس</small></span>' +
          '<span class="tg-row__v">' + money(pb.basic) + '</span></div>';
        if (Number(pb.car) > 0) html += '<div class="tg-row"><span class="tg-row__main"><b>' + ic("car") + ' بدل السيارة</b><small>شهري</small></span>' +
          '<span class="tg-row__v">' + money(pb.car) + '</span></div>';
        var collectedNow = months[m].money;
        payTiers(pb).forEach(function (tier) {
          var hit = collectedNow >= Number(tier.at);
          html += '<div class="tg-row"><span class="tg-row__main"><b>' + ic("percent") + ' لو حصّلت ' + fmt(Number(tier.at) / 1000) + ' ألف في الشهر</b>' +
            '<small>' + (tier.pct ? tier.pct + '% · ' : '') + (hit ? 'وصلتها في ' + mLabel(m) : 'لسه') + '</small></span>' +
            '<span class="tg-row__v">' + money(tier.amount) + '</span></div>';
        });
        html += "</div>";
        if (pb.note) html += '<p class="tg-hint">' + esc(pb.note) + '</p>';
        html += '<p class="tg-hint">الراتب والبونص بيتفتحوا بكودك انت، ومحدش غيرك بيشوفهم.</p>';
      }

      html += '<div class="tg-actions"><button class="tg-btn tg-btn--o" id="share" type="button">شارك التقرير</button></div>';
      html += '<p class="tg-hint">الأسبوع بيتحسب على الشهر اللي نصه فيه. تقرير الشهر بيبقى جاهز لوحده في أول كل شهر.</p>';
    }

    app.innerHTML = html;
    wireRep(regionId);
  }

  /* تنبيهات المندوب بقت في push.js: شريط أول ما يفتح التطبيق، وزرار
     «تنبيهات» في الهيدر، والتسجيل في target-subs بنفس الشكل اللي البوت بيقراه. */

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
    all("input[data-r]").forEach(function (input) {
      input.addEventListener("input", function () {
        setReturns(regionId, week, input.getAttribute("data-r"), parseQty(input.value));
        flashSaved();
      });
      /* بعد ما يخلص كتابة: بنعيد الرسم عشان سطر «بعت · رجع · الصافي» يتحدث. */
      input.addEventListener("change", function () { render(); });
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
    if (ADMIN && ADMIN.signOut) ADMIN.signOut();
    lsDel(unlockKeyFor(unlock && unlock.role));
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
  }

  /* الواجهة المشتركة اللي admin.js بيستخدمها. الصفحة دي لوحدها مفيهاش أي
     مسار إدارة: مفيش نشر، مفيش تعديل تارجت، ومفيش كود إدارة. */
  window.TG = {
    S: S, $: $, all: all, esc: esc, fmt: fmt, money: money, toast: toast,
    lsGet: lsGet, lsSet: lsSet, lsDel: lsDel, sha256hex: sha256hex,
    payKey: payKey, decryptPay: decryptPay, payTiers: payTiers, payCodes: payCodes,
    PCT_AGREE: PCT_AGREE, AGREE_REGION: AGREE_REGION,
    parseQty: parseQty, regionById: regionById, targetOf: targetOf, regionTotal: regionTotal,
    collectTarget: collectTarget, companyTotal: companyTotal, assignedOf: assignedOf,
    sortedProducts: sortedProducts, setUnlock: setUnlock, render: render, loadConfig: loadConfig,
    aggFrom: aggFrom, weekQtyFrom: weekQtyFrom, weekAggFrom: weekAggFrom,
    weekRange: function (w) { return weekRange(w); }, monthOfWeek: function (w) { return monthOfWeek(w); },
    currentWeek: function () { return currentWeek(); },
    currentMonth: function () { return currentMonth(); }, monthQtyAll: monthQtyAll, ytdQtyAll: ytdQtyAll,
    ytdMoney: ytdMoney, monthQty: monthQty, mLabel: mLabel,
    pct: pct, pctText: pctText, ytdQty: ytdQty, ic: ic,
    K_PAYCODES: K_PAYCODES,
    unlockRep: unlockRep,
    pushRegion: function () {
      /* جلسة الإدارة بتتسجل بعلامة "manager" عشان تقرير آخر الشهر يوصله،
         من غير ما يلمس أي حاجة. */
      if (unlock && unlock.role === "manager") return "manager";
      return unlock && unlock.role === "region" ? unlock.region : "";
    },
    FS_KEY: FS_KEY, FS_URL: FS_URL, REPS_URL: REPS_URL, REGIONS_URL: REGIONS_URL,
    reloadRegions: loadRegionsFromFS, mergeCompany: mergeCompany,
    attachAdmin: function (a) {
      ADMIN = a;
      if (!BOOTED) return;
      unlock = loadUnlock();
      payState = null;
      S.view.screen = "main";
      S.view.tab = "home";
      S.view.err = null;
      if (unlock && unlock.role === "region") hydrateRepCfg(unlock);
      if (ADMIN.init) ADMIN.init();
      if (unlock && unlock.role === "region") refreshRep();
      render();
    }
  };

  week = 1;
  loadConfig().then(function () {
    week = currentWeek();
    S.view.reportMonth = defaultReportMonth();
    unlock = loadUnlock();
    if (unlock && unlock.role === "region") {
      hydrateRepCfg(unlock);
      pushSync(unlock.region);
      refreshRep();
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
