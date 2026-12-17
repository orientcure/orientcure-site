/* Orient Cure — push notification content and scheduling policy.
   Pure functions only: no network, no filesystem, so they can be tested. */

export const TZ = "Africa/Cairo";
export const BASE = "https://orientcure.github.io/orientcure-site/";

/* Two ad slots a day, Cairo wall clock. A slot fires when the cron lands inside
   [slot, slot + window). The cron runs every 30 minutes, so a 60 minute window
   gives each slot two chances to run. */
export const AD_SLOTS = ["12:30", "20:30"];
export const SLOT_WINDOW_MIN = 60;
/* The daily ceiling covers ads and offers only: product and package ads, the
   rotating ad, and promo codes. The board, news and articles are the reason
   someone installs the app, so they never spend an ad slot. */
export const MAX_ADS_PER_DAY = 4;
export const MIN_GAP_MIN = 90;
export const QUIET_FROM = 22 * 60; /* 22:00 */
export const QUIET_TO = 6 * 60; /* 06:00 */

/* ---------------------------------------------------------------- time */

export function cairoNow(date = new Date()) {
  const fmt = new Intl.DateTimeFormat("en-GB", {
    timeZone: TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  const p = {};
  for (const part of fmt.formatToParts(date)) p[part.type] = part.value;
  const hh = Number(p.hour) % 24;
  const mm = Number(p.minute);
  return {
    day: `${p.year}-${p.month}-${p.day}`,
    hh,
    mm,
    minutes: hh * 60 + mm,
    iso: date.toISOString(),
  };
}

export function isQuiet(minutes) {
  return minutes >= QUIET_FROM || minutes < QUIET_TO;
}

function slotMinutes(slot) {
  const [h, m] = slot.split(":").map(Number);
  return h * 60 + m;
}

export function dueSlot(now, sentSlots) {
  for (const slot of AD_SLOTS) {
    const start = slotMinutes(slot);
    if (now.minutes >= start && now.minutes < start + SLOT_WINDOW_MIN) {
      if (!sentSlots.includes(slot)) return slot;
    }
  }
  return null;
}

/* --------------------------------------------------------------- text */

export function trunc(s, n) {
  const str = String(s == null ? "" : s).replace(/\s+/g, " ").trim();
  if (str.length <= n) return str;
  const cut = str.slice(0, n);
  const space = cut.lastIndexOf(" ");
  return (space > n * 0.6 ? cut.slice(0, space) : cut).replace(/[،,.\-–]+$/, "") + "…";
}

const UNIT_SHORT = {
  eggs: { ar: "ج/طبق", en: "EGP/tray" },
  meat: { ar: "ج/كجم", en: "EGP/kg" },
  chicks: { ar: "ج/كتكوت", en: "EGP/chick" },
  feed: { ar: "ج/طن", en: "EGP/ton" },
};

const HEADLINE_ROWS = ["meat-white", "eggs-white", "feed-starter"];

/* "22800 - 26000" -> "22,800-26,000" */
export function fmtFigures(price) {
  return String(price)
    .replace(/\d+/g, (n) => Number(n).toLocaleString("en-US"))
    .replace(/\s*-\s*/g, "-");
}

export function headlineRows(market) {
  const out = [];
  for (const tab of market.tabs || []) {
    for (const row of tab.rows || []) {
      if (HEADLINE_ROWS.includes(row.id) && row.price) {
        out.push({ ...row, tab: tab.id });
      }
    }
  }
  return out;
}

export function hashPrices(market) {
  const parts = [];
  for (const tab of market.tabs || []) {
    for (const row of tab.rows || []) {
      parts.push(`${row.id}=${row.price}`);
    }
  }
  /* small stable hash, not security relevant */
  let h = 0;
  const s = parts.join("|");
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return String(h >>> 0) + "-" + s.length;
}

/* ---------------------------------------------------------- payloads */

export function buildMarket(market, lang) {
  const ar = lang !== "en";
  const rows = headlineRows(market);
  const bits = rows.map((r) => {
    const unit = (UNIT_SHORT[r.tab] || { ar: "", en: "" })[ar ? "ar" : "en"];
    return `${ar ? r.ar : r.en} ${fmtFigures(r.price)} ${unit}`;
  });
  let stamp = "";
  if (market.updated_at) {
    const d = new Date(market.updated_at);
    if (!isNaN(d)) {
      const t = new Intl.DateTimeFormat("en-GB", {
        timeZone: TZ,
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
      }).format(d);
      stamp = ar ? ` — تحديث ${t}` : ` — updated ${t}`;
    }
  }
  const body = bits.length
    ? bits.join(" · ")
    : ar
      ? "الأسعار اتحدثت على الموقع"
      : "Prices were updated on the site";
  return {
    title: ar ? `بورصة الدواجن اتحدثت${stamp}` : `Poultry market board updated${stamp}`,
    body,
    url: BASE + (ar ? "market/" : "en/market/"),
    tag: "market",
    topic: "market",
    ttl: 6 * 3600,
  };
}

/* One notification for an evening where the board and a news item land in the
   same publish: the board line, then the headline, then the link to the news
   page. Mostafa approved the merge on Dec 17, 2026; the reason is the 90 minute
   gap, which turned one evening into two pushes and squeezed the 20:30 ad. */
export function buildMarketNews(market, items, lang) {
  const ar = lang !== "en";
  /* Two rows at most, so the headline still reads in full on a phone. */
  const rows = headlineRows(market).slice(0, 2);
  const bits = rows.map((r) => {
    const unit = (UNIT_SHORT[r.tab] || { ar: "", en: "" })[ar ? "ar" : "en"];
    return `${ar ? r.ar : r.en} ${fmtFigures(r.price)} ${unit}`;
  });
  let stamp = "";
  if (market.updated_at) {
    const d = new Date(market.updated_at);
    if (!isNaN(d)) {
      const t = new Intl.DateTimeFormat("en-GB", {
        timeZone: TZ,
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
      }).format(d);
      stamp = ar ? ` — تحديث ${t}` : ` — updated ${t}`;
    }
  }
  const headline = trunc(buildNews(items, lang).title, 60);
  const link = (BASE + (ar ? "news/" : "en/news/")).replace(/^https?:\/\//, "");
  const board = bits.length ? bits.join(" · ") : ar ? "الأسعار اتحدثت على الموقع" : "Prices were updated";
  return {
    title: ar ? `بورصة الدواجن + خبر${stamp}` : `Poultry board + news${stamp}`,
    body: `${board}\n${ar ? "وخبر: " : "News: "}${headline}\n${link}`,
    url: BASE + (ar ? "market/" : "en/market/"),
    tag: "marketnews",
    topic: "marketnews",
    ttl: 6 * 3600,
  };
}

export function newsKey(item) {
  return `${item.date || ""}|${item.title_ar || item.title_en || ""}`;
}

export function buildNews(items, lang) {
  const ar = lang !== "en";
  const list = items.slice(0, 2);
  if (list.length === 1) {
    const it = list[0];
    return {
      title: trunc(ar ? it.title_ar : it.title_en, 90),
      body: trunc(ar ? it.body_ar : it.body_en, 130),
      url: BASE + (ar ? "news/" : "en/news/"),
      tag: "news",
      topic: "news",
      ttl: 12 * 3600,
    };
  }
  return {
    title: ar ? `${items.length} أخبار جديدة على الموقع` : `${items.length} new articles on the site`,
    body: list.map((it) => trunc(ar ? it.title_ar : it.title_en, 60)).join(" · "),
    url: BASE + (ar ? "news/" : "en/news/"),
    tag: "news",
    topic: "news",
    ttl: 12 * 3600,
  };
}

function priceList(prices, lang) {
  const ar = lang !== "en";
  return (prices || [])
    .filter((p) => Number(p.egp) > 0)
    .map((p) => `${ar ? p.pack_ar : p.pack_en} ${Number(p.egp).toLocaleString("en-US")} ${ar ? "ج.م" : "EGP"}`)
    .join(" · ");
}

function packagePrices(pkg, lang) {
  const ar = lang !== "en";
  if (Array.isArray(pkg.variants) && pkg.variants.length) {
    const vals = pkg.variants.map((v) => Number(v.price_egp)).filter((n) => n > 0);
    if (!vals.length) return "";
    const lo = Math.min(...vals);
    const hi = Math.max(...vals);
    if (lo === hi) return `${lo.toLocaleString("en-US")} ${ar ? "ج.م" : "EGP"}`;
    return `${lo.toLocaleString("en-US")}–${hi.toLocaleString("en-US")} ${ar ? "ج.م" : "EGP"}`;
  }
  const n = Number(pkg.price_egp);
  return n > 0 ? `${n.toLocaleString("en-US")} ${ar ? "ج.م" : "EGP"}` : "";
}

function packageTitle(it, ar) {
  const name = trunc(ar ? it.name_ar : it.name_en, 60);
  if (ar) return /^باكج/.test(name) ? name : `باكج: ${name}`;
  return /^package/i.test(name) ? name : `Package: ${name}`;
}

export function buildAd(entry, lang) {
  const ar = lang !== "en";
  const it = entry.item;
  if (entry.kind === "package") {
    const bits = [];
    if (Array.isArray(it.contents) && it.contents.length) {
      bits.push(ar ? `${it.contents.length} منتجات` : `${it.contents.length} products`);
    }
    const price = packagePrices(it, lang);
    if (price) bits.push(price);
    if (it.days_ar) bits.push(ar ? it.days_ar : it.days_en);
    return {
      title: packageTitle(it, ar),
      body: bits.join(" · "),
      url: BASE + (ar ? `packages/${it.slug}/` : `en/packages/${it.slug}/`),
      tag: "ad",
      topic: "ad",
      ttl: 12 * 3600,
      icon: BASE + (it.cover || ""),
    };
  }
  const bits = [];
  if (it.category_ar) bits.push(ar ? it.category_ar : it.category_en);
  const price = priceList(it.prices, lang);
  if (price) bits.push(price);
  return {
    title: ar ? `منتج النهاردة: ${trunc(it.name_ar, 60)}` : `Today's product: ${trunc(it.name_en, 60)}`,
    body: bits.join(" · "),
    url: BASE + (ar ? `products/${it.slug}/` : `en/products/${it.slug}/`),
    tag: "ad",
    topic: "ad",
    ttl: 12 * 3600,
    icon: it.image ? BASE + String(it.image).replace(/^\.\.\//, "") : undefined,
  };
}

export function buildOfferVoucher(v, lang) {
  const ar = lang !== "en";
  const pct = Number(v.percent) > 0 ? `${Number(v.percent)}%` : "";
  return {
    title: ar ? "عرض جديد" : "New offer",
    body: ar
      ? `خصم ${pct} بكود ${v.code} على إجمالي الطلب`
      : `${pct} off with code ${v.code} on your order total`,
    url: BASE + (ar ? "products/" : "en/products/"),
    tag: "offer",
    topic: "offer",
    ttl: 24 * 3600,
  };
}

export function buildOfferProduct(p, lang) {
  const ar = lang !== "en";
  const o = p.offer || {};
  let body = "";
  if (o.type === "percent") {
    body = ar ? `خصم ${Number(o.value)}% — لفترة محدودة` : `${Number(o.value)}% off — limited time`;
  } else if (o.type === "price") {
    const vals = (o.packs || []).map(Number).filter((n) => n > 0);
    body = vals.length
      ? ar
        ? `سعر خاص ${Math.min(...vals).toLocaleString("en-US")} ج.م`
        : `Special price ${Math.min(...vals).toLocaleString("en-US")} EGP`
      : ar
        ? "سعر خاص لفترة محدودة"
        : "Special price, limited time";
  }
  if (o.ends) {
    const d = new Date(o.ends + "T23:59:59");
    if (!isNaN(d)) {
      const txt = new Intl.DateTimeFormat(ar ? "ar-EG" : "en-GB", {
        timeZone: TZ,
        day: "numeric",
        month: "short",
      }).format(d);
      body += ar ? ` — ينتهي ${txt}` : ` — ends ${txt}`;
    }
  }
  return {
    title: ar ? `عرض على ${trunc(p.name_ar, 50)}` : `Offer on ${trunc(p.name_en, 50)}`,
    body,
    url: BASE + (ar ? `products/${p.slug}/` : `en/products/${p.slug}/`),
    tag: "offer",
    topic: "offer",
    ttl: 24 * 3600,
    icon: p.image ? BASE + String(p.image).replace(/^\.\.\//, "") : undefined,
  };
}

export function buildTest(lang) {
  const ar = lang !== "en";
  return {
    title: ar ? "أورينت كيور — الإشعارات شغالة" : "Orient Cure — notifications are working",
    body: ar
      ? "دي تجربة. من بكرة هتوصلك البورصة والأخبار والعروض."
      : "This is a test. From tomorrow you get the market board, news and offers.",
    url: BASE,
    tag: "test",
    topic: "test",
    ttl: 600,
  };
}

/* ---------------------------------------------------------- rotation */

export function rotationList(products, packages) {
  const out = [];
  const n = Math.max(products.length, packages.length);
  for (let i = 0; i < n; i++) {
    if (products[i]) out.push({ kind: "product", item: products[i] });
    if (packages[i]) out.push({ kind: "package", item: packages[i] });
  }
  return out;
}

/* ------------------------------------------------------------ policy */

/**
 * Decide what to send now.
 * candidates: [{type:'market'|'news'|'offers'|'ad', payloadFactory(lang)}]
 * Order of precedence: market, news, offers, ad. Ads and offers are the only
 * kinds the daily ceiling holds back; the content kinds always go out.
 */
export function planSends({ state, now, candidates }) {
  const st = {
    version: 1,
    day: now.day,
    count: 0,
    adCount: 0,
    lastSentAt: null,
    slots: [],
    marketHash: "",
    news: [],
    offers: [],
    articles: [],
    rotation: 0,
    ...(state || {}),
  };
  const notes = [];
  if (st.day !== now.day) {
    st.day = now.day;
    st.count = 0;
    st.adCount = 0;
    st.slots = [];
  }

  let lastMin = null;
  if (st.lastSentAt) {
    const d = new Date(st.lastSentAt);
    if (!isNaN(d) && cairoNow(d).day === now.day) lastMin = cairoNow(d).minutes;
  }

  const chosen = [];
  let usedAds = 0;
  const adsLeft = () => MAX_ADS_PER_DAY - (Number(st.adCount) || 0) - usedAds;
  const tooSoon = () => {
    if (lastMin == null) return false;
    const diff = now.minutes - lastMin;
    return diff >= 0 && diff < MIN_GAP_MIN;
  };
  const weightOf = (c) => (c.type === "offers" ? (c.items || []).length : 1);
  const hold = (c, why) => {
    notes.push(`${c.type}: ${why}, held for a later run`);
  };

  for (const c of candidates) {
    if (c.type === "market" || c.type === "marketnews") {
      if (c.hash && c.hash === st.marketHash) {
        notes.push("market: prices unchanged since last push, skipped");
        continue;
      }
    } else if (c.type === "news") {
      if (!c.items || !c.items.length) {
        notes.push("news: nothing new, skipped");
        continue;
      }
    } else if (c.type === "offers") {
      if (!c.items || !c.items.length) {
        notes.push("offers: nothing new, skipped");
        continue;
      }
    } else if (c.type === "article") {
      if (!c.items || !c.items.length) {
        notes.push("article: nothing new, skipped");
        continue;
      }
    }

    /* Quiet hours and the gap since the last push hold every kind. The daily
       ceiling holds ads and offers only, so a full day of ads can never keep
       the board or an article from going out. A held message is not marked as
       sent, so the next run picks it up again instead of losing it. */
    if (isQuiet(now.minutes)) {
      hold(c, "quiet hours");
      continue;
    }
    if (tooSoon()) {
      hold(c, `under ${MIN_GAP_MIN} minutes since the last push`);
      continue;
    }
    const weight = weightOf(c);
    const spendsAdSlot = c.type === "ad" || c.type === "offers";
    if (spendsAdSlot && weight > adsLeft()) {
      hold(c, `daily cap of ${MAX_ADS_PER_DAY} ads and offers reached`);
      continue;
    }

    chosen.push(c);
    if (spendsAdSlot) usedAds += weight;
    /* This push is now the newest push, so the gap applies to the candidates
       after it too. Without this a run that finds several kinds at once sends
       them all in one burst, and the 90 minute rule only ever holds between
       runs. A run carries at most one; the rest are held for the next run. */
    lastMin = now.minutes;
  }

  return { messages: chosen, state: st, notes };
}

/* ---------------------------------------------------------------- articles */

/* The site's own articles are plain committed pages, so the feed is read from
   the pages themselves: every one carries a title, a one-line description, a
   canonical url and a published date in its head, in both languages. */

function decodeEntities(str) {
  return String(str)
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&#x27;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ");
}

function metaContent(html, attr, value) {
  const tag = (html.match(new RegExp(`<meta[^>]*${attr}="${value}"[^>]*>`, "i")) || [])[0];
  if (!tag) return "";
  const c = tag.match(/content="([^"]*)"/i);
  return c ? decodeEntities(c[1]).replace(/\s+/g, " ").trim() : "";
}

export function parseArticlePage(html, slug, lang) {
  const s = String(html || "");
  const titleTag = (s.match(/<title>([^<]*)<\/title>/i) || [])[1] || "";
  const canonical = (s.match(/<link[^>]*rel="canonical"[^>]*>/i) || [])[0] || "";
  const href = (canonical.match(/href="([^"]*)"/i) || [])[1] || "";
  return {
    slug,
    lang: lang === "en" ? "en" : "ar",
    title:
      metaContent(s, "property", "og:title") || decodeEntities(titleTag).replace(/\s+/g, " ").trim(),
    description:
      metaContent(s, "property", "og:description") || metaContent(s, "name", "description"),
    /* The line written for the notification itself, when the page carries one.
       The pages write it as <meta name="push-hook">; the oc- prefix is accepted
       too so a rename on either side does not silently empty every body. */
    hook: metaContent(s, "name", "push-hook") || metaContent(s, "name", "oc-push-hook"),
    url: href,
    date: metaContent(s, "property", "article:published_time"),
  };
}

/* An article is identified by its slug alone. Its published date is carried
   along for ordering, but it is not part of the identity: a corrected date or a
   rewritten title on the same page is the same article and must never send
   again. */
export function articleKey(a) {
  return String((a && a.slug) || "");
}

export function buildArticle(a, lang) {
  const ar = lang !== "en";
  const title = (ar ? a.title_ar : a.title_en) || a.title_ar || a.title_en || "";
  const hook = ((ar ? a.hook_ar : a.hook_en) || "").trim();
  const url = (ar ? a.url_ar : a.url_en) || a.url_ar || a.url_en || BASE;
  return {
    title: trunc(title, 90),
    /* The hook is the whole body: one line, written for the notification, with
       nothing appended to it. A page without a hook shows the title alone
       rather than a cut-down description. */
    body: hook ? trunc(hook, 140) : "",
    url,
    tag: "article",
    topic: "article",
    ttl: 24 * 3600,
  };
}
