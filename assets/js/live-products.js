/* Orient Cure - live product data.
   Reads data/products.json at runtime so a data-only commit changes prices,
   names, images, offers and visibility without rebuilding any page.
   The static HTML stays as the fallback if the file cannot be read. */
(function () {
  "use strict";
  var LANG = (document.documentElement.getAttribute("lang") || "ar").slice(0, 2);
  var AR = LANG === "ar";
  var s = [].slice.call(document.scripts).filter(function (x) { return /live-products\.js/.test(x.src); })[0];
  var ROOT = s ? s.src.replace(/assets\/js\/live-products\.js.*$/, "") : "./";
  var IMG = ROOT + "assets/img/products/";
  var $ = function (q, c) { return (c || document).querySelector(q); };
  var $$ = function (q, c) { return [].slice.call((c || document).querySelectorAll(q)); };

  function safeUrl(u) { return /^(https:\/\/|\/|[A-Za-z0-9_.\-\/]+$)/.test(u) && !/^(javascript|data):/i.test(u); }
  function imgSrc(f) { if (!f) return ""; return /^https:\/\//.test(f) ? f : IMG + f.replace(/^\/+/, ""); }
  function setSrc(im, src) { if (im.src !== new URL(src, location.href).href) im.setAttribute("src", src); }
  function fmt(n) { return Number(n).toLocaleString("en-US"); }
  function txt(p, k) { return (AR ? p[k + "_ar"] : p[k + "_en"]) || p[k + "_ar"] || p[k + "_en"] || ""; }
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }

  /* ---- offers ---- */
  function offerActive(o) {
    if (!o || !o.type) return false;
    if (o.ends) {
      var end = new Date(o.ends + "T23:59:59");
      if (!isNaN(end) && end < new Date()) return false;
    }
    return true;
  }
  function priceRows(p) {
    var o = offerActive(p.offer) ? p.offer : null;
    return (p.prices || []).map(function (r, i) {
      var base = Number(r.egp), now = base, off = false;
      if (o && o.type === "percent" && o.value > 0 && o.value < 100) { now = Math.round(base * (100 - o.value) / 100); off = true; }
      if (o && o.type === "price" && o.packs && Number(o.packs[i]) > 0 && Number(o.packs[i]) < base) { now = Number(o.packs[i]); off = true; }
      return { pack: AR ? r.pack_ar : r.pack_en, base: base, now: now, off: off, oos: !!r.out_of_stock };
    });
  }
  function offerLabel(p) {
    var o = p.offer; if (!offerActive(o)) return "";
    var l = (AR ? o.label_ar : o.label_en) || (AR ? "عرض" : "Offer");
    if (o.type === "percent") l += " " + (AR ? "−" : "-") + o.value + "%";
    return l;
  }
  function oosText() { return AR ? "نفذت الكمية" : "Out of stock"; }

  function injectCss() {
    if ($("link[data-lp]")) return;
    var l = el("link"); l.rel = "stylesheet"; l.href = ROOT + "assets/css/live-products.css?v=5"; l.setAttribute("data-lp", "1");
    document.head.appendChild(l);
  }

  /* ---- cards (home + list) ---- */
  function patchCard(card, p, hrefBase, isNew) {
    var a = $$("a", card);
    if (isNew) a.forEach(function (x) { x.setAttribute("href", hrefBase); });
    var nm = txt(p, "name"), lat = p.name_en || "";
    var h = $(".oc-h3 a", card); if (h) h.textContent = nm;
    var pa = $(".oc-prod__photo", card); if (pa) pa.setAttribute("aria-label", nm);
    var im = $(".oc-prod__photo img", card);
    if (im && (p.image_thumb || p.image)) {
      var src = imgSrc(p.image_thumb || p.image);
      if (src && safeUrl(p.image_thumb || p.image)) { setSrc(im, src); im.setAttribute("alt", nm + " — " + lat); }
    }
    var cat = $(".oc-prod__cat", card); if (cat) cat.textContent = txt(p, "category");
    var lt = $(".oc-prod__latin-line", card); if (lt) lt.textContent = p.latin || lat;
    var tag = $(".oc-prod__tag", card); if (tag) tag.textContent = txt(p, "origin") || tag.textContent;
    var rows = priceRows(p);
    var avail = rows.filter(function (r) { return !r.oos; });
    var pr = $(".oc-prod__price", card);
    if (pr && rows.length) {
      var from = $(".oc-prod__from", pr), cur = $(".oc-prod__cur", pr);
      pr.textContent = "";
      if (!avail.length) {
        /* every pack is out of stock: the card says so instead of a price */
        pr.appendChild(el("span", "oc-lp-oos oc-lp-oos--card", oosText()));
      } else {
        var min = avail.reduce(function (m, r) { return r.now < m.now ? r : m; }, avail[0]);
        if (from) pr.appendChild(from);
        pr.appendChild(document.createTextNode(" "));
        if (min.off) { var old = el("s", "oc-lp-old", fmt(Math.min.apply(null, avail.map(function (r) { return r.base; })))); pr.appendChild(old); pr.appendChild(document.createTextNode(" ")); }
        pr.appendChild(document.createTextNode(fmt(min.now) + " "));
        if (cur) pr.appendChild(cur);
      }
    }
    var pk = $(".oc-prod__packs", card);
    if (pk && rows.length) pk.textContent = (avail.length ? avail : rows).map(function (r) { return r.pack; }).join(" · ");
    $$(".oc-lp-badge", card).forEach(function (b) { b.remove(); });
    var lab = offerLabel(p);
    if (lab && pa) { var b = el("span", "oc-lp-badge", lab); pa.appendChild(b); }
    $$("[data-add]", card).forEach(function (b) { b.setAttribute("data-add", p.slug); if (!avail.length) { b.disabled = true; b.setAttribute("aria-disabled", "true"); } });
  }

  function cardsPage(products) {
    var grids = $$(".oc-grid").filter(function (g) { return $(".oc-prod", g); });
    if (!grids.length) return;
    var isRoot = !!$("[data-home], .oc-hero") && !/products\/?$/.test(location.pathname);
    grids.forEach(function (grid) {
      var cards = $$(".oc-prod", grid);
      var bySlug = {};
      cards.forEach(function (c) { var b = $("[data-add]", c); if (b) bySlug[b.getAttribute("data-add")] = c; });
      var template = cards[0] && cards[0].cloneNode(true);
      var listPage = /\/products\/?$/.test(location.pathname);
      var homeLimit = listPage ? 999 : cards.length;
      products.forEach(function (p) {
        var c = bySlug[p.slug];
        var href = ROOT + (AR ? "" : "en/") + "products/item/?p=" + encodeURIComponent(p.slug);
        if (p.hidden) { if (c) c.remove(); return; }
        if (c) { patchCard(c, p, href); }
        else if (listPage && template) {
          var n = template.cloneNode(true);
          n.classList.remove("oc-reveal");
          patchCard(n, p, href, true); grid.appendChild(n);
        }
      });
    });
  }

  /* ---- product page ---- */
  function slugFromPath() {
    var q = /[?&]p=([^&]+)/.exec(location.search);
    if (q) return decodeURIComponent(q[1]);
    var m = /products\/([^\/]+)\/?$/.exec(location.pathname);
    return m ? m[1] : "";
  }
  function patchPage(p) {
    var nm = txt(p, "name");
    var h1 = $(".oc-pagehead h1"); if (h1) h1.textContent = nm;
    var cat = $(".oc-pagehead p"); if (cat) cat.textContent = txt(p, "category");
    var cr = $(".oc-crumbs"); if (cr && cr.lastChild && cr.lastChild.nodeType === 3) cr.lastChild.textContent = nm;
    var n2 = $(".oc-pd__name"); if (n2) n2.textContent = nm;
    var lt = $(".oc-pd__latin"); if (lt) lt.textContent = p.latin || p.name_en || "";
    var badges = $$(".oc-pd__badges .oc-badge");
    if (badges[0]) badges[0].textContent = txt(p, "category");
    if (badges[1] && txt(p, "origin")) badges[1].textContent = txt(p, "origin");
    var im = $(".oc-pd__photo img");
    if (im && p.image && safeUrl(p.image)) { setSrc(im, imgSrc(p.image)); im.setAttribute("alt", nm + " — " + (p.name_en || "")); }
    var tb = $(".oc-prices tbody");
    if (tb) {
      var curEl = $("td span", tb), cur = curEl ? curEl.textContent : (AR ? "ج.م" : "EGP");
      tb.textContent = "";
      priceRows(p).forEach(function (r) {
        var tr = el("tr"), a = el("td", null, r.pack), b = el("td");
        if (r.oos) tr.className = "oc-lp-oos-row";
        if (r.off) { b.appendChild(el("s", "oc-lp-old", fmt(r.base))); b.appendChild(document.createTextNode(" ")); }
        b.appendChild(el("strong", null, fmt(r.now))); b.appendChild(document.createTextNode(" ")); b.appendChild(el("span", null, cur));
        if (r.oos) b.appendChild(el("span", "oc-lp-oos", oosText()));
        tr.appendChild(a); tr.appendChild(b); tb.appendChild(tr);
      });
    }
    var note = $(".oc-pd__note");
    var nt = txt(p, "note");
    if (note && nt) note.textContent = nt;
    $$(".oc-lp-offer", document).forEach(function (x) { x.remove(); });
    var lab = offerLabel(p);
    if (lab) {
      var box = el("p", "oc-lp-offer", lab);
      if (offerActive(p.offer) && p.offer.ends) box.textContent += (AR ? " — حتى " : " - until ") + p.offer.ends;
      var tbl = $(".oc-prices"); if (tbl) tbl.parentNode.insertBefore(box, tbl);
    }
    var anyAvail = priceRows(p).some(function (r) { return !r.oos; });
    $$(".oc-pd [data-add]").forEach(function (b) { b.setAttribute("data-add", p.slug); if (!anyAvail) { b.disabled = true; b.setAttribute("aria-disabled", "true"); } });
    var ph = $(".oc-pd__photo");
    if (ph && !$(".oc-lp-badge", ph) && lab) ph.appendChild(el("span", "oc-lp-badge", lab));
    buildGallery(p);
  }

  /* ---- product gallery: photo + the product's info graphics from data ---- */
  function buildGallery(p) {
    var g = p.graphics && (AR ? p.graphics.ar : p.graphics.en);
    var ph = $(".oc-pd__photo");
    if (!ph || !g || !g.length || $(".oc-gallery__track", ph)) return;
    var im = ph.querySelector(":scope > img");
    if (!im) return;
    var nm = txt(p, "name");
    ph.classList.add("oc-gallery");
    var track = el("div", "oc-gallery__track");
    var s0 = el("div", "oc-gallery__slide oc-gallery__slide--photo");
    s0.appendChild(im); track.appendChild(s0);
    g.forEach(function (pair) {
      if (!pair || !pair[0]) return;
      var src = imgSrc(pair[0]);
      var s = el("div", "oc-gallery__slide");
      var gi = el("img"); gi.src = src; gi.alt = nm + " — " + (pair[1] || ""); gi.width = 1080; gi.height = 1350; gi.loading = "lazy"; gi.decoding = "async";
      s.appendChild(gi); track.appendChild(s);
    });
    ph.insertBefore(track, ph.firstChild);
    var slides = $$(".oc-gallery__slide", track);
    if (slides.length < 2) return;
    var dots = el("div", "oc-gallery__dots");
    var dotEls = slides.map(function (s, i) {
      var d = el("button", "oc-gallery__dot" + (i === 0 ? " is-active" : ""));
      d.type = "button"; d.setAttribute("aria-label", (AR ? "صورة " : "Image ") + (i + 1) + " / " + slides.length);
      d.addEventListener("click", function () { s.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" }); });
      dots.appendChild(d); return d;
    });
    ph.appendChild(dots);
    function cur() {
      var r = track.getBoundingClientRect(), cx = r.left + r.width / 2, best = 0, bd = 1e9;
      slides.forEach(function (s, i) { var sr = s.getBoundingClientRect(), d = Math.abs(sr.left + sr.width / 2 - cx); if (d < bd) { bd = d; best = i; } });
      return best;
    }
    function go(i) { var t = slides[Math.max(0, Math.min(slides.length - 1, i))]; if (t) t.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" }); }
    var prev = el("button", "oc-gallery__nav oc-gallery__nav--prev", "‹"); prev.type = "button"; prev.setAttribute("aria-label", AR ? "السابق" : "Previous");
    var next = el("button", "oc-gallery__nav oc-gallery__nav--next", "›"); next.type = "button"; next.setAttribute("aria-label", AR ? "التالي" : "Next");
    prev.addEventListener("click", function () { go(cur() - 1); });
    next.addEventListener("click", function () { go(cur() + 1); });
    ph.appendChild(prev); ph.appendChild(next);
    if ("IntersectionObserver" in window) {
      var io = new IntersectionObserver(function (es) {
        es.forEach(function (e) {
          if (e.isIntersecting) {
            var i = slides.indexOf(e.target);
            dotEls.forEach(function (d, j) { d.classList.toggle("is-active", i === j); });
          }
        });
      }, { root: track, threshold: 0.6 });
      slides.forEach(function (s) { io.observe(s); });
    }
  }
  function hiddenPage() {
    var m = $("main"); if (!m) return;
    m.textContent = "";
    var sec = el("section", "oc-sec"), w = el("div", "oc-wrap");
    w.appendChild(el("h1", "oc-h2", AR ? "هذا المنتج غير متاح حاليًا" : "This product is not available right now"));
    var a = el("a", "oc-btn oc-btn--primary", AR ? "كل المنتجات" : "All products"); a.href = ROOT + (AR ? "" : "en/") + "products/";
    w.appendChild(a); sec.appendChild(w); m.appendChild(sec);
    var r = document.createElement("meta"); r.name = "robots"; r.content = "noindex"; document.head.appendChild(r);
  }

  /* ---- generated page for products added from the edit page ---- */
  function lines(a) { return (a || []).filter(Boolean); }
  function renderItem(p) {
    var main = $("[data-item-root]"); if (!main) return;
    var nm = txt(p, "name");
    document.title = nm + " | Orient Cure";
    main.textContent = "";
    var head = el("section", "oc-pagehead"), hw = el("div", "oc-wrap oc-pagehead__in");
    hw.appendChild(el("h1", null, nm)); hw.appendChild(el("p", null, txt(p, "category")));
    head.appendChild(hw); main.appendChild(head);
    var sec = el("section", "oc-sec"), w = el("div", "oc-wrap"), pd = el("div", "oc-pd");
    var fig = el("figure", "oc-pd__photo");
    if (p.image && safeUrl(p.image)) { var im = el("img"); im.src = imgSrc(p.image); im.alt = nm; fig.appendChild(im); }
    var mainc = el("div", "oc-pd__main");
    var bd = el("div", "oc-pd__badges"); bd.appendChild(el("span", "oc-badge", txt(p, "category"))); mainc.appendChild(bd);
    mainc.appendChild(el("h2", "oc-h2 oc-pd__name", nm));
    mainc.appendChild(el("p", "oc-pd__latin", p.latin || p.name_en || ""));
    mainc.appendChild(el("h3", "oc-pd__label", AR ? "الأسعار" : "Prices"));
    var t = el("table", "oc-prices"), th = el("thead"), thr = el("tr");
    [AR ? "العبوة" : "Pack", AR ? "السعر" : "Price"].forEach(function (x) { var c = el("th", null, x); c.scope = "col"; thr.appendChild(c); });
    th.appendChild(thr); t.appendChild(th);
    var tbd = el("tbody"); tbd.appendChild(el("tr"));
    var cell = el("td"); cell.appendChild(el("span", null, AR ? "ج.م" : "EGP")); tbd.firstChild.appendChild(el("td")); tbd.firstChild.appendChild(cell);
    t.appendChild(tbd); mainc.appendChild(t);
    mainc.appendChild(el("p", "oc-pd__note", ""));
    var act = el("div", "oc-hero__actions"); act.style.marginBlockStart = "22px";
    var add = el("button", "oc-btn oc-btn--primary", AR ? "أضف إلى طلب عرض السعر" : "Add to quote request"); add.type = "button"; add.setAttribute("data-add", p.slug);
    act.appendChild(add);
    var wa = el("a", "oc-btn oc-btn--outline", AR ? "اطلب عرض سعر" : "Request a quote");
    wa.href = "https://wa.me/201080606089?text=" + encodeURIComponent(nm + " — " + (AR ? "طلب عرض سعر" : "quote request")); wa.target = "_blank"; wa.rel = "noopener";
    act.appendChild(wa); mainc.appendChild(act);
    pd.appendChild(fig); pd.appendChild(mainc); w.appendChild(pd); sec.appendChild(w); main.appendChild(sec);
    patchPage(p);
    var comp = lines(p.composition), ind = lines(AR ? p.indications_ar : p.indications_en), dose = (AR ? p.dosage_ar : p.dosage_en) || "";
    if (comp.length || ind.length || dose) {
      var s2 = el("section", "oc-sec oc-sec--sand"), w2 = el("div", "oc-wrap"), cols = el("div", "oc-pd__cols");
      if (comp.length) {
        var c1 = el("div", "oc-pd__col"); c1.appendChild(el("h2", "oc-h2", AR ? "التركيب" : "Composition"));
        var ct = el("table", "oc-comp"), cb = el("tbody");
        comp.forEach(function (r) { var tr = el("tr"); tr.appendChild(el("td", null, (AR ? r.ar : r.en) || r.en || r.ar || "")); var a = el("td", "oc-comp__amt", r.amount || ""); a.dir = "ltr"; tr.appendChild(a); cb.appendChild(tr); });
        ct.appendChild(cb); c1.appendChild(ct); cols.appendChild(c1);
      }
      if (ind.length || dose) {
        var c2 = el("div", "oc-pd__col");
        if (ind.length) { c2.appendChild(el("h2", "oc-h2", AR ? "الاستخدامات" : "Indications")); var ul = el("ul", "oc-ind"); ind.forEach(function (x) { ul.appendChild(el("li", null, x)); }); c2.appendChild(ul); }
        if (dose) { var dv = el("div", "oc-dose"); dv.appendChild(el("h3", null, AR ? "الجرعة" : "Dosage")); dv.appendChild(el("p", null, dose)); c2.appendChild(dv); }
        cols.appendChild(c2);
      }
      w2.appendChild(cols); s2.appendChild(w2); main.appendChild(s2);
    }
  }

  function run(data) {
    var products = (data && data.products) || [];
    injectCss();
    var meta = window.OC_PRODUCTS = window.OC_PRODUCTS || {};
    products.forEach(function (p) {
      if (p.hidden) { delete meta[p.slug]; return; }
      meta[p.slug] = { ar: p.name_ar, en: p.name_en, latin: p.latin || p.name_en };
    });
    cardsPage(products);
    $$(".oc-lang a").forEach(function (a) { if (/products\/item\/$/.test(a.getAttribute("href")) && location.search) a.setAttribute("href", a.getAttribute("href") + location.search); });
    var slug = slugFromPath();
    if (slug) {
      var p = products.filter(function (x) { return x.slug === slug; })[0];
      var isItem = !!$("[data-item-root]");
      if (p && p.hidden) hiddenPage();
      else if (p && isItem) renderItem(p);
      else if (p && $(".oc-pd")) patchPage(p);
      else if (isItem) { var m = $("[data-item-root]"); m.textContent = ""; hiddenPage(); }
    }
  }

  function start() {
    fetch(ROOT + "data/products.json", { cache: "no-store" }).then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) { if (d && Array.isArray(d.products)) run(d); })
      .catch(function () {});
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
})();
