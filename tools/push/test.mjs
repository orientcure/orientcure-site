/* Tests for the push pipeline. Dev only, never loaded by the site.
   Run with: node tools/push/test.mjs   (needs `npm i web-push` once) */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { createRequire } from "node:module";
import {
  cairoNow,
  dueSlot,
  hashPrices,
  newsKey,
  rotationList,
  planSends,
  buildMarket,
  buildNews,
  buildAd,
  buildOfferVoucher,
  buildOfferProduct,
  buildArticle,
  articleKey,
  parseArticlePage,
  buildTest,
} from "./lib.mjs";

const require = createRequire(import.meta.url);
const webpush = require("web-push");
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const readJson = (p) => JSON.parse(fs.readFileSync(path.join(ROOT, p), "utf8"));

let pass = 0;
let fail = 0;
function ok(name, cond, extra) {
  if (cond) {
    pass++;
    console.log(`  ok   ${name}`);
  } else {
    fail++;
    console.log(`  FAIL ${name}${extra ? " :: " + extra : ""}`);
  }
}

const products = readJson("data/products.json");
const packages = readJson("data/packages.json");
const market = readJson("data/market-prices.json");
const news = readJson("data/news.json");
const vouchers = readJson("data/vouchers.json");

console.log("\n== content");
const mAr = buildMarket(market, "ar");
const mEn = buildMarket(market, "en");
console.log(`  AR market: ${mAr.title} | ${mAr.body}`);
console.log(`  EN market: ${mEn.title} | ${mEn.body}`);
ok("market body carries three headline prices", (mAr.body.match(/·/g) || []).length === 2, mAr.body);
ok("market links to the board", mAr.url.endsWith("/market/"));

const nAr = buildNews([news.items[0]], "ar");
console.log(`  AR news:   ${nAr.title} | ${nAr.body}`);
ok("news title is not empty", nAr.title.length > 10);

const nMulti = buildNews(news.items.slice(0, 3), "ar");
console.log(`  AR multi:  ${nMulti.title} | ${nMulti.body}`);
ok("three news in one push", nMulti.title.includes("3"));

const prod = products.products.find((p) => p.slug === "livoro");
const pkg = packages.packages.find((p) => p.slug === "promotan-large");
const adP = buildAd({ kind: "product", item: prod }, "ar");
const adK = buildAd({ kind: "package", item: pkg }, "ar");
console.log(`  AR ad:     ${adP.title} | ${adP.body} | ${adP.url}`);
console.log(`  AR pack:   ${adK.title} | ${adK.body} | ${adK.url}`);
ok("product ad has a price", /\d/.test(adP.body), adP.body);
/* The price is quoted from data/packages.json, never baked into the test: when
   the shop took 10% off the packages this literal failed for the right reason,
   so the assertion asks the data what the number should be. */
const pkgPrice = Number(pkg.price_egp).toLocaleString("en-US");
ok("package ad quotes the package's own price", adK.body.includes(pkgPrice), adK.body);

const pkgNoPrice = packages.packages.find((p) => !p.price_egp && !p.variants);
if (pkgNoPrice) {
  const a = buildAd({ kind: "package", item: pkgNoPrice }, "ar");
  console.log(`  AR pack (no price): ${a.title} | ${a.body}`);
  ok("package without a price still renders", a.title.length > 0 && !/undefined|NaN/.test(a.body), a.body);
}

const v = { code: "ORIENTCURE20", percent: 20, starts: "2026-12-06", ends: "" };
const oAr = buildOfferVoucher(v, "ar");
console.log(`  AR offer:  ${oAr.title} | ${oAr.body}`);
ok("voucher offer names the code", oAr.body.includes("ORIENTCURE20"));

const offerProd = { ...prod, offer: { type: "percent", value: 15, ends: "2026-12-20" } };
const oP = buildOfferProduct(offerProd, "ar");
console.log(`  AR offerp: ${oP.title} | ${oP.body}`);
ok("product offer mentions the discount", oP.body.includes("15%"));

const t = buildTest("ar");
console.log(`  AR test:   ${t.title} | ${t.body}`);

console.log("\n== rotation");
const list = rotationList(products.products, packages.packages);
ok("rotation covers every product and package", list.length === products.products.length + packages.packages.length, String(list.length));
ok("rotation alternates kinds", list[0].kind === "product" && list[1].kind === "package");
const firstCycle = new Set(list.slice(0, list.length).map((e) => e.item.slug));
ok("no repeats inside one cycle", firstCycle.size === list.length);

console.log("\n== slots");
const at = (h, m) => ({ day: "2026-12-08", hh: h, mm: m, minutes: h * 60 + m, iso: "" });
ok("12:30 fires", dueSlot(at(12, 30), []) === "12:30");
ok("13:29 still fires the 12:30 slot", dueSlot(at(13, 29), []) === "12:30");
ok("13:31 fires nothing", dueSlot(at(13, 31), []) === null);
ok("20:45 fires the 20:30 slot", dueSlot(at(20, 45), []) === "20:30");
ok("a slot already sent does not fire again", dueSlot(at(12, 40), ["12:30"]) === null);

console.log("\n== policy");
const baseState = {
  version: 1,
  day: "2026-12-08",
  count: 0,
  adCount: 0,
  lastSentAt: null,
  slots: [],
  marketHash: "old",
  news: [],
  offers: [],
  rotation: 0,
};
const mk = (hash) => ({ type: "market", hash, factory: (l) => buildMarket(market, l) });

let r = planSends({ state: baseState, now: at(6, 5), candidates: [mk("new")] });
ok("market sends when the prices changed", r.messages.length === 1);

r = planSends({ state: baseState, now: at(6, 5), candidates: [mk("old")] });
ok("market is skipped when nothing changed", r.messages.length === 0, r.notes.join("; "));

r = planSends({
  state: { ...baseState, count: 4, adCount: 4 },
  now: at(12, 30),
  candidates: [{ type: "ad", slot: "12:30", rotationIndex: 0, factory: (l) => buildAd({ kind: "product", item: prod }, l) }],
});
ok("ad is skipped once the day is full", r.messages.length === 0, r.notes.join("; "));

r = planSends({
  state: { ...baseState, count: 2, adCount: 2 },
  now: at(12, 30),
  candidates: [{ type: "ad", slot: "12:30", rotationIndex: 0, factory: (l) => buildAd({ kind: "product", item: prod }, l) }],
});
ok("ad sends inside its slot", r.messages.length === 1);

r = planSends({
  state: { ...baseState, count: 1, adCount: 1 },
  now: at(23, 0),
  candidates: [{ type: "ad", slot: "manual", rotationIndex: 0, factory: (l) => buildAd({ kind: "product", item: prod }, l) }],
});
ok("no ads during quiet hours", r.messages.length === 0);

r = planSends({
  state: { ...baseState, count: 1, adCount: 1, lastSentAt: new Date("2026-12-08T10:20:00Z").toISOString() },
  now: at(12, 40), // 12:40 Cairo = 10:40Z, twenty minutes later
  candidates: [{ type: "ad", slot: "12:30", rotationIndex: 0, factory: (l) => buildAd({ kind: "product", item: prod }, l) }],
});
ok("ad respects the two hour gap", r.messages.length === 0, r.notes.join("; "));

r = planSends({
  state: { ...baseState, count: 3, adCount: 3 },
  now: at(12, 31),
  candidates: [{ type: "ad", slot: "12:30", rotationIndex: 0, factory: (l) => buildAd({ kind: "product", item: prod }, l) }],
});
ok("the midday ad no longer competes with the evening board", r.messages.length === 1, r.notes.join("; "));

r = planSends({
  state: { ...baseState, count: 2, adCount: 2 },
  now: at(12, 31),
  candidates: [{ type: "ad", slot: "12:30", rotationIndex: 0, factory: (l) => buildAd({ kind: "product", item: prod }, l) }],
});
ok("the midday ad still sends while two slots are left", r.messages.length === 1, r.notes.join("; "));

r = planSends({
  state: { ...baseState, count: 3, adCount: 3 },
  now: at(20, 31),
  candidates: [{ type: "ad", slot: "20:30", rotationIndex: 0, factory: (l) => buildAd({ kind: "product", item: prod }, l) }],
});
ok("the evening ad may take the last slot", r.messages.length === 1, r.notes.join("; "));

/* Offers spend ad slots, one per offer in the bundle. */
r = planSends({
  state: { ...baseState, adCount: 3 },
  now: at(12, 31),
  candidates: [
    {
      type: "offers",
      items: [{ factory: (l) => buildOfferVoucher(v, l) }, { factory: (l) => buildOfferVoucher(v, l) }],
      keys: ["a", "b"],
    },
  ],
});
ok(
  "two offers at once need two ad slots and do not fit in one",
  r.messages.length === 0 && r.notes.join("; ").includes("ads and offers"),
  r.notes.join("; "),
);

const newsCand = { type: "news", items: [news.items[0]], keys: ["k"], factory: (l) => buildNews([news.items[0]], l) };

r = planSends({
  state: { ...baseState, count: 4, adCount: 4, day: "2026-12-08" },
  now: at(6, 5),
  candidates: [mk("new"), newsCand],
});
ok("a day full of ads still sends the market board", r.messages.length === 1 && r.messages[0].type === "market", r.notes.join("; "));
ok("and the news is held by the gap, not by the ads", r.notes.join("; ").includes("90 minutes"), r.notes.join("; "));

r = planSends({
  state: { ...baseState, count: 2, adCount: 2, day: "2026-12-08" },
  now: at(6, 5),
  candidates: [mk("new"), newsCand],
});
ok("one send per run: market goes, news is held even with room in the day", r.messages.length === 1 && r.messages[0].type === "market", r.notes.join("; "));

r = planSends({
  state: { ...baseState, count: 1, day: "2026-12-08", lastSentAt: new Date("2026-12-08T04:05:00Z").toISOString() },
  now: at(9, 0), // 09:00 Cairo, nearly three hours after the 06:05 push
  candidates: [mk("new"), newsCand],
});
ok("the market still wins when it is the only thing changed", r.messages.length === 1 && r.messages[0].type === "market", r.notes.join("; "));

r = planSends({
  state: { ...baseState, count: 1, day: "2026-12-08", lastSentAt: new Date("2026-12-08T04:05:00Z").toISOString() },
  now: at(9, 0), // 09:00 Cairo, nearly three hours after the 06:05 push
  candidates: [mk("old"), newsCand], // the prices are unchanged this time
});
ok("the held news goes out on a later run with nothing else pending", r.messages.length === 1 && r.messages[0].type === "news", r.notes.join("; "));

r = planSends({
  state: { ...baseState, count: 0, day: "2026-12-08" },
  now: at(6, 5),
  candidates: [
    mk("new"),
    newsCand,
    { type: "ad", slot: "manual", rotationIndex: 0, factory: (l) => buildAd({ kind: "product", item: prod }, l) },
  ],
});
ok("three kinds waiting at once still sends exactly one", r.messages.length === 1 && r.messages[0].type === "market", r.notes.join("; "));

r = planSends({
  state: { ...baseState, count: 1, day: "2026-12-08", lastSentAt: new Date("2026-12-08T04:05:00Z").toISOString() },
  now: at(6, 20), // 06:20 Cairo, fifteen minutes after the market push
  candidates: [mk("new"), newsCand],
});
ok("the gap between two pushes in one morning still holds", r.messages.length === 0, r.notes.join("; "));

r = planSends({
  state: { ...baseState, count: 3, adCount: 3, day: "2026-12-08" },
  now: at(6, 5),
  candidates: [mk("new"), newsCand],
});
ok("three ads down, the board still goes and the news still waits", r.messages.length === 1 && r.messages[0].type === "market", r.notes.join("; "));

r = planSends({
  state: { ...baseState, count: 0, day: "2026-12-08" },
  now: at(23, 10),
  candidates: [mk("new"), newsCand],
});
ok("quiet hours hold market and news too", r.messages.length === 0, r.notes.join("; "));

r = planSends({
  state: { ...baseState, count: 1, day: "2026-12-08", lastSentAt: new Date("2026-12-08T04:20:00Z").toISOString() },
  now: at(6, 50), // 06:50 Cairo, thirty minutes after the 06:20 push
  candidates: [mk("new"), newsCand],
});
ok("the gap holds market and news too", r.messages.length === 0, r.notes.join("; "));

r = planSends({
  state: { ...baseState, count: 3, day: "2026-12-07", lastSentAt: new Date("2026-12-07T18:00:00Z").toISOString() },
  now: at(6, 5),
  candidates: [mk("new")],
});
ok("yesterday's last push does not block this morning", r.messages.length === 1 && r.state.count === 0 && r.state.adCount === 0, r.notes.join("; "));

r = planSends({ state: { ...baseState, day: "2026-12-07", count: 4, adCount: 4, slots: ["12:30"] }, now: at(6, 5), candidates: [mk("new")] });
ok("a new day resets the counters", r.state.count === 0 && r.state.adCount === 0 && r.state.slots.length === 0);

console.log("\n== articles");
const articleSlugs = fs
  .readdirSync(path.join(ROOT, "articles"), { withFileTypes: true })
  .filter((d) => d.isDirectory())
  .map((d) => d.name)
  .sort();
const pageOf = (slug, lang) =>
  fs.readFileSync(
    path.join(ROOT, lang === "en" ? "en/articles" : "articles", slug, "index.html"),
    "utf8",
  );

function articleRecord(slug) {
  const ar = parseArticlePage(pageOf(slug, "ar"), slug, "ar");
  const en = parseArticlePage(pageOf(slug, "en"), slug, "en");
  return {
    slug,
    date: ar.date,
    title_ar: ar.title,
    desc_ar: ar.description,
    hook_ar: ar.hook,
    url_ar: ar.url,
    title_en: en.title,
    desc_en: en.description,
    hook_en: en.hook,
    url_en: en.url,
  };
}

const firstSlug = "avian-influenza-h9n2-egypt";
const rec = articleRecord(firstSlug);
const artAr = buildArticle(rec, "ar");
const artEn = buildArticle(rec, "en");
console.log(`  AR article: ${artAr.title} | ${artAr.body}`);
console.log(`  EN article: ${artEn.title} | ${artEn.body}`);
ok("the page yields a title, a description, a url and a date",
  rec.title_ar.length > 10 && rec.desc_ar.length > 20 && rec.url_ar.includes(firstSlug) && /^\d{4}-\d{2}-\d{2}$/.test(rec.date),
  JSON.stringify(rec).slice(0, 200));
ok("the arabic message carries the article's own arabic title", artAr.title === rec.title_ar.slice(0, artAr.title.length).replace(/…$/, "") || artAr.title.startsWith(rec.title_ar.slice(0, 20)), artAr.title);
ok("the arabic message opens the arabic page", artAr.url.endsWith(`/articles/${firstSlug}/`), artAr.url);
ok("the english message carries the english title", artEn.title.startsWith(rec.title_en.slice(0, 20)), artEn.title);
ok("the english message opens the english page", artEn.url.endsWith(`/en/articles/${firstSlug}/`), artEn.url);
ok("an article is identified by its slug alone",
  articleKey({ slug: firstSlug, date: "2026-12-07", title_ar: "x" }) ===
    articleKey({ slug: firstSlug, date: "2027-01-01", title_ar: "rewritten" }));

/* The hook: one line written for the notification, and nothing else. */
ok(
  "every committed page carries a hook the sender can actually read",
  articleSlugs.every((slug) => {
    const a = parseArticlePage(pageOf(slug, "ar"), slug, "ar");
    const b = parseArticlePage(pageOf(slug, "en"), slug, "en");
    return a.hook.length > 5 && b.hook.length > 5;
  }),
  articleSlugs
    .filter((slug) => !parseArticlePage(pageOf(slug, "ar"), slug, "ar").hook)
    .join(", "),
);

const hooked = { ...rec, hook_ar: "عندك جمبورو في العنبر؟ المقال ده ليك", hook_en: "Gumboro in your house? This one is for you" };
const hookedAr = buildArticle(hooked, "ar");
const hookedEn = buildArticle(hooked, "en");
ok("the hook is the whole body", hookedAr.body === hooked.hook_ar, hookedAr.body);
ok("nothing is appended to the hook", hookedAr.body === "عندك جمبورو في العنبر؟ المقال ده ليك", hookedAr.body);
ok("each language gets its own hook", hookedEn.body === hooked.hook_en, hookedEn.body);
ok("the title is still the article's title", hookedAr.title.startsWith(rec.title_ar.slice(0, 20)), hookedAr.title);
const bare = buildArticle({ ...rec, hook_ar: "", hook_en: "" }, "ar");
ok("a page without a hook shows the title alone, not the description", bare.body === "", JSON.stringify(bare.body));
ok("the description is never used as the body", !bare.body.includes(rec.desc_ar.slice(0, 20)));

const hookPage = `<html><head><meta property="og:title" content="عنوان"><meta name="push-hook" content="عندك مشكلة؟ المقال ده ليك"></head></html>`;
const parsedHook = parseArticlePage(hookPage, "x", "ar");
ok("the page carries the hook in its own meta tag", parsedHook.hook === "عندك مشكلة؟ المقال ده ليك", parsedHook.hook);
ok("a page with no hook tag yields an empty hook", parseArticlePage("<html><head><title>t</title></head></html>", "y", "ar").hook === "");

const noHook = { ...rec, hook_ar: "", hook_en: "" };

const artCand = (list) => ({
  type: "article",
  items: list,
  keys: list.map(articleKey),
  factory: (l) => buildArticle(list[0], l),
});

r = planSends({ state: baseState, now: at(9, 0), candidates: [artCand([rec])] });
ok("an article sends while the day has room", r.messages.length === 1, r.notes.join("; "));

r = planSends({ state: { ...baseState, count: 4, adCount: 4 }, now: at(9, 0), candidates: [artCand([rec])] });
ok("a full day of ads does not hold an article", r.messages.length === 1, r.notes.join("; "));

r = planSends({ state: { ...baseState, count: 0 }, now: at(23, 30), candidates: [artCand([rec])] });
ok("quiet hours hold an article", r.messages.length === 0, r.notes.join("; "));

r = planSends({
  state: { ...baseState, count: 1, lastSentAt: new Date("2026-12-08T04:20:00Z").toISOString() },
  now: at(7, 0),
  candidates: [artCand([rec])],
});
ok("the ninety minute gap holds an article", r.messages.length === 0, r.notes.join("; "));

r = planSends({ state: { ...baseState, count: 2 }, now: at(9, 0), candidates: [artCand([])] });
ok("nothing fresh means no article message", r.messages.length === 0, r.notes.join("; "));

console.log("\n== install counting guard");
/* The browser file that writes the install count, run for real in a sandbox
   with the globals it expects. The positive case proves the sandbox is good
   enough for the code to reach the write at all; the other cases prove the
   guard stops it. */
const pushSource = fs.readFileSync(path.join(ROOT, "assets/js/push.js"), "utf8");
function runPush(opts) {
  const calls = [];
  const store = {};
  const sandbox = {
    console,
    JSON,
    Date,
    Math,
    Promise,
    Uint8Array,
    setTimeout: (fn) => { try { fn(); } catch (e) {} },
    requestIdleCallback: (fn) => { try { fn(); } catch (e) {} },
    crypto: { getRandomValues: (buf) => { for (let i = 0; i < buf.length; i++) buf[i] = i + 7; return buf; } },
    fetch: (url) => {
      calls.push(String(url));
      return Promise.resolve({ ok: true, json: () => Promise.resolve({}), text: () => Promise.resolve("") });
    },
    localStorage: {
      getItem: (k) => (k in store ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); },
      removeItem: (k) => { delete store[k]; },
    },
    location: {
      protocol: opts.protocol || "https:",
      search: opts.search || "",
      hostname: "orientcure.github.io",
      href: "https://orientcure.github.io/orientcure-site/",
    },
    matchMedia: (q) => ({ matches: !!opts.standalone, media: q, addEventListener: () => {}, addListener: () => {} }),
    isSecureContext: true,
    document: {
      currentScript: { src: "https://orientcure.github.io/orientcure-site/assets/js/push.js" },
      readyState: "complete",
      documentElement: { getAttribute: () => "ar", appendChild: () => {} },
      head: { appendChild: () => {} },
      body: { appendChild: () => {} },
      getElementById: () => null,
      querySelector: () => null,
      querySelectorAll: () => [],
      createElement: () => ({ style: {}, setAttribute: () => {}, appendChild: () => {}, addEventListener: () => {} }),
      addEventListener: () => {},
      removeEventListener: () => {},
    },
    OC_PUSH_CONFIG: { projectId: "p1", apiKey: "k1", vapid: "pub", collection: "subs", installs: "installs" },
  };
  sandbox.Notification = function () {};
  sandbox.Notification.permission = "default";
  sandbox.PushManager = function () {};
  sandbox.navigator = {
    userAgent: "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36",
    platform: "Linux x86_64",
    webdriver: !!opts.webdriver,
    serviceWorker: {
      register: () => Promise.resolve({}),
      getRegistration: () => Promise.resolve(null),
      addEventListener: () => {},
      ready: Promise.resolve({ pushManager: {} }),
    },
  };
  sandbox.window = sandbox;
  vm.runInNewContext(pushSource, sandbox, { timeout: 5000 });
  return calls.filter((u) => u.includes("/documents/installs"));
}

ok("an installed page on https writes one install record", runPush({ standalone: true }).length === 1);
ok("a browser tab is not counted", runPush({ standalone: false }).length === 0);
ok("an automated browser is not counted", runPush({ standalone: true, webdriver: true }).length === 0);
ok("a page not served over https is not counted", runPush({ standalone: true, protocol: "http:" }).length === 0);
ok("a page opened with ?ocverify=1 is not counted", runPush({ standalone: true, search: "?ocverify=1" }).length === 0);
ok("the query flag is matched only as a whole parameter", runPush({ standalone: true, search: "?ocverify=10" }).length === 1);

console.log("\n== end to end (dry, mock Firebase)");
const { publicKey, privateKey } = webpush.generateVAPIDKeys();

const mockSrc = `
import http from "node:http";
import fs from "node:fs";
const subs = [
  { id: "a".repeat(40), endpoint: "https://fcm.googleapis.com/fcm/send/one", p256dh: "p1", auth: "a1", lang: "ar", test: false },
  { id: "b".repeat(40), endpoint: "https://web.push.apple.com/two", p256dh: "p2", auth: "a2", lang: "en", test: true },
];
const server = http.createServer((req, res) => {
  if (req.url.startsWith("/v1/accounts:signInWithPassword")) {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ idToken: "test-token", localId: "uid1" }));
    return;
  }
  if (req.method === "GET" && req.url.startsWith("/fs/subs")) {
    if (req.headers.authorization !== "Bearer test-token") {
      res.writeHead(401); res.end("no token"); return;
    }
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({
      documents: subs.map((s) => ({
        name: "projects/p1/databases/(default)/documents/subs/" + s.id,
        fields: {
          endpoint: { stringValue: s.endpoint },
          p256dh: { stringValue: s.p256dh },
          auth: { stringValue: s.auth },
          lang: { stringValue: s.lang },
          test: { booleanValue: s.test },
        },
      })),
    }));
    return;
  }
  if (req.method === "DELETE") {
    fs.appendFileSync(process.argv[3], "x");
    res.writeHead(200); res.end("{}"); return;
  }
  res.writeHead(404); res.end("no");
});
server.listen(Number(process.argv[2]), "127.0.0.1", () => console.log("ready"));
`;

const mockPath = path.join(os.tmpdir(), `ocpush-mock-${process.pid}.mjs`);
const delLog = path.join(os.tmpdir(), `ocpush-del-${process.pid}.log`);
fs.writeFileSync(mockPath, mockSrc);
fs.writeFileSync(delLog, "");
const port = 18000 + (process.pid % 1000);
const mock = spawn(process.execPath, [mockPath, String(port), delLog], { stdio: ["ignore", "pipe", "inherit"] });
await new Promise((resolve, reject) => {
  const t = setTimeout(() => reject(new Error("mock server did not start")), 5000);
  mock.stdout.on("data", (b) => {
    if (b.toString().includes("ready")) {
      clearTimeout(t);
      resolve();
    }
  });
});

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ocpush-"));
fs.mkdirSync(path.join(tmp, "data"), { recursive: true });
fs.mkdirSync(path.join(tmp, "tools/push"), { recursive: true });
for (const f of ["products.json", "packages.json", "market-prices.json", "news.json", "vouchers.json"]) {
  fs.copyFileSync(path.join(ROOT, "data", f), path.join(tmp, "data", f));
}
for (const dir of ["articles", "en/articles"]) {
  fs.cpSync(path.join(ROOT, dir), path.join(tmp, dir), { recursive: true });
}
for (const f of ["send.mjs", "lib.mjs"]) {
  fs.copyFileSync(path.join(ROOT, "tools/push", f), path.join(tmp, "tools/push", f));
}
fs.writeFileSync(
  path.join(tmp, "data/push-state.json"),
  JSON.stringify({ ...baseState, marketHash: "", news: [], articles: [], day: "" }, null, 2),
);
fs.symlinkSync(path.join(ROOT, "node_modules"), path.join(tmp, "node_modules"));

/* The sender reads the clock, so the tests freeze it to a normal sending hour:
   09:00 Cairo today. Without this the suite passes in the afternoon and fails
   at night on quiet hours, which says nothing about the code. */
const TEST_NOW = new Date(Date.now() - (cairoNow().minutes - 9 * 60) * 60000);
ok("the frozen clock reads 09:00 Cairo", cairoNow(TEST_NOW).minutes === 9 * 60, cairoNow(TEST_NOW).minutes);

function run(env) {
  const out = path.join(tmp, "gh_out");
  fs.writeFileSync(out, "");
  const r = spawnSync(process.execPath, [path.join(tmp, "tools/push/send.mjs")], {
    cwd: tmp,
    env: {
      ...process.env,
      OC_FIREBASE: JSON.stringify({
        projectId: "p1",
        apiKey: "k1",
        senderEmail: "push-bot-7f3a91c2@orientcure.site",
        senderPassword: "pw",
      }),
      OC_FIRESTORE_BASE: `http://127.0.0.1:${port}/fs`,
      OC_IDENTITY_BASE: `http://127.0.0.1:${port}/v1`,
      VAPID_PUBLIC_KEY: publicKey,
      VAPID_PRIVATE_KEY: privateKey,
      VAPID_SUBJECT: "mailto:test@example.com",
      OC_DRY: "1",
      OC_NOW: TEST_NOW.toISOString(),
      GITHUB_OUTPUT: out,
      ...env,
    },
    encoding: "utf8",
  });
  return { code: r.status, out: (r.stdout || "") + (r.stderr || ""), gh: fs.readFileSync(out, "utf8") };
}

let e = run({ MODE: "market", CHANGED: "" });
console.log(e.out.split("\n").filter(Boolean).map((l) => "  | " + l).join("\n"));
ok("market run exits clean", e.code === 0, e.out.slice(0, 400));
ok("market run reaches both languages", (e.out.match(/\[dry\]/g) || []).length === 2, e.out);
ok("state written", e.gh.includes("changed=true"), e.gh);

const st = JSON.parse(fs.readFileSync(path.join(tmp, "data/push-state.json"), "utf8"));
ok("state remembers the market hash", st.marketHash === hashPrices(market), st.marketHash);
ok("state counts one push", st.count === 1, String(st.count));

e = run({ MODE: "market", CHANGED: "" });
ok("a second market run with no change sends nothing", !e.out.includes("[dry]") && e.out.includes("unchanged"), e.out);

e = run({ MODE: "test", CHANGED: "" });
ok("test mode only reaches the test device", (e.out.match(/\[dry\]/g) || []).length === 1, e.out);
ok("test mode does not move the counters", JSON.parse(fs.readFileSync(path.join(tmp, "data/push-state.json"), "utf8")).count === 1);

/* Two hours on, so the ninety minute gap has cleared. */
{
  const f = path.join(tmp, "data/push-state.json");
  const s2 = JSON.parse(fs.readFileSync(f, "utf8"));
  s2.lastSentAt = new Date(TEST_NOW.getTime() - 2 * 60 * 60 * 1000).toISOString();
  fs.writeFileSync(f, JSON.stringify(s2, null, 2) + "\n");
}
e = run({ MODE: "news", CHANGED: "" });
ok("news run sends once per language", (e.out.match(/\[dry\]/g) || []).length === 2, e.out);

e = run({ MODE: "offers", CHANGED: "" });
ok("offers run is quiet with no active voucher", e.out.includes("nothing to send"), e.out);


fs.writeFileSync(
  path.join(tmp, "data/push-state.json"),
  JSON.stringify({ ...baseState, marketHash: "", news: [], day: "" }, null, 2),
);
e = run({ MODE: "auto", CHANGED: "data/market-prices.json data/news.json" });
ok("a publish that changes two kinds sends only the first", (e.out.match(/\[dry\]/g) || []).length === 2, e.out);
ok("and holds the second for the next run", e.out.includes("news: under 90 minutes since the last push, held"), e.out);

/* --- articles, end to end, through the real sender --- */
const statePath = path.join(tmp, "data/push-state.json");
const writeSt = (patch) => {
  const cur = JSON.parse(fs.readFileSync(statePath, "utf8"));
  fs.writeFileSync(statePath, JSON.stringify({ ...cur, ...patch }, null, 2) + "\n");
};
const clearGap = () =>
  writeSt({ lastSentAt: new Date(TEST_NOW.getTime() - 2 * 60 * 60 * 1000).toISOString() });
const today = cairoNow(TEST_NOW).day;

/* An ad run spends one ad slot and leaves the total alone otherwise. */
writeSt({
  adCount: 0,
  count: 0,
  slots: [],
  lastSentAt: new Date(TEST_NOW.getTime() - 2 * 60 * 60 * 1000).toISOString(),
});
e = run({ MODE: "ad", CHANGED: "" });
ok("an ad run sends the ad", (e.out.match(/\[dry\]/g) || []).length === 2, e.out);
ok("and moves the ad counter by one", JSON.parse(fs.readFileSync(statePath, "utf8")).adCount === 1, fs.readFileSync(statePath, "utf8"));
ok("the run summary prints the two counters", e.out.includes("counters: 1 pushes today, 1 ads or offers among them, this run spent 1"), e.out);

const dated = articleSlugs
  .map((slug) => ({ slug, date: parseArticlePage(pageOf(slug, "ar"), slug, "ar").date }))
  .sort((x, y) => String(x.date).localeCompare(String(y.date)) || x.slug.localeCompare(y.slug));
const oldest = dated[0].slug;
const oldestAr = parseArticlePage(pageOf(oldest, "ar"), oldest, "ar").title;
const oldestEn = parseArticlePage(pageOf(oldest, "en"), oldest, "en").title;

writeSt({ articles: [], count: 0, slots: [], day: today });
clearGap();
e = run({ MODE: "articles", CHANGED: "" });
ok("an articles run sends one article, to both languages", (e.out.match(/\[dry\]/g) || []).length === 2, e.out);
ok("it is the oldest unpublished article", e.out.includes(oldestAr.slice(0, 20)) && e.out.includes(oldestEn.slice(0, 20)), e.out);
ok("the arabic subscriber gets the arabic title", new RegExp(`ar ${oldestAr.slice(0, 15).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`).test(e.out) || e.out.includes("ar " + oldestAr.slice(0, 15)), e.out);
ok("only the article that went out is marked as sent",
  JSON.parse(fs.readFileSync(statePath, "utf8")).articles.length === 1,
  JSON.stringify(JSON.parse(fs.readFileSync(statePath, "utf8")).articles));

/* Every page already sent: a rebuild must be silent. */
writeSt({ articles: articleSlugs.slice(), count: 1, day: today });
clearGap();
e = run({ MODE: "articles", CHANGED: "" });
ok("a rebuild with nothing new sends nothing", !e.out.includes("[dry]") && e.out.includes("nothing new"), e.out);

/* Same page, rewritten title: it is the same article and must not send again. */
const sentSlug = JSON.parse(fs.readFileSync(statePath, "utf8")).articles[0];
const sentPage = path.join(tmp, "articles", sentSlug, "index.html");
const original = fs.readFileSync(sentPage, "utf8");
fs.writeFileSync(
  sentPage,
  original.replace(
    /<meta property="og:title" content="[^"]*"/,
    '<meta property="og:title" content="عنوان متغير لاختبار إعادة الإرسال"',
  ),
);
writeSt({ articles: articleSlugs.slice(), count: 1, day: today });
clearGap();
e = run({ MODE: "articles", CHANGED: `articles/${sentSlug}/index.html` });
ok("a rewritten title on an already sent page never re-sends", !e.out.includes("[dry]"), e.out);
fs.writeFileSync(sentPage, original);

/* A genuinely new page. */
const fresh = articleSlugs.filter((x) => x !== firstSlug);
writeSt({ articles: fresh, count: 1, day: today });
clearGap();
e = run({ MODE: "articles", CHANGED: `articles/${firstSlug}/index.html` });
ok("a new article sends once", (e.out.match(/\[dry\]/g) || []).length === 2, e.out);
ok("the new article is the one that went out", e.out.includes(rec.title_ar.slice(0, 20)), e.out);
clearGap();
e = run({ MODE: "articles", CHANGED: "" });
ok("and it never sends again", !e.out.includes("[dry]"), e.out);

/* Ads filling the day must not hold an article: the ceiling is ads only. */
writeSt({ articles: fresh, count: 4, adCount: 4, day: today });
clearGap();
e = run({ MODE: "articles", CHANGED: "" });
ok("a day full of ads still sends the article", (e.out.match(/\[dry\]/g) || []).length === 2, e.out);

/* The gap still holds it, and a held article is not marked sent. */
writeSt({ articles: fresh, lastSentAt: TEST_NOW.toISOString() });
e = run({ MODE: "articles", CHANGED: "" });
ok("the gap holds an article instead of dropping it", !e.out.includes("[dry]") && e.out.includes("90 minutes"), e.out);
ok("a held article is not marked sent",
  JSON.parse(fs.readFileSync(statePath, "utf8")).articles.length === fresh.length,
  JSON.stringify(JSON.parse(fs.readFileSync(statePath, "utf8")).articles.length));

/* A page with no hook is held, not sent as a bare title. */
{
  const victim = "heat-stress-egypt-summer";
  const vPage = path.join(tmp, "articles", victim, "index.html");
  const vEn = path.join(tmp, "en/articles", victim, "index.html");
  const keepAr = fs.readFileSync(vPage, "utf8");
  const keepEn = fs.readFileSync(vEn, "utf8");
  fs.writeFileSync(vPage, keepAr.replace(/<meta name="push-hook"[^>]*>/, ""));
  fs.writeFileSync(vEn, keepEn.replace(/<meta name="push-hook"[^>]*>/, ""));
  writeSt({ articles: articleSlugs.filter((x) => x !== victim), count: 1, day: today });
  clearGap();
  e = run({ MODE: "articles", CHANGED: "" });
  ok("a page with no hook is held, not sent", (e.out.match(/\[dry\]/g) || []).length === 0, e.out);
  ok("the run says which page it held", e.out.includes("no hook, held") && e.out.includes(victim), e.out);
  ok("the held page is not marked sent",
    !JSON.parse(fs.readFileSync(statePath, "utf8")).articles.includes(victim),
    JSON.stringify(JSON.parse(fs.readFileSync(statePath, "utf8")).articles));
  fs.writeFileSync(vPage, keepAr);
  fs.writeFileSync(vEn, keepEn);
}

/* --- the two one-off article modes --- */
writeSt({ articles: undefined, count: 0, slots: [], day: today });
clearGap();
e = run({ MODE: "articles-baseline", CHANGED: "" });
const afterBaseline = JSON.parse(fs.readFileSync(statePath, "utf8"));
ok("the baseline run sends nothing", !e.out.includes("[dry]"), e.out);
ok("the baseline records every page that exists now",
  Array.isArray(afterBaseline.articles) && afterBaseline.articles.length === articleSlugs.length,
  JSON.stringify(afterBaseline.articles));
ok("the baseline is written back", e.gh.includes("changed=true"), e.gh);

const newest = articleSlugs
  .map((slug) => ({ slug, date: parseArticlePage(pageOf(slug, "ar"), slug, "ar").date }))
  .sort((x, y) => String(y.date).localeCompare(String(x.date)) || y.slug.localeCompare(x.slug))[0].slug;
const newestAr = parseArticlePage(pageOf(newest, "ar"), newest, "ar").title;
const before = fs.readFileSync(statePath, "utf8");
e = run({ MODE: "articles-proof", CHANGED: "" });
ok("the proof run sends the newest article to both languages",
  (e.out.match(/\[dry\]/g) || []).length === 2 && e.out.includes(newestAr.slice(0, 20)), e.out);
ok("the proof run changes no counters", fs.readFileSync(statePath, "utf8") === before, "state changed");

mock.kill();
fs.rmSync(tmp, { recursive: true, force: true });
fs.rmSync(mockPath, { force: true });
fs.rmSync(delLog, { force: true });

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
