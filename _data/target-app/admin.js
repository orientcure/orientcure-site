/* Orient Cure — تارجت أورينت كيور: لوحة الإدارة.
   كل أرقام المناطق والتارجت والتحصيل والراتب في Firestore، والمدير بيقراها
   بجلسة Firebase Auth بتاعته. مفيش أي رقم بيتكتب في ملف عام على الموقع. */
(function () {
  "use strict";
  var TG = window.TG;
  if (!TG) return;
  var S = TG.S;
  var $ = TG.$, all = TG.all, esc = TG.esc, fmt = TG.fmt, money = TG.money, toast = TG.toast;
  var lsGet = TG.lsGet, lsSet = TG.lsSet, lsDel = TG.lsDel;
  var sha256hex = TG.sha256hex, decryptPay = TG.decryptPay, payTiers = TG.payTiers;
  var payKey = TG.payKey;
  var K_PAYCODES = TG.K_PAYCODES;
  var PCT_AGREE = TG.PCT_AGREE, AGREE_REGION = TG.AGREE_REGION;
  var payCodes = TG.payCodes;
  var editPayCache = {};
  var parseQty = TG.parseQty, regionById = TG.regionById, targetOf = TG.targetOf, regionTotal = TG.regionTotal;
  var collectTarget = TG.collectTarget, companyTotal = TG.companyTotal, assignedOf = TG.assignedOf;
  var sortedProducts = TG.sortedProducts, setUnlock = TG.setUnlock, render = TG.render, loadConfig = TG.loadConfig;
  var remoteEntries = null;   /* أرقام المندوبين، من Firestore مباشرة أو من entries.json */
  var remoteByRep = {};       /* نفس الأرقام بس لكل مندوب لوحده */
  var reportsList = {};       /* "2026-12" -> تقرير الشهر المحفوظ في Firestore */
  var reps = [];              /* المناديب: كل واحد ليه كود خاص */
  var newRep = null;          /* الكود الجديد اللي بيتعرض مرة واحدة */
  var live = false;           /* الأرقام جاية من Firestore دلوقتي ولا من الملف */
  var authErr = "";
  var FS_BASE = "https://firestore.googleapis.com/v1/projects/orient-cure-97333/databases/(default)/documents";
  var AUTH_EMAIL = "target-manager@orientcure.site";   /* حساب الإدارة على Firebase */
  var K_AUTH = "oc_target_auth_v1";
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

  /* ---------- أقسام اللوحة ----------
     الرئيسية هي الملخص بس، وكل حاجة تانية بقت قسم في قائمة الـ3 شرط على
     الشمال زي قائمة الموقع: تفتح القائمة، تختار عنوان، يظهر اللي جواه لوحده. */
  var SECTIONS = [
    { id: "home", name: "الرئيسية" },
    { id: "regions", name: "المناطق" },
    { id: "salaries", name: "رواتب المناطق" },
    { id: "targets", name: "تارجت المناطق" },
    { id: "company", name: "تارجت الشركة" },
    { id: "reports", name: "صندوق التقارير" },
    { id: "products", name: "منتجات الشركة" },
    { id: "reps", name: "المناديب" },
    { id: "entries", name: "اللي اتسجل" },
    { id: "codes", name: "الأكواد" }
  ];
  function sectionName(id) {
    for (var i = 0; i < SECTIONS.length; i++) if (SECTIONS[i].id === id) return SECTIONS[i].name;
    return SECTIONS[0].name;
  }
  var SEC_ICON = { home: "home", regions: "pin", salaries: "wallet", targets: "target", company: "chart", reports: "doc", products: "box", reps: "person", entries: "clipboard", codes: "key" };
  function adminBarHtml(sec) {
    var open = !!S.view.menu;
    var h = '<div class="tg-admbar" style="position:relative;z-index:22">' +
      '<div class="tg-admbar__t"><b>' + esc(sectionName(sec)) + '</b>' +
      '<small>لوحة الإدارة · السنة المالية من 1 ديسمبر 2026 لـ 30 نوفمبر 2027</small></div>' +
      '<button class="oc-burger" type="button" id="admmenu" aria-expanded="' + (open ? "true" : "false") +
      '" aria-controls="admnav" aria-label="الأقسام"><span></span></button>' +
      '</div>';
    if (open) {
      /* سكريم: الصفحة اللي ورا القائمة بتعتم، والضغط عليه يقفل القائمة. */
      h += '<div id="admscrim" style="position:fixed;inset:0;background:rgba(4,32,28,.38);z-index:20"></div>';
      h += '<nav class="tg-admnav" id="admnav" style="position:relative;z-index:21" aria-label="أقسام اللوحة">';
      SECTIONS.forEach(function (x) {
        h += '<button class="tg-admnav__i' + (x.id === sec ? " is-active" : "") + '" type="button" data-section="' + x.id + '">' +
          '<span class="tg-admnav__t">' + TG.ic(SEC_ICON[x.id] || "home", 17) + ' ' + esc(x.name) + '</span>' +
          (x.id === "reports" ? '<small>' + reportMonths().length + '</small>' : "") + '</button>';
      });
      h += '</nav>';
    }
    return h;
  }

  function homeSectionHtml() {
    var company = companyTotal();
    var assigned = 0;
    S.cfg.regions.forEach(function (r) { assigned += regionTotal(r.id); });
    var gap = Math.max(0, company - assigned);
    var cc = S.cfg.collectionCompany || {};
    var dist = 0;
    S.cfg.regions.forEach(function (r) { dist += collectTarget(r.id).month; });
    var h = '<div class="tg-region"><div class="tg-region__name">لوحة الإدارة</div>' +
      '<p class="tg-muted">تارجت الشركة وتوزيعه على المناطق. الأرقام دي بتظهرلك انت بس.</p></div>';
    h += '<div class="tg-big">' +
      '<div class="tg-box"><span class="tg-box__k">' + TG.ic("target") + 'تارجت الشركة</span><strong class="tg-box__v">' + fmt(company) + '</strong>' +
        '<span class="tg-box__s">وحدة في السنة</span></div>' +
      '<div class="tg-box"><span class="tg-box__k">' + TG.ic("split") + 'غير موزع</span><strong class="tg-box__v ' + (gap > 0 ? "tg-box__v--left" : "") + '">' + fmt(gap) + '</strong>' +
        '<span class="tg-box__s">وحدة من غير منطقة</span></div>' +
    '</div>';
    h += '<div class="tg-big">' +
      '<div class="tg-box"><span class="tg-box__k">' + TG.ic("money") + 'تحصيل الشركة</span><strong class="tg-box__v" style="font-size:21px">' + fmt(cc.month) + '</strong>' +
        '<span class="tg-box__s">جنيه في الشهر · ' + fmt(cc.year) + ' في السنة</span></div>' +
      '<div class="tg-box"><span class="tg-box__k">' + TG.ic("wallet") + 'تحصيل متوزع</span><strong class="tg-box__v" style="font-size:21px">' + fmt(dist) + '</strong>' +
        '<span class="tg-box__s">جنيه في الشهر على المناطق</span></div>' +
    '</div>';
    h += '<p class="tg-hint">من القائمة (الـ3 شرط على الشمال) تختار القسم اللي عايزه: المناطق، تارجت المناطق، صندوق التقارير، المنتجات، المناديب، اللي اتسجل، والأكواد.</p>';
    return h;
  }

  function regionsSectionHtml() {
    var h = '<div class="tg-rows">';
    S.cfg.regions.forEach(function (r) {
      var t = regionTotal(r.id);
      var c = collectTarget(r.id);
      h += '<button class="tg-row tg-row--tap" type="button" data-region="' + r.id + '">' +
        '<span class="tg-row__main"><b>' + TG.ic("pin") + ' ' + esc(r.name) + '</b>' +
        '<small>' + (t > 0 ? fmt(t) + ' وحدة · تحصيل ' + money(c.month) + '/شهر' : 'التارجت فاضي — اضغط تحدده') +
        '<span class="tg-salr" id="salr-' + r.id + '">' + (regionPayBlob(r.id) ? ' · راتب المنطقة متسجل' : (planPay(r.id) ? ' · ' + planShort(planPay(r.id)) : (r.id === AGREE_REGION ? ' · ' + agreeShort() : ''))) + '</span></small></span>' +
        '<span class="tg-row__v' + (t > 0 ? "" : " tg-row__v--off") + '">' + (t > 0 ? fmt(t) : "—") + '</span>' +
      "</button>";
    });
    h += '</div>';
    h += '<div class="tg-actions" style="margin-top:10px"><button class="tg-btn" id="addregion" type="button">إضافة منطقة</button></div>';
    h += '<p class="tg-hint">اضغط على اسم المنطقة يفتح تقريرها الكامل، والتعديل من جواه. الرواتب ليها قسم لوحده في القائمة.</p>';
    return h;
  }

  /* تارجت المناطق: كل منطقة وتارجتها السنوي بالوحدات على السطر، والضغط
     بيفتح تعديل تارجت المنطقة نفسه (نفس شاشة التعديل اللي جوه تقرير المنطقة). */
  function targetsSectionHtml() {
    var h = '<div class="tg-rows">';
    S.cfg.regions.forEach(function (r) {
      var t = regionTotal(r.id);
      var c = collectTarget(r.id);
      h += '<button class="tg-row tg-row--tap" type="button" data-targets="' + r.id + '">' +
        '<span class="tg-row__main"><b>' + TG.ic("target") + ' ' + esc(r.name) + '</b>' +
        '<small>' + (t > 0 ? 'تارجت السنة بالوحدات · تحصيل ' + money(c.month) + '/شهر' : 'التارجت فاضي — اضغط تحدده') + '</small></span>' +
        '<span class="tg-row__v' + (t > 0 ? "" : " tg-row__v--off") + '">' + (t > 0 ? fmt(t) : "—") + '</span>' +
      "</button>";
    });
    h += '</div>';
    h += '<p class="tg-hint">اضغط على أي منطقة تفتح تعديل تارجتها السنوي بالوحدات وتارجت التحصيل. الحفظ بيوصل لكل مندوبين المنطقة على طول.</p>';
    return h;
  }

  /* تارجت الشركة لكل منتج: التارجت الكلي، اللي اتباع من إدخالات كل المناديب،
     الفاضل، ونسبة اللي اتباع — سنة وشهر وأسبوع. الأرقام من Firestore زي ما
     هي، والمنتج اللي ملوش إدخالات بيظهر بصفر مش بيتشال. */
  function companySectionHtml() {
    var m = TG.currentMonth();
    var w = reportWeekFor(m);
    var prods = sortedProducts(null);
    var sold = {};
    prods.forEach(function (p) { sold[p.id] = { y: 0, m: 0, w: 0, by: [] }; });
    S.cfg.regions.forEach(function (r) {
      var months = TG.aggFrom(remoteEntries || {}, r.id);
      var wa = weekAggOf(r.id, w);
      prods.forEach(function (p) {
        var sy = TG.ytdQty(months, m, p.id);
        var s = sold[p.id];
        s.y += sy;
        s.m += TG.monthQty(months, m, p.id);
        s.w += Number((wa.qty || {})[p.id] || 0);
        if (sy > 0) s.by.push(r.name + ' ' + fmt(sy));
      });
    });
    var tAll = 0, yAll = 0, mAll = 0, wAll = 0;
    prods.forEach(function (p) {
      tAll += Number((S.cfg.company || {})[p.id]) || 0;
      yAll += sold[p.id].y;
      mAll += sold[p.id].m;
      wAll += sold[p.id].w;
    });
    var h = '<h2 class="tg-h2">' + TG.ic("chart") + ' تارجت الشركة لكل منتج</h2>';
    h += '<div class="tg-big">' +
      rBox("تارجت الشركة", fmt(tAll) + ' وحدة', 'في السنة', "target") +
      rBox("اتباع من كل المناديب", fmt(yAll) + ' وحدة', 'من ' + fmt(tAll), "box") +
      '</div><div class="tg-big">' +
      rBox("فاضل من التارجت", fmt(Math.max(0, tAll - yAll)) + ' وحدة', 'الباقي للسنة', "chart") +
      rBox("نسبة اللي اتباع", TG.pctText(TG.pct(yAll, tAll)), 'من تارجت السنة', "done") +
      '</div>';
    h += '<div class="tg-rows" style="margin-top:8px">' +
      '<div class="tg-row"><span class="tg-row__main"><b>' + TG.ic("calendar") + ' الأسبوع ' + w + '</b>' +
      '<small>' + esc(TG.weekRange(w)) + ' · اتباع ' + fmt(wAll) + ' من ' + fmt(tAll / 52) + ' وحدة</small></span>' +
      '<span class="tg-row__v">' + esc(TG.pctText(TG.pct(wAll, tAll / 52))) + '</span></div>' +
      '<div class="tg-row"><span class="tg-row__main"><b>' + TG.ic("box") + ' ' + esc(TG.mLabel(m)) + '</b>' +
      '<small>اتباع ' + fmt(mAll) + ' من ' + fmt(tAll / 12) + ' وحدة</small></span>' +
      '<span class="tg-row__v">' + esc(TG.pctText(TG.pct(mAll, tAll / 12))) + '</span></div></div>';
    h += '<h2 class="tg-h2">المنتجات</h2><div class="tg-rows">';
    prods.forEach(function (p) {
      var T = Number((S.cfg.company || {})[p.id]) || 0;
      var x = sold[p.id];
      var left = Math.max(0, T - x.y);
      var byTxt = x.by.length ? x.by.join(' · ') : 'مفيش مبيعات متسجلة لسه';
      var byLabel = x.by.length ? 'مين باع: ' : '';
      h += '<div class="tg-row"><span class="tg-row__main"><b>' + TG.ic("box") + ' ' + esc(p.name) + '</b>' +
        '<small>' + esc(p.unit) + ' · تارجت الشركة ' + (T > 0 ? fmt(T) : 'مش متحدد') +
        ' · اتباع ' + fmt(x.y) + (T > 0 ? ' · فاضل ' + fmt(left) : '') + '</small>' +
        '<small style="display:block;font-weight:400;color:var(--oc-muted)">' + esc(byLabel + byTxt) + '</small></span>' +
        '<span class="tg-row__v">' + (T > 0 ? esc(TG.pctText(TG.pct(x.y, T))) : '—') +
        ' <small style="font-weight:400;color:var(--oc-muted)">الشهر ' + (T > 0 ? esc(TG.pctText(TG.pct(x.m, T / 12))) : '—') +
        ' · الأسبوع ' + (T > 0 ? esc(TG.pctText(TG.pct(x.w, T / 52))) : '—') + '</small></span></div>';
    });
    h += '</div>';
    h += '<p class="tg-hint">الرقم الكبير نسبة اللي اتباع من تارجت الشركة للسنة، واللي جنبه نسبة الشهر والأسبوع على نفس التارجت (السنة ÷ 12 و÷ 52). المبيعات مجموع إدخالات كل المناديب بعد خصم المرتجع، واللي تحت كل منتج بيقول كل منطقة باعت قد إيه.</p>';
    return h;
  }

  function productsSectionHtml() {
    var h = '<h2 class="tg-h2">الشركة لكل منتج</h2><div class="tg-rows">';
    sortedProducts(null).forEach(function (p) {
      var comp = Number((S.cfg.company || {})[p.id]) || 0;
      var asg = assignedOf(p.id);
      var rest = Math.max(0, comp - asg);
      h += '<div class="tg-row"><span class="tg-row__main"><b>' + TG.ic("box") + ' ' + esc(p.name) + '</b><small>' + esc(p.unit) +
        ' · متوزع ' + fmt(asg) + '</small></span>' +
        '<span class="tg-row__v">' + fmt(comp) + (rest > 0 ? ' <small style="font-weight:400;color:var(--oc-muted)">(' + fmt(rest) + ' فاضي)</small>' : '') + '</span></div>';
    });
    h += '</div><p class="tg-hint">الرقم الكبير تارجت الشركة للمنتج في السنة، واللي بين قوسين لسه مش متوزع على أي منطقة.</p>';
    return h;
  }

  function entriesSectionHtml() {
    var h = '<h2 class="tg-h2">اللي المندوبين سجلوه</h2>' + repRowsHtml();
    h += '<p class="tg-hint">' + (live ? 'الأرقام دي لايف من Firestore دلوقتي. ' : (remoteUpdated ? 'آخر تحديث من الملف: ' + esc(remoteUpdated) + ' · ' : '')) +
      'أرقام المناديب هي اللي بتنزل من الباقي.</p>';
    return h;
  }

  function codesSectionHtml() {
    return '<h2 class="tg-h2">الأكواد</h2><div class="tg-rows"><div class="tg-p">' +
      '<div class="tg-p__top"><b>' + TG.ic("key") + ' كود الإدارة</b><span>بيفتح اللوحة دي بس</span></div>' +
      '<div class="tg-p__sub">لو حسيت إن حد عرفه، غيّره من هنا. الكود القديم بيقف على طول، والجديد بيظهرلك مرة واحدة.</div>' +
      '<div class="tg-actions"><button class="tg-btn tg-btn--o" id="chgpass" type="button">تغيير كود الإدارة</button></div></div></div>';
  }

  function adminSectionHtml(sec) {
    if (sec === "regions") return regionsSectionHtml();
    if (sec === "salaries") return salariesSectionHtml();
    if (sec === "targets") return targetsSectionHtml();
    if (sec === "company") return companySectionHtml();
    if (sec === "reports") return reportsSectionHtml();
    if (sec === "products") return productsSectionHtml();
    if (sec === "reps") return repsSectionHtml();
    if (sec === "entries") return entriesSectionHtml();
    if (sec === "codes") return codesSectionHtml();
    return homeSectionHtml();
  }

  function renderManager() {
    if (S.view.screen === "edit" && S.view.editRegion) return renderEdit(S.view.editRegion);

    var sec = S.view.section || "home";
    var html = adminBarHtml(sec);
    if (authErr) html += '<p class="tg-err">' + esc(authErr) + '</p>';
    if (S.view.msg) html += '<p class="tg-ok">' + esc(S.view.msg) + '</p>';
    html += adminSectionHtml(sec);

    app.innerHTML = html;
    var mb = $("#admmenu");
    if (mb) mb.addEventListener("click", function () {
      S.view.menu = !S.view.menu;
      render();
    });
    var sc = $("#admscrim");
    if (sc) sc.addEventListener("click", function () {
      S.view.menu = false;
      render();
    });
    all("button[data-section]").forEach(function (b) {
      b.addEventListener("click", function () {
        S.view.section = b.getAttribute("data-section");
        S.view.menu = false;
        S.view.err = null;
        S.view.msg = null;
        render();
      });
    });
    all("button[data-region]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        /* الضغط على اسم المنطقة بيفتح تقريرها الكامل، والتعديل من جواه. */
        S.view.reportRegion = btn.getAttribute("data-region");
        S.view.screen = "rreport";
        S.view.err = null;
        S.view.msg = null;
        render();
      });
    });
    all("button[data-targets]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        S.view.editRegion = btn.getAttribute("data-targets");
        S.view.screen = "edit";
        S.view.err = null;
        S.view.msg = null;
        render();
      });
    });
    all("button[data-report]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        S.view.reportMonth = btn.getAttribute("data-report");
        S.view.reportFrom = "main";
        S.view.screen = "mreport";
        render();
      });
    });
    var ab = $("#addrep");
    if (ab) ab.addEventListener("click", addRep);
    var cb = $("#chgpass");
    if (cb) cb.addEventListener("click", function () {
      S.view.screen = "mgrpass";
      S.view.err = null;
      S.view.msg = null;
      render();
    });
    var arb = $("#addregion");
    if (arb) arb.addEventListener("click", function () {
      S.view.screen = "addregion";
      S.view.err = null;
      S.view.msg = null;
      render();
    });
    all("button[data-entry]").forEach(function (b) {
      b.addEventListener("click", function () {
        var rid = b.getAttribute("data-entry");
        var rep = null;
        for (var i = 0; i < reps.length; i++) { if (reps[i].id === rid) rep = reps[i]; }
        if (!rep) return;
        S.view.repEntry = rep;
        S.view.screen = "repentry";
        S.view.err = null;
        render();
      });
    });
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
    all("button[data-editreg]").forEach(function (b) {
      b.addEventListener("click", function () {
        S.view.editRegion = b.getAttribute("data-editreg");
        S.view.screen = "edit";
        S.view.err = null;
        S.view.msg = null;
        render();
      });
    });
    all("button[data-salbtn]").forEach(function (b) {
      b.addEventListener("click", function () {
        var rid = b.getAttribute("data-salbtn");
        var box = $("#salbox-" + rid);
        if (!box) return;
        box.innerHTML = '<input class="tg-input tg-salcode" id="salcode-' + rid + '" type="text" dir="ltr" autocomplete="off" spellcheck="false" placeholder="كود المنطقة">';
        var inp = $("#salcode-" + rid);
        if (inp) inp.focus();
        var go = function () {
          var code = String((inp && inp.value) || "").trim().toUpperCase();
          if (!code) return;
          var blob = (S.cfg.payRegion || {})[rid] || null;
          if (!blob || !blob.ct) { toast("مفيش راتب متسجل للمنطقة دي."); return; }
          decryptPay(code, rid, blob).then(function (p) {
            if (!p) { toast("الكود مش بيفتح راتب المنطقة دي."); return; }
            payCodes[rid] = code;
            try { lsSet(K_PAYCODES, JSON.stringify(payCodes)); } catch (e) {}
            editPayCache[rid] = p;
            render();
            toast("الراتب ظاهر على الجهاز ده.");
          });
        };
        if (inp) inp.addEventListener("keydown", function (e) { if (e.key === "Enter") go(); });
        box.insertAdjacentHTML("beforeend", '<button class="tg-btn tg-btn--sm" type="button" id="salok-' + rid + '">تم</button>');
        var ok = $("#salok-" + rid);
        if (ok) ok.addEventListener("click", go);
      });
    });
    fillSalaries();
  }

  /* ---------- رواتب المناطق ----------
     الراتب متخزن مشفر بكود كل منطقة، فالمدير بيدخل كود المنطقة مرة واحدة
     على الجهاز ده ويفضل ظاهر بعدها. مفيش أي رقم راتب في أي ملف على الموقع. */

  /* بنود اتفاق النسبة، سطر لكل بند. */
  function agreeLinesHtml() {
    var a = PCT_AGREE || { bands: [] };
    return (a.bands || []).map(function (b) {
      return '<span class="tg-agree__l"><b>' + b.pct + '%</b> · ' + esc(b.cond) + '</span>';
    }).join("");
  }
  function agreeShort() {
    var a = PCT_AGREE || { bands: [] };
    return "نظام النسبة " + (a.bands || []).map(function (b) { return b.pct + "%"; }).join("/");
  }

  function regionPayBlob(id) { var b = (S.cfg.payRegion || {})[id]; return (b && b.ct) ? b : null; }

  /* خطة 2027 من ملف الشركة: الأرقام اللي متفق عليها لكل منطقة قبل ما المدير
     يسجلها. بتتعرض في «رواتب المناطق» وفي تعديل المنطقة بنفس الأرقام، ولو
     المدير سجل راتب مشفر بيبقى هو اللي يظهر. */
  var PLAN_PAY = {
    assiut: {
      basic: 12000,
      car: 8000,
      bonus: [
        { at: 200000, amount: 6000, pct: 3 },
        { at: 300000, amount: 15000, pct: 5 },
        { at: 400000, amount: 24000, pct: 6 },
        { at: 500000, amount: 40000, pct: 8 }
      ]
    }
  };
  function planPay(id) { return PLAN_PAY[id] || null; }
  function planShort(p) {
    if (!p) return "";
    var bits = [];
    if (Number(p.basic) > 0) bits.push("راتب " + salMoney(p.basic));
    if (Number(p.car) > 0) bits.push("مواصلات " + salMoney(p.car));
    var t = payTiers(p);
    if (t.length) bits.push(t.length + " شرايح");
    return bits.join(" · ");
  }
  function salMoney(n) { return fmt(Math.round(Number(n) || 0)); }
  function salText(p) {
    if (!p) return "";
    var bits = [];
    if (Number(p.basic) > 0) bits.push("راتب " + salMoney(p.basic));
    if (Number(p.car) > 0) bits.push("مواصلات " + salMoney(p.car));
    var t = payTiers(p);
    if (t.length) bits.push(t.length + " شرايح بونص · أعلاها " + salMoney(t[t.length - 1].amount) + " عند " + salMoney(t[t.length - 1].at));
    return bits.length ? bits.join(" · ") : "";
  }
  function salTiersText(p) {
    var t = payTiers(p);
    if (!t.length) return "";
    return t.map(function (x) {
      return salMoney(x.at) + " ← " + salMoney(x.amount) + (x.pct ? " (" + x.pct + "%)" : "");
    }).join("<br>");
  }

  function salariesSectionHtml() {
    var h = '<h2 class="tg-h2">' + TG.ic("wallet") + ' رواتب المناطق</h2><div class="tg-rows">';
    S.cfg.regions.forEach(function (r) {
      var blob = (S.cfg.payRegion || {})[r.id] || null;
      var known = editPayCache[r.id];
      var plan = (!known && !(blob && blob.ct)) ? planPay(r.id) : null;
      var shown = known || plan;
      var isAgree = r.id === AGREE_REGION && !shown && !(blob && blob.ct);
      h += '<div class="tg-row"><span class="tg-row__main"><b>' + TG.ic(isAgree ? "percent" : "pin") + ' ' + esc(r.name) + '</b>' +
        '<small id="sal-' + r.id + '">' + (shown ? esc(salText(shown)) + (plan ? ' · من خطة 2027' : '') : (blob && blob.ct ? "مشفر — اضغط «إظهار» واكتب كود المنطقة" : (isAgree ? "مفيش راتب ثابت — اتفاق نسبة على الشركة" : "مفيش راتب متسجل للمنطقة دي"))) + '</small>' +
        '<small class="tg-salt" id="salt-' + r.id + '">' + (shown ? salTiersText(shown) : (isAgree ? agreeLinesHtml() : "")) + '</small>' +
        '</span><span id="salbox-' + r.id + '">' +
        (blob && blob.ct && !known ? '<button class="tg-btn tg-btn--o tg-btn--sm" type="button" data-salbtn="' + r.id + '">إظهار</button>' : '') +
        '<button class="tg-btn tg-btn--o tg-btn--sm" type="button" data-editreg="' + r.id + '">تعديل</button>' +
        '</span></div>';
    });
    h += '</div>';
    h += '<p class="tg-hint">الراتب اللي متسجل مشفر بكود المنطقة بيظهر أول، ولو مش متسجل بيظهر رقم خطة 2027 لحد ما تحفظه. «تعديل» بيفتح نفس شاشة المنطقة اللي فيها الراتب والبونص، واللي تحفظه هناك هو اللي يظهر هنا.</p>';
    return h;
  }

  /* بيملا الرواتب اللي كودها متحفظ على الجهاز، من غير ما يوقف الصفحة. */
  function fillSalaries() {
    S.cfg.regions.forEach(function (r) {
      var el = $("#sal-" + r.id), tel = $("#salt-" + r.id);
      var known = editPayCache[r.id];
      if (known) {
        if (el) el.textContent = salText(known);
        if (tel) tel.innerHTML = salTiersText(known);
        var rel = $("#salr-" + r.id);
        if (rel) rel.textContent = " · " + salText(known);
        return;
      }
      var blob = (S.cfg.payRegion || {})[r.id];
      var code = payCodes[r.id];
      if (!blob || !blob.ct || !code) return;
      decryptPay(code, r.id, blob).then(function (p) {
        if (!p) return;
        editPayCache[r.id] = p;
        var e2 = $("#sal-" + r.id), t2 = $("#salt-" + r.id);
        if (e2) e2.textContent = salText(p);
        if (t2) t2.innerHTML = salTiersText(p);
        var rel = $("#salr-" + r.id);
        if (rel) rel.textContent = " · " + salText(p);
      });
    });
  }

  /* فيه مندوب في المنطقة دي متسجل له راتب؟ */
  function regionHasPay(regionId) {
    var b = (S.cfg.payRegion || {})[regionId];
    if (b && b.ct) return true;
    for (var i = 0; i < reps.length; i++) {
      if (reps[i].region === regionId && reps[i].hasPay) return true;
    }
    return false;
  }

  function renderEdit(regionId) {
    var region = regionById(regionId) || { id: regionId, name: regionId };
    var ct = collectTarget(regionId);
    var html = "";
    html += '<div class="tg-region"><div class="tg-region__name">تارجت ' + esc(region.name) + '</div>' +
      '<p class="tg-muted">كميات المنتجات وتارجت التحصيل. اللي تسيبه فاضي يبقى صفر، والحفظ بيظهر على كل الأجهزة اللي في المنطقة دي في نفس اللحظة.</p></div>';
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

    /* الراتب على مستوى المنطقة: بيتخزن مشفر بكود المنطقة في Firestore،
       والإدارة بس اللي بتقراه. المندوب مابيتسألش عن كود المنطقة أبدًا. */
    var pcode = payCodes[regionId] || "";
    var rblob = (S.cfg.payRegion || {})[regionId] || null;
    if (pcode && rblob && !editPayCache[regionId]) {
      decryptPay(pcode, regionId, rblob).then(function (p) { editPayCache[regionId] = p || {}; render(); });
    }
    var pv = editPayCache[regionId] || ((rblob && rblob.ct) ? {} : (planPay(regionId) || {}));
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
      '<div class="tg-p__top"><b>كود المنطقة</b><span>مفتاح تشفير الراتب</span></div>' +
      '<label class="tg-p__in"><span>الكود</span><input class="tg-input" type="text" dir="ltr" id="pcode" autocomplete="off" spellcheck="false" value="' + esc(pcode) + '" placeholder="كود المنطقة"></label>' +
      '<div class="tg-actions"><button class="tg-btn tg-btn--o" id="rotate" type="button">تجديد كود المنطقة</button></div>' +
    "</div></div>";
    html += '<p class="tg-hint">الراتب بيتخزن مشفر بكود المنطقة. الكود بيتحفظ على الجهاز ده، ومش بيظهر في أي ملف على الموقع. تجديد الكود بيعيد تشفير الراتب بيه، ومابيغيّرش كود أي مندوب.</p>';

    html += '<div class="tg-actions">' +
      '<button class="tg-btn" id="pub" type="button"' + (S.view.busy ? " disabled" : "") + '>' +
      (S.view.busy ? "بنحفظ…" : "حفظ") + '</button>' +
      '<button class="tg-btn tg-btn--o" id="back" type="button">رجوع</button></div>';
    html += '<p class="tg-hint">التارجت بيتخزن في Firestore، وبيتنزل نسخة منه على مستند كل مندوب في المنطقة، فمندوب المنطقة بس هو اللي بيشوفه. الراتب والبونص بيتسجلوا لكل مندوب لوحده من «المناديب وأكوادهم».</p>';

    app.innerHTML = html;
    $("#back").addEventListener("click", function () {
      S.view.screen = "main"; S.view.editRegion = null; S.view.err = null; S.view.msg = null; render();
    });
    var rb = $("#rotate");
    if (rb) rb.addEventListener("click", function () {
      S.view.screen = "rotate";
      S.view.rotateRegion = regionId;
      S.view.err = null;
      S.view.msg = null;
      S.view.newRegionCode = null;
      render();
    });
    $("#pub").addEventListener("click", function () {
      var targets = {};
      all("input[data-t]").forEach(function (input) {
        var v = parseQty(input.value);
        if (v > 0) targets[input.getAttribute("data-t")] = v;
      });
      var month = parseQty($("#cm").value);
      var year = parseQty($("#cy").value) || month * 12;
      var pcodeNow = String(($("#pcode") || {}).value || "").trim().toUpperCase().replace(/\s+/g, "");
      var payObj = { basic: parseQty(($("#pbasic") || {}).value), car: parseQty(($("#pcar") || {}).value), bonus: [] };
      all("input[data-bt]").forEach(function (inp) {
        var idx = inp.getAttribute("data-bt");
        var at = parseQty(inp.value);
        var am = parseQty(($('[data-ba="' + idx + '"]') || {}).value);
        var pc = parseQty(($('[data-bp="' + idx + '"]') || {}).value);
        if (at > 0 || am > 0) payObj.bonus.push({ at: at, amount: am, pct: pc > 0 ? pc : null });
      });
      var hasPay = payObj.basic > 0 || payObj.car > 0 || payObj.bonus.length > 0;
      if (hasPay && !pcodeNow) { S.view.err = "اكتب كود المنطقة الأول عشان نقدر نشفر الراتب."; render(); return; }
      if (hasPay) payObj.bonus = payTiers(payObj);
      S.view.busy = true; S.view.err = null; S.view.msg = null; render();
      (hasPay ? encryptPay(pcodeNow, regionId, payObj) : Promise.resolve(null)).then(function (blob) {
        if (pcodeNow) { payCodes[regionId] = pcodeNow; lsSet(K_PAYCODES, JSON.stringify(payCodes)); editPayCache[regionId] = hasPay ? payObj : {}; }
        return fsSaveRegion(regionId, region.name, region.sheet || "", targets, month, year, false, blob, hasPay || !!pcodeNow);
      }).then(function () {
        return fanOutRegion(regionId);
      }).then(function () {
        S.view.busy = false;
        S.view.msg = "اتحفظ. الأرقام الجديدة وصلت لكل مندوب في المنطقة.";
        render();
      }).catch(function () {
        S.view.busy = false;
        S.view.err = "مش قادر أحفظ دلوقتي. جرّب تاني.";
        render();
      });
    });
  }

  /* ---------- إضافة منطقة ---------- */
  /* معرّف قصير للمنطقة: حروف وأرقام إنجليزي، لأن قواعد Firestore بتقارنه
     بمستندات المناديب وأرقامهم، وحدها 12 حرف. */
  function regionIdNew() {
    var hex = "";
    try {
      var b = new Uint8Array(4);
      (window.crypto || window.msCrypto).getRandomValues(b);
      for (var i = 0; i < b.length; i++) hex += ("0" + b[i].toString(16)).slice(-2);
    } catch (e) {
      hex = ("00000000" + Math.floor(Math.random() * 4294967295).toString(16)).slice(-8);
    }
    return "r" + hex.slice(0, 7);
  }

  function regionFields(name, sheet, targets, month, year, payBlobNew, touchPay) {
    var tf = {};
    Object.keys(targets || {}).forEach(function (pid) {
      tf[pid] = { integerValue: String(Math.round(targets[pid])) };
    });
    var f = {
      name: { stringValue: String(name) },
      sheet: { stringValue: String(sheet || "") },
      targets: { mapValue: { fields: tf } },
      collectionMonth: { integerValue: String(Math.round(month || 0)) },
      collectionYear: { integerValue: String(Math.round(year || 0)) },
      v: { integerValue: 1 },
      created: { timestampValue: new Date().toISOString() }
    };
    if (touchPay) {
      f.pay = payBlobNew ? payMapOf(payBlobNew) : { mapValue: { fields: {} } };
    }
    return f;
  }

  /* الحفظ في Firestore بجلسة الإدارة. القواعد بترفض الكتابة دي من غير حساب
     الإدارة، فحتى لو حد لعب في الصفحة مش هيعرف يعدل تارجت ولا تحصيل. */
  function fsSaveRegion(id, name, sheet, targets, month, year, isNew, payBlobNew, touchPay) {
    return token().then(function (t) {
      var fields = regionFields(name, sheet, targets, month, year, payBlobNew, touchPay);
      var url;
      if (isNew) {
        url = TG.REGIONS_URL + "?documentId=" + id;
      } else {
        /* بنكتب الحقول اللي بعتناها بس: الحفظ من غير ما تلمس الراتب
           مايمسحش الراتب اللي متسجل قبل كده. */
        url = TG.REGIONS_URL + "/" + id + "?" + Object.keys(fields).map(function (k) {
          return "updateMask.fieldPaths=" + encodeURIComponent(k);
        }).join("&");
      }
      return fetch(url, {
        method: isNew ? "POST" : "PATCH",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + t },
        body: JSON.stringify({ fields: fields })
      }).then(function (r) {
        if (!r.ok) throw new Error("save " + r.status);
        return TG.reloadRegions(t);
      });
    });
  }

  /* نسخة من تارجت المنطقة على مستند كل مندوب فيها، عشان المندوب يقرا أرقام
     منطقته من مستنده هو، من غير ما يقرا مجموعة المناطق (اللي للإدارة بس). */
  function cfgFields(regionId) {
    var tf = {};
    var t = (S.cfg.targets && S.cfg.targets[regionId]) || {};
    Object.keys(t).forEach(function (pid) { tf[pid] = { integerValue: String(Math.round(t[pid])) }; });
    var c = collectTarget(regionId);
    return {
      regionName: { stringValue: String((regionById(regionId) || {}).name || regionId) },
      cfg: { mapValue: { fields: {
        targets: { mapValue: { fields: tf } },
        collectionMonth: { integerValue: String(Math.round(c.month || 0)) },
        collectionYear: { integerValue: String(Math.round(c.year || 0)) }
      } } }
    };
  }
  function fanOutRegion(regionId) {
    var list = reps.filter(function (x) { return x.region === regionId; });
    if (!list.length) return Promise.resolve(0);
    return token().then(function (t) {
      var fields = cfgFields(regionId);
      return Promise.all(list.map(function (x) {
        return fetch(FS_BASE + "/reps/" + x.id + "?updateMask.fieldPaths=regionName&updateMask.fieldPaths=cfg", {
          method: "PATCH",
          headers: { "Content-Type": "application/json", Authorization: "Bearer " + t },
          body: JSON.stringify({ fields: fields })
        }).then(function (r) {
          if (!r.ok) throw new Error("fanout " + r.status);
        });
      }));
    }).then(function () { return list.length; });
  }

  function renderAddRegion() {
    var html = "";
    html += '<div class="tg-region"><div class="tg-region__name">إضافة منطقة</div>' +
      '<p class="tg-muted">اكتب اسم المنطقة واسمها في الشيت، وتارجت كل منتج في السنة، وتارجت التحصيل في الشهر. المنطقة بتظهر في القايمة على طول وبتشتغل من غير نشر.</p></div>';
    if (S.view.err) html += '<p class="tg-err">' + esc(S.view.err) + '</p>';

    html += '<h2 class="tg-h2">المنطقة</h2><div class="tg-list"><div class="tg-p">' +
      '<label class="tg-p__in"><span>اسم المنطقة (اللي المندوب هيشوفه)</span>' +
      '<input class="tg-input" type="text" id="rn" placeholder="مثال: المنوفية" autocomplete="off"></label>' +
      '<label class="tg-p__in"><span>اسمها في الشيت</span>' +
      '<input class="tg-input" type="text" id="rs" placeholder="نفس الاسم في شيت المناديب" autocomplete="off"></label>' +
      "</div></div>";

    html += '<h2 class="tg-h2">تارجت التحصيل</h2><div class="tg-list"><div class="tg-p">' +
      '<div class="tg-p__top"><b>في الشهر</b><span>جنيه</span></div>' +
      '<label class="tg-p__in"><span>المطلوب تحصيله في الشهر</span>' +
      '<input class="tg-input" type="text" inputmode="decimal" dir="ltr" id="rcm" placeholder="0"></label>' +
      '<p class="tg-hint" id="rcy">في السنة = الشهر × 12</p>' +
      "</div></div>";

    html += '<h2 class="tg-h2">كميات المنتجات في السنة</h2><div class="tg-list">';
    sortedProducts(null).forEach(function (p) {
      html += '<div class="tg-p">' +
        '<div class="tg-p__top"><b>' + esc(p.name) + '</b><span>' + esc(p.unit) + '</span></div>' +
        '<label class="tg-p__in"><span>التارجت</span>' +
        '<input class="tg-input" type="text" inputmode="decimal" dir="ltr" data-nt="' + p.id + '" placeholder="0"></label>' +
        (p.alt ? '<p class="tg-hint">لو دخل باكات ' + esc(p.alt.unit) + '، التارجت بيتحسب باللتر (الباك ' + esc(p.alt.unit) + ' = ' + esc(String(p.alt.size)) + ' لتر).</p>' : "") +
        "</div>";
    });
    html += "</div>";

    html += '<div class="tg-actions">' +
      '<button class="tg-btn" id="rsave" type="button"' + (S.view.busy ? " disabled" : "") + '>' + (S.view.busy ? "بنحفظ…" : "حفظ المنطقة") + '</button>' +
      '<button class="tg-btn tg-btn--o" id="rback" type="button">رجوع</button></div>';
    html += '<p class="tg-hint">المنطقة بتتخزن في Firestore، وبتظهر للمندوب أول ما تديله كود من «المناديب وأكوادهم».</p>';

    app.innerHTML = html;
    $("#rback").addEventListener("click", function () {
      S.view.screen = "main"; S.view.err = null; render();
    });
    var cm = $("#rcm");
    if (cm) cm.addEventListener("input", function () {
      var v = parseQty(cm.value);
      if ($("#rcy")) $("#rcy").textContent = v > 0 ? ("في السنة = " + fmt(v * 12) + " جنيه") : "في السنة = الشهر × 12";
    });
    $("#rsave").addEventListener("click", function () {
      var name = String(($("#rn") || {}).value || "").trim();
      var sheet = String(($("#rs") || {}).value || "").trim();
      if (name.length < 2) { S.view.err = "اكتب اسم المنطقة."; render(); return; }
      var targets = {};
      all("input[data-nt]").forEach(function (inp) {
        var v = parseQty(inp.value);
        if (v > 0) targets[inp.getAttribute("data-nt")] = v;
      });
      if (!Object.keys(targets).length) { S.view.err = "اكتب تارجت منتج واحد على الأقل."; render(); return; }
      var month = parseQty(($("#rcm") || {}).value);
      S.view.busy = true; S.view.err = null; render();
      fsSaveRegion(regionIdNew(), name, sheet, targets, month, month * 12, true).then(function () {
        S.view.busy = false;
        S.view.screen = "main";
        S.view.msg = "المنطقة «" + name + "» اتضافت. تقدر تديلها مندوب من تحت.";
        render();
      }).catch(function () {
        S.view.busy = false;
        S.view.err = "مش قادر أحفظ المنطقة دلوقتي. جرّب تاني.";
        render();
      });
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
  /* تسجيل جهاز الإدارة للتقرير الشهري. لو التنبيهات مفعّلة على الجهاز ده
     بالفعل، بيتسجل بعلامة manager من غير أي ضغطة. لو مش مفعّلة، مفيش حاجة
     بتحصل هنا — هو بيدوس زرار التنبيهات مرة واحدة. */
  function syncManagerPush() {
    try { if (window.OCPush && OCPush.syncRegion) OCPush.syncRegion("manager"); } catch (e) {}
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
    return token().then(function (t) {
      return Promise.all([
        fsList("reps"),
        fsList("entries"),
        fetch(FS_BASE + "/meta/company", { headers: { Authorization: "Bearer " + t } })
          .then(function (r) { return r.ok ? r.json() : null; })
          .catch(function () { return null; }),
        fsList("reports").catch(function () { return []; }),
        TG.reloadRegions(t)
      ]);
    }).then(function (res) {
      if (res[2] && res[2].fields) TG.mergeCompany(res[2].fields);
      reportsList = {};
      (res[3] || []).forEach(function (d) {
        var f = d.fields || {};
        var k = (f.month && f.month.stringValue) || "";
        if (k) reportsList[k] = f;
      });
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
        /* المرتجع: خريطة لوحدها في نفس مستند الأسبوع. */
        var rf = (f.r && f.r.mapValue && f.r.mapValue.fields) || {};
        var rr = {};
        Object.keys(rf).forEach(function (pid) {
          var n = Number(rf[pid].integerValue || 0);
          if (n > 0) rr[pid] = n;
        });
        if (!regions[rep.region]) regions[rep.region] = {};
        var R = regions[rep.region][String(w)] || (regions[rep.region][String(w)] = { q: {}, r: {}, c: 0 });
        R.r = R.r || {};
        Object.keys(q).forEach(function (pid) { R.q[pid] = (R.q[pid] || 0) + q[pid]; });
        Object.keys(rr).forEach(function (pid) { R.r[pid] = (R.r[pid] || 0) + rr[pid]; });
        R.c += c;
        if (!perRep[k]) perRep[k] = {};
        perRep[k][String(w)] = { q: q, r: rr, c: c };
      });
      remoteEntries = regions;
      remoteByRep = perRep;
      remoteUpdated = "دلوقتي";
      live = true;
      authErr = "";
    }).catch(function () {
      live = false;
      var url = new URL("data/entries.json", location.href).href;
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
      h += '<div class="tg-p__top" style="margin-top:10px"><b>شريحة بونص ' + (i + 1) + '</b></div>' +
        '<div class="tg-p__sub" style="display:flex;gap:6px">' +
        '<input class="tg-input" type="text" inputmode="decimal" dir="ltr" data-tat="' + i + '" placeholder="لو حصّل">' +
        '<input class="tg-input" type="text" inputmode="decimal" dir="ltr" data-tam="' + i + '" placeholder="البونص">' +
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
      var snap = cfgFields(region);
      var fields = {
        name: { stringValue: name },
        region: { stringValue: region },
        regionName: snap.regionName,
        cfg: snap.cfg,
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
    var h = '<h2 class="tg-h2">' + TG.ic("person") + ' المناديب وأكوادهم</h2>';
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
          h += '<div class="tg-row"><span class="tg-row__main"><b>' + TG.ic("person") + ' ' + esc(x.name || "من غير اسم") + '</b>' +
            '<small>' + esc(r.name) + (x.active ? '' : ' · متوقف') + ' · ' + (x.hasPay ? 'الراتب متسجل' : 'مفيش راتب') + '</small></span>' +
            '<span class="tg-row__v">' + (st ? fmt(st.q) + ' وحدة · ' + money(st.c) : '—') + '</span></div>' +
            '<div class="tg-actions" style="margin:-6px 0 12px"><button class="tg-btn tg-btn--o" type="button" data-entry="' + x.id + '">سجّل له</button>' +
            '<button class="tg-btn tg-btn--o" type="button" data-pay="' + x.id + '">راتب وبونص</button></div>';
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
        '<div class="tg-p__top"><b>' + TG.ic("clipboard") + ' ' + esc(r.name) + '</b><span>' + (has ? 'الأسبوع ' + TG.currentWeek() : 'مفيش تسجيل لسه') + '</span></div>' +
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
  /* كود الإدارة بيتم التحقق منه عند Firebase Auth نفسه (إيميل الإدارة +
     الكود كباسورد)، فمفيش أي هاش لكود الإدارة في أي ملف على الموقع.
     أي كود تاني بيروح لمستند المندوب. */
  function adminTryUnlock(c) {
    if (!(window.crypto && window.crypto.subtle)) {
      S.view.err = "المتصفح مش قادر يتحقق من الكود. افتح الصفحة من لينك https.";
      render();
      return;
    }
    signIn(c).then(function () {
      mgrOldCode = c;
      setUnlock({ role: "manager" });
      syncManagerPush();
      return loadRemote();
    }).then(function () {
      render();
    }).catch(function () {
      auth = null;
      lsDel(K_AUTH);
      TG.unlockRep(c);
    });
  }

  function adminRender() {
    if (S.view.screen === "repentry" && S.view.repEntry) return renderRepEntry(S.view.repEntry);
    if (S.view.screen === "pay" && S.view.payRep) return renderPayForm(S.view.payRep);
    if (S.view.screen === "addregion") return renderAddRegion();
    if (S.view.screen === "mgrpass") return renderChangePass();
    if (S.view.screen === "rreport" && S.view.reportRegion) return renderRegionReport(S.view.reportRegion);
    if (S.view.screen === "mreport" && S.view.reportMonth) return renderReportMonth(S.view.reportMonth);
    if (S.view.screen === "rotate") return renderRotate(S.view.rotateRegion);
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
    if (ed && ed[1]) {
      S.view.editRegion = ed[1];
      S.view.screen = "edit";
    }
  }

  /* خروج: بنمسح الجلسة والبيانات المؤقتة، ونرجع لشاشة الكود. */
  function signOut() {
    lsDel(K_AUTH);
    auth = null;
    mgrOldCode = "";
    authErr = "";
    reps = [];
    remoteEntries = null;
    remoteByRep = {};
    remoteUpdated = "";
    live = false;
    newRep = null;
    S.view.payRep = null;
    S.view.repEntry = null;
    S.view.screen = "main";
  }

  /* ---------- المدير بيسجل أرقام مندوب بنفسه ---------- */
  function renderRepEntry(rep) {
    var w = TG.currentWeek();
    var region = regionById(rep.region) || { name: rep.region };
    var html = '<div class="tg-region"><div class="tg-region__name">أرقام ' + esc(rep.name) + '</div>' +
      '<p class="tg-muted">' + esc(region.name) + ' · الأسبوع ' + w + '. اللي تكتبه هنا بيتحفظ في Firestore، ومندوبه هيشوفه أول ما يفتح.</p></div>';
    html += '<div class="tg-rows">';
    sortedProducts(rep.region).forEach(function (p) {
      var t = targetOf(rep.region, p.id);
      var alt = p.alt;
      html += '<div class="tg-p"><div class="tg-inrow"><div class="tg-inrow__t">' +
        '<div class="tg-p__top"><b>' + esc(p.name) + '</b><span>' + esc(p.unit) + '</span></div>' +
        (t > 0 ? '<div class="tg-p__sub">تارجت الشهر ' + fmt(t / 12) + ' ' + esc(p.unit) + '</div>' : '') +
        '</div><input class="tg-input tg-input--num" type="text" inputmode="decimal" dir="ltr" data-mp="' + p.id + '" placeholder="0"></div>';
      if (alt) {
        html += '<div class="tg-inrow" style="margin-top:8px"><div class="tg-inrow__t">' +
          '<div class="tg-p__top"><b>' + esc(alt.unit) + '</b><span>' + esc(p.name) + '</span></div></div>' +
          '<input class="tg-input tg-input--num" type="text" inputmode="decimal" dir="ltr" data-mp="' + p.id + ':alt" placeholder="0"></div>';
      }
      html += '</div>';
    });
    html += '</div>';
    html += '<h2 class="tg-h2">التحصيل</h2><div class="tg-p"><div class="tg-inrow">' +
      '<div class="tg-inrow__t"><div class="tg-p__top"><b>المحصّل الأسبوع ده</b><span>جنيه</span></div></div>' +
      '<input class="tg-input tg-input--num" type="text" inputmode="decimal" dir="ltr" id="mcol" placeholder="0"></div></div>';
    html += '<div class="tg-actions"><button class="tg-btn" id="msave" type="button">حفظ</button>' +
      '<button class="tg-btn tg-btn--o" id="mback" type="button">رجوع</button></div>' +
      '<p class="tg-muted" id="mload" style="margin-top:10px"></p>';
    app.innerHTML = html;

    $("#mback").addEventListener("click", function () {
      S.view.screen = "main"; S.view.repEntry = null; render();
    });
    /* الحفظ بيستبدل أرقام الأسبوع اللي على الشاشة. لو مقدرناش نقرا
       أرقام المندوب الحالية، بنقفل الحفظ بدل ما نكتب صفر على شغله. */
    var ready = false;
    var saveBtn = $("#msave");
    saveBtn.disabled = true;
    function markReady(ok, msg) {
      ready = !!ok;
      saveBtn.disabled = !ok;
      var note = $("#mload");
      if (note) note.textContent = ok ? "" : (msg || "");
    }
    token().then(function (t) {
      return fetch(FS_BASE + "/entries/" + rep.id + "_" + w, { headers: { Authorization: "Bearer " + t } });
    }).then(function (r) {
      if (r.status === 404) { markReady(true); return null; }
      if (!r.ok) throw new Error("read " + r.status);
      return r.json();
    })
      .then(function (d) {
        if (d === null) return;
        markReady(true);
        if (!d || !d.fields) return;
        var f = d.fields;
        var qf = (f.q && f.q.mapValue && f.q.mapValue.fields) || {};
        all("input[data-mp]").forEach(function (inp) {
          var k = inp.getAttribute("data-mp");
          if (qf[k] && qf[k].integerValue) inp.value = qf[k].integerValue;
        });
        if (f.c && f.c.integerValue && $("#mcol")) $("#mcol").value = f.c.integerValue;
      }).catch(function () {
        markReady(false, "مش قادر أقرا أرقام المندوب دلوقتي. جرّب تاني بعد شوية.");
      });

    $("#msave").addEventListener("click", function () {
      if (!ready) return;
      var qf = {};
      all("input[data-mp]").forEach(function (inp) {
        var v = parseQty(inp.value);
        if (v > 0) qf[inp.getAttribute("data-mp")] = { integerValue: String(Math.round(v)) };
      });
      var c = parseQty(($("#mcol") || {}).value) || 0;
      token().then(function (t) {
        return fetch(FS_BASE + "/entries/" + rep.id + "_" + w, {
          method: "PATCH",
          headers: { "Content-Type": "application/json", Authorization: "Bearer " + t },
          body: JSON.stringify({ fields: {
            region: { stringValue: rep.region },
            week: { integerValue: String(w) },
            c: { integerValue: String(Math.round(c)) },
            q: { mapValue: { fields: qf } },
            v: { integerValue: "1" },
            k: { stringValue: rep.id },
            updated: { timestampValue: new Date().toISOString() }
          } })
        });
      }).then(function (r) {
        if (!r.ok) throw new Error("save " + r.status);
        S.view.screen = "main"; S.view.repEntry = null;
        return loadRemote();
      }).then(function () { render(); toast("اتحفظ. المندوب هيشوفه أول ما يفتح."); })
        .catch(function () { toast("مش عارفين نحفظ دلوقتي."); });
    });
  }

  /* ---------- أدوات Firestore صغيرة ---------- */
  function fsGet(path) {
    return token().then(function (t) {
      return fetch(FS_BASE + "/" + path, { headers: { Authorization: "Bearer " + t } })
        .then(function (r) { return r.ok ? r.json() : null; });
    });
  }
  function fsWrite(method, path, fields) {
    return token().then(function (t) {
      return fetch(FS_BASE + "/" + path, {
        method: method,
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + t },
        body: JSON.stringify({ fields: fields })
      }).then(function (r) {
        if (!r.ok) throw new Error(method + " " + path + " -> " + r.status);
        return r;
      });
    });
  }
  function fsDelete(path) {
    return token().then(function (t) {
      return fetch(FS_BASE + "/" + path, { method: "DELETE", headers: { Authorization: "Bearer " + t } })
        .then(function (r) {
          if (!r.ok && r.status !== 404) throw new Error("delete " + path + " -> " + r.status);
          return r;
        });
    });
  }
  function fieldStr(f, k) { return (f && f[k] && f[k].stringValue) || ""; }
  function fieldBool(f, k, dflt) {
    return (f && f[k] && typeof f[k].booleanValue === "boolean") ? f[k].booleanValue : dflt;
  }

  /* ---------- التقارير الشهرية: صندوق رسائل الإدارة ----------
     تقرير كل شهر مقفول بيتحفظ في Firestore (reports/{YYYY-MM}) وقت إقفال
     الشهر، فاللي يفتحه بعد كده بيشوف أرقام الشهر زي ما قفل بالظبط. لو
     مستند شهر ناقص، بنحسبه من الأرقام اللايف وبنقول إنه محسوب. */
  function monthKeyOf(i) {
    var s = (S.cfg.period && S.cfg.period.start) || "2026-12-01";
    var sy = Number(s.slice(0, 4)), sm = Number(s.slice(5, 7));
    var idx = (sm - 1) + i;
    var y = sy + Math.floor(idx / 12), m = (idx % 12) + 1;
    return y + "-" + ("0" + m).slice(-2);
  }
  function monthIdxOfKey(k) {
    var s = (S.cfg.period && S.cfg.period.start) || "2026-12-01";
    var sy = Number(s.slice(0, 4)), sm = Number(s.slice(5, 7));
    var y = Number(String(k).slice(0, 4)), m = Number(String(k).slice(5, 7));
    return (y - sy) * 12 + (m - sm);
  }
  function mapOfInts(f) {
    var out = {}, m = (f && f.mapValue && f.mapValue.fields) || {};
    Object.keys(m).forEach(function (pid) {
      out[pid] = Number(m[pid].integerValue || m[pid].doubleValue || 0);
    });
    return out;
  }
  /* ---------- الأسبوع جوه التقرير ----------
     الأسبوع في التطبيق رقم من 1 لـ 52 من أول السنة المالية (1 ديسمبر)،
     وبيتنسب للشهر اللي نصه فيه — نفس قاعدة شاشة الإدخال بالحرف.
     تارجت الأسبوع = تارجت السنة ÷ 52، زي ما تارجت الشهر = تارجت السنة ÷ 12. */
  function lastWeekOfMonth(i) {
    for (var w = 52; w >= 1; w--) if (TG.monthOfWeek(w) === i) return w;
    return 1;
  }
  function reportWeekFor(i) {
    if (i >= TG.currentMonth()) {
      var cw = TG.currentWeek();
      if (TG.monthOfWeek(cw) === i) return cw;
    }
    return lastWeekOfMonth(i);
  }
  function weekAggOf(regionId, w) {
    return TG.weekAggFrom(remoteEntries || {}, regionId, w);
  }
  function sumMap(m) {
    var s = 0;
    Object.keys(m || {}).forEach(function (k) { s += Number(m[k]) || 0; });
    return s;
  }

  function monthReportData(key) {
    var doc = reportsList[key];
    var i = monthIdxOfKey(key);
    if (doc) {
      var wSent = doc.week && Number(doc.week.integerValue) ? Number(doc.week.integerValue) : reportWeekFor(i);
      var regions = [];
      var rf = (doc.regions && doc.regions.arrayValue && doc.regions.arrayValue.values) || [];
      rf.forEach(function (v) {
        var f = (v.mapValue && v.mapValue.fields) || {};
        var qtyW = f.qtyW ? mapOfInts(f.qtyW) : null;
        var cW = f.cW ? Number((f.cW.integerValue || f.cW.doubleValue) || 0) : null;
        regions.push({
          id: (f.id && f.id.stringValue) || "",
          name: (f.name && f.name.stringValue) || "",
          targets: mapOfInts(f.targets),
          collectionMonth: Number((f.collectionMonth || {}).integerValue || 0),
          collectionYear: Number((f.collectionYear || {}).integerValue || 0),
          qtyM: mapOfInts(f.qtyM), qtyY: mapOfInts(f.qtyY),
          cM: Number((f.cM || {}).integerValue || 0), cY: Number((f.cY || {}).integerValue || 0),
          qtyW: qtyW, cW: cW
        });
      });
      var cf = (doc.company && doc.company.mapValue && doc.company.mapValue.fields) || {};
      var cqW = cf.qtyW ? mapOfInts(cf.qtyW) : null;
      var ccW = cf.cW ? Number((cf.cW.integerValue || cf.cW.doubleValue) || 0) : null;
      /* مستندات قديمة اتكتبت قبل ما عمود الأسبوع يتسجل: بنحسبه من الإدخالات
         عشان الشاشة تفضل كاملة، وأي مستند جديد بييجي بالأرقام المقفولة. */
      if (!cqW) {
        cqW = {};
        ccW = 0;
        regions.forEach(function (r) {
          if (!r.qtyW) {
            var wa = weekAggOf(r.id, wSent);
            r.qtyW = {};
            Object.keys(r.targets).forEach(function (pid) { r.qtyW[pid] = Number(wa.qty[pid] || 0); });
            r.cW = Number(wa.money) || 0;
          }
          Object.keys(r.qtyW).forEach(function (pid) { cqW[pid] = (cqW[pid] || 0) + (r.qtyW[pid] || 0); });
          ccW += Number(r.cW) || 0;
        });
      }
      return {
        source: "sent",
        week: wSent,
        closedAt: (doc.closedAt && doc.closedAt.timestampValue) || "",
        label: (doc.label && doc.label.stringValue) || key,
        regions: regions,
        company: {
          targets: mapOfInts(cf.targets),
          collectionMonth: Number((cf.collectionMonth || {}).integerValue || 0),
          collectionYear: Number((cf.collectionYear || {}).integerValue || 0),
          qtyM: mapOfInts(cf.qtyM), qtyY: mapOfInts(cf.qtyY),
          cM: Number((cf.cM || {}).integerValue || 0), cY: Number((cf.cY || {}).integerValue || 0),
          qtyW: cqW, cW: ccW
        }
      };
    }
    var w = reportWeekFor(i);
    var comp = S.cfg.company || {};
    var out = { source: "computed", week: w, closedAt: "", label: TG.mLabel(i), regions: [], company: null };
    var cq = { qtyM: {}, qtyY: {}, qtyW: {} }, ccM = 0, ccY = 0, ccW = 0;
    (S.cfg.regions || []).forEach(function (r) {
      var months = TG.aggFrom(remoteEntries || {}, r.id);
      var wa = weekAggOf(r.id, w);
      var ct = collectTarget(r.id);
      var tg = {};
      sortedProducts(r.id).forEach(function (p) {
        var ty = targetOf(r.id, p.id);
        if (ty > 0) tg[p.id] = ty;
      });
      var qM = {}, qY = {}, qW = {};
      Object.keys(tg).forEach(function (pid) {
        qM[pid] = TG.monthQty(months, i, pid);
        qY[pid] = TG.ytdQty(months, i, pid);
        qW[pid] = Number(wa.qty[pid] || 0);
      });
      var cM = (months[i] && months[i].money) || 0, cY = TG.ytdMoney(months, i);
      var cW = Number(wa.money) || 0;
      out.regions.push({ id: r.id, name: r.name, targets: tg, collectionMonth: ct.month, collectionYear: ct.year,
        qtyM: qM, qtyY: qY, cM: cM, cY: cY, qtyW: qW, cW: cW });
      Object.keys(tg).forEach(function (pid) {
        cq.qtyM[pid] = (cq.qtyM[pid] || 0) + (qM[pid] || 0);
        cq.qtyY[pid] = (cq.qtyY[pid] || 0) + (qY[pid] || 0);
        cq.qtyW[pid] = (cq.qtyW[pid] || 0) + (qW[pid] || 0);
      });
      ccM += cM; ccY += cY; ccW += cW;
    });
    out.company = {
      targets: comp, collectionMonth: Number(comp.collectionMonth || 0), collectionYear: Number(comp.collectionYear || 0),
      qtyM: cq.qtyM, qtyY: cq.qtyY, cM: ccM, cY: ccY, qtyW: cq.qtyW, cW: ccW
    };
    return out;
  }
  function reportMonths() {
    var list = {};
    Object.keys(reportsList).forEach(function (k) { list[k] = true; });
    var cm = TG.currentMonth();
    for (var i = 0; i < cm; i++) list[monthKeyOf(i)] = true;
    return Object.keys(list).sort().reverse();
  }
  /* ---------- صندوق التقارير ----------
     كل تقارير السنة المالية في قايمة واحدة، الأحدث الأول، وكل واحد بتاريخه.
     التقرير المقفول بيتقرأ من المستند اللي اتكتب وقت القفل، فديسمبر بيفضل
     ديسمبر زي ما قفل حتى لو فتحته في مارس. */
  function reportsSectionHtml() {
    var keys = reportMonths();
    var h = '<p class="tg-hint">كل تقارير السنة المالية، الأحدث الأول. التقرير المقفول بيتقرأ زي ما قفل.</p>';
    if (!keys.length) return h + '<p class="tg-hint">أول تقرير بيوصل آخر الشهر الجاري.</p>';
    h += '<div class="tg-rows">';
    keys.forEach(function (k) {
      var sent = !!reportsList[k];
      var i = monthIdxOfKey(k);
      var d = sent ? reportsList[k] : null;
      var when = d && d.closedAt ? String(d.closedAt.timestampValue || "").slice(0, 10) : "";
      var lab = d && d.label && d.label.stringValue ? String(d.label.stringValue) : "";
      var note = sent ? 'أُرسل' + (when ? ' ' + esc(when) : '') : 'محسوب من الأرقام اللايف';
      note += ' · ' + (sent && d && d.regions ? 'كل المناطق (' + (d.regions.arrayValue ? (d.regions.arrayValue.values || []).length : '') + ')' : 'كل المناطق');
      if (sent && lab && lab !== TG.mLabel(i)) note += ' · ' + esc(lab);
      h += '<button class="tg-row tg-row--tap" type="button" data-report="' + k + '">' +
        '<span class="tg-row__main"><b>' + TG.ic("doc") + ' تقرير ' + esc(TG.mLabel(i)) + '</b>' +
        '<small>' + note + '</small></span>' +
        '<span class="tg-row__v" style="font-size:16px">افتح</span></button>';
    });
    return h + '</div>';
  }

  /* صف المنتج بيشيل تلات نسب: الأسبوع والشهر والسنة، كل واحدة على تارجتها:
     تارجت الأسبوع = تارجت السنة ÷ 52، وتارجت الشهر = تارجت السنة ÷ 12. */
  function productRows(targets, qtyM, qtyY, unitOf, qtyW) {
    var h = '', any = false;
    Object.keys(targets).forEach(function (pid) {
      var ty = Number(targets[pid]) || 0;
      if (!(ty > 0)) return;
      any = true;
      var tw = ty / 52, tm = ty / 12;
      var sw = Number((qtyW || {})[pid] || 0), sm = Number(qtyM[pid] || 0), sy = Number(qtyY[pid] || 0);
      var p = unitOf(pid);
      h += '<div class="tg-row"><span class="tg-row__main"><b>' + TG.ic("box") + ' ' + esc(p.name) + '</b>' +
        '<small>' + esc(p.unit) + ' · الأسبوع ' + fmt(sw) + ' من ' + fmt(tw) +
        ' · الشهر ' + fmt(sm) + ' من ' + fmt(tm) + ' · السنة ' + fmt(sy) + ' من ' + fmt(ty) + '</small></span>' +
        '<span class="tg-row__v">' + esc(TG.pctText(TG.pct(sw, tw))) +
        ' <small style="font-weight:400;color:var(--oc-muted)">الشهر ' + esc(TG.pctText(TG.pct(sm, tm))) +
        ' · السنة ' + esc(TG.pctText(TG.pct(sy, ty))) + '</small></span></div>';
    });
    if (!any) h = '<p class="tg-hint">مفيش تارجت متسجل.</p>';
    return h;
  }
  function renderReportMonth(key) {
    var d = monthReportData(key);
    var unitOf = function (pid) {
      var p = (S.cfg.products || []).filter(function (x) { return x.id === pid; })[0];
      return { name: p ? p.name : pid, unit: p ? p.unit : "" };
    };
    var html = '<div class="tg-region"><div class="tg-region__name">تقرير كل المناطق — ' + esc(d.label) + '</div>' +
      '<p class="tg-muted">' + (d.source === "sent" ? 'التقرير المقفول لشهر ' + esc(d.label) : 'الشهر ده لسه مش مقفول في Firestore، فالأرقام محسوبة من اللايف') + '</p></div>';
    var comp = d.company || { targets: {}, collectionMonth: 0, collectionYear: 0, qtyM: {}, qtyY: {}, cM: 0, cY: 0, qtyW: {}, cW: 0 };
    var cTot = Object.keys(comp.targets).reduce(function (s, pid) { return s + (Number(comp.targets[pid]) || 0); }, 0);
    var cQM = Object.keys(comp.qtyM).reduce(function (s, pid) { return s + (comp.qtyM[pid] || 0); }, 0);
    var cQY = Object.keys(comp.qtyY).reduce(function (s, pid) { return s + (comp.qtyY[pid] || 0); }, 0);
    html += '<div class="tg-big">' +
      rBox("مبيعات الشركة", TG.pctText(TG.pct(cQM, cTot / 12)), fmt(cQM) + ' من ' + fmt(cTot / 12) + ' وحدة', "box") +
      rBox("تحصيل الشركة", TG.pctText(TG.pct(comp.cM, comp.collectionMonth)), money(comp.cM) + ' من ' + money(comp.collectionMonth), "money") +
      '</div><div class="tg-big">' +
      rBox("مبيعات من أول السنة", TG.pctText(TG.pct(cQY, cTot)), fmt(cQY) + ' من ' + fmt(cTot) + ' وحدة', "chart") +
      rBox("تحصيل من أول السنة", TG.pctText(TG.pct(comp.cY, comp.collectionYear)), money(comp.cY) + ' من ' + money(comp.collectionYear), "wallet") +
      '</div>';
    var cQW = sumMap(comp.qtyW), cCW = Number(comp.cW) || 0;
    html += '<div class="tg-rows" style="margin-top:8px">' +
      '<div class="tg-row"><span class="tg-row__main"><b>' + TG.ic("calendar") + ' الأسبوع ' + d.week + '</b>' +
      '<small>' + esc(TG.weekRange(d.week)) + ' · تارجت الأسبوع ' + fmt(cTot / 52) + ' وحدة و' + money(Number(comp.collectionYear || 0) / 52) + '</small></span>' +
      '<span class="tg-row__v">' + esc(TG.pctText(TG.pct(cQW, cTot / 52))) +
      ' <small style="font-weight:400;color:var(--oc-muted)">تحصيل ' + esc(TG.pctText(TG.pct(cCW, Number(comp.collectionYear || 0) / 52))) + '</small></span></div></div>';
    d.regions.forEach(function (r) {
      var total = Object.keys(r.targets).reduce(function (s, pid) { return s + (Number(r.targets[pid]) || 0); }, 0);
      var qM = Object.keys(r.qtyM).reduce(function (s, pid) { return s + (r.qtyM[pid] || 0); }, 0);
      var qY = Object.keys(r.qtyY).reduce(function (s, pid) { return s + (r.qtyY[pid] || 0); }, 0);
      var qW = sumMap(r.qtyW), cW = Number(r.cW) || 0;
      html += '<h2 class="tg-h2">' + esc(r.name) + '</h2>' +
        '<div class="tg-rows">' +
        '<div class="tg-row"><span class="tg-row__main"><b>' + TG.ic("calendar") + ' مبيعات الأسبوع ' + d.week + '</b><small>' + esc(TG.weekRange(d.week)) + ' · تارجت الأسبوع ' + fmt(total / 52) + ' وحدة</small></span>' +
        '<span class="tg-row__v">' + esc(TG.pctText(TG.pct(qW, total / 52))) + '</span></div>' +
        '<div class="tg-row"><span class="tg-row__main"><b>' + TG.ic("box") + ' مبيعات الشهر</b><small>تارجت الشهر ' + fmt(total / 12) + ' وحدة</small></span>' +
        '<span class="tg-row__v">' + esc(TG.pctText(TG.pct(qM, total / 12))) + '</span></div>' +
        '<div class="tg-row"><span class="tg-row__main"><b>' + TG.ic("chart") + ' مبيعات من أول السنة</b><small>تارجت السنة ' + fmt(total) + ' وحدة</small></span>' +
        '<span class="tg-row__v">' + esc(TG.pctText(TG.pct(qY, total))) + '</span></div>' +
        '<div class="tg-row"><span class="tg-row__main"><b>' + TG.ic("money") + ' تحصيل الشهر</b><small>تارجت الشهر ' + money(r.collectionMonth) + '</small></span>' +
        '<span class="tg-row__v">' + esc(TG.pctText(TG.pct(r.cM, r.collectionMonth))) + '</span></div>' +
        '<div class="tg-row"><span class="tg-row__main"><b>' + TG.ic("wallet") + ' تحصيل من أول السنة</b><small>تارجت السنة ' + money(r.collectionYear) + '</small></span>' +
        '<span class="tg-row__v">' + esc(TG.pctText(TG.pct(r.cY, r.collectionYear))) + '</span></div>' +
        '<div class="tg-row"><span class="tg-row__main"><b>' + TG.ic("calendar") + ' تحصيل الأسبوع ' + d.week + '</b><small>تارجت الأسبوع ' + money(Number(r.collectionYear || 0) / 52) + '</small></span>' +
        '<span class="tg-row__v">' + esc(TG.pctText(TG.pct(cW, Number(r.collectionYear || 0) / 52))) + '</span></div>' +
        '</div>' +
        '<div class="tg-rows" style="margin-top:8px">' + productRows(r.targets, r.qtyM, r.qtyY, unitOf, r.qtyW) + '</div>';
    });
    html += '<p class="tg-hint">النسبة دي من تارجت الفترة: تارجت الأسبوع = تارجت السنة ÷ 52، وتارجت الشهر = تارجت السنة ÷ 12. الأسبوع ' + d.week + ' هو الأسبوع اللي نصه في الشهر ده (نفس ترقيم شاشة الإدخال).</p>';
    html += '<div class="tg-actions"><button class="tg-btn" id="rpdf" type="button">حفظ PDF</button>' +
      '<button class="tg-btn tg-btn--o" id="rshare" type="button">مشاركة</button>' +
      '<button class="tg-btn tg-btn--o" id="rback" type="button">رجوع</button></div>';
    if (d.source === "sent") {
      html += '<div class="tg-actions"><button class="tg-btn tg-btn--o" id="rdel" type="button">حذف التقرير من الصندوق</button></div>' +
        '<p class="tg-hint">الحذف بيشيل التقرير المقفول من الصندوق نهائي، ومابيلمسش أرقام المناديب. لو حذفته مش بيرجع إلا لو الشهر اتقفل تاني.</p>';
    }
    app.innerHTML = html;
    $("#rpdf").addEventListener("click", function () {
      toast("اختار «طباعة» وبعدين «حفظ كـ PDF».");
      setTimeout(function () { window.print(); }, 300);
    });
    $("#rshare").addEventListener("click", function () {
      var L = ["تقرير الشركة — " + d.label];
      d.regions.forEach(function (r) {
        var total = Object.keys(r.targets).reduce(function (s, pid) { return s + (Number(r.targets[pid]) || 0); }, 0);
        var qM = Object.keys(r.qtyM).reduce(function (s, pid) { return s + (r.qtyM[pid] || 0); }, 0);
        var qY = Object.keys(r.qtyY).reduce(function (s, pid) { return s + (r.qtyY[pid] || 0); }, 0);
        L.push(r.name + ": مبيعات الشهر " + TG.pctText(TG.pct(qM, total / 12)) + " · السنة " + TG.pctText(TG.pct(qY, total)) +
          " · تحصيل الشهر " + TG.pctText(TG.pct(r.cM, r.collectionMonth)) + " · السنة " + TG.pctText(TG.pct(r.cY, r.collectionYear)));
      });
      var txt = L.join("\n");
      if (navigator.share) { navigator.share({ text: txt }).catch(function () {}); return; }
      if (navigator.clipboard) { navigator.clipboard.writeText(txt).then(function () { toast("اتنسخ."); }, function () { toast("مش قادر أنسخ."); }); }
    });
    var rdel = $("#rdel");
    if (rdel) rdel.addEventListener("click", function () {
      if (S.view.busy) return;
      if (!window.confirm("تحذف تقرير " + d.label + " من الصندوق؟")) return;
      S.view.busy = true;
      fsDelete("reports/" + key).then(function () {
        delete reportsList[key];
        S.view.busy = false;
        S.view.screen = "main";
        S.view.reportMonth = null;
        S.view.reportFrom = null;
        S.view.msg = "التقرير اتشال من الصندوق.";
        render();
      }).catch(function () {
        S.view.busy = false;
        toast("مش قادر أحذف التقرير دلوقتي.");
        render();
      });
    });
    $("#rback").addEventListener("click", function () {
      S.view.screen = S.view.reportFrom || "main";
      S.view.reportMonth = null;
      S.view.reportFrom = null;
      render();
    });
  }

  /* ---------- تقرير منطقة كامل (للإدارة) ----------
     نفس أرقام شاشة المندوب بس على كل حاجة: كل منتج بكميته ونسبته، والتحصيل
     بنسبته. بيتقرا من Firestore زي باقي اللوحة، ومحدش بيشوفه غير الإدارة. */
  function rBox(k, v, sub, iconName) {
    return '<div class="tg-box"><span class="tg-box__k">' + TG.ic(iconName || "") + esc(k) + '</span>' +
      '<strong class="tg-box__v" style="font-size:21px">' + esc(v) + '</strong>' +
      '<span class="tg-box__s">' + esc(sub) + '</span></div>';
  }
  function renderRegionReport(regionId) {
    var region = regionById(regionId) || { id: regionId, name: regionId };
    var months = TG.aggFrom(remoteEntries || {}, regionId);
    var m = TG.currentMonth();
    var t = regionTotal(regionId);
    var ct = collectTarget(regionId);
    var mT = t / 12;
    var qM = TG.monthQtyAll(months, m), qY = TG.ytdQtyAll(months, m);
    var cM = (months[m] && months[m].money) || 0, cY = TG.ytdMoney(months, m);
    var w = reportWeekFor(m);
    var wa = weekAggOf(regionId, w);
    var qW = sumMap(wa.qty), cW = Number(wa.money) || 0;
    var html = '<div class="tg-region"><div class="tg-region__name">تقرير ' + esc(region.name) + '</div>' +
      '<p class="tg-muted">' + esc(TG.mLabel(m)) + ' · السنة المالية من 1 ديسمبر 2026 لـ 30 نوفمبر 2027</p></div>';
    html += '<div class="tg-big">' +
      rBox("مبيعات الشهر", TG.pctText(TG.pct(qM, mT)), fmt(qM) + ' من ' + fmt(mT) + ' وحدة', "box") +
      rBox("تحصيل الشهر", TG.pctText(TG.pct(cM, ct.month)), money(cM) + ' من ' + money(ct.month), "money") +
      '</div><div class="tg-big">' +
      rBox("مبيعات من أول السنة", TG.pctText(TG.pct(qY, t)), fmt(qY) + ' من ' + fmt(t) + ' وحدة', "chart") +
      rBox("تحصيل من أول السنة", TG.pctText(TG.pct(cY, ct.year)), money(cY) + ' من ' + money(ct.year), "wallet") +
      '</div>';
    html += '<div class="tg-rows" style="margin-top:8px">' +
      '<div class="tg-row"><span class="tg-row__main"><b>' + TG.ic("calendar") + ' الأسبوع ' + w + '</b>' +
      '<small>' + esc(TG.weekRange(w)) + ' · تارجت الأسبوع ' + fmt(t / 52) + ' وحدة و' + money(ct.year / 52) + '</small></span>' +
      '<span class="tg-row__v">' + esc(TG.pctText(TG.pct(qW, t / 52))) +
      ' <small style="font-weight:400;color:var(--oc-muted)">تحصيل ' + esc(TG.pctText(TG.pct(cW, ct.year / 52))) + '</small></span></div></div>';
    html += '<h2 class="tg-h2">المنتجات — ' + esc(TG.mLabel(m)) + '</h2><div class="tg-rows">';
    var any = false;
    sortedProducts(regionId).forEach(function (p) {
      var ty = targetOf(regionId, p.id);
      if (!(ty > 0)) return;
      any = true;
      var tw = ty / 52, tm = ty / 12;
      var sm = TG.monthQty(months, m, p.id), sy = TG.ytdQty(months, m, p.id);
      var sw = Number(wa.qty[p.id] || 0);
      html += '<div class="tg-row"><span class="tg-row__main"><b>' + TG.ic("box") + ' ' + esc(p.name) + '</b>' +
        '<small>' + esc(p.unit) + ' · الأسبوع ' + fmt(sw) + ' من ' + fmt(tw) +
        ' · الشهر ' + fmt(sm) + ' من ' + fmt(tm) +
        ' · السنة ' + fmt(sy) + ' من ' + fmt(ty) + '</small></span>' +
        '<span class="tg-row__v">' + esc(TG.pctText(TG.pct(sw, tw))) +
        ' <small style="font-weight:400;color:var(--oc-muted)">الشهر ' + esc(TG.pctText(TG.pct(sm, tm))) +
        ' · السنة ' + esc(TG.pctText(TG.pct(sy, ty))) + '</small></span></div>';
    });
    if (!any) html += '<p class="tg-hint">مفيش تارجت متسجل للمنطقة دي لسه — اضغط «تعديل التارجت».</p>';
    html += '</div>';
    html += '<h2 class="tg-h2">التحصيل</h2><div class="tg-rows">' +
      '<div class="tg-row"><span class="tg-row__main"><b>تحصيل ' + esc(TG.mLabel(m)) + '</b>' +
      '<small>تارجت الشهر ' + money(ct.month) + '</small></span>' +
      '<span class="tg-row__v">' + esc(TG.pctText(TG.pct(cM, ct.month))) + '</span></div>' +
      '<div class="tg-row"><span class="tg-row__main"><b>محصّل من أول السنة</b>' +
      '<small>تارجت السنة ' + money(ct.year) + '</small></span>' +
      '<span class="tg-row__v">' + esc(TG.pctText(TG.pct(cY, ct.year))) + '</span></div>' +
      '</div>';
    html += '<p class="tg-hint">النسبة دي من تارجت الفترة: تارجت الأسبوع = تارجت السنة ÷ 52، وتارجت الشهر = تارجت السنة ÷ 12. الأسبوع ' + w + ' هو الأسبوع اللي نصه في الشهر ده (نفس ترقيم شاشة الإدخال). الأرقام لايف من Firestore.</p>';
    html += '<div class="tg-actions"><button class="tg-btn" id="rredit" type="button">تعديل التارجت</button>' +
      '<button class="tg-btn tg-btn--o" id="rrback" type="button">رجوع</button></div>';
    app.innerHTML = html;
    $("#rredit").addEventListener("click", function () {
      S.view.editRegion = regionId;
      S.view.screen = "edit";
      S.view.err = null;
      render();
    });
    $("#rrback").addEventListener("click", function () {
      S.view.screen = "main";
      S.view.reportRegion = null;
      render();
    });
  }

  /* ---------- تغيير كود الإدارة ----------
     الكود هو نفسه باسورد حساب الإدارة على Firebase Auth، ومفيش أي هاش
     بيوصل لأي ملف عام: الهاش في ملف عام بيتكسر بالتجربة، فمش بنحطّه خالص.
     الترتيب: بنعرض الكود الجديد الأول عشان يكتبه، وبعدين بنفعّله عند
     Firebase، وبعدين بنتأكد إنه بيسجّل دخول فعلًا.
     - لو التفعيل فشل: كودك القديم بيفضل شغال ومفيش أي حاجة اتغيرت.
     - لو التفعيل نجح والتأكيد فشل: بنرجّع الباسورد للكود القديم على طول. */
  var mgrOldCode = "";   /* كود الجلسة الحالية، في الذاكرة بس، عشان الرجوع */

  function updateManagerPassword(code) {
    return token().then(function (t) {
      return fetch("https://identitytoolkit.googleapis.com/v1/accounts:update?key=" + TG.FS_KEY, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idToken: t, password: code, returnSecureToken: true })
      });
    }).then(function (r) {
      if (!r.ok) throw new Error("update " + r.status);
      return r.json();
    }).then(function (j) {
      if (!j || !j.idToken) throw new Error("no-token");
      auth = { idToken: j.idToken, refreshToken: j.refreshToken || auth.refreshToken,
               exp: Date.now() + (Number(j.expiresIn || 3600) - 90) * 1000 };
      lsSet(K_AUTH, JSON.stringify(auth));
    });
  }

  function validCode(c) { return /^[A-Z0-9]{6,12}$/.test(c); }

  function renderChangePass() {
    if (S.view.newCode) {
      return renderNewCode("كود الإدارة", S.view.newCode, "main", function () {
        S.view.newCode = null;
        S.view.screen = "main";
        render();
      });
    }
    if (S.view.pendingCode) return renderChangePassConfirm();
    var html = '<div class="tg-region"><div class="tg-region__name">تغيير كود الإدارة</div>' +
      '<p class="tg-muted">الكود ده بيفتح اللوحة دي بس، وبيتحقق منه Firebase Auth نفسه. مفيش أي نسخة منه ولا هاش ليه في ملفات الموقع.</p></div>';
    if (S.view.err) html += '<p class="tg-err">' + esc(S.view.err) + '</p>';
    html += '<div class="tg-list"><div class="tg-p">' +
      '<label class="tg-p__in"><span>الكود الجديد</span>' +
      '<input class="tg-input" id="np1" type="text" dir="ltr" autocomplete="off" spellcheck="false" placeholder="6 حروف/أرقام على الأقل"></label>' +
      '<label class="tg-p__in"><span>اكتبه تاني</span>' +
      '<input class="tg-input" id="np2" type="text" dir="ltr" autocomplete="off" spellcheck="false" placeholder="نفس الكود"></label>' +
      '<p class="tg-hint">الكود الجديد بيظهر في الشاشة اللي بعدها عشان تكتبه قبل ما يتفعّل. القديم بيفضل شغال لحد ما التفعيل ينجح.</p>' +
      '</div></div>' +
      '<div class="tg-actions"><button class="tg-btn" id="psave" type="button">كمّل</button>' +
      '<button class="tg-btn tg-btn--o" id="pback" type="button">رجوع</button></div>';
    app.innerHTML = html;
    $("#pback").addEventListener("click", function () {
      S.view.screen = "main"; S.view.err = null; render();
    });
    $("#psave").addEventListener("click", function () {
      var a = String(($("#np1") || {}).value || "").trim().toUpperCase();
      var b = String(($("#np2") || {}).value || "").trim().toUpperCase();
      if (!validCode(a)) { S.view.err = "الكود من 6 لـ 12 حرف إنجليزي أو رقم."; render(); return; }
      if (a !== b) { S.view.err = "الكودين مش زي بعض."; render(); return; }
      S.view.err = null;
      S.view.pendingCode = a;
      render();
    });
  }

  /* الكود بيتعرض هنا قبل ما يتفعّل، عشان مايحصلش إن التفعيل ينجح والكود يضيع. */
  function renderChangePassConfirm() {
    var code = S.view.pendingCode;
    var needOld = !mgrOldCode;
    var html = '<div class="tg-region"><div class="tg-region__name">كود الإدارة الجديد</div>' +
      '<p class="tg-muted">ده كودك الجديد. اكتبه في حاجة دلوقتي — بعد التفعيل مش هينفع نعرضه تاني.</p></div>' +
      '<div class="tg-msg"><div class="tg-msg__k">الكود الجديد</div>' +
      '<p class="tg-msg__t" id="newcode" style="direction:ltr;letter-spacing:3px;font-weight:700">' + esc(code) + '</p>' +
      '<p class="tg-hint">لسه مش مفعّل. دوس «فعّله دلوقتي» عشان يشتغل ويقفل القديم.</p></div>';
    if (S.view.err) html += '<p class="tg-err">' + esc(S.view.err) + '</p>';
    html += '<div class="tg-list"><div class="tg-p">';
    if (needOld) {
      html += '<label class="tg-p__in"><span>كودك الحالي</span>' +
        '<input class="tg-input" id="oldcode" type="text" dir="ltr" autocomplete="off" spellcheck="false" placeholder="الكود اللي دخلت بيه"></label>' +
        '<p class="tg-hint">بنحتاجه بس لو التفعيل نجح والتأكيد فشل، نرجّع بيه كودك القديم. مش بنخزنه.</p>';
    }
    html += '</div></div>' +
      '<div class="tg-actions"><button class="tg-btn" id="passgo" type="button"' + (S.view.busy ? " disabled" : "") + '>' +
      (S.view.busy ? "بنفعّل…" : "فعّله دلوقتي") + '</button>' +
      '<button class="tg-btn tg-btn--o" id="passback" type="button"' + (S.view.busy ? " disabled" : "") + '>رجوع</button></div>';
    app.innerHTML = html;
    $("#passback").addEventListener("click", function () {
      if (S.view.busy) return;
      S.view.pendingCode = null; S.view.err = null; render();
    });
    $("#passgo").addEventListener("click", function () {
      if (S.view.busy) return;
      var old = mgrOldCode || String(($("#oldcode") || {}).value || "").trim().toUpperCase();
      if (!old) { S.view.err = "اكتب كودك الحالي الأول."; render(); return; }
      S.view.busy = true; S.view.err = null; render();
      var applied = false;
      updateManagerPassword(code).then(function () {
        applied = true;
        return signIn(code);            /* تأكيد حقيقي: بنسجّل دخول بالكود الجديد */
      }).then(function () {
        mgrOldCode = code;
        S.view.busy = false;
        S.view.pendingCode = null;
        S.view.newCode = code;
        render();
      }).catch(function () {
        if (!applied) {
          S.view.busy = false;
          S.view.err = "مش قادر أفعّل الكود دلوقتي. كودك القديم لسه شغال — جرّب تاني.";
          render();
          return;
        }
        updateManagerPassword(old).then(function () {
          mgrOldCode = old;
          S.view.busy = false;
          S.view.pendingCode = null;
          S.view.err = "الكود الجديد اتفعّل بس التأكيد فشل، فرجّعنا كودك القديم. جرّب تاني.";
          render();
        }).catch(function () {
          S.view.busy = false;
          S.view.pendingCode = null;
          S.view.newCode = code;
          render();
          toast("الكود اتفعّل بس مش قادر أتأكد منه. جرّب تدخل بيه.");
        });
      });
    });
  }

  /* شاشة بتعرض الكود الجديد مرة واحدة، بزرار نسخ. */
  function renderNewCode(title, code, backScreen, onDone) {
    var html = '<div class="tg-region"><div class="tg-region__name">' + esc(title) + '</div>' +
      '<p class="tg-muted">الكود الجديد — بيتعرض مرة واحدة بس. انسخه وسلّمه حالًا.</p></div>' +
      '<div class="tg-msg"><div class="tg-msg__k">' + esc(title) + '</div>' +
      '<p class="tg-msg__t" id="newcode" style="direction:ltr;letter-spacing:3px;font-weight:700">' + esc(code) + '</p>' +
      '<p class="tg-hint">مش هينفع نعرضه تاني، ومفيش طريقة نرجّعه.</p></div>' +
      '<div class="tg-actions"><button class="tg-btn" id="copycode" type="button">انسخ الكود</button>' +
      '<button class="tg-btn tg-btn--o" id="donecode" type="button">تم</button></div>';
    app.innerHTML = html;
    $("#copycode").addEventListener("click", function () {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(code).then(function () { toast("اتنسخ."); },
          function () { toast("مش قادر أنسخ. اكتبه بإيدك."); });
      } else { toast("مش قادر أنسخ. اكتبه بإيدك."); }
    });
    $("#donecode").addEventListener("click", function () { onDone(); });
  }

  /* ---------- تجديد كود المنطقة ----------
     الكود ده مفتاح تشفير راتب المنطقة بس. تجديده بيعيد تشفير الراتب بيه،
     ومابيلمسش كود أي مندوب: المندوب بيدخل بكوده هو، ومفيش شاشة بتسأله عن
     كود المنطقة. الترتيب: بنفك الراتب بالكود القديم، بنعرض الكود الجديد،
     وبعدين بنعيد التشفير ونحفظ. لو الحفظ فشل، مفيش حاجة اتغيرت والكود
     اللي اتكتب مش هيتفعّل. */
  function renderRotate(regionId) {
    var region = regionById(regionId) || { name: regionId };
    if (S.view.newRegionCode) {
      return renderNewCode("كود منطقة " + region.name, S.view.newRegionCode, "edit", function () {
        S.view.newRegionCode = null;
        S.view.screen = "edit";
        render();
      });
    }
    if (S.view.pendingRotate) return renderRotateConfirm();
    var hasBlob = !!((S.cfg.payRegion || {})[regionId] || {}).ct;
    var html = '<div class="tg-region"><div class="tg-region__name">تجديد كود ' + esc(region.name) + '</div>' +
      '<p class="tg-muted">الكود ده مفتاح تشفير راتب المنطقة. التجديد بيعمل كود جديد ويعيد تشفير الراتب بيه. أكواد المناديب مابتتغيرش خالص.</p></div>';
    if (S.view.err) html += '<p class="tg-err">' + esc(S.view.err) + '</p>';
    html += '<div class="tg-list"><div class="tg-p">' +
      '<label class="tg-p__in"><span>الكود القديم' + (hasBlob ? '' : ' (اختياري)') + '</span>' +
      '<input class="tg-input" id="op" type="text" dir="ltr" autocomplete="off" spellcheck="false" placeholder="كود المنطقة الحالي"></label>' +
      '<p class="tg-hint">' + (hasBlob
        ? 'فيه راتب متسجل للمنطقة دي، فمحتاج الكود القديم عشان ننقله للكود الجديد. لو الكود مش معاك، الراتب مش هيتنقل.'
        : 'مفيش راتب متسجل للمنطقة دي، فمش محتاج الكود القديم.') +
      '</p></div></div>' +
      '<div class="tg-actions"><button class="tg-btn" id="rotgo" type="button"' + (S.view.busy ? " disabled" : "") + '>' +
      (S.view.busy ? "بنجهّز…" : "كمّل") + '</button>' +
      '<button class="tg-btn tg-btn--o" id="rotback" type="button">رجوع</button></div>';
    app.innerHTML = html;
    $("#rotback").addEventListener("click", function () {
      S.view.screen = "edit"; S.view.err = null; render();
    });
    $("#rotgo").addEventListener("click", function () {
      if (S.view.busy) return;
      var oldCode = String(($("#op") || {}).value || "").trim().toUpperCase().replace(/\s+/g, "");
      var blob = (S.cfg.payRegion || {})[regionId] || null;
      if (hasBlob && !oldCode) { S.view.err = "اكتب كود المنطقة الحالي الأول عشان الراتب يفضل متسجل."; render(); return; }
      S.view.busy = true; S.view.err = null; render();
      var step = (blob && blob.ct && oldCode)
        ? decryptPay(oldCode, regionId, blob).then(function (p) {
            if (!p) throw new Error("bad-old-code");
            return p;
          })
        : Promise.resolve(null);
      step.then(function (payObj) {
        S.view.busy = false;
        S.view.pendingRotate = { region: regionId, old: oldCode, code: genCode(), pay: payObj };
        render();
      }).catch(function () {
        S.view.busy = false;
        S.view.err = "الكود القديم مش مظبوط، فمش هنقدر ننقل الراتب. جرّب تاني بالكود الصح.";
        render();
      });
    });
  }

  /* الكود الجديد بيتعرض قبل ما يتفعّل: لو الحفظ فشل، اللي اتكتب مش هيتفعّل. */
  function renderRotateConfirm() {
    var pr = S.view.pendingRotate;
    var region = regionById(pr.region) || { name: pr.region };
    var html = '<div class="tg-region"><div class="tg-region__name">كود منطقة ' + esc(region.name) + ' الجديد</div>' +
      '<p class="tg-muted">اكتب الكود ده دلوقتي. لسه مش مفعّل — بيتفعّل لما تدوس «فعّله دلوقتي».</p></div>' +
      '<div class="tg-msg"><div class="tg-msg__k">الكود الجديد</div>' +
      '<p class="tg-msg__t" id="newcode" style="direction:ltr;letter-spacing:3px;font-weight:700">' + esc(pr.code) + '</p>' +
      '<p class="tg-hint">' + (pr.pay
        ? 'راتب المنطقة هيتشفر بالكود ده. أكواد المناديب مابتتغيرش.'
        : 'مفيش راتب متسجل للمنطقة، فمفيش حاجة هتتشفر.') + '</p></div>';
    if (S.view.err) html += '<p class="tg-err">' + esc(S.view.err) + '</p>';
    html += '<div class="tg-actions"><button class="tg-btn" id="rotgo2" type="button"' + (S.view.busy ? " disabled" : "") + '>' +
      (S.view.busy ? "بنفعّل…" : "فعّله دلوقتي") + '</button>' +
      '<button class="tg-btn tg-btn--o" id="rotback2" type="button"' + (S.view.busy ? " disabled" : "") + '>رجوع</button></div>';
    app.innerHTML = html;
    $("#rotback2").addEventListener("click", function () {
      if (S.view.busy) return;
      S.view.pendingRotate = null; S.view.err = null; render();
    });
    $("#rotgo2").addEventListener("click", function () {
      if (S.view.busy) return;
      S.view.busy = true; S.view.err = null; render();
      var ct = collectTarget(pr.region);
      var enc = pr.pay ? encryptPay(pr.code, pr.region, pr.pay) : Promise.resolve(null);
      enc.then(function (newBlob) {
        return fsSaveRegion(pr.region, region.name, region.sheet || "", (S.cfg.targets || {})[pr.region] || {},
          ct.month, ct.year, false, newBlob, true);
      }).then(function () {
        payCodes[pr.region] = pr.code;
        lsSet(K_PAYCODES, JSON.stringify(payCodes));
        editPayCache[pr.region] = pr.pay || {};
        S.view.busy = false;
        S.view.pendingRotate = null;
        S.view.newRegionCode = pr.code;
        render();
      }).catch(function () {
        S.view.busy = false;
        S.view.err = "مش قادر أجدّد الكود دلوقتي. مفيش حاجة اتغيرت، والكود اللي فوق مش هيتفعّل — جرّب تاني.";
        render();
      });
    });
  }

  TG.attachAdmin({
    /* من غير جلسة إدارة محفوظة مفيش لازمة نطلب أرقام المناديب من Firestore:
       المندوب على شاشة الكود مش محتاج الطلب ده، ومش عايزين 401 في الكونسول. */
    init: function () {
      if (!authLoad()) { render(); return; }
      syncManagerPush();
      loadRemote().then(function () { render(); });
    },
    render: adminRender,
    tryUnlock: adminTryUnlock,
    signOut: signOut,
    devPreview: adminDevPreview
  });
})();
