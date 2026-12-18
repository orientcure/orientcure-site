/* Orient Cure — news item pages.
   Builds one page per item in data/news.json:
     news/<slug>/index.html       (Arabic)
     en/news/<slug>/index.html    (English, only when the item has title_en and body_en)
   plus one share card per page (assets/img/news/og/<slug>-<lang>.png), the slug
   pin file data/news-slugs.json, and a marked block in sitemap.xml.
   data/news.json is the only source of content. This script never writes to it.

   Run: node tools/news/pages.mjs          write whatever is missing or stale
        node tools/news/pages.mjs --check  exit 1 when pages and data disagree (no Chrome needed) */

import { readFileSync, writeFileSync, existsSync, mkdirSync, rmSync } from "node:fs";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const BASE = "https://orientcure.github.io/orientcure-site/";
const DATA = join(ROOT, "data", "news.json");
const SLUGS = join(ROOT, "data", "news-slugs.json");
const OGDIR = join(ROOT, "assets", "img", "news", "og");
const OGSTAMP = join(OGDIR, "stamp.json");
const SITEMAP = join(ROOT, "sitemap.xml");
const FONT = join(ROOT, "assets", "fonts", "alexandria-arabic.woff2");
const LOGO = join(ROOT, "assets", "img", "logo-mark.png");
const CHECK = process.argv.includes("--check");

const sha = (b) => createHash("sha256").update(b).digest("hex");
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g,
  (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const txt = (v) => (typeof v === "string" ? v.trim() : "");
const read = (p) => readFileSync(p, "utf8");

const MONTHS = {
  ar: ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"],
  en: ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"],
};
function dateText(v, lang) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(txt(v));
  if (!m) return txt(v);
  return `${Number(m[3])} ${MONTHS[lang][Number(m[2]) - 1] || m[2]} ${m[1]}`;
}
function hostOf(u) {
  try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return u; }
}
function safeUrl(u) {
  const t = txt(u);
  return /^https?:\/\//i.test(t) ? t : "";
}

/* ---- identity and slugs ------------------------------------------------- */
/* An item is identified by its source_url, which survives headline edits. With
   no source_url the Arabic title is used. The slug is decided once and pinned in
   data/news-slugs.json; after that the headline and the date can change and the
   URL does not. An explicit "slug" on the item (optional) wins when it is valid. */
const SLUG_RE = /^[a-z0-9][a-z0-9-]{2,80}$/;
function keysFor(items) {
  const seen = new Set();
  return items.map((it) => {
    let k = safeUrl(it.source_url) || "t:" + txt(it.title_ar || it.title_en);
    if (seen.has(k)) k += "#" + txt(it.title_ar || it.title_en);
    seen.add(k);
    return k;
  });
}
function langsOf(it) {
  const l = [];
  if (txt(it.title_ar) && txt(it.body_ar)) l.push("ar");
  if (txt(it.title_en) && txt(it.body_en)) l.push("en");
  return l;
}
function assign(items, pins) {
  const keys = keysFor(items);
  const out = { ...pins };
  const taken = new Set(Object.values(pins).map((p) => p.slug));
  const rows = [];
  items.forEach((it, i) => {
    const key = keys[i];
    const langs = langsOf(it);
    let slug = out[key] && out[key].slug;
    const explicit = txt(it.slug);
    if (explicit && SLUG_RE.test(explicit) && explicit !== slug) {
      if (!taken.has(explicit)) slug = explicit;
    }
    if (!slug) {
      const day = /^\d{4}-\d{2}-\d{2}/.exec(txt(it.date)) ? txt(it.date).slice(0, 10) : "news";
      const h = sha(key);
      for (let n = 6; n <= 40 && !slug; n += 2) {
        const c = `${day}-${h.slice(0, n)}`;
        if (!taken.has(c)) slug = c;
      }
    }
    taken.add(slug);
    out[key] = { slug, langs };
    rows.push({ it, key, slug, langs });
  });
  return { pins: out, rows };
}

/* ---- chrome, borrowed from the live news index so the nav never drifts --- */
function chrome(lang) {
  const src = read(join(ROOT, lang === "ar" ? "news" : "en/news", "index.html"));
  const deeper = (h) => h
    .replace(/(\s(?:href|src|action)=")((?:\.\.\/)+)/g, (_, a, b) => a + "../" + b)
    .replace(/(\shref=")\.\/"/g, '$1../"');
  const a = src.indexOf('<a class="oc-skip"');
  const hEnd = src.indexOf("</header>") + "</header>".length;
  const mEnd = src.indexOf("</main>") + "</main>".length;
  const articlesCss = (read(join(ROOT, "articles", "index.html")).match(/<link rel="stylesheet" href="[^"]*articles\.css[^"]*">/) || [""])[0];
  const head = src.slice(0, a);
  const links = [...head.matchAll(/<link rel="(?:icon|apple-touch-icon|manifest|preload|stylesheet)"[^>]*>/g)].map((m) => m[0]);
  const umami = (head.match(/<script defer src="https:\/\/cloud\.umami[^>]*><\/script>/) || [""])[0];
  const artCss = articlesCss.replace(/href="\.\.\//, 'href="../');
  /* articles/index.html sits one level below the root, so its articles.css link is
     one ../ short for news/<slug>/ and two short for en/news/<slug>/. */
  const artCssDeep = lang === "en" ? deeper(deeper(artCss)) : deeper(artCss);
  const links2 = deeper(links.join("\n")) + "\n" + artCssDeep;
  return {
    links: links2,
    umami,
    pre: deeper(src.slice(a, hEnd)),
    post: deeper(src.slice(mEnd)),
  };
}

const LABEL = {
  ar: { news: "الأخبار", all: "كل الأخبار", share: "شارك الخبر", copy: "نسخ الرابط", done: "تم النسخ",
    source: "المصدر", home: "الرئيسية", chip: "أخبار الدواجن", brand: "أورينت كيور", read: "قراءة الخبر من المصدر",
    locale: "ar_EG", suffix: "أورينت كيور" },
  en: { news: "News", all: "All news", share: "Share this item", copy: "Copy link", done: "Copied",
    source: "Source", home: "Home", chip: "Poultry news", brand: "Orient Cure", read: "Read at the source",
    locale: "en_US", suffix: "Orient Cure" },
};

function pageUrl(slug, lang) { return BASE + (lang === "ar" ? "news/" : "en/news/") + slug + "/"; }
function ogName(slug, lang) { return `${slug}-${lang}.png`; }
function trunc(s, n) {
  const t = s.replace(/\s+/g, " ").trim();
  if (t.length <= n) return t;
  const cut = t.slice(0, n);
  return cut.slice(0, Math.max(cut.lastIndexOf(" "), n - 30)).replace(/[\s,.;:،؛-]+$/, "") + "…";
}
function paragraphs(body) {
  return body.split(/\n\s*\n|\r?\n/).map((p) => p.trim()).filter(Boolean).map((p) => `<p>${esc(p)}</p>`).join("");
}

function renderPage(row, lang, ch, hasEn) {
  const L = LABEL[lang];
  const it = row.it;
  const title = txt(it["title_" + lang]);
  const body = txt(it["body_" + lang]);
  const source = txt(it["source_" + lang]) || txt(it.source);
  const srcUrl = safeUrl(it.source_url);
  const url = pageUrl(row.slug, lang);
  const idx = BASE + (lang === "ar" ? "news/" : "en/news/");
  const date = dateText(it.date, lang);
  const desc = trunc(body, 170);
  const img = BASE + "assets/img/news/og/" + ogName(row.slug, lang);
  const arUrl = row.langs.includes("ar") ? pageUrl(row.slug, "ar") : BASE + "news/";
  const enUrl = row.langs.includes("en") ? pageUrl(row.slug, "en") : BASE + "en/news/";
  const pageTitle = `${title} | ${L.suffix}`;
  const waText = encodeURIComponent(title + "\n" + url);
  const share = `<div class="share"><span>${L.share}</span>` +
    `<a class="s-wa" href="https://wa.me/?text=${waText}" target="_blank" rel="noopener">${lang === "ar" ? "واتساب" : "WhatsApp"}</a>` +
    `<a class="s-fb" href="https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}" target="_blank" rel="noopener">${lang === "ar" ? "فيسبوك" : "Facebook"}</a>` +
    `<button class="s-cp" type="button" data-news-copy data-copy="${esc(url)}" data-done="${L.done}">${L.copy}</button></div>`;
  const srcBlock = source
    ? `<h2>${L.source}</h2><ul class="src"><li>${esc(source)}${srcUrl ? `: <a href="${esc(srcUrl)}" target="_blank" rel="noopener nofollow">${esc(hostOf(srcUrl))}</a>` : ""}</li></ul>`
    : "";
  const ld = {
    "@context": "https://schema.org",
    "@graph": [
      { "@type": "BreadcrumbList", itemListElement: [
        { "@type": "ListItem", position: 1, name: L.home, item: BASE + (lang === "ar" ? "" : "en/") },
        { "@type": "ListItem", position: 2, name: L.news, item: idx },
        { "@type": "ListItem", position: 3, name: title, item: url } ] },
      { "@type": "NewsArticle", headline: title, datePublished: txt(it.date), inLanguage: lang,
        mainEntityOfPage: url, image: [img],
        publisher: { "@type": "Organization", name: "Orient Cure" },
        ...(srcUrl ? { isBasedOn: srcUrl } : {}) },
    ],
  };
  const langBlock = `<div class="oc-lang" role="group" aria-label="Language">
        <a href="${arUrl}"${lang === "ar" ? ' class="is-active" aria-current="page"' : ""} hreflang="ar" lang="ar">AR</a>
        <a href="${enUrl}"${lang === "en" ? ' class="is-active" aria-current="page"' : ""} hreflang="en" lang="en">EN</a>
      </div>`;
  const pre = ch.pre.replace(/<div class="oc-lang"[\s\S]*?<\/div>/, langBlock);
  const alts = row.langs.includes("ar") && row.langs.includes("en")
    ? `<link rel="alternate" hreflang="ar" href="${arUrl}"><link rel="alternate" hreflang="en" href="${enUrl}"><link rel="alternate" hreflang="x-default" href="${arUrl}">`
    : "";
  const copyJs = `<script>(function(){var b=document.querySelector("[data-news-copy]");if(!b)return;b.addEventListener("click",function(){var t=b.getAttribute("data-copy")||location.href,old=b.textContent;function done(){b.textContent=b.getAttribute("data-done")||old;setTimeout(function(){b.textContent=old},1800)}function legacy(){var a=document.createElement("textarea");a.value=t;a.setAttribute("readonly","");a.style.position="fixed";a.style.top="-1000px";document.body.appendChild(a);a.select();try{document.execCommand("copy")}catch(e){}document.body.removeChild(a);done()}if(navigator.clipboard&&navigator.clipboard.writeText){navigator.clipboard.writeText(t).then(done,legacy)}else{legacy()}})})();</script>`;
  return `<!doctype html>
<html lang="${lang}" dir="${lang === "ar" ? "rtl" : "ltr"}">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(pageTitle)}</title><meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${url}">${alts}
<meta property="og:site_name" content="Orient Cure"><meta property="og:type" content="article"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${url}"><meta property="og:image" content="${img}"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta property="og:image:alt" content="${esc(title)}"><meta property="og:locale" content="${L.locale}">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${esc(title)}"><meta name="twitter:description" content="${esc(desc)}"><meta name="twitter:image" content="${img}"><meta property="article:published_time" content="${esc(txt(it.date))}">
<meta name="theme-color" content="#072b25">
<script>document.documentElement.classList.add("oc-js");</script>
${ch.links}
${ch.umami}<script type="application/ld+json">${JSON.stringify(ld)}</script></head>
<body>
${pre}<main id="main"><div class="oc-wrap ax"><div class="art"><div class="crumb"><a href="../">${L.news}</a></div><span class="chip" style="background:#007018">${L.chip}</span><h1>${esc(title)}</h1><div class="meta"><time datetime="${esc(txt(it.date))}">${esc(date)}</time>${source ? `<span>${esc(source)}</span>` : ""}</div>${share}<div class="newsbody">${paragraphs(body)}</div>${srcBlock}${share}<p><a href="../">${lang === "ar" ? "← " : "← "}${L.all}</a></p></div></div></main>${ch.post.replace(/<\/body>/, copyJs + "</body>")}`;
}

/* ---- share cards ---------------------------------------------------------- */
function cardInput(row, lang) {
  const it = row.it;
  return { title: txt(it["title_" + lang]), date: dateText(it.date, lang), lang, v: 1 };
}
function cardHtml(inp) {
  const rtl = inp.lang === "ar";
  const n = inp.title.length;
  const size = n > 150 ? 40 : n > 110 ? 46 : n > 80 ? 52 : 60;
  const L = LABEL[inp.lang];
  return `<!doctype html><html dir="${rtl ? "rtl" : "ltr"}" lang="${inp.lang}"><meta charset="utf-8">
<style>
@font-face{font-family:Alex;src:url("file://${FONT}") format("woff2");font-weight:400 800}
html,body{margin:0;width:1200px;height:630px;overflow:hidden}
body{font-family:Alex,"Noto Sans Arabic",sans-serif;background:linear-gradient(135deg,#07501c 0%,#04380f 55%,#021f09 100%);color:#fff;padding:48px 64px;box-sizing:border-box;position:relative}
.blob{position:absolute;inset-inline-end:-110px;top:-130px;width:470px;height:470px;border-radius:50%;background:rgba(255,255,255,.06)}
.top{display:flex;align-items:center;gap:18px;position:relative}
.top img{width:84px;height:84px;object-fit:contain}
.chip{background:#c8261b;color:#fff;border-radius:99px;padding:4px 22px;font-size:26px;font-weight:700}
.dt{font-size:26px;font-weight:600;color:#9fe8ad}
h1{position:absolute;inset-inline:64px;top:170px;margin:0;font-size:${size}px;font-weight:800;line-height:1.38}
.foot{position:absolute;left:64px;right:64px;bottom:34px;display:flex;justify-content:space-between;align-items:center;border-top:1px solid rgba(255,255,255,.16);padding-top:14px;font-size:24px;font-weight:600}
.u{color:#ff8f86;direction:ltr;unicode-bidi:isolate} .b{color:#d7ecd0}
</style>
<div class="blob"></div>
<div class="top"><img src="file://${LOGO}" alt=""><span class="chip">${esc(L.chip)}</span><span class="dt">${esc(inp.date)}</span></div>
<h1>${esc(inp.title)}</h1>
<div class="foot"><span class="u">orientcure.github.io</span><span class="b">${esc(L.brand)}</span></div>
</html>`;
}
function findChrome() {
  if (process.env.CHROME_BIN) return process.env.CHROME_BIN;
  for (const n of ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "chrome"]) {
    try { const p = execFileSync("sh", ["-c", `command -v ${n}`], { encoding: "utf8" }).trim(); if (p) return p; } catch { /* next */ }
  }
  return null;
}

/* ---- sitemap block -------------------------------------------------------- */
const SM_START = "<!-- news-items:start (written by tools/news/pages.mjs) -->";
const SM_END = "<!-- news-items:end -->";
function sitemapBlock(rows) {
  const out = [];
  for (const r of rows) {
    const both = r.langs.includes("ar") && r.langs.includes("en");
    for (const lang of r.langs) {
      const alt = both
        ? `<xhtml:link rel="alternate" hreflang="ar" href="${pageUrl(r.slug, "ar")}"/><xhtml:link rel="alternate" hreflang="en" href="${pageUrl(r.slug, "en")}"/>`
        : "";
      out.push(`<url><loc>${pageUrl(r.slug, lang)}</loc><lastmod>${esc(txt(r.it.date).slice(0, 10))}</lastmod>${alt}</url>`);
    }
  }
  return SM_START + "\n" + out.join("\n") + "\n" + SM_END;
}
function withSitemap(sm, block) {
  const a = sm.indexOf(SM_START), b = sm.indexOf(SM_END);
  if (a >= 0 && b > a) return sm.slice(0, a) + block + sm.slice(b + SM_END.length);
  return sm.replace("</urlset>", block + "\n</urlset>");
}

/* ---- main ----------------------------------------------------------------- */
function main() {
  const data = JSON.parse(read(DATA));
  const items = (Array.isArray(data.items) ? data.items : []).filter((it) => it && typeof it === "object" && langsOf(it).length);
  let pins = {};
  try { pins = JSON.parse(read(SLUGS)).slugs || {}; } catch { /* first run */ }
  const { pins: newPins, rows } = assign(items, pins);

  const chromes = { ar: chrome("ar"), en: chrome("en") };
  const problems = [];
  const files = new Map(); // relative path -> content
  for (const r of rows) {
    for (const lang of r.langs) {
      const rel = (lang === "ar" ? "news/" : "en/news/") + r.slug + "/index.html";
      files.set(rel, renderPage(r, lang, chromes[lang]));
    }
  }
  const slugJson = JSON.stringify({
    note: "Written by tools/news/pages.mjs. Pins each news item to its URL slug so a later edit of the headline or date never moves a page. Do not edit by hand; to choose a slug, set an optional \"slug\" on the item in data/news.json before its first publish.",
    slugs: newPins,
  }, null, 2) + "\n";
  files.set("data/news-slugs.json", slugJson);
  const sm = withSitemap(read(SITEMAP), sitemapBlock(rows));
  files.set("sitemap.xml", sm);

  let stamp = { cards: {} };
  try { stamp = JSON.parse(read(OGSTAMP)); } catch { /* none yet */ }
  stamp.cards = stamp.cards || {};
  const wantCards = [];
  for (const r of rows) for (const lang of r.langs) {
    const name = ogName(r.slug, lang);
    const inp = cardInput(r, lang);
    wantCards.push({ name, inp, inHash: sha(JSON.stringify(inp)) });
  }
  const staleCards = wantCards.filter((c) => {
    const f = join(OGDIR, c.name);
    const rec = stamp.cards[c.name];
    return !existsSync(f) || !rec || rec.input !== c.inHash || rec.sha256 !== sha(readFileSync(f));
  });

  if (CHECK) {
    for (const [rel, content] of files) {
      const f = join(ROOT, rel);
      if (!existsSync(f)) problems.push(`${rel} is missing`);
      else if (read(f) !== content) problems.push(`${rel} does not match data/news.json`);
    }
    for (const c of staleCards) problems.push(`assets/img/news/og/${c.name} is missing or does not match the item`);
    if (problems.length) {
      console.error("News pages are out of date:");
      for (const p of problems) console.error("  - " + p);
      console.error("Run: node tools/news/pages.mjs");
      process.exit(1);
    }
    console.log(`News pages match data/news.json (${rows.length} items, ${files.size - 2} pages)`);
    return;
  }

  for (const [rel, content] of files) {
    const f = join(ROOT, rel);
    mkdirSync(dirname(f), { recursive: true });
    if (!existsSync(f) || read(f) !== content) { writeFileSync(f, content, "utf8"); console.log("wrote " + rel); }
  }
  if (staleCards.length) {
    const chromeBin = findChrome();
    if (!chromeBin) {
      console.error("Pages written, but no Chrome found to render share cards. Set CHROME_BIN and run again.");
      process.exit(2);
    }
    mkdirSync(OGDIR, { recursive: true });
    const work = join(tmpdir(), "oc-news-card");
    mkdirSync(work, { recursive: true });
    for (const c of staleCards) {
      const html = join(work, c.name.replace(/\.png$/, ".html"));
      const tmp = join(work, c.name);
      writeFileSync(html, cardHtml(c.inp), "utf8");
      rmSync(tmp, { force: true });
      execFileSync(chromeBin, ["--headless=new", "--no-sandbox", "--disable-gpu", "--hide-scrollbars",
        "--force-device-scale-factor=1", "--window-size=1200,630", "--virtual-time-budget=4000",
        `--screenshot=${tmp}`, `file://${html}`], { stdio: "ignore" });
      if (!existsSync(tmp)) { console.error("Chrome did not write " + tmp); process.exit(3); }
      const buf = readFileSync(tmp);
      writeFileSync(join(OGDIR, c.name), buf);
      stamp.cards[c.name] = { input: c.inHash, sha256: sha(buf) };
      console.log("wrote assets/img/news/og/" + c.name);
    }
  }
  /* Drop stamp entries for cards no longer wanted? No: cards of items that left
     news.json stay on disk with their pages, so shared links keep previewing. */
  stamp.note = "Written by tools/news/pages.mjs. Do not edit by hand.";
  const stampJson = JSON.stringify(stamp, null, 2) + "\n";
  mkdirSync(OGDIR, { recursive: true });
  if (!existsSync(OGSTAMP) || read(OGSTAMP) !== stampJson) writeFileSync(OGSTAMP, stampJson, "utf8");
  console.log(`${rows.length} items, ${staleCards.length} cards rendered`);
}
main();
