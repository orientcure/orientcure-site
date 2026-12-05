/* Orient Cure - product editor. No backend: writes to the repo through the
   GitHub Contents API with a token that lives only in this browser's localStorage. */
(function () {
  "use strict";
  var OWNER = "orientcure", REPO = "orientcure-site", BRANCH = "main";
  var API = "https://api.github.com/repos/" + OWNER + "/" + REPO;
  var LIVE = "https://orientcure.github.io/orientcure-site/";
  var FILE = "data/products.json";
  var FILE_J = "data/jobs.json";
  var TK = "oc_edit_token_v1", DK = "oc_edit_draft_v1", DKJ = "oc_edit_draft_jobs_v1";
  var app = document.getElementById("app");
  var S = { token: null, doc: null, sha: null, view: "list", q: "", form: null, isNew: false, orig: null, imgFile: null, busy: false, msg: null, err: null, done: null, jobs: null, jsha: null, jform: null, jisNew: false, jorig: null };

  function $(q, c) { return (c || document).querySelector(q); }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function toast(m) { var t = $("#toast"); t.textContent = m; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(function () { t.hidden = true; }, 3500); }
  function fmt(n) { return Number(n).toLocaleString("en-US"); }

  /* ---------- storage ---------- */
  function getToken() { try { return localStorage.getItem(TK); } catch (e) { return null; } }
  function setToken(t) { localStorage.setItem(TK, t); }
  function clearToken() { try { localStorage.removeItem(TK); } catch (e) {} }
  function saveDraft() {
    if (!S.form) return;
    try { localStorage.setItem(DK, JSON.stringify({ form: S.form, isNew: S.isNew, orig: S.orig, at: Date.now() })); } catch (e) {}
  }
  function loadDraft() { try { return JSON.parse(localStorage.getItem(DK)); } catch (e) { return null; } }
  function clearDraft() { try { localStorage.removeItem(DK); } catch (e) {} }

  /* ---------- github ---------- */
  function b64enc(str) { var b = new TextEncoder().encode(str), s = ""; for (var i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000)); return btoa(s); }
  function b64dec(b64) { var s = atob(b64.replace(/\s/g, "")), a = new Uint8Array(s.length); for (var i = 0; i < s.length; i++) a[i] = s.charCodeAt(i); return new TextDecoder().decode(a); }
  function GHError(status, body) { this.status = status; this.body = body || {}; }
  function gh(method, path, body) {
    return fetch(API + path, {
      method: method, cache: "no-store",
      headers: { "Authorization": "Bearer " + S.token, "Accept": "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined
    }).then(function (r) {
      return r.text().then(function (t) {
        var j = null; try { j = JSON.parse(t); } catch (e) {}
        if (!r.ok) throw new GHError(r.status, j);
        return j;
      });
    }, function () { throw new GHError(0, {}); });
  }
  function errText(e) {
    var st = e && e.status, m = (e && e.body && e.body.message) || "";
    if (st === 0) return "مفيش اتصال بالإنترنت. اتأكد من النت وجرّب تاني. شغلك محفوظ كمسودة.";
    if (st === 401) return "المفتاح مش مقبول أو انتهت صلاحيته. امسح المفتاح من الجهاز وأنشئ واحد جديد من جيت هاب.";
    if (st === 403) return "المفتاح معندوش صلاحية الكتابة، أو فيه حد أقصى للطلبات. اتأكد إن المفتاح عليه صلاحية Contents: Read and write على مشروع orientcure-site، أو استنى دقيقة وجرّب تاني.";
    if (st === 404) return "المشروع أو الملف مش ظاهر للمفتاح ده. اتأكد إن المفتاح مخصص لمشروع orientcure-site بالتحديد.";
    if (st === 409) return "حصل تعديل في نفس الوقت وماقدرناش ندمج التعديلين. جرّب احفظ تاني.";
    if (st === 422) return "جيت هاب رفض الحفظ (البيانات أو اسم الملف مش مقبول). راجع الصورة والحقول وجرّب تاني. " + (m ? "(" + m + ")" : "");
    return "حصلت مشكلة غير متوقعة (" + st + "). جرّب تاني بعد شوية.";
  }
  function fetchProducts() {
    return gh("GET", "/contents/" + FILE + "?ref=" + BRANCH).then(function (r) {
      return { doc: JSON.parse(b64dec(r.content)), sha: r.sha };
    });
  }

  /* ---------- helpers ---------- */
  function slugify(s) { return String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, ""); }
  function today() { var d = new Date(); return d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2); }
  function toForm(p) {
    var f = clone(p);
    f.latin = f.latin || f.name_en || "";
    f.prices = (f.prices || []).map(function (r, i) { return { _i: i, pack_ar: r.pack_ar || "", pack_en: r.pack_en || "", egp: String(r.egp == null ? "" : r.egp) }; });
    var o = f.offer || {};
    f._offer = { type: o.type || "none", value: o.value != null ? String(o.value) : "", packs: (o.packs || []).map(function (x) { return x == null ? "" : String(x); }), label_ar: o.label_ar || "", label_en: o.label_en || "", ends: o.ends || "" };
    f._compText = (f.composition || []).map(function (c) { return [c.en || "", c.ar || "", c.amount || ""].join(" | "); }).join("\n");
    f._indAr = (f.indications_ar || []).join("\n"); f._indEn = (f.indications_en || []).join("\n");
    f._imgUrl = ""; f._hidden = !!f.hidden;
    return f;
  }
  function emptyForm() {
    return toForm({ slug: "", name_ar: "", name_en: "", latin: "", category_ar: "", category_en: "", origin_ar: "محلي", origin_en: "Local", note_ar: "", note_en: "", dosage_ar: "", dosage_en: "", image: "", image_thumb: "", prices: [{ pack_ar: "", pack_en: "", egp: "" }], composition: [], indications_ar: [], indications_en: [] });
  }
  function lines(t) { return String(t || "").split("\n").map(function (x) { return x.trim(); }).filter(Boolean); }
  /* form -> product object (keeps every field the editor does not touch) */
  function fromForm(f) {
    var p = clone(f);
    Object.keys(p).forEach(function (k) { if (k.charAt(0) === "_") delete p[k]; });
    p.name_ar = f.name_ar.trim(); p.name_en = f.name_en.trim(); p.latin = (f.latin || "").trim();
    p.category_ar = (f.category_ar || "").trim(); p.category_en = (f.category_en || "").trim();
    p.prices = f.prices.filter(function (r) { return r.pack_ar.trim() || r.pack_en.trim() || String(r.egp).trim(); }).map(function (r) { var base = (S.orig && r._i != null && S.orig.prices && S.orig.prices[r._i]) || {}; return Object.assign({}, base, { pack_ar: r.pack_ar.trim(), pack_en: r.pack_en.trim() || r.pack_ar.trim(), egp: Number(r.egp) }); });
    if (!p.latin || (!(S.orig && S.orig.latin) && p.latin === p.name_en)) delete p.latin;
    if (f._isNew || S.isNew) {
      p.composition = lines(f._compText).map(function (l) { var a = l.split("|").map(function (x) { return x.trim(); }); return { en: a[0] || "", ar: a[1] || "", amount: a[2] || "" }; });
      p.indications_ar = lines(f._indAr); p.indications_en = lines(f._indEn);
    }
    var o = f._offer;
    if (o.type === "percent") p.offer = { type: "percent", value: Number(o.value), label_ar: o.label_ar.trim(), label_en: o.label_en.trim(), ends: o.ends };
    else if (o.type === "price") p.offer = { type: "price", packs: f.prices.map(function (r, i) { var v = o.packs[i]; return v === "" || v == null ? null : Number(v); }), label_ar: o.label_ar.trim(), label_en: o.label_en.trim(), ends: o.ends };
    else delete p.offer;
    if (p.offer) { if (!p.offer.label_ar) delete p.offer.label_ar; if (!p.offer.label_en) delete p.offer.label_en; if (!p.offer.ends) delete p.offer.ends; }
    if (f._hidden) p.hidden = true; else delete p.hidden;
    var u = (f._imgUrl || "").trim();
    if (u) { p.image = u; p.image_thumb = u; }
    return p;
  }
  function validate(f) {
    var e = [];
    if (!f.name_ar.trim()) e.push("اكتب اسم المنتج بالعربي.");
    if (!f.name_en.trim() && !(f.latin || "").trim()) e.push("اكتب الاسم الإنجليزي أو الاسم اللاتيني.");
    var slug = S.isNew ? slugify(f.slug) : f.slug;
    if (!slug) e.push("الرابط (slug) فاضي. اكتب حروف إنجليزية وأرقام وشرطة فقط.");
    else if (S.isNew && S.doc.products.some(function (p) { return p.slug === slug; })) e.push("الرابط ده مستخدم لمنتج تاني. غيّره.");
    var rows = f.prices.filter(function (r) { return r.pack_ar.trim() || r.pack_en.trim() || String(r.egp).trim(); });
    if (!rows.length) e.push("أضف عبوة واحدة على الأقل بسعرها.");
    rows.forEach(function (r) { if (String(r.egp).trim() === "" || isNaN(Number(r.egp)) || Number(r.egp) <= 0) e.push("سعر العبوة \"" + (r.pack_ar || r.pack_en || "؟") + "\" لازم يكون رقم أكبر من صفر."); });
    var o = f._offer;
    if (o.type === "percent") { var v = Number(o.value); if (!(v > 0 && v < 100)) e.push("نسبة الخصم لازم تكون بين 1 و 99."); }
    if (o.type === "price") {
      var any = false;
      f.prices.forEach(function (r, i) { var x = o.packs[i]; if (x !== "" && x != null) { any = true; if (isNaN(Number(x)) || Number(x) <= 0 || Number(x) >= Number(r.egp)) e.push("سعر العرض لـ \"" + (r.pack_ar || r.pack_en) + "\" لازم يكون رقم أقل من سعره العادي."); } });
      if (!any) e.push("اكتب سعر العرض لعبوة واحدة على الأقل.");
    }
    var u = (f._imgUrl || "").trim();
    if (u && !/^https:\/\/\S+$/.test(u)) e.push("رابط الصورة لازم يبدأ بـ https://");
    return e;
  }

  /* ---------- offers + preview ---------- */
  function offerOn(o) { if (!o || !o.type) return false; if (o.ends) { var d = new Date(o.ends + "T23:59:59"); if (!isNaN(d) && d < new Date()) return false; } return true; }
  function rowsOf(p) {
    var o = offerOn(p.offer) ? p.offer : null;
    return (p.prices || []).map(function (r, i) {
      var b = Number(r.egp), n = b, off = false;
      if (o && o.type === "percent") { n = Math.round(b * (100 - o.value) / 100); off = true; }
      if (o && o.type === "price" && o.packs && Number(o.packs[i]) > 0 && Number(o.packs[i]) < b) { n = Number(o.packs[i]); off = true; }
      return { pack: r.pack_ar, b: b, n: n, off: off };
    });
  }
  function imgOf(p, thumb) {
    if (S.imgPreview) return S.imgPreview;
    var f = thumb ? (p.image_thumb || p.image) : p.image; if (!f) return "";
    return /^https:\/\//.test(f) ? f : "../assets/img/products/" + f;
  }
  function previewHtml(p) {
    var rows = rowsOf(p), lab = "";
    if (offerOn(p.offer)) lab = (p.offer.label_ar || "عرض") + (p.offer.type === "percent" ? " −" + p.offer.value + "%" : "");
    var min = rows.length ? rows.reduce(function (m, r) { return r.n < m.n ? r : m; }, rows[0]) : null;
    var card = '<article class="oc-prod"><a class="oc-prod__photo"><span class="oc-prod__tag">' + esc(p.origin_ar || "") + '</span>' + (lab ? '<span class="oc-lp-badge">' + esc(lab) + '</span>' : '') + '<img src="' + esc(imgOf(p, true)) + '" alt=""></a><div class="oc-prod__body"><p class="oc-prod__cat">' + esc(p.category_ar) + '</p><h3 class="oc-h3"><a>' + esc(p.name_ar) + '</a></h3><p class="oc-prod__latin-line">' + esc(p.latin || p.name_en) + '</p><div class="oc-prod__buy"><span class="oc-prod__price"><span class="oc-prod__from">من</span> ' + (min && min.off ? '<s class="oc-lp-old">' + fmt(Math.min.apply(null, rows.map(function (r) { return r.b; }))) + '</s> ' : '') + (min ? fmt(min.n) : "") + ' <span class="oc-prod__cur">ج.م</span></span><span class="oc-prod__packs">' + esc(rows.map(function (r) { return r.pack; }).join(" · ")) + '</span></div></div></article>';
    var tbl = rows.map(function (r) { return "<tr><td>" + esc(r.pack) + "</td><td>" + (r.off ? '<s class="oc-lp-old">' + fmt(r.b) + "</s> " : "") + "<strong>" + fmt(r.n) + "</strong> <span>ج.م</span></td></tr>"; }).join("");
    var page = '<div class="oc-pd"><figure class="oc-pd__photo"><img src="' + esc(imgOf(p, false)) + '" alt="">' + (lab ? '<span class="oc-lp-badge">' + esc(lab) + '</span>' : '') + '</figure><div class="oc-pd__main"><div class="oc-pd__badges"><span class="oc-badge">' + esc(p.category_ar) + '</span></div><h2 class="oc-h2 oc-pd__name">' + esc(p.name_ar) + '</h2><p class="oc-pd__latin">' + esc(p.latin || p.name_en) + '</p><h3 class="oc-pd__label">الأسعار</h3>' + (lab ? '<p class="oc-lp-offer">' + esc(lab) + (p.offer.ends ? " — حتى " + esc(p.offer.ends) : "") + '</p>' : '') + '<table class="oc-prices"><thead><tr><th>العبوة</th><th>السعر</th></tr></thead><tbody>' + tbl + '</tbody></table><p class="oc-pd__note">' + esc(p.note_ar) + '</p></div></div>';
    return '<div class="ed-card"><h2>معاينة الكارت</h2><div class="ed-prev">' + card + '</div></div><div class="ed-card ed-prevpage"><h2>معاينة صفحة المنتج</h2>' + page + '</div>';
  }


  /* ---------- jobs ----------
     Same idea as products: data/jobs.json in the repo, edited here. A 404
     (file not created yet) reads as an empty list and is created on save. */
  function fetchJobs() {
    return gh("GET", "/contents/" + FILE_J + "?ref=" + BRANCH).then(function (r) {
      return { doc: JSON.parse(b64dec(r.content)), sha: r.sha };
    }, function (e) {
      if (e.status === 404) return { doc: { jobs: [] }, sha: null };
      throw e;
    });
  }
  function jemptyForm() {
    return { id: "", title_ar: "", title_en: "", dept_ar: "", dept_en: "", loc_ar: "", loc_en: "", type_ar: "دوام كامل", type_en: "Full-time", summary_ar: "", summary_en: "", benefits_ar: "", benefits_en: "", _reqAr: "", _reqEn: "", _hidden: false, _isNew: true };
  }
  function jtoForm(j) {
    var f = clone(j);
    f._reqAr = (j.requirements_ar || []).join("\n");
    f._reqEn = (j.requirements_en || []).join("\n");
    f._hidden = !!j.hidden;
    return f;
  }
  function jfromForm(f) {
    var j = { id: f.id, title_ar: f.title_ar.trim(), title_en: f.title_en.trim(),
      dept_ar: (f.dept_ar || "").trim(), dept_en: (f.dept_en || "").trim(),
      loc_ar: (f.loc_ar || "").trim(), loc_en: (f.loc_en || "").trim(),
      type_ar: (f.type_ar || "").trim(), type_en: (f.type_en || "").trim(),
      summary_ar: (f.summary_ar || "").trim(), summary_en: (f.summary_en || "").trim(),
      requirements_ar: lines(f._reqAr), requirements_en: lines(f._reqEn) };
    var ba = (f.benefits_ar || "").trim(), be = (f.benefits_en || "").trim();
    if (ba) j.benefits_ar = ba;
    if (be) j.benefits_en = be;
    if (f._hidden) j.hidden = true;
    return j;
  }
  function jvalidate(f) {
    var e = [];
    if (!f.title_ar.trim()) e.push("اكتب اسم الوظيفة بالعربي.");
    var id = S.jisNew ? slugify(f.id) : f.id;
    if (!id) e.push("الرابط (id) فاضي. اكتب حروف إنجليزية وأرقام وشرطة فقط.");
    else if (S.jisNew && S.jobs.jobs.some(function (j) { return j.id === id; })) e.push("الرابط ده مستخدم لوظيفة تانية. غيّره.");
    return e;
  }
  function jsaveDraft() {
    if (!S.jform) return;
    try { localStorage.setItem(DKJ, JSON.stringify({ form: S.jform, isNew: S.jisNew, orig: S.jorig, at: Date.now() })); } catch (e) {}
  }
  function jloadDraft() { try { return JSON.parse(localStorage.getItem(DKJ)); } catch (e) { return null; } }
  function jclearDraft() { try { localStorage.removeItem(DKJ); } catch (e) {} }

  function tabsHtml(active) {
    return '<div class="ed-card" style="display:flex;gap:8px">' +
      '<button class="ed-btn ' + (active === "products" ? "" : "ed-btn--o") + '" id="tab-products" style="flex:1">المنتجات</button>' +
      '<button class="ed-btn ' + (active === "jobs" ? "" : "ed-btn--o") + '" id="tab-jobs" style="flex:1">الوظائف</button></div>';
  }
  function wireTabs() {
    if ($("#tab-products")) $("#tab-products").onclick = function () { S.view = "list"; render(); };
    if ($("#tab-jobs")) $("#tab-jobs").onclick = function () { S.view = "jobs"; render(); };
  }
  function jobsView() {
    var h = tabsHtml("jobs");
    if (S.done) h += '<div class="ed-ok">' + S.done + '</div>';
    var dr = jloadDraft();
    if (dr && dr.form) h += '<div class="ed-card"><b>عندك تعديل ما اتحفظش</b> على "' + esc(dr.form.title_ar || "وظيفة جديدة") + '"<div style="margin-top:10px;display:flex;gap:8px"><button class="ed-btn" id="jresume">كمّل</button><button class="ed-btn ed-btn--o" id="jdropdraft">امسح المسودة</button></div></div>';
    h += '<div class="ed-card"><div style="display:flex;gap:8px;align-items:center"><h2 style="flex:1;margin:0">الوظائف المعروضة</h2><button class="ed-btn" id="jadd" style="white-space:nowrap">+ وظيفة</button></div><ul class="ed-list" style="margin-top:8px">';
    (S.jobs.jobs || []).forEach(function (j) {
      h += '<li><button class="ed-item" data-jid="' + esc(j.id) + '"><span><b>' + esc(j.title_ar || j.id) + (j.hidden ? '<span class="ed-tag">مخفية</span>' : '') + '</b><small>' + esc([j.dept_ar, j.loc_ar, j.type_ar].filter(Boolean).join(" · ")) + '</small></span></button></li>';
    });
    if (!(S.jobs.jobs || []).length) h += '<li class="ed-muted">لا توجد وظائف متاحة حاليًا. الموقع بيعرض صفحة «لا توجد وظائف» مع زر التقديم العام.</li>';
    h += '</ul><p class="ed-muted" style="margin-top:10px">حذف وظيفة أو إخفاءها بيحصل فور الحفظ، والموقع بينزل التعديل بعد حوالي دقيقة.</p></div>';
    app.innerHTML = h;
    wireTabs();
    $("#jadd").onclick = function () { S.jisNew = true; S.jorig = null; S.jform = jemptyForm(); S.view = "jobedit"; S.err = null; S.msg = null; jsaveDraft(); render(); };
    Array.prototype.forEach.call(app.querySelectorAll(".ed-item[data-jid]"), function (b) {
      b.onclick = function () {
        var j = S.jobs.jobs.filter(function (x) { return x.id === b.getAttribute("data-jid"); })[0];
        S.jisNew = false; S.jorig = clone(j); S.jform = jtoForm(j); S.view = "jobedit"; S.err = null; S.msg = null; jsaveDraft(); render();
      };
    });
    if ($("#jresume")) $("#jresume").onclick = function () { var d = jloadDraft(); S.jform = d.form; S.jisNew = d.isNew; S.jorig = d.orig; S.view = "jobedit"; render(); };
    if ($("#jdropdraft")) $("#jdropdraft").onclick = function () { jclearDraft(); jobsView(); };
  }
  function jfield(id, label, val, ph) { return '<label for="' + id + '">' + label + '</label><input id="' + id + '" data-jf="' + id + '" type="text" value="' + esc(val) + '"' + (ph ? ' placeholder="' + esc(ph) + '"' : '') + '>'; }
  function jobEditView() {
    var f = S.jform, h = '';
    h += '<div class="ed-card"><button class="ed-btn ed-btn--o" id="jback">← رجوع للوظائف</button><h1 style="margin-top:14px">' + (S.jisNew ? "وظيفة جديدة" : esc(f.title_ar)) + '</h1>';
    if (S.err) h += '<div class="ed-err">' + S.err + '</div>';
    if (S.msg) h += '<div class="ed-ok">' + S.msg + '</div>';
    h += '<div class="ed-row"><div>' + jfield("title_ar", "اسم الوظيفة بالعربي", f.title_ar) + '</div><div>' + jfield("title_en", "Job title (EN)", f.title_en) + '</div></div>';
    if (S.jisNew) h += jfield("id", "الرابط (حروف إنجليزية صغيرة وشرطة)", f.id, "مثال: sales-rep");
    h += '<div class="ed-row"><div>' + jfield("dept_ar", "القسم (عربي)", f.dept_ar) + '</div><div>' + jfield("dept_en", "Department (EN)", f.dept_en) + '</div></div>';
    h += '<div class="ed-row"><div>' + jfield("loc_ar", "مكان العمل (عربي)", f.loc_ar) + '</div><div>' + jfield("loc_en", "Location (EN)", f.loc_en) + '</div></div>';
    h += '<div class="ed-row"><div>' + jfield("type_ar", "نوع الدوام (عربي)", f.type_ar) + '</div><div>' + jfield("type_en", "Type (EN)", f.type_en) + '</div></div>';
    h += '<label for="summary_ar">نبذة عن الوظيفة (عربي)</label><textarea id="summary_ar" data-jf="summary_ar">' + esc(f.summary_ar) + '</textarea>';
    h += '<label for="summary_en">Summary (EN)</label><textarea id="summary_en" data-jf="summary_en" dir="ltr">' + esc(f.summary_en) + '</textarea>';
    h += '</div><div class="ed-card"><h2>المتطلبات</h2><label for="reqar">المتطلبات بالعربي (سطر لكل متطلب)</label><textarea id="reqar" data-jf="_reqAr">' + esc(f._reqAr) + '</textarea>';
    h += '<label for="reqen">Requirements (EN), one per line</label><textarea id="reqen" data-jf="_reqEn" dir="ltr">' + esc(f._reqEn) + '</textarea></div>';
    h += '<div class="ed-card"><h2>المزايا</h2>' + jfield("benefits_ar", "المزايا (عربي، سطر واحد)", f.benefits_ar || "", "مثال: رواتب مجزية وحوافز") + jfield("benefits_en", "Benefits (EN)", f.benefits_en || "", "e.g. Competitive salaries and incentives") + '<p class="ed-muted">اتركها فاضية لو الوظيفة بدون مزايا معلنة، وسطر المزايا مش هيظهر في الكارت.</p></div>';
    h += '<div class="ed-card"><div class="ed-chk"><input type="checkbox" id="jhid" data-jchk="_hidden"' + (f._hidden ? " checked" : "") + '><label for="jhid">إخفاء الوظيفة من الموقع (تقدر ترجّعها في أي وقت)</label></div></div>';
    h += '<div class="ed-bar">' + (S.jisNew ? '' : '<button class="ed-btn ed-btn--d" id="jdelete"' + (S.busy ? " disabled" : "") + '>حذف</button>') + '<button class="ed-btn ed-btn--o" id="jcancel">إلغاء</button><button class="ed-btn" id="jsave"' + (S.busy ? " disabled" : "") + '>' + (S.busy ? "جاري الحفظ…" : "حفظ ونشر") + '</button></div>';
    app.innerHTML = h;
    $("#jback").onclick = $("#jcancel").onclick = function () { S.jform = null; S.view = "jobs"; jclearDraft(); render(); };
    app.oninput = function (ev) {
      var t = ev.target;
      if (t.hasAttribute("data-jf")) {
        f[t.getAttribute("data-jf")] = t.value;
        if (S.jisNew && t.id === "title_en" && !f._idTouched) { f.id = slugify(t.value); var s = $("#id"); if (s) s.value = f.id; }
        if (t.id === "id") f._idTouched = true;
        jsaveDraft();
      }
    };
    app.onchange = function (ev) {
      var t = ev.target;
      if (t.hasAttribute("data-jchk")) { f[t.getAttribute("data-jchk")] = t.checked; jsaveDraft(); }
    };
    $("#jsave").onclick = jsave;
    if ($("#jdelete")) $("#jdelete").onclick = jdelete;
  }
  function jput(doc, sha, message) {
    var body = { message: message, content: b64enc(JSON.stringify(doc, null, 1)), branch: BRANCH };
    if (sha) body.sha = sha;
    return gh("PUT", "/contents/" + FILE_J, body);
  }
  function jsave() {
    if (S.busy) return;
    var errs = jvalidate(S.jform);
    if (errs.length) { S.err = errs.map(esc).join("<br>"); S.msg = null; jobEditView(); window.scrollTo(0, 0); return; }
    S.busy = true; S.err = null; S.msg = null; jobEditView();
    var f = S.jform, id = S.jisNew ? slugify(f.id) : f.id;
    f.id = id;
    var attempt = 0;
    function go() {
      return fetchJobs().then(function (cur) {
        var j = jfromForm(f); j.id = id;
        var doc = cur.doc;
        if (!Array.isArray(doc.jobs)) doc.jobs = [];
        var i = doc.jobs.findIndex(function (x) { return x.id === id; });
        if (S.jisNew && i > -1) throw { status: -1, msg: "dup" };
        if (i > -1) doc.jobs[i] = j; else doc.jobs.push(j);
        doc.updated = today();
        return jput(doc, cur.sha, "Edit page: " + (S.jisNew ? "add job " + id : "update job " + id)).then(function (r) { return { r: r, job: j }; });
      }).catch(function (e) {
        if (e && e.status === 409 && attempt++ < 3) return go();
        throw e;
      });
    }
    go().then(function (out) {
      S.busy = false; S.jform = null; jclearDraft(); S.view = "jobs";
      fetchJobs().then(function (cur) { S.jobs = cur.doc; S.jsha = cur.sha; render(); });
      S.done = 'اتحفظ ✓ (commit <code>' + esc(out.r.commit.sha.slice(0, 7)) + '</code>). النشر بياخد حوالي دقيقة، وبعدها شوف التعديل: <a href="' + LIVE + 'jobs/" target="_blank" rel="noopener">صفحة الوظائف</a><br><span id="pub" class="ed-muted">بتأكد من النشر…</span>';
      render();
      jpoll(out.job);
    }).catch(function (e) {
      S.busy = false;
      S.err = e && e.msg === "dup" ? "فيه وظيفة بنفس الرابط اتضافت في نفس الوقت. غيّر الرابط." : esc(errText(e));
      jsaveDraft(); jobEditView(); window.scrollTo(0, 0);
    });
  }
  function jdelete() {
    if (S.busy) return;
    if (!window.confirm("حذف الوظيفة دي من الموقع نهائيًا؟")) return;
    S.busy = true; S.err = null; S.msg = null; jobEditView();
    var id = S.jform.id;
    var attempt = 0;
    function go() {
      return fetchJobs().then(function (cur) {
        var doc = cur.doc;
        doc.jobs = (doc.jobs || []).filter(function (x) { return x.id !== id; });
        doc.updated = today();
        return jput(doc, cur.sha, "Edit page: remove job " + id);
      }).catch(function (e) {
        if (e && e.status === 409 && attempt++ < 3) return go();
        throw e;
      });
    }
    go().then(function () {
      S.busy = false; S.jform = null; jclearDraft(); S.view = "jobs";
      fetchJobs().then(function (cur) { S.jobs = cur.doc; S.jsha = cur.sha; S.done = "اتحذفت الوظيفة ✓. النشر بياخد حوالي دقيقة."; render(); });
      S.done = "اتحذفت الوظيفة ✓. النشر بياخد حوالي دقيقة.";
      render();
    }).catch(function (e) {
      S.busy = false; S.err = esc(errText(e)); jsaveDraft(); jobEditView(); window.scrollTo(0, 0);
    });
  }
  function jpoll(j) {
    var n = 0, want = JSON.stringify(j);
    (function tick() {
      fetch(LIVE + FILE_J + "?t=" + Date.now(), { cache: "no-store" }).then(function (r) { return r.json(); }).then(function (d) {
        var live = (d.jobs || []).filter(function (x) { return x.id === j.id; })[0];
        var el = $("#pub"); if (!el) return;
        if (live && JSON.stringify(live) === want) el.textContent = "اتنشر على الموقع ✓";
        else if (++n < 24) setTimeout(tick, 10000); else el.textContent = "لسه ما ظهرش. استنى شوية وحدّث الصفحة.";
      }).catch(function () { if (++n < 24) setTimeout(tick, 10000); });
    })();
  }

  /* ---------- views ---------- */
  function setup(err) {
    app.innerHTML = '<div class="ed-card"><h1>أهلا يا مصطفى</h1><p class="ed-muted">الصق المفتاح اللي اتبعتلك عشان تبدأ تعدّل. بتحطه مرة واحدة بس على الجهاز ده.</p>' + (err ? '<div class="ed-err">' + esc(err) + '</div>' : '') + '<label for="tok">المفتاح</label><input id="tok" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="github_pat_…"><button class="ed-btn" id="savetok" style="width:100%;margin-top:14px">دخول</button><p class="ed-muted" style="margin-top:12px">المفتاح بيتحفظ على جهازك بس، وماتبعتوش لحد.</p><details style="margin-top:8px"><summary>إزاي أجيب مفتاح؟</summary><ol class="ed-steps"><li>افتح <code>github.com/settings/personal-access-tokens/new</code> بحساب orientcure.</li><li>Repository access: <b>Only select repositories</b> ثم <code>orientcure-site</code>.</li><li>Permissions ثم Repository permissions ثم <b>Contents</b>: <b>Read and write</b>.</li><li>Generate token وانسخه (بيبدأ بـ github_pat_) والصقه فوق.</li></ol></details></div>';
    $("#savetok").onclick = function () {
      var t = $("#tok").value.trim();
      if (!/^(github_pat_|ghp_)[A-Za-z0-9_]+$/.test(t)) { setup("المفتاح شكله مش صح. لازم يبدأ بـ github_pat_ ومن غير مسافات."); return; }
      S.token = t; $("#savetok").disabled = true; $("#savetok").textContent = "جاري التحقق…";
      Promise.all([fetchProducts(), fetchJobs()]).then(function (r) { setToken(t); S.doc = r[0].doc; S.sha = r[0].sha; S.jobs = r[1].doc; S.jsha = r[1].sha; afterLoad(); }).catch(function (e) { S.token = null; setup(errText(e)); });
    };
  }
  function listView() {
    var q = S.q.trim().toLowerCase();
    var items = S.doc.products.filter(function (p) { return !q || (p.name_ar + " " + p.name_en + " " + (p.latin || "") + " " + p.slug + " " + p.category_ar).toLowerCase().indexOf(q) > -1; });
    var h = tabsHtml("products");
    if (S.done) h += '<div class="ed-ok">' + S.done + '</div>';
    var dr = loadDraft();
    if (dr && dr.form) h += '<div class="ed-card"><b>عندك تعديل ما اتحفظش</b> على "' + esc(dr.form.name_ar || "منتج جديد") + '"<div style="margin-top:10px;display:flex;gap:8px"><button class="ed-btn" id="resume">كمّل</button><button class="ed-btn ed-btn--o" id="dropdraft">امسح المسودة</button></div></div>';
    h += '<div class="ed-card"><div style="display:flex;gap:8px"><input id="q" type="text" placeholder="ابحث عن منتج…" value="' + esc(S.q) + '" aria-label="بحث"><button class="ed-btn" id="add" style="white-space:nowrap">+ منتج</button></div><ul class="ed-list" style="margin-top:8px">';
    items.forEach(function (p) {
      var r = rowsOf(p), m = r.length ? Math.min.apply(null, r.map(function (x) { return x.n; })) : "";
      h += '<li><button class="ed-item" data-slug="' + esc(p.slug) + '"><img src="' + esc(imgOf(Object.assign({}, p), true)) + '" alt=""><span><b>' + esc(p.name_ar) + (p.hidden ? '<span class="ed-tag">مخفي</span>' : '') + (offerOn(p.offer) ? '<span class="ed-tag">عرض</span>' : '') + '</b><small>' + esc(p.name_en) + (r.length ? '<br>' + esc(r.map(function (x) { return x.pack + " " + fmt(x.n); }).join(" · ")) + " ج.م" : "") + '</small></span></button></li>';
    });
    if (!items.length) h += '<li class="ed-muted">مفيش نتائج.</li>';
    h += '</ul></div><div class="ed-card"><p class="ed-muted">المفتاح محفوظ على الجهاز ده فقط. لو بتستخدم جهاز مش بتاعك، امسحه بعد ما تخلص.</p><button class="ed-btn ed-btn--d" id="wipe">امسح المفتاح من الجهاز</button></div>';
    app.innerHTML = h;
    wireTabs();
    var q_ = $("#q"); q_.oninput = function () { S.q = q_.value; var pos = q_.selectionStart; listView(); var n = $("#q"); n.focus(); n.setSelectionRange(pos, pos); };
    $("#add").onclick = function () { S.isNew = true; S.orig = null; S.form = emptyForm(); S.form._isNew = true; S.imgFile = null; S.imgPreview = null; S.view = "edit"; S.err = null; S.msg = null; saveDraft(); render(); };
    Array.prototype.forEach.call(app.querySelectorAll(".ed-item"), function (b) { b.onclick = function () { var p = S.doc.products.filter(function (x) { return x.slug === b.getAttribute("data-slug"); })[0]; S.isNew = false; S.orig = clone(p); S.form = toForm(p); S.imgFile = null; S.imgPreview = null; S.view = "edit"; S.err = null; S.msg = null; saveDraft(); render(); }; });
    if ($("#resume")) $("#resume").onclick = function () { var d = loadDraft(); S.form = d.form; S.isNew = d.isNew; S.orig = d.orig; S.imgFile = null; S.imgPreview = null; S.view = "edit"; render(); if (S.form._hadFile) toast("الصورة اللي اخترتها لازم تختارها تاني."); };
    if ($("#dropdraft")) $("#dropdraft").onclick = function () { clearDraft(); listView(); };
    $("#wipe").onclick = wipe;
  }
  function wipe() { clearToken(); clearDraft(); S.token = null; S.doc = null; S.form = null; toast("اتمسح المفتاح من الجهاز."); setup(); }

  function field(id, label, val, type, ph) { return '<label for="' + id + '">' + label + '</label><input id="' + id + '" data-f="' + id + '" type="' + (type || "text") + '" value="' + esc(val) + '"' + (ph ? ' placeholder="' + esc(ph) + '"' : '') + '>'; }
  function editView() {
    var f = S.form, o = f._offer, h = '';
    h += '<div class="ed-card"><button class="ed-btn ed-btn--o" id="back">← رجوع للقائمة</button><h1 style="margin-top:14px">' + (S.isNew ? "منتج جديد" : esc(f.name_ar)) + '</h1>';
    if (S.err) h += '<div class="ed-err">' + S.err + '</div>';
    if (S.msg) h += '<div class="ed-ok">' + S.msg + '</div>';
    h += '<div class="ed-row"><div>' + field("name_ar", "الاسم بالعربي", f.name_ar) + '</div><div>' + field("name_en", "الاسم بالإنجليزي", f.name_en) + '</div></div>';
    h += field("latin", "الاسم اللاتيني / التجاري", f.latin);
    if (S.isNew) h += field("slug", "الرابط (حروف إنجليزية صغيرة وشرطة)", f.slug, "text", "مثال: my-product");
    h += '<div class="ed-row"><div>' + field("category_ar", "التصنيف بالعربي", f.category_ar) + '</div><div>' + field("category_en", "التصنيف بالإنجليزي", f.category_en) + '</div></div>';
    h += '</div><div class="ed-card"><h2>العبوات والأسعار (ج.م)</h2>';
    f.prices.forEach(function (r, i) {
      h += '<div class="ed-pack"><div><label>العبوة (عربي)</label><input type="text" data-p="' + i + '" data-k="pack_ar" value="' + esc(r.pack_ar) + '"></div><div><label>Pack (EN)</label><input type="text" data-p="' + i + '" data-k="pack_en" value="' + esc(r.pack_en) + '"></div><div><label>السعر</label><input type="number" inputmode="decimal" min="0" data-p="' + i + '" data-k="egp" value="' + esc(r.egp) + '"></div>' +
        (o.type === "price" ? '<div><label>سعر العرض</label><input type="number" inputmode="decimal" min="0" data-op="' + i + '" value="' + esc(o.packs[i] || "") + '"></div>' : '<div></div>') +
        '<button class="ed-x" type="button" data-rm="' + i + '" aria-label="احذف العبوة">×</button></div>';
    });
    h += '<button class="ed-btn ed-btn--o" id="addpack" type="button">+ عبوة</button></div>';
    h += '<div class="ed-card"><h2>خصم أو عرض</h2><label for="otype">النوع</label><select id="otype" data-o="type"><option value="none"' + (o.type === "none" ? " selected" : "") + '>بدون عرض</option><option value="percent"' + (o.type === "percent" ? " selected" : "") + '>نسبة خصم %</option><option value="price"' + (o.type === "price" ? " selected" : "") + '>سعر جديد ثابت</option></select>';
    if (o.type === "percent") h += '<label for="oval">نسبة الخصم %</label><input id="oval" type="number" inputmode="decimal" min="1" max="99" data-o="value" value="' + esc(o.value) + '">';
    if (o.type === "price") h += '<p class="ed-muted">اكتب سعر العرض جنب كل عبوة فوق (سيبه فاضي للعبوة اللي من غير عرض).</p>';
    if (o.type !== "none") h += '<div class="ed-row"><div><label for="ola">عنوان العرض (عربي)</label><input id="ola" type="text" data-o="label_ar" placeholder="عرض" value="' + esc(o.label_ar) + '"></div><div><label for="ole">Label (EN)</label><input id="ole" type="text" data-o="label_en" placeholder="Offer" value="' + esc(o.label_en) + '"></div></div><label for="oend">آخر يوم للعرض (اختياري)</label><input id="oend" type="date" data-o="ends" value="' + esc(o.ends) + '">';
    h += '</div><div class="ed-card"><h2>الوصف والصورة</h2><label for="note_ar">وصف / ملاحظة (عربي)</label><textarea id="note_ar" data-f="note_ar">' + esc(f.note_ar) + '</textarea><label for="note_en">Description / note (EN)</label><textarea id="note_en" data-f="note_en">' + esc(f.note_en) + '</textarea>';
    h += '<label for="imgurl">رابط صورة (اختياري)</label><input id="imgurl" type="url" data-f="_imgUrl" dir="ltr" placeholder="https://…" value="' + esc(f._imgUrl) + '"><label for="imgfile">أو اختار صورة من الجهاز</label><input id="imgfile" type="file" accept="image/*"><p class="ed-muted">الصورة بتتصغّر تلقائيا (حتى 1200 بكسل) قبل الرفع.</p></div>';
    if (S.isNew) h += '<div class="ed-card"><details><summary>تفاصيل إضافية (التركيب والاستخدامات والجرعة)</summary><label for="comp">التركيب: سطر لكل مكوّن بالشكل: English | عربي | الكمية</label><textarea id="comp" data-f="_compText" dir="ltr">' + esc(f._compText) + '</textarea><label for="indar">الاستخدامات (سطر لكل استخدام) عربي</label><textarea id="indar" data-f="_indAr">' + esc(f._indAr) + '</textarea><label for="inden">Indications (EN), one per line</label><textarea id="inden" data-f="_indEn" dir="ltr">' + esc(f._indEn) + '</textarea><label for="dosar">الجرعة (عربي)</label><textarea id="dosar" data-f="dosage_ar">' + esc(f.dosage_ar) + '</textarea><label for="dosen">Dosage (EN)</label><textarea id="dosen" data-f="dosage_en" dir="ltr">' + esc(f.dosage_en) + '</textarea></details></div>';
    h += '<div class="ed-card"><div class="ed-chk"><input type="checkbox" id="hid" data-chk="_hidden"' + (f._hidden ? " checked" : "") + '><label for="hid">إخفاء المنتج من الموقع (تقدر ترجّعه في أي وقت)</label></div></div>';
    h += '<div id="prev"></div><div class="ed-bar"><button class="ed-btn ed-btn--o" id="cancel">إلغاء</button><button class="ed-btn" id="save"' + (S.busy ? " disabled" : "") + '>' + (S.busy ? "جاري الحفظ…" : "حفظ ونشر") + '</button></div>';
    app.innerHTML = h;
    renderPrev();
    wireEdit();
  }
  function renderPrev() {
    var box = $("#prev"); if (!box) return;
    try { box.innerHTML = previewHtml(fromForm(S.form)); } catch (e) { box.innerHTML = ""; }
  }
  function wireEdit() {
    var f = S.form;
    $("#back").onclick = $("#cancel").onclick = function () { S.form = null; S.view = "list"; S.imgFile = null; S.imgPreview = null; clearDraft(); render(); };
    app.oninput = function (ev) {
      var t = ev.target;
      if (t.hasAttribute("data-f")) { f[t.getAttribute("data-f")] = t.value; if (S.isNew && t.id === "name_en" && !f._slugTouched) { f.slug = slugify(t.value); var s = $("#slug"); if (s) s.value = f.slug; } if (t.id === "slug") f._slugTouched = true; }
      else if (t.hasAttribute("data-p")) f.prices[+t.getAttribute("data-p")][t.getAttribute("data-k")] = t.value;
      else if (t.hasAttribute("data-op")) f._offer.packs[+t.getAttribute("data-op")] = t.value;
      else if (t.hasAttribute("data-o") && t.tagName !== "SELECT") f._offer[t.getAttribute("data-o")] = t.value;
      else return;
      saveDraft(); renderPrev();
    };
    app.onchange = function (ev) {
      var t = ev.target;
      if (t.hasAttribute("data-chk")) { f[t.getAttribute("data-chk")] = t.checked; saveDraft(); renderPrev(); }
      else if (t.id === "otype") { f._offer.type = t.value; saveDraft(); editView(); }
      else if (t.id === "imgfile" && t.files[0]) { pickFile(t.files[0]); }
    };
    app.onclick = function (ev) {
      var t = ev.target;
      if (t.hasAttribute("data-rm")) { f.prices.splice(+t.getAttribute("data-rm"), 1); f._offer.packs.splice(+t.getAttribute("data-rm"), 1); saveDraft(); editView(); }
      else if (t.id === "addpack") { f.prices.push({ pack_ar: "", pack_en: "", egp: "" }); saveDraft(); editView(); }
      else if (t.id === "save") save();
    };
  }

  /* ---------- images ---------- */
  function resize(file, maxW, type, q) {
    return new Promise(function (res, rej) {
      var url = URL.createObjectURL(file), im = new Image();
      im.onload = function () {
        var w = im.naturalWidth, h = im.naturalHeight, sc = Math.min(1, maxW / w), c = document.createElement("canvas");
        c.width = Math.round(w * sc); c.height = Math.round(h * sc);
        var x = c.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height); x.drawImage(im, 0, 0, c.width, c.height);
        c.toBlob(function (b) { URL.revokeObjectURL(url); b ? res(b) : rej(new Error("blob")); }, type, q);
      };
      im.onerror = function () { URL.revokeObjectURL(url); rej(new Error("img")); };
      im.src = url;
    });
  }
  function blobB64(b) { return new Promise(function (res) { var r = new FileReader(); r.onload = function () { res(String(r.result).split(",")[1]); }; r.readAsDataURL(b); }); }
  function pickFile(file) {
    Promise.all([resize(file, 1200, "image/jpeg", 0.85), resize(file, 480, "image/jpeg", 0.8)]).then(function (r) {
      S.imgFile = { full: r[0], thumb: r[1] }; S.imgPreview = URL.createObjectURL(r[0]); S.form._imgUrl = ""; S.form._hadFile = true; saveDraft();
      toast("الصورة جاهزة (" + Math.round(r[0].size / 1024) + " ك.ب)"); editView();
    }, function () { S.err = "الملف ده مش صورة أقدر أقراها. جرّب صورة تانية."; editView(); });
  }
  function putFile(path, b64, message) {
    return gh("GET", "/contents/" + path + "?ref=" + BRANCH).then(function (r) { return r.sha; }, function (e) { if (e.status === 404) return null; throw e; })
      .then(function (sha) { var b = { message: message, content: b64, branch: BRANCH }; if (sha) b.sha = sha; return gh("PUT", "/contents/" + path, b); });
  }

  /* ---------- save ---------- */
  function describe(p, orig) {
    if (!orig) return "add product " + p.slug;
    var ch = [];
    if (JSON.stringify(p.prices) !== JSON.stringify(orig.prices)) ch.push("price");
    if (JSON.stringify(p.offer || null) !== JSON.stringify(orig.offer || null)) ch.push("offer");
    if (!!p.hidden !== !!orig.hidden) ch.push(p.hidden ? "hide" : "unhide");
    if (p.image !== orig.image) ch.push("image");
    if (p.name_ar !== orig.name_ar || p.name_en !== orig.name_en || p.latin !== orig.latin) ch.push("name");
    if (p.note_ar !== orig.note_ar || p.note_en !== orig.note_en) ch.push("description");
    if (p.category_ar !== orig.category_ar || p.category_en !== orig.category_en) ch.push("category");
    return "update " + p.slug + (ch.length ? " (" + ch.join(", ") + ")" : "");
  }
  function save() {
    if (S.busy) return;
    var errs = validate(S.form);
    if (errs.length) { S.err = errs.map(esc).join("<br>"); S.msg = null; editView(); window.scrollTo(0, 0); return; }
    if (!S.isNew && !S.imgFile) {
      var pp = fromForm(S.form), bb = S.orig || {};
      if (!Object.keys(Object.assign({}, pp, bb)).some(function (k) { return JSON.stringify(pp[k]) !== JSON.stringify(bb[k]); })) { S.err = null; S.msg = "مفيش أي تغيير يتحفظ."; editView(); window.scrollTo(0, 0); return; }
    }
    S.busy = true; S.err = null; S.msg = null; editView();
    var f = S.form, slug = S.isNew ? slugify(f.slug) : f.slug;
    f.slug = slug;
    var step = Promise.resolve();
    var imgName = null;
    if (S.imgFile) {
      var path = "assets/img/products/" + slug + ".jpg", tpath = "assets/img/products/" + slug + "-thumb.jpg";
      step = Promise.all([blobB64(S.imgFile.full), blobB64(S.imgFile.thumb)]).then(function (b) {
        return gh("GET", "/contents/" + path + "?ref=" + BRANCH).then(function () { return slug + "-" + Date.now().toString(36); }, function (e) { if (e.status === 404) return slug; throw e; }).then(function (nm) {
          imgName = nm;
          return putFile("assets/img/products/" + nm + ".jpg", b[0], "Edit page: image for " + slug).then(function () { return putFile("assets/img/products/" + nm + "-thumb.jpg", b[1], "Edit page: thumbnail for " + slug); });
        });
      });
    }
    step.then(function () {
      var attempt = 0;
      function go() {
        return fetchProducts().then(function (cur) {
          var p = fromForm(f); p.slug = slug;
          if (imgName) { p.image = imgName + ".jpg"; p.image_thumb = imgName + "-thumb.jpg"; }
          if (S.isNew && !p.image) { p.image = ""; p.image_thumb = ""; }
          var i = cur.doc.products.findIndex(function (x) { return x.slug === slug; });
          if (S.isNew && i > -1) throw { status: -1, msg: "dup" };
          var before = i > -1 ? cur.doc.products[i] : null;
          if (i > -1) {
            var np = Object.assign({}, before), base = S.orig || {};
            Object.keys(Object.assign({}, p, base)).forEach(function (k) {
              if (JSON.stringify(p[k]) === JSON.stringify(base[k])) return;
              if (p[k] === undefined) delete np[k]; else np[k] = p[k];
            });
            cur.doc.products[i] = np;
          } else cur.doc.products.push(p);
          cur.doc.updated = today();
          var saved = i > -1 ? cur.doc.products[i] : p;
          var body = { message: "Edit page: " + describe(saved, before), content: b64enc(JSON.stringify(cur.doc, null, 1)), sha: cur.sha, branch: BRANCH };
          return gh("PUT", "/contents/" + FILE, body).then(function (r) { return { r: r, product: saved, doc: cur.doc }; });
        }).catch(function (e) {
          if (e && e.status === 409 && attempt++ < 3) return go();
          throw e;
        });
      }
      return go();
    }).then(function (out) {
      var commit = out.r.commit; S.doc = out.doc; S.sha = out.r.content.sha;
      clearDraft(); S.busy = false; S.form = null; S.imgFile = null; S.imgPreview = null; S.view = "list";
      var isStatic = !!S.orig; var url = LIVE + (isStatic ? "products/" + out.product.slug + "/" : "products/item/?p=" + encodeURIComponent(out.product.slug));
      S.done = 'اتحفظ ✓ (commit <code>' + esc(commit.sha.slice(0, 7)) + '</code>). النشر بياخد حوالي دقيقة، وبعدها شوف التعديل: <a href="' + esc(url) + '" target="_blank" rel="noopener">صفحة المنتج</a><br><span id="pub" class="ed-muted">بتأكد من النشر…</span>';
      render(); poll(out.product);
    }).catch(function (e) {
      S.busy = false;
      S.err = e && e.msg === "dup" ? "فيه منتج بنفس الرابط اتضاف في نفس الوقت. غيّر الرابط." : esc(errText(e));
      saveDraft(); editView(); window.scrollTo(0, 0);
    });
  }
  function poll(p) {
    var n = 0, want = JSON.stringify(p);
    (function tick() {
      fetch(LIVE + FILE + "?t=" + Date.now(), { cache: "no-store" }).then(function (r) { return r.json(); }).then(function (d) {
        var live = d.products.filter(function (x) { return x.slug === p.slug; })[0];
        var el = $("#pub"); if (!el) return;
        if (live && JSON.stringify(live) === want) el.textContent = "اتنشر على الموقع ✓";
        else if (++n < 24) setTimeout(tick, 10000); else el.textContent = "لسه ما ظهرش. استنى شوية وحدّث الصفحة.";
      }).catch(function () { if (++n < 24) setTimeout(tick, 10000); });
    })();
  }

  /* ---------- boot ---------- */
  function render() {
    if (S.view === "edit" && S.form) { editView(); return; }
    if (S.view === "jobedit" && S.jform) { jobEditView(); return; }
    if (S.view === "jobs") { jobsView(); return; }
    listView();
  }
  function afterLoad() { S.view = "list"; var d = loadDraft(); render(); }
  function boot() {
    S.token = getToken();
    if (!S.token) { setup(); return; }
    Promise.all([fetchProducts(), fetchJobs()]).then(function (r) { S.doc = r[0].doc; S.sha = r[0].sha; S.jobs = r[1].doc; S.jsha = r[1].sha; afterLoad(); }).catch(function (e) {
      if (e.status === 401 || e.status === 403 || e.status === 404) { clearToken(); S.token = null; setup(errText(e)); }
      else { app.innerHTML = '<div class="ed-err">' + esc(errText(e)) + '</div><button class="ed-btn" id="retry">حاول تاني</button> <button class="ed-btn ed-btn--d" id="wipe">امسح المفتاح من الجهاز</button>'; $("#wipe").onclick = wipe; $("#retry").onclick = function () { location.reload(); }; }
    });
  }
  boot();
})();
