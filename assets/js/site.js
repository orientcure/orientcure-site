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
    orderTitle: "طلب عرض سعر", qty: "الكمية", empty: "لم تُضف أي منتج بعد.",
    emptyHint: "أضف المنتجات التي تحتاج عرض سعر لها من صفحة المنتجات.",
    add: "تمت الإضافة إلى طلب عرض السعر", remove: "تم الحذف من الطلب",
    nameLabel: "اسم المزرعة أو الشركة (اختياري)", namePh: "اسم المزرعة أو الشركة",
    header: "طلب عرض سعر — Orient Cure", products: "المنتجات:", name: "الاسم:",
    needName: "أضف اسمك أو رسالتك أولًا.", clear: "تم تفريغ الطلب",
    send: "إرسال الطلب عبر واتساب"
  } : {
    orderTitle: "Quote request", qty: "Quantity", empty: "No products added yet.",
    emptyHint: "Add the products you need a quote for from the products page.",
    add: "Added to your quote request", remove: "Removed from the request",
    nameLabel: "Farm or company name (optional)", namePh: "Farm or company name",
    header: "Quote request — Orient Cure", products: "Products:", name: "Name:",
    needName: "Add your name or your message first.", clear: "Request cleared",
    send: "Send the request on WhatsApp"
  };

  var WA = "201080606089";
  var STORE = "oc_order_v1";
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

  function paintBoard(board, data) {
    var tabsWrap = $(".oc-tabs", board);
    if (!tabsWrap) return;
    var html = "";
    data.tabs.forEach(function (tab, i) {
      var label = AR ? tab.label_ar : tab.label_en;
      html += '<button class="oc-tab" type="button" role="tab" id="oc-tab-' + tab.id +
        '" aria-controls="oc-panel-' + tab.id + '" aria-selected="' + (i === 0) +
        '" tabindex="' + (i === 0 ? 0 : -1) + '">' + esc(label) + "</button>";
    });
    tabsWrap.innerHTML = html;

    var panels = $$(".oc-board__panel", board);
    panels.forEach(function (p) { p.remove(); });
    var bar = $(".oc-board__bar", board);
    data.tabs.forEach(function (tab, i) {
      var unit = AR ? tab.unit_ar : tab.unit_en;
      var rows = tab.rows.map(function (row) {
        var name = AR ? row.ar : row.en;
        var price = row.price
          ? '<span class="oc-board__price"><bdi dir="ltr">' + esc(row.price) + "</bdi></span>"
          : '<span class="oc-board__price oc-board__price--none">' + (AR ? "لم يتم التحديث" : "Not updated") + "</span>";
        var avg = row.avg === true
          ? '<span class="oc-board__avg">' + (AR ? "متوسط أسعار السوق" : "market average") + "</span>"
          : "";
        return '<div class="oc-board__row"><div><div class="oc-board__name">' + esc(name) +
          '</div><div class="oc-board__unit">' + esc(unit) + "</div></div>" +
          '<div class="oc-board__val">' + price + avg + "</div></div>";
      }).join("");
      var panel = document.createElement("div");
      panel.className = "oc-board__panel" + (i === 0 ? " is-active" : "");
      panel.setAttribute("role", "tabpanel");
      panel.id = "oc-panel-" + tab.id;
      panel.setAttribute("aria-labelledby", "oc-tab-" + tab.id);
      if (i !== 0) panel.hidden = true;
      panel.innerHTML = rows;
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
  function paintNews(wrap, items, root) {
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
        "<h2>" + esc(title) + "</h2>" +
        "<p class=\"oc-news__text\">" + esc(body) + "</p>" +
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
    fetch(src, { cache: "no-store" })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (data) {
        if (!data || !Array.isArray(data.items)) return;
        paintNews(wrap, data.items, src.replace(/data\/news\.json.*$/, ""));
      })
      .catch(function () { /* keep the built-in empty state */ });
  });

  /* ---------------------------------------------------------- order request */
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
    return (AR ? m.ar : m.en) + " (" + m.latin + ")";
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
    if (found) { found.qty = Math.min(999, found.qty + 1); }
    else { list.push({ id: id, qty: 1 }); }
    write(list);
    refreshCount();
    render();
    toast(T.add);
  }
  function waText(list) {
    var lines = [T.header, ""];
    if (AR) { lines.push("المنتجات:"); } else { lines.push("Products:"); }
    list.forEach(function (i) {
      lines.push("- " + nameOf(i.id) + " × " + i.qty);
    });
    var nameInput = $("[data-cart-name]");
    if (nameInput && nameInput.value.trim()) {
      lines.push("", (AR ? "الاسم / المزرعة: " : "Name / farm: ") + nameInput.value.trim());
    }
    lines.push("", AR ? "أرجو إرسال عرض السعر والتوافر." : "Please send the price and availability.");
    return "https://wa.me/" + WA + "?text=" + encodeURIComponent(lines.join("\n"));
  }
  var drawer = $("[data-cart]");
  var lastFocus = null;
  function render() {
    if (!drawer) return;
    var body = $("[data-cart-body]", drawer);
    var list = read();
    if (!list.length) {
      body.innerHTML = '<div class="oc-empty" style="padding:26px 18px"><h3>' + T.empty +
        "</h3><p>" + T.emptyHint + "</p></div>";
    } else {
      body.innerHTML = list.map(function (item) {
        var m = META[item.id] || {};
        return '<div class="oc-cart__item"><div class="oc-cart__item-head"><div>' +
          '<div class="oc-cart__item-name">' + esc(AR ? m.ar || item.id : m.en || item.id) +
          '</div><div class="oc-cart__item-sub">' + esc(m.latin || "") + "</div></div>" +
          '<button class="oc-cart__close" type="button" data-remove="' + esc(item.id) +
          '" aria-label="' + T.remove + '">' + ICON_CLOSE + "</button></div>" +
          '<div class="oc-qty"><button type="button" data-dec="' + esc(item.id) + '" aria-label="-">−</button>' +
          "<span>" + item.qty + "</span>" +
          '<button type="button" data-inc="' + esc(item.id) + '" aria-label="+">+</button></div></div>';
      }).join("") +
        '<div class="oc-field" style="margin-block-start:6px"><label for="oc-cart-name">' + T.nameLabel +
        '</label><input class="oc-input" id="oc-cart-name" data-cart-name type="text" placeholder="' +
        T.namePh + '"></div>';
    }
    var send = $("[data-cart-send]", drawer);
    if (send) {
      send.href = waText(list);
      send.style.display = list.length ? "" : "none";
    }
    var clearBtn = $("[data-cart-clear]", drawer);
    if (clearBtn) clearBtn.style.display = list.length ? "" : "none";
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

  $$("[data-cart-open]").forEach(function (b) {
    b.addEventListener("click", function () { render(); openDrawer(); });
  });
  if (drawer) {
    drawer.addEventListener("click", function (ev) {
      if (ev.target === drawer) closeDrawer();
      var t = ev.target.closest ? ev.target.closest("[data-cart-close]") : null;
      if (t) closeDrawer();
      var inc = ev.target.closest ? ev.target.closest("[data-inc]") : null;
      var dec = ev.target.closest ? ev.target.closest("[data-dec]") : null;
      var rem = ev.target.closest ? ev.target.closest("[data-remove]") : null;
      if (inc) { change(inc.getAttribute("data-inc"), 1); }
      if (dec) { change(dec.getAttribute("data-dec"), -1); }
      if (rem) { removeItem(rem.getAttribute("data-remove")); }
    });
    drawer.addEventListener("input", function () {
      var send = $("[data-cart-send]", drawer);
      if (send) send.href = waText(read());
    });
    var clearBtn = $("[data-cart-clear]", drawer);
    if (clearBtn) {
      clearBtn.addEventListener("click", function () {
        write([]); refreshCount(); render(); toast(T.clear);
      });
    }
    document.addEventListener("keydown", function (ev) {
      if (ev.key === "Escape" && !drawer.hidden) closeDrawer();
    });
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
  refreshCount();
  render();

  /* ---------------------------------------------------------- contact form */
  var form = $("[data-wa-form]");
  if (form) {
    var name = $("[data-wa-name]", form);
    var phone = $("[data-wa-phone]", form);
    var topic = $("[data-wa-topic]", form);
    var msg = $("[data-wa-msg]", form);
    var sendBtn = $("[data-wa-send]", form);
    var errEl = $("[data-form-error]", form);

    function build() {
      var lines = [];
      lines.push(AR ? "استفسار من موقع أورينت كيور" : "Enquiry from the Orient Cure website");
      if (topic && topic.value) lines.push((AR ? "النوع: " : "Type: ") + topic.value);
      if (name && name.value.trim()) lines.push((AR ? "الاسم: " : "Name: ") + name.value.trim());
      if (phone && phone.value.trim()) lines.push((AR ? "الهاتف: " : "Phone: ") + phone.value.trim());
      if (msg && msg.value.trim()) lines.push("", msg.value.trim());
      return "https://wa.me/" + WA + "?text=" + encodeURIComponent(lines.join("\n"));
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
