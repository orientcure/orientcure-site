/* Orient Cure — site behaviour. No dependencies, no tracking.
   Order request list is kept in the browser and sent through WhatsApp. */
(function () {
  "use strict";

  function ocInit() {

  var $ = function (sel, ctx) { return (ctx || document).querySelector(sel); };
  var $$ = function (sel, ctx) {
    return Array.prototype.slice.call((ctx || document).querySelectorAll(sel));
  };
  var LANG = (document.documentElement.getAttribute("lang") || "ar").slice(0, 2);
  var AR = LANG === "ar";
  var T = AR ? {
    empty: "لم تُضف أي منتج بعد.",
    emptyHint: "أضف المنتجات التي تحتاج طلبها من صفحة المنتجات.",
    add: "تمت الإضافة إلى الطلب", remove: "تم الحذف من الطلب",
    clear: "تم تفريغ الطلب", packLabel: "العبوة", copied: "تم نسخ الطلب",
    need: "أكمل الاسم ورقم الموبايل والعنوان لإرسال الطلب.",
    badPhone: "رقم الموبايل غير صحيح. اكتب 11 رقمًا يبدأ بـ 01، أو +20 والرقم.",
    locWait: "جارٍ تحديد موقعك…", locOk: "تمت إضافة موقعك إلى الطلب.",
    locNo: "لم نتمكن من قراءة موقعك. يمكنك إرسال الطلب بدونه.",
    needName: "أضف اسمك أو رسالتك أولًا.",
    vLabel: "كود الخصم (اختياري)", vPh: "اكتب الكود هنا",
    vApply: "تطبيق", vRemove: "إزالة", vCheck: "جارٍ التحقق من الكود…",
    vEmpty: "اكتب كود الخصم الأول.",
    vBad: "الكود غير صحيح أو لم يعد ساريًا.",
    vOffline: "تعذر التحقق من الكود دلوقتي. جرّب تاني.",
    vOk: "تم تطبيق الكود {c}: خصم {p}% على الطلب.",
    vApplied: "تم تطبيق كود الخصم", vRemoved: "تم إلغاء كود الخصم",
    vNote: "اكتب الكود واضغط تطبيق، والخصم ينزل على الإجمالي قبل ما تبعت.",
    vOnPrice: "الخصم يتحسب لما تتسعّر البنود",
    vTotal: "الإجمالي", vTotalAfter: "الإجمالي بعد الخصم",
    vBefore: "قبل الخصم", vDiscount: "خصم"
  } : {
    empty: "No products added yet.",
    emptyHint: "Add the products you want to order from the products page.",
    add: "Added to your order", remove: "Removed from the order",
    clear: "Order cleared", packLabel: "Pack", copied: "Order copied",
    need: "Add your name, mobile number and address to send the order.",
    badPhone: "That mobile number does not look right. Use 11 digits starting 01, or +20 and the number.",
    locWait: "Getting your location…", locOk: "Your location was added to the order.",
    locNo: "We could not read your location. You can still send the order without it.",
    needName: "Add your name or your message first.",
    vLabel: "Discount code (optional)", vPh: "Enter code",
    vApply: "Apply", vRemove: "Remove", vCheck: "Checking the code…",
    vEmpty: "Enter the discount code first.",
    vBad: "That code is not valid or has expired.",
    vOffline: "We could not check the code just now. Please try again.",
    vOk: "Code {c} applied: {p}% off the order.",
    vApplied: "Discount code applied", vRemoved: "Discount code removed",
    vNote: "Type the code and press Apply; the discount comes off the total before you send.",
    vOnPrice: "The discount is calculated when the items are priced",
    vTotal: "Total", vTotalAfter: "Total after discount",
    vBefore: "Before discount", vDiscount: "Discount"
  };

  /* Order handoff numbers, read from the drawer markup (content.ORDER_WA).
     One number today: everything goes to the first entry. Add a second there
     when volume is split; nothing rotates yet. */
  var WA_ORDERS = (function () {
    var el = $("[data-cart]");
    var v = el && el.getAttribute("data-order-wa");
    var list = v ? v.split(",") : [];
    return list.length ? list : ["201101178180"];
  })();
  function waNumber() { return WA_ORDERS[0]; }
  var STORE = "oc_order_v1";
  var CSTORE = "oc_order_cust_v1";
  var META = window.OC_PRODUCTS || {};

  function scriptRoot() {
    var s = $$("script").filter(function (x) { return /site\.js/.test(x.src); })[0];
    return s ? s.src.replace(/assets\/js\/site\.js.*$/, "") : "./";
  }
  var ROOT = scriptRoot();

  /* ---------------------------------------------------------- mobile nav */
  var burger = $("[data-nav-toggle]");
  var mobileNav = $("[data-mobilenav]");
  if (burger && mobileNav) {
    burger.addEventListener("click", function () {
      var open = burger.getAttribute("aria-expanded") === "true";
      burger.setAttribute("aria-expanded", String(!open));
      mobileNav.classList.toggle("is-open", !open);
    });
    $$("a", mobileNav).forEach(function (a) {
      a.addEventListener("click", function () {
        burger.setAttribute("aria-expanded", "false");
        mobileNav.classList.remove("is-open");
      });
    });
  }

  /* ---------------------------------------------------------- reveal */
  var motionOK = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var revealTargets = $$(".oc-sec__head, .oc-card, .oc-prod, .oc-figure, .oc-cta, .oc-map__figure");
  if (revealTargets.length && motionOK && "IntersectionObserver" in window) {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (en.isIntersecting) { en.target.classList.add("is-in"); io.unobserve(en.target); }
      });
    }, { rootMargin: "0px 0px -6% 0px", threshold: 0.06 });
    revealTargets.forEach(function (el) {
      if (el.getBoundingClientRect().top > window.innerHeight * 0.92) {
        el.classList.add("oc-reveal");
        io.observe(el);
      }
    });
  }

  /* ---------------------------------------------------------- toast */
  var toastEl = $("[data-toast]");
  var toastTimer;
  function toast(msg) {
    if (!toastEl) return;
    toastEl.textContent = msg;
    toastEl.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.hidden = true; }, 2600);
  }

  /* ---------------------------------------------------------- market board */
  function bindTabs(board) {
    var tabs = $$(".oc-tab", board);
    tabs.forEach(function (tab, i) {
      tab.addEventListener("click", function () { select(tab); });
      tab.addEventListener("keydown", function (ev) {
        var next = null;
        if (ev.key === "ArrowRight" || ev.key === "ArrowLeft") {
          var dir = (ev.key === "ArrowRight") === AR ? -1 : 1;
          next = tabs[(i + dir + tabs.length) % tabs.length];
        } else if (ev.key === "Home") { next = tabs[0]; }
        else if (ev.key === "End") { next = tabs[tabs.length - 1]; }
        if (next) { ev.preventDefault(); next.focus(); select(next); }
      });
    });
    function select(tab) {
      tabs.forEach(function (t) {
        var on = t === tab;
        t.setAttribute("aria-selected", String(on));
        t.tabIndex = on ? 0 : -1;
        var panel = document.getElementById(t.getAttribute("aria-controls"));
        if (panel) { panel.hidden = !on; panel.classList.toggle("is-active", on); }
      });
    }
  }

  function stampText(v) {
    if (!v) return AR ? "لم يتم التحديث" : "Not updated";
    var raw = String(v).trim();
    var withTime = raw.indexOf("T") > -1 || /\d:\d/.test(raw);
    var d = new Date(withTime ? raw : raw + "T00:00:00");
    if (isNaN(d.getTime())) return raw;
    try {
      return d.toLocaleString(AR ? "ar-EG" : "en-GB", withTime
        ? { year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }
        : { year: "numeric", month: "short", day: "numeric" });
    } catch (e) { return raw; }
  }

  /* market tab glyphs (presentation only) */
  var TAB_ICONS = {"eggs": "<path d=\"M12 3c3.600 0 6.500 5.600 6.500 10a6.500 6.500 0 0 1-13 0C5.500 8.600 8.400 3 12 3z\"/><path d=\"M8.800 14.200a3.400 3.400 0 0 0 2.800 2.800\"/>", "meat": "<path d=\"M19.500 4.500c-2.400-1.300-5.900-.3-7.900 2.200-1.800 2.200-2 4.800-.8 6.600l-.1.100 2.400 2.400c1.800 1.200 4.400 1 6.600-.8 2.500-2 3.500-5.500 2.200-8l-.4-.5z\"/><path d=\"M10.700 13.300L6 18\"/><path d=\"M4.300 16.700a1.900 1.900 0 0 0 1.300 3.200 1.900 1.900 0 0 0 3.200-1.300\"/>", "chicks": "<circle cx=\"11.500\" cy=\"12.500\" r=\"7.500\"/><path d=\"M19 11.500l2.300 1.100-2.300 1.100\"/><circle cx=\"14.700\" cy=\"10.500\" r=\".8\" fill=\"currentColor\" stroke=\"none\"/><path d=\"M11.500 5.200V3.400M9.200 5.700L8.300 4.200M13.800 5.700l.9-1.500\"/><path d=\"M8 17c1.500 1.300 4.500 1.500 7 0\"/>", "feed": "<path d=\"M12 21V9\"/><path d=\"M12 9c-2.500 0-3.700-1.700-3.700-4 2.300 0 3.700 1.500 3.700 4zM12 9c2.500 0 3.700-1.700 3.700-4-2.300 0-3.700 1.500-3.700 4z\"/><path d=\"M12 14.500c-2.500 0-3.900-1.700-3.900-4 2.400 0 3.900 1.500 3.900 4zM12 14.500c2.500 0 3.900-1.700 3.900-4-2.400 0-3.900 1.500-3.900 4z\"/><path d=\"M12 20c-2.300 0-3.600-1.500-3.600-3.600 2.200 0 3.600 1.400 3.600 3.600zM12 20c2.300 0 3.600-1.500 3.600-3.600-2.200 0-3.600 1.400-3.600 3.600z\"/>"};
  function tabIcon(id) {
    return TAB_ICONS[id] ? '<svg class="oc-i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + TAB_ICONS[id] + "</svg>" : "";
  }

  function paintBoard(board, data) {
    var tabsWrap = $(".oc-tabs", board);
    if (!tabsWrap) return;
    board.classList.add("oc-board--dual");
    var html = "";
    data.tabs.forEach(function (tab, i) {
      var label = AR ? tab.label_ar : tab.label_en;
      html += '<button class="oc-tab" type="button" role="tab" id="oc-tab-' + tab.id +
        '" aria-controls="oc-panel-' + tab.id + '" aria-selected="' + (i === 0) +
        '" tabindex="' + (i === 0 ? 0 : -1) + '">' + tabIcon(tab.id) + esc(label) + "</button>";
    });
    tabsWrap.innerHTML = html;

    var panels = $$(".oc-board__panel", board);
    panels.forEach(function (p) { p.remove(); });
    var bar = $(".oc-board__bar", board);
    data.tabs.forEach(function (tab, i) {
      var unit = AR ? tab.unit_ar : tab.unit_en;
      var none = AR ? "لم يتم التحديث" : "Not updated";
      var noFarm = none, noShop = none;
      var cell = function (v, side) {
        return v
          ? '<span class="oc-board__price oc-board__price--' + side + '"><bdi dir="ltr">' + esc(v) + "</bdi></span>"
          : '<span class="oc-board__price oc-board__price--' + side + ' oc-board__price--none">' + (side === "farm" ? noFarm : noShop) + "</span>";
      };
      var lastGroup = null;
      var rows = tab.rows.map(function (row) {
        var name = AR ? row.ar : row.en;
        var when = fmtDate(row.published_at);
        var g = (AR ? row.group_ar : row.group_en) || "";
        var lead = "";
        if (tab.grouped && g && g !== lastGroup) { lead = '<div class="oc-board__group">' + esc(g) + "</div>"; lastGroup = g; }
        var rowUnit = (AR ? row.unit_ar : row.unit_en) || unit;
        var meta = '<div class="oc-board__meta"><div class="oc-board__name">' + esc(name) +
          '</div><div class="oc-board__unit">' + esc(rowUnit) + "</div>" +
          (when ? '<div class="oc-board__date">' + esc(when) + "</div>" : "") + "</div>";
        if (!tab.dual) return lead + '<div class="oc-board__row oc-board__row--single">' + meta + cell(row.farm, "farm") + "</div>";
        return lead + '<div class="oc-board__row">' + meta + cell(row.farm, "farm") + cell(row.consumer, "consumer") + "</div>";
      }).join("");
      var head = '<div class="oc-board__head"><span></span><span class="oc-board__hcell">' +
        (AR ? "سعر المزرعة" : "Farm price") + '</span><span class="oc-board__hcell">' +
        (AR ? "سعر المستهلك" : "Shop price") + "</span></div>";
      var panel = document.createElement("div");
      panel.className = "oc-board__panel" + (i === 0 ? " is-active" : "") + (tab.dual ? " oc-board__panel--dual" : "") + (tab.grouped ? " oc-board__panel--grouped" : "");
      panel.setAttribute("role", "tabpanel");
      panel.id = "oc-panel-" + tab.id;
      panel.setAttribute("aria-labelledby", "oc-tab-" + tab.id);
      if (i !== 0) panel.hidden = true;
      panel.innerHTML = (tab.dual ? head : "") + rows;
      board.insertBefore(panel, bar.nextSibling);
    });
    var stamp = $(".oc-board__stamp", board);
    if (stamp) {
      var updated = data.updated_at;
      stamp.innerHTML = '<span class="oc-board__dot' + (updated ? "" : " oc-board__dot--stale") +
        '" aria-hidden="true"></span>' + (AR ? "آخر تحديث" : "Last update") + ': ' +
        '<span dir="auto">' + esc(stampText(updated)) + "</span>";
    }
    bindTabs(board);
  }

  $$("[data-board]").forEach(function (board) {
    bindTabs(board);
  });
  if (window.fetch) {
    fetch(ROOT + "data/market-prices.json", { cache: "no-store" })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (data) {
        if (!data || !data.tabs) return;
        $$("[data-board]").forEach(function (b) { paintBoard(b, data); });
      })
      .catch(function () { /* keep the built-in snapshot */ });
  }

  /* ---------------------------------------------------------- article copy-link
     The "copy link" button on article pages (.share .s-cp[data-copy]). One
     delegated listener, so every article page works with no per-page edit.
     Order: Clipboard API, then a hidden textarea, then a prompt() with the link
     preselected so the reader can copy it by hand. Never fails silently.
     News item pages carry their own inline handler (data-news-copy). */
  document.addEventListener("click", function (e) {
    var b = e.target && e.target.closest ? e.target.closest(".share .s-cp[data-copy]") : null;
    if (!b || b.hasAttribute("data-news-copy")) return;
    e.preventDefault();
    var t = b.getAttribute("data-copy") || location.href;
    var old = b.getAttribute("data-label") || b.textContent;
    b.setAttribute("data-label", old);
    function flash(msg) {
      b.textContent = msg;
      clearTimeout(b._ocT);
      b._ocT = setTimeout(function () { b.textContent = old; }, 1800);
    }
    function ok() { flash(b.getAttribute("data-done") || old); }
    function manual() {
      try { window.prompt(AR ? "انسخ الرابط:" : "Copy this link:", t); } catch (x) {}
      flash(old);
    }
    function legacy() {
      var ta = document.createElement("textarea");
      ta.value = t;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.top = "-1000px";
      document.body.appendChild(ta);
      ta.select();
      try { ta.setSelectionRange(0, t.length); } catch (x) {}
      var done = false;
      try { done = document.execCommand("copy"); } catch (x) {}
      document.body.removeChild(ta);
      if (done) ok(); else manual();
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(t).then(ok, legacy);
    } else { legacy(); }
  });

  /* ---------------------------------------------------------- news list
     Items come from data/news.json at runtime, so publishing news is a data
     edit only. Missing or malformed data leaves the built-in empty state. */
  function newsText(obj, base) {
    var v = AR ? obj[base + "_ar"] : obj[base + "_en"];
    if (!v && !AR) v = obj[base + "_ar"];
    if (!v && AR) v = obj[base + "_en"];
    return typeof v === "string" ? v.trim() : "";
  }
  function safeUrl(u) {
    if (typeof u !== "string") return "";
    var t = u.trim();
    if (/^(javascript|data|vbscript|file):/i.test(t)) return "";
    return t;
  }
  function fmtDate(v) {
    if (typeof v !== "string" || !v.trim()) return "";
    var d = new Date(v.trim().length <= 10 ? v.trim() + "T00:00:00" : v.trim());
    if (isNaN(d.getTime())) return v.trim();
    try {
      return d.toLocaleDateString(AR ? "ar-EG" : "en-GB",
        { year: "numeric", month: "long", day: "numeric" });
    } catch (e) { return v.trim(); }
  }
  function paintNews(wrap, items, root, pins) {
    pins = pins || {};
    function pinOf(it) {
      var k = safeUrl(it.source_url) || ("t:" + String(it.title_ar || it.title_en || "").trim());
      var p = pins[k];
      return p && p.slug ? p : null;
    }
    function itemHref(it) {
      var p = pinOf(it);
      if (!p || !p.langs || !p.langs.length) return "";
      var lang = p.langs.indexOf(AR ? "ar" : "en") >= 0 ? (AR ? "ar" : "en") : p.langs[0];
      return root + (lang === "ar" ? "news/" : "en/news/") + p.slug + "/";
    }
    var list = items.filter(function (it) {
      return it && typeof it === "object" && newsText(it, "title") && newsText(it, "body");
    }).slice(0, 60);
    if (!list.length) return;
    var html = list.map(function (it) {
      var title = newsText(it, "title");
      var body = newsText(it, "body");
      var source = newsText(it, "source");
      var href = safeUrl(it.source_url);
      var img = safeUrl(it.image);
      var date = fmtDate(it.date);
      var itemPage = itemHref(it);
      var meta = [];
      if (date) meta.push('<time datetime="' + esc(it.date || "") + '">' + esc(date) + "</time>");
      if (source) {
        meta.push(esc(source) + (href
          ? ': <a href="' + esc(href) + '" rel="noopener nofollow" target="_blank">' + esc(href.replace(/^https?:\/\//, "").replace(/\/$/, "")) + "</a>"
          : ""));
      }
      var pic = img ? '<a class="oc-news__thumb" href="' + esc(img) + '"><img src="' +
        esc(img.charAt(0) === "/" || /^[a-z]+:/i.test(img) ? img : root + img) +
        '" alt="" loading="lazy"></a>' : "";
      return '<article class="oc-news__item' + (img ? " oc-news__item--pic" : "") + '">' + pic +
        '<div class="oc-news__body">' +
        (meta.length ? '<p class="oc-news__meta">' + meta.join(' <span aria-hidden="true">·</span> ') + "</p>" : "") +
        "<h2>" + (itemPage ? '<a href="' + esc(itemPage) + '">' + esc(title) + "</a>" : esc(title)) + "</h2>" +
        "<p class=\"oc-news__text\">" + esc(body) + "</p>" +
        (itemPage ? '<a class="oc-link-arrow" href="' + esc(itemPage) + '">' + (AR ? "افتح الخبر وشاركه" : "Open and share this item") + "</a>" : "") +
        (href ? '<a class="oc-link-arrow" href="' + esc(href) + '" rel="noopener nofollow" target="_blank">' +
          (AR ? "قراءة الخبر من المصدر" : "Read at the source") + "</a>" : "") +
        "</div></article>";
    }).join("");
    var empty = $("[data-news-empty]", wrap);
    var ul = document.createElement("div");
    ul.className = "oc-news__list";
    ul.innerHTML = html;
    if (empty) empty.remove();
    wrap.appendChild(ul);
  }
  $$("[data-news]").forEach(function (wrap) {
    var src = wrap.getAttribute("data-news-source") || (ROOT + "data/news.json");
    if (!window.fetch) return;
    var root0 = src.replace(/data\/news\.json.*$/, "");
    var pinsReq = fetch(root0 + "data/news-slugs.json", { cache: "no-store" })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) { return d && d.slugs ? d.slugs : {}; })
      .catch(function () { return {}; });
    fetch(src, { cache: "no-store" })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (data) {
        if (!data || !Array.isArray(data.items)) return;
        return pinsReq.then(function (pins) { paintNews(wrap, data.items, root0, pins); });
      })
      .catch(function () { /* keep the built-in empty state */ });
  });

  /* ---------------------------------------------------------- order */
  var mem = null;
  function read() {
    if (mem) return mem.slice();
    try {
      var raw = localStorage.getItem(STORE);
      var v = raw ? JSON.parse(raw) : [];
      return Array.isArray(v) ? v : [];
    } catch (e) { return []; }
  }
  function write(list) {
    try { localStorage.setItem(STORE, JSON.stringify(list)); mem = null; }
    catch (e) { mem = list.slice(); }
  }
  function count() {
    return read().reduce(function (n, i) { return n + (i.qty || 0); }, 0);
  }
  function nameOf(id) {
    var m = META[id];
    if (!m) return id;
    var nm = AR ? m.ar || m.en || id : m.en || m.ar || id;
    return (m.latin && m.latin !== nm) ? nm + " (" + m.latin + ")" : nm;
  }
  function refreshCount() {
    var n = count();
    $$("[data-cart-count]").forEach(function (el) {
      el.textContent = String(n);
      el.setAttribute("data-empty", n === 0 ? "true" : "false");
    });
  }
  function addItem(id) {
    var list = read();
    var found = list.filter(function (i) { return i.id === id; })[0];
    if (found) { found.qty = Math.min(999, (found.qty || 1) + 1); }
    else { var rows0 = rowsOf(id); list.push({ id: id, qty: 1, pack: pickIndex(rows0, 0) }); }
    write(list);
    refreshCount();
    render();
    toast(T.add);
  }

  /* ---- prices: read data/products.json once, applying the same offer rules
     the product pages use, so the total in the order matches the price shown. */
  function offerActive(o) {
    if (!o || !o.type) return false;
    if (o.ends) {
      var end = new Date(o.ends + "T23:59:59");
      if (!isNaN(end) && end < new Date()) return false;
    }
    return true;
  }
  var PRICES = null, priceAsked = false;
  function loadPrices() {
    if (PRICES || priceAsked || !window.fetch) return;
    priceAsked = true;
    loadPackages();
    fetch(ROOT + "data/products.json", { cache: "no-store" })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) {
        var map = {};
        if (d && Array.isArray(d.products)) {
          d.products.forEach(function (p) {
            var o = offerActive(p.offer) ? p.offer : null;
            map[p.slug] = (p.prices || []).map(function (r, i) {
              var base = Number(r.egp) || 0, now = base, off = false;
              if (o && o.type === "percent" && o.value > 0 && o.value < 100) {
                now = Math.round(base * (100 - o.value) / 100); off = true;
              }
              if (o && o.type === "price" && o.packs && Number(o.packs[i]) > 0 && Number(o.packs[i]) < base) {
                now = Number(o.packs[i]); off = true;
              }
              return { ar: r.pack_ar || "", en: r.pack_en || "", egp: now, base: base, off: off, oos: !!r.out_of_stock };
            });
          });
        }
        PRICES = map;
        render();
      })
      .catch(function () { PRICES = {}; });
  }
  /* Cycle packages are quoted through the same cart: each one becomes a single
     price row (priced per 1,000 birds) with its name for the drawer. */
  function loadPackages() {
    if (!window.fetch) return;
    fetch(ROOT + "data/packages.json", { cache: "no-store" })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) {
        if (!d || !Array.isArray(d.packages)) return;
        PRICES = PRICES || {};
        var rowsFor = function (price) {
          return [{ ar: d.unit_ar || "", en: d.unit_en || "", egp: price, base: price, off: false, oos: false }];
        };
        d.packages.forEach(function (g) {
          var vars = Array.isArray(g.variants) ? g.variants : null;
          if (vars && vars.length) {
            vars.forEach(function (v) {
              var id = "pkg-" + g.slug + "--" + v.id;
              var price = Number(v.price_egp) || 0;
              PRICES[id] = rowsFor(price);
              META[id] = {
                ar: (g.name_ar || g.slug) + " — " + (v.label_ar || v.id),
                en: (g.name_en || g.slug) + " — " + (v.label_en || v.id),
                latin: ""
              };
            });
          } else {
            var id = "pkg-" + g.slug;
            var price = Number(g.price_egp) || 0;
            PRICES[id] = rowsFor(price);
            META[id] = { ar: g.name_ar || g.slug, en: g.name_en || g.slug, latin: "" };
          }
        });
        render();
      })
      .catch(function () {});
  }
  function rowsOf(id) { return (PRICES && PRICES[id]) || []; }
  function pickIndex(rows, want) {
    var i = Number(want) || 0;
    if (rows[i] && !rows[i].oos) return i;
    for (var k = 0; k < rows.length; k++) { if (!rows[k].oos) return k; }
    return 0;
  }
  function rowOf(item) {
    var rows = rowsOf(item.id);
    if (!rows.length) return null;
    return rows[pickIndex(rows, item.pack)] || rows[0] || null;
  }
  function oosText() { return AR ? "نفذت الكمية" : "Out of stock"; }
  function packLabel(row) {
    if (!row) return "";
    var l = AR ? row.ar : row.en;
    return l || (AR ? "عبوة" : "pack");
  }
  function fmtNum(n) { return Number(n || 0).toLocaleString("en-US"); }
  function money(n) { var v = fmtNum(n); return AR ? v + " ج.م" : "EGP " + v; }

  /* ---- customer details */
  var CUST = { name: "", phone: "", addr: "", notes: "" };
  var GEO = null, GEO_HINT = "";
  function loadCust() {
    try {
      var raw = localStorage.getItem(CSTORE);
      if (!raw) return;
      var o = JSON.parse(raw);
      if (o && typeof o === "object") {
        CUST.name = o.name || ""; CUST.phone = o.phone || "";
        CUST.addr = o.addr || ""; CUST.notes = o.notes || "";
      }
    } catch (e) {}
  }
  function saveCust() { try { localStorage.setItem(CSTORE, JSON.stringify(CUST)); } catch (e) {} }
  function normPhone(v) {
    var d = String(v || "").replace(/\D/g, "");
    if (d.indexOf("00") === 0) d = d.slice(2);
    if (d.length === 12 && d.indexOf("20") === 0) d = "0" + d.slice(2);
    return d;
  }
  function phoneOK(v) { return /^01\d{9}$/.test(normPhone(v)); }
  function mapsLink() {
    return GEO ? "https://maps.google.com/?q=" + GEO.lat.toFixed(6) + "," + GEO.lng.toFixed(6) : "";
  }

  /* ---------------------------------------------------------- vouchers
     A code typed in the order drawer cuts the total before the request is
     sent, and the code plus the discounted total travel in the same WhatsApp
     message as the items. Codes live in data/vouchers.json, so switching one
     off is a one-line edit in that file and nothing here changes. If the file
     cannot be read, no code is accepted and the total stays whole: a discount
     is never shown on a guess. */
  var VSTORE = "oc_order_voucher_v1";
  var VOUCH = null, vState = 0, vWaiters = [], VM = { kind: "", text: "" }, pricedTotal = 0;
  var VCODE = (function () {
    try { return localStorage.getItem(VSTORE) || ""; } catch (e) { return ""; }
  })();

  function vNorm(s) {
    return String(s == null ? "" : s).toUpperCase().replace(/[^A-Z0-9]/g, "");
  }
  function vSave(code) {
    VCODE = code || "";
    try {
      if (VCODE) localStorage.setItem(VSTORE, VCODE);
      else localStorage.removeItem(VSTORE);
    } catch (e) {}
  }
  function vFind(raw) {
    var want = vNorm(raw);
    if (!want || !VOUCH) return null;
    for (var i = 0; i < VOUCH.length; i++) {
      var v = VOUCH[i];
      if (!v || v.active !== true) continue;
      if (vNorm(v.code) !== want) continue;
      var pct = Number(v.percent);
      if (!(pct > 0 && pct <= 100)) continue;
      if (v.starts && new Date(v.starts + "T00:00:00") > new Date()) continue;
      if (v.ends && new Date(v.ends + "T23:59:59") < new Date()) continue;
      return { code: String(v.code), percent: pct };
    }
    return null;
  }
  function vCurrent() { return VCODE ? vFind(VCODE) : null; }
  function vOff(sub) {
    var v = vCurrent();
    if (!v || !(sub > 0)) return null;
    var off = Math.round(sub * v.percent / 100);
    if (!(off > 0)) return null;
    return { code: v.code, percent: v.percent, off: off, net: sub - off };
  }
  function loadVouchers(cb) {
    if (vState === 2 || !window.fetch) { if (cb) cb(); return; }
    if (cb) vWaiters.push(cb);
    if (vState === 1) return;
    vState = 1;
    fetch(ROOT + "data/vouchers.json", { cache: "no-store" })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) { VOUCH = (d && Array.isArray(d.vouchers)) ? d.vouchers : []; })
      .catch(function () { VOUCH = null; })
      .then(function () {
        vState = 2;
        var w = vWaiters;
        vWaiters = [];
        if (!w.length) { render(); return; }
        w.forEach(function (f) { try { f(); } catch (e) {} });
      });
  }
  function paintMsg() {
    var m = drawer ? $("[data-voucher-msg]", drawer) : null;
    if (!m) return;
    var v = vCurrent();
    if (v) {
      m.className = "oc-cart__vhint is-ok";
      m.innerHTML = esc(T.vOk.replace("{c}", v.code).replace("{p}", String(v.percent))) +
        (pricedTotal ? "" : " · " + esc(T.vOnPrice)) +
        ' <button type="button" class="oc-cart__vunset" data-voucher-clear>' + esc(T.vRemove) + "</button>";
      return;
    }
    if (VM.text) {
      m.className = "oc-cart__vhint" + (VM.kind ? " is-" + VM.kind : "");
      m.textContent = VM.text;
      return;
    }
    m.className = "oc-cart__vhint";
    m.textContent = T.vNote;
  }
  function settleVoucher(raw, inp) {
    var v = vFind(raw);
    if (!v) {
      vSave("");
      VM = { kind: "bad", text: VOUCH ? T.vBad : T.vOffline };
      if (inp) { inp.setAttribute("aria-invalid", "true"); inp.focus(); }
      render();
      return;
    }
    vSave(v.code);
    VM = { kind: "", text: "" };
    if (inp) { inp.value = v.code; inp.removeAttribute("aria-invalid"); }
    render();
    toast(T.vApplied);
  }
  function applyVoucher() {
    var inp = drawer ? $("[data-voucher-input]", drawer) : null;
    var raw = inp ? inp.value : "";
    if (!vNorm(raw)) {
      VM = { kind: "bad", text: T.vEmpty };
      if (inp) inp.focus();
      paintMsg();
      return;
    }
    if (vState !== 2) {
      VM = { kind: "", text: T.vCheck };
      paintMsg();
      loadVouchers(function () { settleVoucher(raw, inp); });
      return;
    }
    settleVoucher(raw, inp);
  }
  function clearVoucher() {
    vSave("");
    VM = { kind: "", text: "" };
    var inp = drawer ? $("[data-voucher-input]", drawer) : null;
    if (inp) { inp.value = ""; inp.removeAttribute("aria-invalid"); }
    render();
    toast(T.vRemoved);
  }
  function vUI() {
    if (!drawer) return null;
    var box = $("[data-voucher]", drawer);
    if (box) return box;
    var itemsEl = $("[data-cart-items]", drawer);
    var totalEl = $("[data-cart-total]", drawer);
    if (!itemsEl || !itemsEl.parentNode) return null;
    box = document.createElement("div");
    box.className = "oc-cart__voucher";
    box.setAttribute("data-voucher", "");
    box.hidden = true;
    box.innerHTML =
      '<label class="oc-cart__vlabel" for="of-voucher">' + esc(T.vLabel) + "</label>" +
      '<div class="oc-cart__vrow">' +
      '<input class="oc-input oc-cart__vinput" id="of-voucher" type="text" dir="ltr" autocomplete="off" spellcheck="false" placeholder="' +
      esc(T.vPh) + '" data-voucher-input>' +
      '<button class="oc-btn oc-btn--outline oc-btn--sm" type="button" data-voucher-apply>' + esc(T.vApply) + "</button>" +
      "</div>" +
      '<p class="oc-cart__vhint" data-voucher-msg role="status" aria-live="polite"></p>';
    itemsEl.parentNode.insertBefore(box, itemsEl.nextSibling);
    var disc = document.createElement("div");
    disc.className = "oc-cart__disc";
    disc.setAttribute("data-voucher-disc", "");
    disc.hidden = true;
    if (totalEl && totalEl.parentNode) totalEl.parentNode.insertBefore(disc, totalEl);
    var inp = $("[data-voucher-input]", box);
    var btn = $("[data-voucher-apply]", box);
    if (inp) {
      inp.value = VCODE || "";
      inp.addEventListener("input", function () {
        inp.removeAttribute("aria-invalid");
        if (VM.text) { VM = { kind: "", text: "" }; paintMsg(); }
      });
      inp.addEventListener("keydown", function (ev) {
        if (ev.key === "Enter") { ev.preventDefault(); applyVoucher(); }
      });
    }
    if (btn) btn.addEventListener("click", applyVoucher);
    paintMsg();
    return box;
  }

  function waLines(list) {
    var L = [AR ? "طلب جديد — Orient Cure" : "New order — Orient Cure", ""];
    L.push(AR ? "المنتجات:" : "Items:");
    var total = 0, unpriced = 0;
    list.forEach(function (it, i) {
      var row = rowOf(it), qty = it.qty || 1;
      var head = (i + 1) + ") " + nameOf(it.id);
      if (row) head += " — " + packLabel(row);
      L.push(head);
      if (row && row.egp) {
        var line = qty * row.egp;
        total += line;
        L.push("   " + qty + " × " + fmtNum(row.egp) + " = " + money(line));
      } else {
        unpriced++;
        L.push("   " + (AR ? "الكمية: " : "Qty: ") + qty + " · " +
          (AR ? "السعر عند التواصل" : "price on request"));
      }
    });
    var off = vOff(total);
    if (off) {
      L.push("");
      L.push((AR ? "الإجمالي قبل الخصم" : "Subtotal") + ": " + money(total));
      L.push((AR ? "كود الخصم" : "Voucher code") + ": " + off.code + " (" + off.percent + "%)");
      L.push((AR ? "الخصم" : "Discount") + ": -" + money(off.off));
      L.push((AR ? "الإجمالي بعد الخصم" : "Total after discount") + ": " + money(off.net) +
        (unpriced ? (AR ? " (لبنود لها سعر منشور)" : " (priced items)") : ""));
    } else if (total) {
      L.push("");
      L.push((AR ? "الإجمالي" : "Total") +
        (unpriced ? (AR ? " (لبنود لها سعر منشور)" : " (priced items)") : "") + ": " + money(total));
      if (vCurrent()) {
        L.push((AR ? "كود الخصم" : "Voucher code") + ": " + vCurrent().code +
          (AR ? " (يتحسب عند التسعير)" : " (to be applied when priced)"));
      }
    }
    var nm = CUST.name.trim(), ph = normPhone(CUST.phone), ad = CUST.addr.trim(), nt = CUST.notes.trim();
    L.push("");
    L.push(AR ? "بيانات العميل:" : "Customer details:");
    if (nm) L.push((AR ? "الاسم: " : "Name: ") + nm);
    if (ph) L.push((AR ? "الهاتف: " : "Phone: ") + ph);
    if (ad) L.push((AR ? "العنوان: " : "Address: ") + ad.replace(/\s*\n+\s*/g, AR ? "، " : ", "));
    if (GEO) L.push((AR ? "الموقع: " : "Location: ") + mapsLink());
    if (nt) L.push((AR ? "ملاحظات: " : "Notes: ") + nt.replace(/\s*\n+\s*/g, " "));
    L.push("");
    L.push(AR ? "أرجو تأكيد الطلب والتوافر." : "Please confirm the order and availability.");
    return L;
  }
  function waText(list) {
    return "https://wa.me/" + waNumber() + "?text=" + encodeURIComponent(waLines(list).join("\n"));
  }
  /* Copy is the fallback when there is no WhatsApp to hand the order to:
     the customer pastes the same text into anything. */
  function copyOrder() {
    var txt = waLines(read()).join("\n");
    var done = function () { toast(T.copied); };
    function legacy() {
      var ta = document.createElement("textarea");
      ta.value = txt;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.top = "-1000px";
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand("copy"); } catch (e) {}
      document.body.removeChild(ta);
      done();
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(txt).then(done, legacy);
    } else { legacy(); }
  }

  var drawer = $("[data-cart]");
  var lastFocus = null;
  function syncSend() {
    var send = $("[data-cart-send]", drawer);
    if (send) send.href = waText(read());
  }
  function render() {
    if (!drawer) return;
    var itemsEl = $("[data-cart-items]", drawer);
    var formEl = $("[data-cart-form]", drawer);
    var totalEl = $("[data-cart-total]", drawer);
    var list = read();
    if (itemsEl) {
      if (!list.length) {
        itemsEl.innerHTML = '<div class="oc-empty" style="padding:26px 18px"><h3>' + T.empty +
          "</h3><p>" + T.emptyHint + "</p></div>";
      } else {
        itemsEl.innerHTML = list.map(function (item) {
          var m = META[item.id] || {};
          var rows = rowsOf(item.id);
          var pick = pickIndex(rows, item.pack);
          var row = rows.length ? rows[pick] || null : null;
          var qty = item.qty || 1;
          var packHtml = "";
          if (rows.length > 1) {
            packHtml = '<label class="oc-cart__pack"><span>' + esc(T.packLabel) + "</span>" +
              '<select class="oc-select" data-pack="' + esc(item.id) + '">' +
              rows.map(function (r, i) {
                return '<option value="' + i + '"' + (i === pick ? " selected" : "") + (r.oos ? " disabled" : "") + ">" +
                  esc(packLabel(r) + " — " + money(r.egp) + (r.oos ? " — " + oosText() : "")) + "</option>";
              }).join("") + "</select></label>";
          } else if (row) {
            packHtml = '<div class="oc-cart__packlabel">' + esc(packLabel(row) + (row.oos ? " — " + oosText() : " · " + money(row.egp))) + "</div>";
          }
          var sumHtml = row && row.egp && !row.oos
            ? '<div class="oc-cart__linesum">' + esc(money(qty * row.egp)) + "</div>" : "";
          return '<div class="oc-cart__item"><div class="oc-cart__item-head"><div>' +
            '<div class="oc-cart__item-name">' + esc(AR ? m.ar || item.id : m.en || item.id) +
            "</div>" + (m.latin && m.latin !== (AR ? m.ar : m.en)
              ? '<div class="oc-cart__item-sub">' + esc(m.latin) + "</div>" : "") + "</div>" +
            '<button class="oc-cart__close" type="button" data-remove="' + esc(item.id) +
            '" aria-label="' + esc(T.remove) + '">' + ICON_CLOSE + "</button></div>" +
            packHtml +
            '<div class="oc-cart__row2"><div class="oc-qty">' +
            '<button type="button" data-dec="' + esc(item.id) + '" aria-label="-">−</button>' +
            "<span>" + qty + "</span>" +
            '<button type="button" data-inc="' + esc(item.id) + '" aria-label="+">+</button></div>' +
            sumHtml + "</div></div>";
        }).join("");
      }
    }
    if (formEl) formEl.hidden = !list.length;
    var vBox = vUI();
    if (vBox) vBox.hidden = !list.length;
    if (totalEl) {
      var sum = 0, any = false, missing = false;
      list.forEach(function (it) {
        var r = rowOf(it);
        if (r && r.egp) { sum += (it.qty || 1) * r.egp; any = true; } else { missing = true; }
      });
      pricedTotal = any ? sum : 0;
      var off = vOff(pricedTotal);
      totalEl.hidden = !any;
      var v = $("[data-cart-total-value]", drawer);
      if (v) v.textContent = money(off ? off.net : sum) +
        (missing ? (AR ? " + بنود بدون سعر" : " + items on request") : "");
      var lbl = totalEl.querySelector("span");
      if (lbl) lbl.textContent = off ? T.vTotalAfter : T.vTotal;
      var dEl = $("[data-voucher-disc]", drawer);
      if (dEl) {
        if (off) {
          dEl.hidden = false;
          dEl.innerHTML =
            "<div><span>" + esc(T.vBefore) + "</span><span>" + esc(money(sum)) + "</span></div>" +
            "<div><span>" + esc(T.vDiscount) + ' <bdi dir="ltr">' + esc(off.code) + "</bdi> " +
            esc(off.percent + "%") + "</span><span>" +
            esc((AR ? "" : "−") + money(off.off)) + "</span></div>";
        } else { dEl.hidden = true; dEl.innerHTML = ""; }
      }
    }
    var send = $("[data-cart-send]", drawer);
    if (send) { send.href = waText(list); send.style.display = list.length ? "" : "none"; }
    var clearBtn = $("[data-cart-clear]", drawer);
    if (clearBtn) clearBtn.style.display = list.length ? "" : "none";
    paintMsg();
    loadPrices();
    loadVouchers();
  }
  var ICON_CLOSE = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';

  function openDrawer() {
    if (!drawer) return;
    lastFocus = document.activeElement;
    drawer.hidden = false;
    if (drawer.getAttribute("data-inline") === "1") {
      try { drawer.scrollIntoView({ block: "start" }); } catch (e) { drawer.scrollIntoView(); }
      return;
    }
    document.documentElement.style.overflow = "hidden";
    var c = $("[data-cart-close]", drawer);
    if (c) c.focus();
  }
  function closeDrawer() {
    if (!drawer) return;
    drawer.hidden = true;
    document.documentElement.style.overflow = "";
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }

  function showErr(msg, field) {
    var errEl = $("[data-cart-error]", drawer);
    if (errEl) { errEl.textContent = msg; errEl.hidden = false; }
    if (field && field.focus) field.focus();
  }

  function bindForm() {
    if (!drawer) return;
    var map = { name: "[data-of-name]", phone: "[data-of-phone]", addr: "[data-of-addr]", notes: "[data-of-notes]" };
    Object.keys(map).forEach(function (k) {
      var el = $(map[k], drawer);
      if (!el) return;
      el.value = CUST[k] || "";
      el.addEventListener("input", function () {
        CUST[k] = el.value;
        saveCust();
        el.removeAttribute("aria-invalid");
        var errEl = $("[data-cart-error]", drawer);
        if (errEl) errEl.hidden = true;
        syncSend();
      });
      if (k === "phone") {
        el.addEventListener("blur", function () {
          var v = el.value.trim();
          if (v && !phoneOK(v)) el.setAttribute("aria-invalid", "true");
          else el.removeAttribute("aria-invalid");
        });
      }
    });
    var st = $("[data-of-geo-status]", drawer);
    if (st) GEO_HINT = st.textContent;
    var geoBtn = $("[data-of-geo]", drawer);
    var geoClr = $("[data-of-geo-clear]", drawer);
    if (geoBtn) {
      geoBtn.addEventListener("click", function () {
        if (!navigator.geolocation) { if (st) st.textContent = T.locNo; return; }
        if (st) st.textContent = T.locWait;
        geoBtn.disabled = true;
        navigator.geolocation.getCurrentPosition(function (pos) {
          geoBtn.disabled = false;
          GEO = {
            lat: pos.coords.latitude,
            lng: pos.coords.longitude,
            acc: Math.round(pos.coords.accuracy || 0)
          };
          if (st) st.textContent = T.locOk + (GEO.acc ? " (±" + GEO.acc + " " + (AR ? "م" : "m") + ")" : "");
          if (geoClr) geoClr.hidden = false;
          syncSend();
        }, function () {
          geoBtn.disabled = false;
          if (st) st.textContent = T.locNo;
        }, { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 });
      });
    }
    if (geoClr) {
      geoClr.addEventListener("click", function () {
        GEO = null;
        if (st) st.textContent = GEO_HINT;
        geoClr.hidden = true;
        syncSend();
      });
    }
  }

  loadCust();
  $$("[data-cart-open]").forEach(function (b) {
    b.addEventListener("click", function () { render(); openDrawer(); });
  });
  if (drawer) {
    drawer.addEventListener("click", function (ev) {
      if (ev.target === drawer) closeDrawer();
      var t = ev.target.closest ? ev.target.closest("[data-cart-close]") : null;
      if (t) closeDrawer();
      var vclr = ev.target.closest ? ev.target.closest("[data-voucher-clear]") : null;
      if (vclr) clearVoucher();
      var inc = ev.target.closest ? ev.target.closest("[data-inc]") : null;
      var dec = ev.target.closest ? ev.target.closest("[data-dec]") : null;
      var rem = ev.target.closest ? ev.target.closest("[data-remove]") : null;
      if (inc) { change(inc.getAttribute("data-inc"), 1); }
      if (dec) { change(dec.getAttribute("data-dec"), -1); }
      if (rem) { removeItem(rem.getAttribute("data-remove")); }
    });
    drawer.addEventListener("change", function (ev) {
      var sel = ev.target.closest ? ev.target.closest("[data-pack]") : null;
      if (!sel) return;
      var id = sel.getAttribute("data-pack");
      var list = read();
      list.forEach(function (i) { if (i.id === id) i.pack = Number(sel.value) || 0; });
      write(list);
      render();
    });
    var clearBtn = $("[data-cart-clear]", drawer);
    if (clearBtn) {
      clearBtn.addEventListener("click", function () {
        write([]); refreshCount(); render(); toast(T.clear);
      });
    }
    var copyBtn = $("[data-cart-copy]", drawer);
    if (copyBtn) copyBtn.addEventListener("click", copyOrder);
    var sendBtn = $("[data-cart-send]", drawer);
    if (sendBtn) {
      sendBtn.addEventListener("click", function (ev) {
        var list = read();
        if (!list.length) { ev.preventDefault(); return; }
        var nameEl = $("[data-of-name]", drawer);
        var phoneEl = $("[data-of-phone]", drawer);
        var addrEl = $("[data-of-addr]", drawer);
        if (!CUST.name.trim()) { ev.preventDefault(); showErr(T.need, nameEl); return; }
        if (!phoneOK(CUST.phone)) {
          ev.preventDefault();
          if (phoneEl) phoneEl.setAttribute("aria-invalid", "true");
          showErr(T.badPhone, phoneEl);
          return;
        }
        if (!CUST.addr.trim()) { ev.preventDefault(); showErr(T.need, addrEl); return; }
        var errEl = $("[data-cart-error]", drawer);
        if (errEl) errEl.hidden = true;
        sendBtn.href = waText(list);
      });
    }
    document.addEventListener("keydown", function (ev) {
      if (ev.key === "Escape" && !drawer.hidden) closeDrawer();
    });
    bindForm();
  }
  function change(id, delta) {
    var list = read();
    list.forEach(function (i) {
      if (i.id === id) i.qty = Math.max(1, Math.min(999, (i.qty || 1) + delta));
    });
    write(list); refreshCount(); render();
  }
  function removeItem(id) {
    write(read().filter(function (i) { return i.id !== id; }));
    refreshCount(); render(); toast(T.remove);
  }

  $$("[data-add]").forEach(function (b) {
    b.addEventListener("click", function () { addItem(b.getAttribute("data-add")); });
  });

  /* ---------------------------------------------------------- ?add= link
     An article's order button links here with the product already chosen:
     /products/?add=tuxano,ocrint-plus. Every slug the products file knows goes
     into the order at quantity 1 and the order drawer opens over the page, so
     the reader lands on their order instead of an empty page they have to
     search. A slug that is not a live product is dropped without a word, and an
     item the order already holds keeps its own quantity. The parameter comes
     off the address bar before anything else runs, so a refresh cannot add the
     same product twice. */
  function decodeSlug(v) {
    try { return decodeURIComponent(String(v || "").replace(/\+/g, " ")); }
    catch (e) { return ""; }
  }
  function takeAddParam() {
    var parts = location.search.replace(/^\?/, "").split("&");
    var slugs = [], kept = [];
    parts.forEach(function (p) {
      if (!p) return;
      var i = p.indexOf("=");
      var k = i < 0 ? p : p.slice(0, i);
      if (k !== "add") { kept.push(p); return; }
      decodeSlug(p.slice(i + 1)).split(",").forEach(function (s) {
        s = s.trim().toLowerCase();
        if (s) slugs.push(s);
      });
    });
    if (!slugs.length) return [];
    if (window.history && history.replaceState) {
      try {
        history.replaceState(null, "", location.pathname +
          (kept.length ? "?" + kept.join("&") : "") + location.hash);
      } catch (e) {}
    }
    return slugs;
  }
  function applyAdds(slugs) {
    if (!drawer || !slugs.length) return;
    var list = read();
    slugs.forEach(function (id) {
      var found = list.filter(function (i) { return i.id === id; })[0];
      if (!found) list.push({ id: id, qty: 1, pack: 0 });
    });
    write(list);
    refreshCount();
    render();
    openDrawer();
    var body = $("[data-cart-body]", drawer);
    if (body) body.scrollTop = 0;
    try { drawer.scrollIntoView({ block: "nearest" }); }
    catch (e) { try { drawer.scrollIntoView(); } catch (e2) {} }
  }
  function addKnown(slugs, live) {
    var ok = {};
    if (live && live.length) {
      live.forEach(function (p) {
        if (p && typeof p.slug === "string" && !p.hidden) ok[p.slug] = true;
      });
    } else {
      Object.keys(META).forEach(function (k) { ok[k] = true; });
    }
    applyAdds(slugs.filter(function (s) { return ok[s] === true; }));
  }
  var WANTED = takeAddParam();
  if (WANTED.length && drawer) {
    if (window.fetch) {
      fetch(ROOT + "data/products.json", { cache: "no-store" })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (d) { addKnown(WANTED, d && d.products); })
        .catch(function () { addKnown(WANTED, null); });
    } else {
      addKnown(WANTED, null);
    }
  }

  refreshCount();
  render();

  /* ---------------------------------------------------------- jobs
     Openings come from data/jobs.json at runtime, so publishing a job is a
     data edit only. The application goes through WhatsApp to the hiring
     number in the drawer markup (data-jobs-wa): one number, one chat.
     The site cannot receive files, so the applicant attaches the CV in the
     WhatsApp chat after it opens; the message says so. */
  var JT = AR ? {
    title: "تقديم على وظيفة — Orient Cure",
    general: "تقديم عام",
    apply: "قدّم على هذه الوظيفة",
    need: "أكمل الاسم ورقم الموبايل والوظيفة لإرسال التقديم.",
    copied: "تم نسخ التقديم", cleared: "تم مسح البيانات",
    head: "بيانات المتقدم:",
    pos: "الوظيفة: ", nm: "الاسم: ", ph: "الهاتف: ",
    exp: "سنوات الخبرة: ", qual: "المؤهل / التخصص: ",
    car: "نوع السيارة: ", nt: "ملاحظات: ", benefits: "المزايا: ",
    cv: "السيرة الذاتية: سأرفقها في هذه المحادثة."
  } : {
    title: "Job application — Orient Cure",
    general: "General application",
    apply: "Apply for this job",
    need: "Add your name, mobile number and the position to send the application.",
    copied: "Application copied", cleared: "Details cleared",
    head: "Applicant details:",
    pos: "Position: ", nm: "Name: ", ph: "Phone: ",
    exp: "Years of experience: ", qual: "Qualification: ",
    car: "Car type: ", nt: "Notes: ", benefits: "Benefits: ",
    cv: "CV: I will attach it in this chat."
  };

  var jobDrawer = $("[data-jobdrawer]");
  var JOBS = [];
  var JOBS_WA = (function () {
    var v = jobDrawer && jobDrawer.getAttribute("data-jobs-wa");
    return v || "201146729252";
  })();
  var JSTORE = "oc_job_applicant_v1";
  var J = { name: "", phone: "", exp: "", qual: "", car: "", notes: "" };
  var JPOS = "";
  function loadJob() {
    try {
      var raw = localStorage.getItem(JSTORE);
      if (!raw) return;
      var o = JSON.parse(raw);
      if (o && typeof o === "object") {
        J.name = o.name || ""; J.phone = o.phone || "";
        J.exp = o.exp || ""; J.qual = o.qual || "";
        J.car = o.car || ""; J.notes = o.notes || "";
      }
    } catch (e) {}
  }
  function saveJob() { try { localStorage.setItem(JSTORE, JSON.stringify(J)); } catch (e) {} }
  function jobLines() {
    var L = [JT.title, ""];
    L.push(JT.pos + (JPOS.trim() || JT.general));
    L.push("");
    L.push(JT.head);
    var nm = J.name.trim(), ph = normPhone(J.phone), ex = J.exp.trim(),
        qu = J.qual.trim(), cr = J.car.trim(), nt = J.notes.trim();
    if (nm) L.push(JT.nm + nm);
    if (ph) L.push(JT.ph + ph);
    if (ex) L.push(JT.exp + ex);
    if (qu) L.push(JT.qual + qu);
    if (cr) L.push(JT.car + cr);
    if (nt) L.push(JT.nt + nt.replace(/\s*\n+\s*/g, " "));
    L.push("");
    L.push(JT.cv);
    return L;
  }
  function jobWa() {
    return "https://wa.me/" + JOBS_WA + "?text=" + encodeURIComponent(jobLines().join("\n"));
  }
  function syncJobSend() {
    var send = $("[data-job-send]", jobDrawer);
    if (send) send.href = jobWa();
  }
  function jobText(o, base) {
    var v = AR ? o[base + "_ar"] : o[base + "_en"];
    if (!v && !AR) v = o[base + "_ar"];
    if (!v && AR) v = o[base + "_en"];
    return typeof v === "string" ? v.trim() : "";
  }
  function jobReqs(o) {
    var v = AR ? o.requirements_ar : o.requirements_en;
    if ((!v || !v.length) && !AR) v = o.requirements_ar;
    if ((!v || !v.length) && AR) v = o.requirements_en;
    return Array.isArray(v) ? v.filter(function (x) { return typeof x === "string" && x.trim(); }) : [];
  }
  function paintJobs(wrap, jobs) {
    var list = jobs.filter(function (j) {
      return j && typeof j === "object" && !j.hidden && jobText(j, "title");
    }).slice(0, 60);
    if (!list.length) return;
    var html = list.map(function (j) {
      var meta = [jobText(j, "dept"), jobText(j, "loc"), jobText(j, "type")].filter(Boolean);
      var reqs = jobReqs(j);
      return '<article class="oc-job"><h2>' + esc(jobText(j, "title")) + "</h2>" +
        (meta.length ? '<p class="oc-job__meta">' + meta.map(function (m) { return "<span>" + esc(m) + "</span>"; }).join("") + "</p>" : "") +
        (jobText(j, "summary") ? '<p class="oc-job__summary">' + esc(jobText(j, "summary")) + "</p>" : "") +
        (reqs.length ? '<ul class="oc-job__reqs">' + reqs.map(function (r) { return "<li>" + esc(r) + "</li>"; }).join("") + "</ul>" : "") +
        (jobText(j, "benefits") ? '<p class="oc-job__benefits"><strong>' + JT.benefits + "</strong>" + esc(jobText(j, "benefits")) + "</p>" : "") +
        '<button class="oc-btn oc-btn--primary oc-btn--sm" type="button" data-job-apply="' + esc(j.id || "") + '">' + JT.apply + "</button></article>";
    }).join("");
    var empty = $("[data-jobs-empty]", wrap);
    if (empty) empty.remove();
    var div = document.createElement("div");
    div.className = "oc-jobs__list";
    div.innerHTML = html;
    wrap.appendChild(div);
  }
  $$("[data-jobs]").forEach(function (wrap) {
    var src = wrap.getAttribute("data-jobs-source") || (ROOT + "data/jobs.json");
    if (!window.fetch) return;
    fetch(src, { cache: "no-store" })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (data) {
        if (!data || !Array.isArray(data.jobs)) return;
        JOBS = data.jobs;
        paintJobs(wrap, data.jobs);
      })
      .catch(function () { /* keep the built-in empty state */ });
  });

  if (jobDrawer) {
    var jobLastFocus = null;
    function openJobDrawer(pos) {
      JPOS = pos || "";
      var posEl = $("[data-jf-pos]", jobDrawer);
      if (posEl) posEl.value = JPOS;
      jobLastFocus = document.activeElement;
      jobDrawer.hidden = false;
      document.documentElement.style.overflow = "hidden";
      syncJobSend();
      var c = $("[data-job-close]", jobDrawer);
      if (c) c.focus();
    }
    function closeJobDrawer() {
      jobDrawer.hidden = true;
      document.documentElement.style.overflow = "";
      if (jobLastFocus && jobLastFocus.focus) jobLastFocus.focus();
    }
    function showJobErr(msg, field) {
      var errEl = $("[data-job-error]", jobDrawer);
      if (errEl) { errEl.textContent = msg; errEl.hidden = false; }
      if (field && field.focus) field.focus();
    }
    function copyJobApp() {
      var txt = jobLines().join("\n");
      var done = function () { toast(JT.copied); };
      function legacy() {
        var ta = document.createElement("textarea");
        ta.value = txt;
        ta.setAttribute("readonly", "");
        ta.style.position = "fixed";
        ta.style.top = "-1000px";
        document.body.appendChild(ta);
        ta.select();
        try { document.execCommand("copy"); } catch (e) {}
        document.body.removeChild(ta);
        done();
      }
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(txt).then(done, legacy);
      } else { legacy(); }
    }

    loadJob();
    var jmap = { name: "[data-jf-name]", phone: "[data-jf-phone]", exp: "[data-jf-exp]",
                 qual: "[data-jf-qual]", car: "[data-jf-car]", notes: "[data-jf-notes]" };
    Object.keys(jmap).forEach(function (k) {
      var el = $(jmap[k], jobDrawer);
      if (!el) return;
      el.value = J[k] || "";
      el.addEventListener("input", function () {
        J[k] = el.value;
        saveJob();
        el.removeAttribute("aria-invalid");
        var errEl = $("[data-job-error]", jobDrawer);
        if (errEl) errEl.hidden = true;
        syncJobSend();
      });
      if (k === "phone") {
        el.addEventListener("blur", function () {
          var v = el.value.trim();
          if (v && !phoneOK(v)) el.setAttribute("aria-invalid", "true");
          else el.removeAttribute("aria-invalid");
        });
      }
    });
    var jpos = $("[data-jf-pos]", jobDrawer);
    if (jpos) {
      jpos.addEventListener("input", function () {
        JPOS = jpos.value;
        jpos.removeAttribute("aria-invalid");
        var errEl = $("[data-job-error]", jobDrawer);
        if (errEl) errEl.hidden = true;
        syncJobSend();
      });
    }

    document.addEventListener("click", function (ev) {
      var b = ev.target.closest ? ev.target.closest("[data-job-apply]") : null;
      if (!b) return;
      var id = b.getAttribute("data-job-apply");
      var job = null;
      JOBS.forEach(function (j) { if (j && j.id === id) job = j; });
      openJobDrawer(job ? jobText(job, "title") : "");
    });
    jobDrawer.addEventListener("click", function (ev) {
      if (ev.target === jobDrawer) closeJobDrawer();
      var t = ev.target.closest ? ev.target.closest("[data-job-close]") : null;
      if (t) closeJobDrawer();
    });
    document.addEventListener("keydown", function (ev) {
      if (ev.key === "Escape" && !jobDrawer.hidden) closeJobDrawer();
    });
    var jobCopyBtn = $("[data-job-copy]", jobDrawer);
    if (jobCopyBtn) jobCopyBtn.addEventListener("click", copyJobApp);
    var jobClearBtn = $("[data-job-clear]", jobDrawer);
    if (jobClearBtn) {
      jobClearBtn.addEventListener("click", function () {
        Object.keys(J).forEach(function (k) { J[k] = ""; });
        saveJob();
        Object.keys(jmap).forEach(function (k) {
          var el = $(jmap[k], jobDrawer);
          if (el) el.value = "";
        });
        syncJobSend();
        toast(JT.cleared);
      });
    }
    var jobSendBtn = $("[data-job-send]", jobDrawer);
    if (jobSendBtn) {
      jobSendBtn.addEventListener("click", function (ev) {
        var nameEl = $("[data-jf-name]", jobDrawer);
        var phoneEl = $("[data-jf-phone]", jobDrawer);
        var posEl = $("[data-jf-pos]", jobDrawer);
        if (!J.name.trim()) { ev.preventDefault(); showJobErr(JT.need, nameEl); return; }
        if (!phoneOK(J.phone)) {
          ev.preventDefault();
          if (phoneEl) phoneEl.setAttribute("aria-invalid", "true");
          showJobErr(T.badPhone, phoneEl);
          return;
        }
        if (!JPOS.trim()) { ev.preventDefault(); showJobErr(JT.need, posEl); return; }
        var errEl = $("[data-job-error]", jobDrawer);
        if (errEl) errEl.hidden = true;
        jobSendBtn.href = jobWa();
      });
    }
    syncJobSend();
  }

  /* ---------------------------------------------------------- contact form */
  var form = $("[data-wa-form]");
  if (form) {
    var name = $("[data-wa-name]", form);
    var phone = $("[data-wa-phone]", form);
    var topic = $("[data-wa-topic]", form);
    var msg = $("[data-wa-msg]", form);
    var sendBtn = $("[data-wa-send]", form);
    var errEl = $("[data-form-error]", form);
    var contactWa = (function () {
      var m = sendBtn && /wa\.me\/(\d+)/.exec(sendBtn.getAttribute("href") || "");
      return m ? m[1] : "201080606089";
    })();

    function build() {
      var lines = [];
      lines.push(AR ? "استفسار من موقع أورينت كيور" : "Enquiry from the Orient Cure website");
      if (topic && topic.value) lines.push((AR ? "النوع: " : "Type: ") + topic.value);
      if (name && name.value.trim()) lines.push((AR ? "الاسم: " : "Name: ") + name.value.trim());
      if (phone && phone.value.trim()) lines.push((AR ? "الهاتف: " : "Phone: ") + phone.value.trim());
      if (msg && msg.value.trim()) lines.push("", msg.value.trim());
      return "https://wa.me/" + contactWa + "?text=" + encodeURIComponent(lines.join("\n"));
    }
    function sync() { if (sendBtn) sendBtn.href = build(); }
    [name, phone, topic, msg].forEach(function (el) {
      if (el) { el.addEventListener("input", sync); el.addEventListener("change", sync); }
    });
    sync();
    if (sendBtn) {
      sendBtn.addEventListener("click", function (ev) {
        var empty = (!name || !name.value.trim()) && (!msg || !msg.value.trim());
        if (empty) {
          ev.preventDefault();
          if (errEl) errEl.hidden = false;
          toast(T.needName);
          if (name) name.focus();
          return;
        }
        if (errEl) errEl.hidden = true;
        sync();
      });
    }
    form.addEventListener("submit", function (ev) { ev.preventDefault(); });
  }

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c];
    });
  }

  /* ------------------------------------------------ notification opt-in
     Lives in its own file, loaded after the page is up. If it is missing,
     blocked or throws, the rest of the site is untouched. */
  (function loadPush() {
    try {
      if (window.__ocPushLoaded) return;
      window.__ocPushLoaded = true;
      var p = document.createElement("script");
      p.src = ROOT + "assets/js/push.js?v=401faed3";
      p.defer = true;
      p.onerror = function () {};
      (document.head || document.documentElement).appendChild(p);
    } catch (e) {}
  })();

  }

  window.OCInit = ocInit;
  if (!window.OC_MANUAL_INIT) {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", ocInit);
    } else {
      ocInit();
    }
  }
})();
