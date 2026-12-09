/* Orient Cure — تارجت أورينت كيور: صفحة الإدارة.
   الأساس المشترك (الحسابات، البيانات، أكواد المناطق، فك تشفير الراتب) في target.js،
   والملف ده هو الوحيد اللي فيه شاشات الإدارة والنشر. الصفحة دي بتفتح بكود الإدارة
   بس، وأي كود مندوب بيترفض. */
(function () {
  "use strict";
  var TG = window.TG;
  if (!TG) return;
  var S = TG.S;
  var $ = TG.$, all = TG.all, esc = TG.esc, fmt = TG.fmt, money = TG.money, toast = TG.toast;
  var lsGet = TG.lsGet, lsSet = TG.lsSet;
  var sha256hex = TG.sha256hex, decryptPay = TG.decryptPay, payBlob = TG.payBlob, payTiers = TG.payTiers;
  var payKey = TG.payKey;
  var parseQty = TG.parseQty, regionById = TG.regionById, targetOf = TG.targetOf, regionTotal = TG.regionTotal;
  var collectTarget = TG.collectTarget, companyTotal = TG.companyTotal, assignedOf = TG.assignedOf;
  var sortedProducts = TG.sortedProducts, setUnlock = TG.setUnlock, render = TG.render, loadConfig = TG.loadConfig;
  var K_PAYCODES = TG.K_PAYCODES;
  var payCodes = TG.payCodes;
  var editPayCache = {};
  var remoteEntries = null;   /* أرقام المندوبين، من Firestore مباشرة أو من entries.json */
  var remoteByRep = {};       /* نفس الأرقام بس لكل مندوب لوحده */
  var reps = [];              /* المناديب: كل واحد ليه كود خاص */
  var newRep = null;          /* الكود الجديد اللي بيتعرض مرة واحدة */
  var live = false;           /* الأرقام جاية من Firestore دلوقتي ولا من الملف */
  var authErr = "";
  var FS_BASE = "https://firestore.googleapis.com/v1/projects/orient-cure-97333/databases/(default)/documents";
  var AUTH_EMAIL = "target-manager@orientcure.site";   /* حساب الإدارة على Firebase */
  var K_AUTH = "oc_target_auth_v1";
  var OWNER = "orientcure", REPO = "orientcure-site", BRANCH = "main";
  var API = "https://api.github.com/repos/" + OWNER + "/" + REPO;
  var FILE = "target/data/targets.json";
  var TK = "oc_edit_token_v1";
  function encryptPay(code, regionId, obj) {
    var iv = window.crypto.getRandomValues(new Uint8Array(12));
    return payKey(code, regionId).then(function (k) {
      return window.crypto.subtle.encrypt({ name: "AES-GCM", iv: iv }, k, new TextEncoder().encode(JSON.stringify(obj)));
    }).then(function (buf) { return { v: 1, iv: bytesToB64(iv), ct: bytesToB64(buf) }; });
  }

  function bytesToB64(bytes) {
    var s = "", a = new Uint8Array(bytes);
    for (var i = 0; i < a.length; i++) s += String.fromCharCode(a[i]);
    return btoa(s);
  }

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
      S.view.pending = { regionId: regionId, targets: targets, collect: collect, pay: payBlobNew || null, touchPay: !!touchPay };
      S.view.screen = "key";
      S.view.err = null;
      render();
      return;
    }
    S.view.busy = true;
    S.view.err = null;
    S.view.msg = "بننشر…";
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
      S.view.busy = false;
      S.view.pending = null;
      S.view.screen = "main";
      S.view.msg = null;
      return loadConfig();
    }).then(function () {
      render();
      toast("اتنشر. التارجت الجديد بيظهر على كل الأجهزة في خلال دقيقة.");
    }).catch(function (e) {
      S.view.busy = false;
      S.view.msg = null;
      S.view.err = errText(e);
      render();
    });
  }

  function renderManager() {
    if (S.view.screen === "edit" && S.view.editRegion) return renderEdit(S.view.editRegion);
    if (S.view.screen === "key") return renderKey();

    var company = companyTotal();
    var assigned = 0;
    S.cfg.regions.forEach(function (r) { assigned += regionTotal(r.id); });
    var gap = Math.max(0, company - assigned);
    var cc = S.cfg.collectionCompany || {};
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
        var s = 0; S.cfg.regions.forEach(function (r) { s += collectTarget(r.id).month; }); return s;
      })()) + '</strong><span class="tg-box__s">جنيه في الشهر على المناطق</span></div>' +
    "</div>";

    if (S.view.err) html += '<p class="tg-err">' + esc(S.view.err) + '</p>';
    if (S.view.msg) html += '<p class="tg-ok">' + esc(S.view.msg) + '</p>';

    html += '<h2 class="tg-h2">المناطق</h2><div class="tg-rows">';
    S.cfg.regions.forEach(function (r) {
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

    if (authErr) html += '<p class="tg-err">' + esc(authErr) + '</p>';
    html += repsSectionHtml();
    html += '<h2 class="tg-h2">اللي المندوبين سجلوه</h2>' + repRowsHtml();
    html += '<p class="tg-hint">' + (live ? 'الأرقام دي لايف من Firestore دلوقتي. ' : (remoteUpdated ? 'آخر تحديث من الملف: ' + esc(remoteUpdated) + ' · ' : '')) +
      'أرقام المناديب هي اللي بتنزل من الباقي.</p>';

    app.innerHTML = html;
    all("button[data-region]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        S.view.editRegion = btn.getAttribute("data-region");
        S.view.screen = "edit";
        S.view.err = null;
        S.view.msg = null;
        render();
      });
    });
    var ab = $("#addrep");
    if (ab) ab.addEventListener("click", addRep);
    all("button[data-pay]").forEach(function (b) {
      b.addEventListener("click", function () {
        var rid = b.getAttribute("data-pay");
        var rep = null;
        for (var i = 0; i < reps.length; i++) { if (reps[i].id === rid) rep = reps[i]; }
        if (!rep) return;
        S.view.payRep = rep;
        S.view.screen = "pay";
        S.view.err = null;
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
    if (S.view.err) html += '<p class="tg-err">' + esc(S.view.err) + '</p>';
    if (S.view.msg) html += '<p class="tg-ok">' + esc(S.view.msg) + '</p>';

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
      html += '<div class="tg-p"><div class="tg-p__top"><b>بانص ' + (bi + 1) + '</b><span>لو حصّل / البانص / النسبة</span></div>' +
        '<div class="tg-tiers">' +
        '<label class="tg-p__in"><span>لو حصّل</span><input class="tg-input" type="text" inputmode="decimal" dir="ltr" data-bt="' + bi + '" value="' + (Number(bt.at) > 0 ? bt.at : "") + '" placeholder="0"></label>' +
        '<label class="tg-p__in"><span>البانص</span><input class="tg-input" type="text" inputmode="decimal" dir="ltr" data-ba="' + bi + '" value="' + (Number(bt.amount) > 0 ? bt.amount : "") + '" placeholder="0"></label>' +
        '<label class="tg-p__in"><span>نسبة %</span><input class="tg-input" type="text" inputmode="decimal" dir="ltr" data-bp="' + bi + '" value="' + (Number(bt.pct) > 0 ? bt.pct : "") + '" placeholder="0"></label></div></div>';
    }
    html += "</div>";
    html += '<div class="tg-list"><div class="tg-p">' +
      '<div class="tg-p__top"><b>كود المنطقة</b><span>للتشفير</span></div>' +
      '<label class="tg-p__in"><span>الكود</span><input class="tg-input" type="text" dir="ltr" id="pcode" autocomplete="off" spellcheck="false" value="' + esc(pcode) + '" placeholder="كود المنطقة"></label>' +
    "</div></div>";
    html += '<p class="tg-hint">الراتب والبونص بيتخزنوا مشفرين بكود المنطقة، عشان محدش غير مندوبها يشوفهم. الكود بيتحفظ على الجهاز ده، ومش بيظهر في الصفحة.</p>';

    html += '<div class="tg-actions">' +
      '<button class="tg-btn" id="pub" type="button"' + (S.view.busy ? " disabled" : "") + '>' + (S.view.busy ? "بننشر…" : "حفظ ونشر") + '</button>' +
      '<button class="tg-btn tg-btn--o" id="back" type="button">رجوع</button></div>';
    html += '<p class="tg-hint">النشر بيتم على جيت هاب بحساب الشركة، والصفحة بتتحدث في خلال دقيقة.</p>';

    app.innerHTML = html;
    $("#back").addEventListener("click", function () {
      S.view.screen = "main"; S.view.editRegion = null; S.view.err = null; S.view.msg = null; render();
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
      if (hasPay && !pcodeNow) { S.view.err = "اكتب كود المنطقة الأول عشان نقدر نشفر الراتب والبونص."; render(); return; }
      if (hasPay && !(window.crypto && window.crypto.subtle)) { S.view.err = "المتصفح مش قادر يشفر. افتح الصفحة من لينك https."; render(); return; }
      if (hasPay) payObj.bonus = payTiers(payObj);
      var touchPay = hasPay || !!pcodeNow;
      S.view.busy = true;
      render();
      (hasPay ? encryptPay(pcodeNow, regionId, payObj) : Promise.resolve(null)).then(function (blob) {
        if (pcodeNow) { payCodes[regionId] = pcodeNow; lsSet(K_PAYCODES, JSON.stringify(payCodes)); editPayCache[regionId] = hasPay ? payObj : {}; }
        publishRegion(regionId, targets, collect, blob, touchPay);
      }).catch(function () {
        S.view.busy = false;
        S.view.err = "مش قادر أشفر الراتب. جرّب تاني.";
        render();
      });
    });
  }

  function renderKey() {
    var html = "";
    html += '<div class="tg-region"><div class="tg-region__name">مفتاح النشر</div>' +
      '<p class="tg-muted">عشان تنشر التارجت على الموقع، محتاج مفتاح جيت هاب بتاع الشركة. بيتحفظ على الجهاز ده بس.</p></div>';
    if (S.view.err) html += '<p class="tg-err">' + esc(S.view.err) + '</p>';
    html += '<div class="tg-gate__box">' +
      '<label for="tok">المفتاح</label>' +
      '<input id="tok" class="tg-input" type="password" dir="ltr" autocomplete="off" spellcheck="false" placeholder="github_pat_…">' +
      '<button class="tg-btn tg-btn--full" id="savekey" type="button">حفظ ونشر</button>' +
      '<p class="tg-hint">لو المفتاح محفوظ عندك من صفحة تحرير الموقع، هيتقرا لوحده.</p></div>' +
      '<div class="tg-actions"><button class="tg-btn tg-btn--o" id="back" type="button">رجوع</button></div>';
    app.innerHTML = html;
    $("#back").addEventListener("click", function () {
      S.view.screen = "main"; S.view.pending = null; S.view.err = null; render();
    });
    $("#savekey").addEventListener("click", function () {
      var v = String($("#tok").value || "").trim();
      if (!v) { S.view.err = "الصق المفتاح الأول."; render(); return; }
      lsSet(TK, v);
      var p = S.view.pending;
      if (p) publishRegion(p.regionId, p.targets, p.collect, p.pay, p.touchPay);
      else { S.view.screen = "main"; render(); }
    });
  }

  /* ---------- حساب الإدارة على Firebase ---------- */
  /* المدير بيدخل بكوده زي ما هو، والصفحة بتستخدم نفس الكود كباسورد للحساب
     اللي بيقرا الأرقام من Firestore. الجلسة بتفضل محفوظة على جهازه. */
  var auth = null;
  function authLoad() {
    try { return JSON.parse(lsGet(K_AUTH) || "null"); } catch (e) { return null; }
  }
  function signIn(code) {
    return fetch("https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=" + TG.FS_KEY, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: AUTH_EMAIL, password: code, returnSecureToken: true })
    }).then(function (r) {
      if (!r.ok) throw new Error("auth " + r.status);
      return r.json();
    }).then(function (j) {
      auth = { idToken: j.idToken, refreshToken: j.refreshToken, exp: Date.now() + (Number(j.expiresIn) - 90) * 1000 };
      lsSet(K_AUTH, JSON.stringify(auth));
      return auth;
    });
  }
  function token() {
    if (!auth) auth = authLoad();
    if (!auth) return Promise.reject(new Error("no-auth"));
    if (Date.now() < auth.exp) return Promise.resolve(auth.idToken);
    return fetch("https://securetoken.googleapis.com/v1/token?key=" + TG.FS_KEY, {
      method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: "grant_type=refresh_token&refresh_token=" + encodeURIComponent(auth.refreshToken)
    }).then(function (r) {
      if (!r.ok) throw new Error("refresh " + r.status);
      return r.json();
    }).then(function (j) {
      auth = { idToken: j.id_token, refreshToken: j.refresh_token, exp: Date.now() + (Number(j.expires_in) - 90) * 1000 };
      lsSet(K_AUTH, JSON.stringify(auth));
      return auth.idToken;
    });
  }
  function fsList(path) {
    return token().then(function (t) {
      var out = [], page = "";
      function step() {
        var u = FS_BASE + "/" + path + "?pageSize=300" + (page ? "&pageToken=" + encodeURIComponent(page) : "");
        return fetch(u, { headers: { Authorization: "Bearer " + t } })
          .then(function (r) { if (!r.ok) throw new Error("list " + r.status); return r.json(); })
          .then(function (j) {
            (j.documents || []).forEach(function (d) { out.push(d); });
            page = j.nextPageToken || "";
            return page ? step() : out;
          });
      }
      return step();
    });
  }

  /* ---------- أرقام المندوبين ---------- */
  function loadRemote() {
    return token().then(function () {
      return Promise.all([fsList("reps"), fsList("entries")]);
    }).then(function (res) {
      reps = res[0].map(function (d) {
        var f = d.fields || {};
        return {
          id: d.name.split("/").pop(),
          name: (f.name && f.name.stringValue) || "",
          region: (f.region && f.region.stringValue) || "",
          active: !(f.active && f.active.booleanValue === false),
          hasPay: !!(f.pay && f.pay.mapValue && f.pay.mapValue.fields && f.pay.mapValue.fields.ct)
        };
      }).sort(function (a, b) { return a.name.localeCompare(b.name); });
      var byId = {};
      reps.forEach(function (r) { byId[r.id] = r; });
      var regions = {}, perRep = {};
      res[1].forEach(function (d) {
        var f = d.fields || {};
        var k = (f.k && f.k.stringValue) || "";
        var rep = byId[k];
        if (!rep) return;                        /* مستندات قديمة بنظام المناطق */
        var w = Number((f.week && f.week.integerValue) || 0);
        if (!w) return;
        var c = Number((f.c && f.c.integerValue) || 0);
        var qf = (f.q && f.q.mapValue && f.q.mapValue.fields) || {};
        var q = {};
        Object.keys(qf).forEach(function (pid) {
          var n = Number(qf[pid].integerValue || 0);
          if (n > 0) q[pid] = n;
        });
        if (!regions[rep.region]) regions[rep.region] = {};
        var R = regions[rep.region][String(w)] || (regions[rep.region][String(w)] = { q: {}, c: 0 });
        Object.keys(q).forEach(function (pid) { R.q[pid] = (R.q[pid] || 0) + q[pid]; });
        R.c += c;
        if (!perRep[k]) perRep[k] = {};
        perRep[k][String(w)] = { q: q, c: c };
      });
      remoteEntries = regions;
      remoteByRep = perRep;
      remoteUpdated = "دلوقتي";
      live = true;
      authErr = "";
    }).catch(function () {
      live = false;
      var url = new URL("../data/entries.json", location.href).href;
      return fetch(url + "?t=" + Date.now(), { cache: "no-store" })
        .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
        .then(function (j) { remoteEntries = (j && j.regions) || {}; remoteUpdated = (j && j.updated) || ""; })
        .catch(function () { remoteEntries = {}; remoteByRep = {}; remoteUpdated = ""; });
    });
  }
  var remoteUpdated = "";
  function remoteStats(regionId) {
    var a = remoteEntries || {};
    var months = TG.aggFrom(a, regionId);
    var cm = TG.currentMonth();
    var wk = TG.currentWeek();
    var t = regionTotal(regionId), ct = collectTarget(regionId);
    var mt = t / 12;
    var mQ = TG.monthQtyAll(months, cm), mC = months[cm].money;
    return {
      wkQ: TG.weekQtyFrom(a, regionId, wk),
      wkC: (((a[regionId] || {})[String(wk)]) || {}).c || 0,
      mQ: mQ, mC: mC, yQ: TG.ytdQtyAll(months, cm), yC: TG.ytdMoney(months, cm),
      mt: mt, mLeft: Math.max(0, mt - mQ), ct: ct.month, cLeft: Math.max(0, ct.month - mC)
    };
  }
  function repStats(repId) {
    if (!remoteByRep[repId]) return null;
    var months = TG.aggFrom(remoteByRep, repId);
    var cm = TG.currentMonth();
    return { q: TG.monthQtyAll(months, cm), c: months[cm].money };
  }
  /* ---------- الراتب والبونص (بيتشفروا بكود المندوب) ---------- */
  function payFieldsHtml() {
    var h = '<div class="tg-p"><div class="tg-p__top"><b>الراتب والبونص</b><span>اختياري</span></div>' +
      '<div class="tg-p__sub">لو سبتها فاضية، المندوب مش هيشوف أي سطر راتب.</div>' +
      '<label class="tg-p__in"><span>راتب شهري</span><input class="tg-input" id="pbasic" type="text" inputmode="decimal" dir="ltr" placeholder="0"></label>' +
      '<label class="tg-p__in"><span>بدل سيارة</span><input class="tg-input" id="pcar" type="text" inputmode="decimal" dir="ltr" placeholder="0"></label>' +
      '<label class="tg-p__in"><span>ملاحظة</span><input class="tg-input" id="pnote" type="text" placeholder="اختياري"></label>';
    for (var i = 0; i < 3; i++) {
      h += '<div class="tg-p__top" style="margin-top:10px"><b>شريحة بانص ' + (i + 1) + '</b></div>' +
        '<div class="tg-p__sub" style="display:flex;gap:6px">' +
        '<input class="tg-input" type="text" inputmode="decimal" dir="ltr" data-tat="' + i + '" placeholder="لو حصّل">' +
        '<input class="tg-input" type="text" inputmode="decimal" dir="ltr" data-tam="' + i + '" placeholder="البانص">' +
        '<input class="tg-input" type="text" inputmode="decimal" dir="ltr" data-tpc="' + i + '" placeholder="نسبة %">' +
        '</div>';
    }
    return h + '</div>';
  }
  function readPay() {
    var basic = parseQty(($("#pbasic") || {}).value);
    var car = parseQty(($("#pcar") || {}).value);
    var note = String((($("#pnote") || {}).value) || "").trim();
    var bonus = [];
    all("input[data-tat]").forEach(function (inp) {
      var i = inp.getAttribute("data-tat");
      var at = parseQty(inp.value);
      var am = parseQty(($('[data-tam="' + i + '"]') || {}).value);
      var pc = parseQty(($('[data-tpc="' + i + '"]') || {}).value);
      if (at > 0 || am > 0) bonus.push({ at: at, amount: am, pct: pc });
    });
    if (!(basic > 0) && !(car > 0) && !bonus.length && !note) return null;
    var o = { basic: basic || 0, car: car || 0, bonus: bonus };
    if (note) o.note = note;
    return o;
  }
  function payMapOf(blob) {
    return { mapValue: { fields: {
      v: { integerValue: "1" },
      iv: { stringValue: blob.iv },
      ct: { stringValue: blob.ct }
    } } };
  }

  function renderPayForm(rep) {
    var html = '<div class="tg-region"><div class="tg-region__name">راتب ' + esc(rep.name) + '</div>' +
      '<p class="tg-muted">الراتب مشفّر بكود المندوب، مش بكودك. اكتب كوده هنا عشان نقدر نحفظ، ومش بنخزنه عندنا.</p></div>';
    html += '<div class="tg-p"><label class="tg-p__in"><span>كود المندوب</span>' +
      '<input class="tg-input" id="paycode" type="text" dir="ltr" autocomplete="off" spellcheck="false" placeholder="8 حروف"></label>' +
      '<div class="tg-p__sub">لو ماعندكش الكود، اعمل للمندوب كود جديد من القايمة.</div></div>';
    html += payFieldsHtml();
    html += '<div class="tg-actions"><button class="tg-btn" id="paysave" type="button">حفظ الراتب</button>' +
      '<button class="tg-btn tg-btn--o" id="payback" type="button">رجوع</button></div>';
    app.innerHTML = html;
    $("#payback").addEventListener("click", function () {
      S.view.screen = "main"; S.view.payRep = null; render();
    });
    $("#paysave").addEventListener("click", function () {
      var code = String(($("#paycode") || {}).value || "").trim().toUpperCase();
      if (code.length < 6) { toast("اكتب كود المندوب الأول."); return; }
      var obj = readPay();
      if (!obj) { toast("مفيش أرقام تحفظها."); return; }
      encryptPay(code, rep.id, obj).then(function (blob) {
        return token().then(function (t) {
          return fetch(FS_BASE + "/reps/" + rep.id + "?updateMask.fieldPaths=pay", {
            method: "PATCH",
            headers: { "Content-Type": "application/json", Authorization: "Bearer " + t },
            body: JSON.stringify({ fields: { pay: payMapOf(blob) } })
          });
        });
      }).then(function (r) {
        if (!r.ok) throw new Error("save " + r.status);
        S.view.screen = "main"; S.view.payRep = null;
        return loadRemote();
      }).then(function () { render(); toast("الراتب اتحفظ."); })
        .catch(function () { toast("مش عارفين نحفظ الراتب دلوقتي."); });
    });
  }

  function genCode() {
    var A = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789", o = "";
    var b = window.crypto.getRandomValues(new Uint8Array(8));
    for (var i = 0; i < 8; i++) o += A[b[i] % A.length];
    return o;
  }
  function addRep() {
    var nEl = $("#newrepname"), rEl = $("#newrepregion");
    var name = String((nEl && nEl.value) || "").trim();
    var region = String((rEl && rEl.value) || "");
    if (!name) { toast("اكتب اسم المندوب الأول."); return; }
    if (!region) { toast("اختار المنطقة."); return; }
    var code = genCode();
    var payObj = readPay();
    sha256hex("oc-target-rep:" + code).then(function (hash) {
      var fields = {
        name: { stringValue: name },
        region: { stringValue: region },
        active: { booleanValue: true },
        created: { timestampValue: new Date().toISOString() }
      };
      var withPay = payObj
        ? encryptPay(code, hash, payObj).then(function (blob) { fields.pay = payMapOf(blob); return fields; })
        : Promise.resolve(fields);
      return withPay.then(function (fs) {
        return token().then(function (t) {
          return fetch(FS_BASE + "/reps?documentId=" + hash, {
            method: "POST",
            headers: { "Content-Type": "application/json", Authorization: "Bearer " + t },
            body: JSON.stringify({ fields: fs })
          });
        });
      }).then(function (r) {
        if (!r.ok) throw new Error("save " + r.status);
        newRep = { name: name, region: region, code: code };
        return loadRemote();
      }).then(function () { render(); });
    }).catch(function () { toast("مش عارفين نضيف المندوب دلوقتي. جرّب تاني."); });
  }
  function repsSectionHtml() {
    var h = '<h2 class="tg-h2">المناديب وأكوادهم</h2>';
    if (newRep) {
      h += '<div class="tg-msg"><div class="tg-msg__k">كود جديد — بيتعرض مرة واحدة بس</div>' +
        '<p class="tg-msg__t" style="direction:ltr;letter-spacing:3px;font-weight:700">' + esc(newRep.code) + '</p>' +
        '<div class="tg-p__sub">' + esc(newRep.name) + ' · ' + esc((regionById(newRep.region) || {}).name || newRep.region) + '</div>' +
        '<p class="tg-hint">انسخه وسلّمه للمندوب. مش هينفع نعرضه تاني، ومفيش طريقة نرجّعه.</p></div>';
    }
    if (!reps.length) {
      h += '<p class="tg-hint">مفيش مناديب لسه. ضيف أول واحد من تحت.</p>';
    } else {
      h += '<div class="tg-rows">';
      S.cfg.regions.forEach(function (r) {
        reps.filter(function (x) { return x.region === r.id; }).forEach(function (x) {
          var st = repStats(x.id);
          h += '<div class="tg-row"><span class="tg-row__main"><b>' + esc(x.name || "من غير اسم") + '</b>' +
            '<small>' + esc(r.name) + (x.active ? '' : ' · متوقف') + ' · ' + (x.hasPay ? 'الراتب متسجل' : 'مفيش راتب') + '</small></span>' +
            '<span class="tg-row__v">' + (st ? fmt(st.q) + ' وحدة · ' + money(st.c) : '—') + '</span></div>' +
            '<div class="tg-actions" style="margin:-6px 0 12px"><button class="tg-btn tg-btn--o" type="button" data-pay="' + x.id + '">راتب وبانص</button></div>';
        });
      });
      h += '</div><p class="tg-hint">الرقم جنب كل مندوب هو اللي سجّله هو الشهر ده.</p>';
    }
    h += payFieldsHtml();
    h += '<div class="tg-p" style="margin-top:10px"><div class="tg-p__top"><b>ضيف مندوب</b><span>الاسم والمنطقة</span></div>' +
      '<label class="tg-p__in"><span>الاسم</span><input class="tg-input" id="newrepname" type="text" autocomplete="off" placeholder="اسم المندوب"></label>' +
      '<label class="tg-p__in"><span>المنطقة</span><select class="tg-input" id="newrepregion">' +
      S.cfg.regions.map(function (r) { return '<option value="' + r.id + '">' + esc(r.name) + '</option>'; }).join('') +
      '</select></label>' +
      '<div class="tg-actions"><button class="tg-btn tg-btn--o" id="addrep" type="button">اعمل كود للمندوب</button></div></div>';
    return h;
  }
  function repRowsHtml() {
    if (!remoteEntries) return '<p class="tg-hint">بنجيب أرقام المندوبين…</p>';
    var any = false;
    var h = "";
    S.cfg.regions.forEach(function (r) {
      var st = remoteStats(r.id);
      var has = st.mQ > 0 || st.mC > 0 || st.yQ > 0 || st.yC > 0;
      if (has) any = true;
      h += '<div class="tg-p" style="margin-bottom:8px">' +
        '<div class="tg-p__top"><b>' + esc(r.name) + '</b><span>' + (has ? 'الأسبوع ' + TG.currentWeek() : 'مفيش تسجيل لسه') + '</span></div>' +
        (has
          ? '<div class="tg-p__sub">الأسبوع: ' + fmt(st.wkQ) + ' وحدة · تحصيل ' + money(st.wkC) + '</div>' +
            '<div class="tg-p__sub">الشهر: ' + fmt(st.mQ) + ' من ' + fmt(st.mt) + ' وحدة · فاضل <b>' + fmt(st.mLeft) + '</b> · تحصيل ' + money(st.mC) + ' من ' + money(st.ct) + ' · فاضل <b>' + money(st.cLeft) + '</b></div>' +
            '<div class="tg-p__sub">من أول السنة: ' + fmt(st.yQ) + ' من ' + fmt(regionTotal(r.id)) + ' وحدة · تحصيل ' + money(st.yC) + '</div>'
          : '<div class="tg-p__sub">مفيش أرقام متزامنة للمنطقة دي.</div>') +
        '</div>';
    });
    if (!any) h += '<p class="tg-hint">مفيش أي مندوب سجل حاجة لحد دلوقتي.</p>';
    return h;
  }

  /* ---------- دخول الإدارة ---------- */
  /* كود الإدارة بس. أي كود مندوب بيترفض بنفس رسالة الكود الغلط. */
  function adminTryUnlock(c) {
    sha256hex(c).then(function (h) {
      if (S.cfg.manager && S.cfg.manager.codeHash === h) {
        setUnlock({ role: "manager" });
        signIn(c).then(function () { return loadRemote(); })
          .then(function () { render(); })
          .catch(function () {
            authErr = "دخلت، بس حساب القراءة مش راضي يفتح. جرّب تحديث الصفحة.";
            render();
          });
        return;
      }
      S.view.err = "الكود مش مظبوط.";
      render();
    }).catch(function () {
      S.view.err = "المتصفح مش قادر يتحقق من الكود. افتح الصفحة من لينك https.";
      render();
    });
  }

  function adminRender() {
    if (S.view.screen === "pay" && S.view.payRep) return renderPayForm(S.view.payRep);
    if (S.view.screen === "edit" && S.view.editRegion) return renderEdit(S.view.editRegion);
    if (S.view.screen === "key") return renderKey();
    return renderManager();
  }

  /* ---------- معاينة محلية للمطورين، على localhost بس ---------- */
  function adminDevPreview() {
    var host = location.hostname;
    if (host !== "localhost" && host !== "127.0.0.1") return;
    if (!/[?&]preview=manager/.test(location.search)) return;
    setUnlock({ role: "manager" });
    var ed = /[?&]edit=([a-z]+)/.exec(location.search);
    var pc = /[?&]paycode=([A-Za-z0-9]+)/.exec(location.search);
    if (ed && ed[1]) {
      if (pc) { payCodes[ed[1]] = pc[1].toUpperCase(); editPayCache = {}; }
      S.view.editRegion = ed[1];
      S.view.screen = "edit";
    }
  }

  TG.attachAdmin({
    init: function () { loadRemote().then(function () { render(); }); },
    render: adminRender,
    tryUnlock: adminTryUnlock,
    devPreview: adminDevPreview
  });
})();
