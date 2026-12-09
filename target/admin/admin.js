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
  var parseQty = TG.parseQty, regionById = TG.regionById, targetOf = TG.targetOf, regionTotal = TG.regionTotal;
  var collectTarget = TG.collectTarget, companyTotal = TG.companyTotal, assignedOf = TG.assignedOf;
  var sortedProducts = TG.sortedProducts, setUnlock = TG.setUnlock, render = TG.render, loadConfig = TG.loadConfig;
  var K_PAYCODES = TG.K_PAYCODES;
  var payCodes = TG.payCodes;
  var editPayCache = {};
  var remoteEntries = null;   /* اللي المندوبين سجلوه، من target/data/entries.json */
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

    html += '<h2 class="tg-h2">اللي المندوبين سجلوه</h2>' + repRowsHtml();
    html += '<p class="tg-hint">' + (remoteUpdated ? 'آخر تحديث من Firestore: ' + esc(remoteUpdated) + ' · ' : '') +
      'بيتحدّث تلقائيًا كل شوية، وممكن يتأخر ساعة أو اتنين. الأرقام جايه من موبايلات المندوبين، وبتنزل من الباقي.</p>';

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

  /* ---------- أرقام المندوبين (متزامنة) ---------- */
  function loadRemote() {
    var url = new URL("../data/entries.json", location.href).href;
    return fetch(url + "?t=" + Date.now(), { cache: "no-store" })
      .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
      .then(function (j) { remoteEntries = (j && j.regions) || {}; remoteUpdated = (j && j.updated) || ""; })
      .catch(function () { remoteEntries = {}; remoteUpdated = ""; });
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
      if (S.cfg.manager && S.cfg.manager.codeHash === h) { setUnlock({ role: "manager" }); return; }
      S.view.err = "الكود مش مظبوط.";
      render();
    }).catch(function () {
      S.view.err = "المتصفح مش قادر يتحقق من الكود. افتح الصفحة من لينك https.";
      render();
    });
  }

  function adminRender() {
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
