#!/usr/bin/env node
/**
 * Mid-article product strip.
 *
 * Every article page carries one horizontal strip of the four product banners
 * from the market page, placed after the first couple of sections. The four
 * cards are read from the market pages themselves, so the strip always matches
 * what the market page shows; there is no second copy to keep in sync.
 *
 *   node tools/articles/strip.mjs           insert the strip where it is missing
 *   node tools/articles/strip.mjs --check   exit 1 if any article page lacks it
 *
 * Run it after adding an article. It is idempotent: pages that already carry
 * the strip are left alone.
 */
import { readFileSync, writeFileSync, readdirSync, statSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const check = process.argv.includes("--check");

const LANGS = [
  {
    label: "ar",
    dir: "articles",
    market: "market/index.html",
    assets: "../../",
    products: "../../",
    eyebrow: "منتجاتنا",
    region: "منتجاتنا — منتجات أورينت كيور",
    next: "التالي",
    prev: "السابق",
    stop: "<h2>مقالات تانية</h2>",
  },
  {
    label: "en",
    dir: "en/articles",
    market: "en/market/index.html",
    assets: "../../../",
    products: "../../",
    eyebrow: "Our products",
    region: "Our products — Orient Cure products",
    next: "Next",
    prev: "Previous",
    stop: "<h2>More articles</h2>",
  },
];

function cards(lang) {
  const html = readFileSync(join(root, lang.market), "utf8");
  const start = html.indexOf('<section class="oc-sec mkt-bn">');
  if (start < 0) throw new Error(`${lang.market}: no market banner section`);
  const end = html.indexOf("</section>", start);
  const section = html.slice(start, end);
  const found = section.match(/<article class="mkt-bn__card[^"]*">[\s\S]*?<\/article>/g) || [];
  if (found.length !== 4) throw new Error(`${lang.market}: expected 4 cards, found ${found.length}`);
  // repoint the market page's relative paths at the article page's depth
  return found.map((card) =>
    card.replace(/(href|src)="(?:\.\.\/)+(assets|products)\//g, (m, attr, kind) =>
      `${attr}="${kind === "assets" ? lang.assets : lang.products}${kind}/`,
    ),
  );
}

function block(lang, cardList) {
  const slides = cardList
    .map((card) => `<li class="art-strip__slide">${card}</li>`)
    .join("");
  return (
    `<div class="art-strip-wrap"><span class="art-strip__eyebrow">${lang.eyebrow}</span>` +
    `<div class="art-strip" role="region" aria-label="${lang.region}" tabindex="0" ` +
    `data-next="${lang.next}" data-prev="${lang.prev}">` +
    `<ul class="art-strip__track">${slides}</ul></div></div>`
  );
}

const CSS_LINKS = (lang) =>
  `\n<link rel="stylesheet" href="${lang.assets}assets/css/market-banners.css?v=1">` +
  `\n<link rel="stylesheet" href="${lang.assets}assets/css/article-banners.css?v=1">`;
const SCRIPT = (lang) =>
  `<script src="${lang.assets}assets/js/article-strip.js?v=1" defer></script>\n`;

function h2Slots(body) {
  const idx = [];
  const re = /<h2[ >]/g;
  let m;
  while ((m = re.exec(body))) {
    const ahead = body.slice(m.index, m.index + 400);
    if (ahead.includes("المصادر") || ahead.includes("Sources")) continue;
    idx.push(m.index);
  }
  return idx;
}

function insert(html, lang, cardList) {
  const artStart = html.indexOf('<div class="art">');
  const stopAt = html.indexOf(lang.stop);
  if (artStart < 0 || stopAt < 0) return { html, skipped: "structure" };
  const body = html.slice(artStart, stopAt);
  const slots = h2Slots(body);
  if (!slots.length) return { html, skipped: "no sections" };
  const at = slots[Math.min(2, slots.length - 1)];
  const blk = block(lang, cardList);
  if (blk.includes('""') || /="[^"]*"\w/.test(blk)) {
    throw new Error(`rewritten banner markup has a broken attribute: ${blk.slice(0, 200)}`);
  }
  let next = html.slice(0, artStart) + body.slice(0, at) + blk + body.slice(at) + html.slice(stopAt);

  if (!next.includes("assets/css/article-banners.css")) {
    const link = next.match(/<link rel="stylesheet" href="[^"]*assets\/css\/articles\.css\?v=3">/);
    if (!link) return { html, skipped: "no articles.css link" };
    const at2 = link.index + link[0].length;
    next = next.slice(0, at2) + CSS_LINKS(lang) + next.slice(at2);
  }
  if (!next.includes("assets/js/article-strip.js")) {
    const at3 = next.lastIndexOf("</body>");
    if (at3 < 0) return { html, skipped: "no body close" };
    next = next.slice(0, at3) + SCRIPT(lang) + next.slice(at3);
  }
  return { html: next };
}

let missing = [];
let added = 0;
for (const lang of LANGS) {
  const cardList = cards(lang);
  const dir = join(root, lang.dir);
  const slugs = readdirSync(dir).filter((name) => statSync(join(dir, name)).isDirectory());
  for (const slug of slugs) {
    const file = join(dir, slug, "index.html");
    let html;
    try {
      html = readFileSync(file, "utf8");
    } catch {
      continue;
    }
    const rel = `${lang.dir}/${slug}/index.html`;
    if (html.includes('class="art-strip"')) continue;
    if (check) {
      missing.push(rel);
      continue;
    }
    const res = insert(html, lang, cardList);
    if (res.skipped) {
      console.log(`skip  ${rel} (${res.skipped})`);
      missing.push(rel);
      continue;
    }
    writeFileSync(file, res.html);
    added += 1;
    console.log(`add   ${rel}`);
  }
}

if (check) {
  if (missing.length) {
    console.log(`\n${missing.length} article page(s) without the product strip:`);
    for (const rel of missing) console.log(`  ${rel}`);
    process.exit(1);
  }
  console.log("all article pages carry the product strip");
} else {
  console.log(`\n${added} page(s) updated, ${missing.length} skipped`);
  if (missing.length) process.exitCode = 1;
}
