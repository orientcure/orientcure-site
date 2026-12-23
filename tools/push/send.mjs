/* Orient Cure — sends the push notifications.
   Runs inside GitHub Actions. Reads the data files in this repo, decides what
   is due, reads the subscriber list from Firestore, and sends over Web Push.

   Environment:
     OC_FIREBASE        JSON: {projectId, apiKey, senderEmail, senderPassword, collection}
     VAPID_PUBLIC_KEY   key pair generated once with `web-push generate-vapid-keys`
     VAPID_PRIVATE_KEY
     VAPID_SUBJECT      mailto:...
     MODE               auto | test | market | news | offers | ad | articles
*/

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import {
  cairoNow,
  dueSlot,
  hashPrices,
  newsKey,
  rotationList,
  planSends,
  buildMarket,
  buildMarketNews,
  buildNews,
  buildAd,
  buildOfferVoucher,
  buildOfferProduct,
  buildArticle,
  articleKey,
  parseArticlePage,
  buildTest,
} from "./lib.mjs";
/* المفتاح بقى مقيّد بـHTTP referrer، والسيرفر مش بيبعت Referer لوحده.
   فبنبعته صريح بنفس دومين الموقع عشان الطلبات دي تفضل مقبولة. */
const REF = process.env.OC_REFERER || "https://orientcure.github.io/orientcure-site/";

const require = createRequire(import.meta.url);
const webpush = require("web-push");

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const STATE_PATH = path.join(ROOT, "data/push-state.json");
const readJson = (p) => JSON.parse(fs.readFileSync(path.join(ROOT, p), "utf8"));

/* The site's articles, read from the committed pages in both languages. */
function readArticles() {
  const out = [];
  let slugs = [];
  try {
    slugs = fs
      .readdirSync(path.join(ROOT, "articles"), { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name);
  } catch (e) {
    return out;
  }
  const read = (rel) => {
    try {
      return fs.readFileSync(path.join(ROOT, rel), "utf8");
    } catch (e) {
      return "";
    }
  };
  for (const slug of slugs) {
    const arHtml = read(`articles/${slug}/index.html`);
    if (!arHtml) continue;
    const ar = parseArticlePage(arHtml, slug, "ar");
    const enHtml = read(`en/articles/${slug}/index.html`);
    const en = enHtml ? parseArticlePage(enHtml, slug, "en") : null;
    out.push({
      slug,
      date: ar.date || (en && en.date) || "",
      title_ar: ar.title,
      desc_ar: ar.description,
      hook_ar: ar.hook,
      url_ar: ar.url,
      title_en: en ? en.title : "",
      desc_en: en ? en.description : "",
      hook_en: en ? en.hook : "",
      url_en: en ? en.url : "",
    });
  }
  return out;
}

const cfg = JSON.parse(process.env.OC_FIREBASE || "{}");
const MODE = (process.env.MODE || "auto").trim();
const state = fs.existsSync(STATE_PATH) ? JSON.parse(fs.readFileSync(STATE_PATH, "utf8")) : {};

const summary = [];
function note(line) {
  summary.push(line);
  console.log(line);
}

/* --------------------------------------------------------------- config */

for (const k of ["projectId", "apiKey", "senderEmail", "senderPassword"]) {
  if (!cfg[k]) {
    console.error(`missing OC_FIREBASE.${k}`);
    process.exit(1);
  }
}
cfg.collection = cfg.collection || "subs";
for (const k of ["VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY"]) {
  if (!process.env[k]) {
    console.error(`missing ${k}`);
    process.exit(1);
  }
}
webpush.setVapidDetails(
  process.env.VAPID_SUBJECT || "mailto:mostafa13mohamed98@gmail.com",
  process.env.VAPID_PUBLIC_KEY,
  process.env.VAPID_PRIVATE_KEY,
);

const FS =
  process.env.OC_FIRESTORE_BASE ||
  `https://firestore.googleapis.com/v1/projects/${cfg.projectId}/databases/(default)/documents`;
const IDENTITY =
  process.env.OC_IDENTITY_BASE || "https://identitytoolkit.googleapis.com/v1";
const DRY = process.env.OC_DRY === "1";

/* --------------------------------------------------------------- firestore */

async function signIn() {
  const r = await fetch(
    `${IDENTITY}/accounts:signInWithPassword?key=${cfg.apiKey}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json", Referer: REF },
      body: JSON.stringify({
        email: cfg.senderEmail,
        password: cfg.senderPassword,
        returnSecureToken: true,
      }),
    },
  );
  if (!r.ok) {
    const e = new Error(`firebase sign-in failed ${r.status}: ${await r.text()}`);
    e.status = r.status;
    throw e;
  }
  return (await r.json()).idToken;
}

/* جوجل بيرد 503/502 لحظيًا (حصل ١٥ ديسمبر). بنعيد تسجيل الدخول ٣ مرات
   بفاصل قصير بدل ما الجوب يفشل من أول مرة. */
const RETRY_STATUS = new Set([429, 500, 502, 503, 504]);
async function signInWithRetry(tries = 3) {
  let last = null;
  for (let i = 1; i <= tries; i++) {
    try {
      return await signIn();
    } catch (e) {
      last = e;
      const transient = RETRY_STATUS.has(e && e.status) || (e && e.name === "TypeError");
      if (!transient || i === tries) break;
      console.log(`push: تسجيل الدخول محاولة ${i} فشلت (${e.status || e.message}) — إعادة بعد ${i * 5} ثانية`);
      await new Promise((r) => setTimeout(r, i * 5000));
    }
  }
  throw last;
}

async function listSubscribers(token) {
  const out = [];
  let pageToken = "";
  for (let page = 0; page < 20; page++) {
    const url =
      `${FS}/${cfg.collection}?pageSize=300` +
      (pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : "");
    const r = await fetch(url, { headers: { Authorization: `Bearer ${token}`, Referer: REF } });
    if (!r.ok) throw new Error(`firestore list failed ${r.status}: ${await r.text()}`);
    const j = await r.json();
    for (const doc of j.documents || []) {
      const f = doc.fields || {};
      const str = (k) => (f[k] && f[k].stringValue) || "";
      out.push({
        id: doc.name.split("/").pop(),
        endpoint: str("endpoint"),
        p256dh: str("p256dh"),
        auth: str("auth"),
        lang: str("lang") === "en" ? "en" : "ar",
        test: !!(f.test && f.test.booleanValue === true),
      });
    }
    if (!j.nextPageToken) break;
    pageToken = j.nextPageToken;
  }
  return out;
}

async function deleteDoc(token, id) {
  await fetch(`${FS}/${cfg.collection}/${id}`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${token}`, Referer: REF },
  }).catch(() => {});
}

/* ------------------------------------------------------------------ send */

async function sendJobs(jobs, subscribers, token) {
  const stats = { sent: 0, gone: 0, failed: 0, invalid: 0 };
  for (const job of jobs) {
    const cache = new Map();
    const payload = (lang) => {
      if (!cache.has(lang)) cache.set(lang, job.factory(lang));
      return cache.get(lang);
    };
    /* The run log used to carry only the title, so a questioned figure could
       not be audited from the run itself. One line with the body fixes that. */
    try {
      const p0 = payload("ar");
      note(`payload: ${p0.title} | ${String(p0.body).replace(/\s*\n\s*/g, " / ")}`);
    } catch (e) {}
    let ok = 0;
    for (const sub of subscribers) {
      if (!sub.endpoint || !sub.p256dh || !sub.auth) {
        stats.invalid++;
        continue;
      }
      const p = payload(sub.lang);
      const body = JSON.stringify({
        title: p.title,
        body: p.body,
        url: p.url,
        tag: p.tag,
        icon: p.icon,
        dir: sub.lang === "en" ? "ltr" : "rtl",
        lang: sub.lang,
      });
      const opts = { TTL: p.ttl || 43200, urgency: "normal" };
      if (p.topic) opts.topic = p.topic;
      const target = { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } };
      if (DRY) {
        console.log(`[dry] ${sub.lang} ${p.title} | ${p.body}`);
        ok++;
        stats.sent++;
        continue;
      }
      try {
        await webpush.sendNotification(target, body, opts);
        ok++;
        stats.sent++;
      } catch (err) {
        const code = err && err.statusCode;
        if (code === 404 || code === 410) {
          stats.gone++;
          /* Which endpoint died and with which code: without this the run only
             said "1 dropped as gone" and the code could not be read back. */
          console.log(`gone ${String(sub.endpoint).slice(0, 24)} (${code})`);
          await deleteDoc(token, sub.id);
        } else if (code === 429 || code >= 500) {
          await new Promise((r) => setTimeout(r, 1500));
          try {
            await webpush.sendNotification(target, body, opts);
            ok++;
            stats.sent++;
          } catch (e2) {
            stats.failed++;
            console.log(`retry failed (${code} then ${e2 && e2.statusCode})`);
          }
        } else {
          stats.failed++;
          console.log(`send failed (${code}) ${err && err.message}`);
        }
      }
    }
    note(`"${payload("ar").title}" -> ${ok} subscribers`);
  }
  return stats;
}

/* ----------------------------------------------------------------- state */

function writeState(st) {
  const text = JSON.stringify(st, null, 2) + "\n";
  const before = fs.existsSync(STATE_PATH) ? fs.readFileSync(STATE_PATH, "utf8") : "";
  const changed = text !== before;
  if (changed) fs.writeFileSync(STATE_PATH, text);
  if (process.env.GITHUB_OUTPUT) {
    fs.appendFileSync(process.env.GITHUB_OUTPUT, `changed=${changed ? "true" : "false"}\n`);
  }
}

function finish() {
  if (process.env.GITHUB_STEP_SUMMARY) {
    fs.appendFileSync(
      process.env.GITHUB_STEP_SUMMARY,
      "### Push run\n\n" + summary.map((s) => `- ${s}`).join("\n") + "\n",
    );
  }
  process.exit(0);
}

/* ------------------------------------------------------------------ data */

const cache = {};
function load(name) {
  if (!(name in cache)) cache[name] = readJson(`data/${name}`);
  return cache[name];
}
function activeOffer(p) {
  const o = p && p.offer;
  if (!o || !o.type) return false;
  if (o.ends) {
    const end = new Date(o.ends + "T23:59:59");
    if (!isNaN(end) && end < new Date()) return false;
  }
  return true;
}

/* OC_NOW exists for the tests: they freeze the clock to a normal sending hour
   instead of depending on the time of day the suite happens to run. Actions
   never sets it. */
const now = cairoNow(process.env.OC_NOW ? new Date(process.env.OC_NOW) : undefined);
const today =
  state.day === now.day ? state : { ...state, day: now.day, count: 0, adCount: 0, slots: [] };

/* ------------------------------------------------------------- main flow */

const token = await signInWithRetry();

if (MODE === "test") {
  const all = await listSubscribers(token);
  const testers = all.filter((s) => s.test);
  note(`test run: ${testers.length} test device(s) of ${all.length} subscribers`);
  const stats = await sendJobs([{ factory: buildTest }], testers, token);
  note(`done: ${stats.sent} sent, ${stats.failed} failed`);
  finish();
}

/* One-off: send the newest article now, to every subscriber, without touching
   the counters. Used once to show a real article notification before the
   automatic path is switched on. */
if (MODE === "articles-proof") {
  const newest = readArticles().sort(
    (x, y) => String(y.date).localeCompare(String(x.date)) || y.slug.localeCompare(x.slug),
  )[0];
  if (!newest) {
    note("articles proof: no article pages found");
    finish();
  }
  const everyone = await listSubscribers(token);
  note(`articles proof: "${newest.slug}" to ${everyone.length} subscriber(s)`);
  const stats = await sendJobs([{ factory: (lang) => buildArticle(newest, lang) }], everyone, token);
  note(`done: ${stats.sent} sent, ${stats.gone} dropped as gone, ${stats.failed} failed`);
  finish();
}

/* One-off: record every article that exists now as already sent, without
   sending anything, so switching the automatic path on does not push the back
   catalogue to customers. */
if (MODE === "articles-baseline") {
  const keys = readArticles().map(articleKey).sort();
  note(`articles baseline: ${keys.length} page(s) recorded as already sent`);
  writeState({ ...today, articles: keys });
  finish();
}

/* Every kind is considered on every automatic run. What decides whether one
   actually goes is the state file: the price hash, the news keys, the offer
   keys, the article slugs. Gating the kinds on the changed files instead meant
   a message held for the gap could only be picked up by another push to that
   same file, so with a push and no later push it was lost. */
const wantMarket = MODE === "market" || MODE === "auto";
const wantNews = MODE === "news" || MODE === "auto";
const wantOffers = MODE === "offers" || MODE === "auto";
/* تنبيهات المقالات موقوفة لحد ما صاحب الموقع يقول "ابعت". نشر مقال مش
   المفروض يصحّي قايمة العملاء لوحده. MODE=articles هو الإذن الصريح: شغّله
   من صفحة Actions لما تحب المقال يتبعت. الافتراضي في auto: موقوف. */
const ARTICLES_GO = MODE === "articles";
const wantArticles = ARTICLES_GO;

if (MODE === "auto") {
  const seenAuto = new Set(today.articles || []);
  const waiting = readArticles().filter((a) => !seenAuto.has(articleKey(a)));
  if (waiting.length) {
    note(
      `article: ${waiting.length} held (notifications paused until an explicit go): ` +
        waiting.map((a) => a.slug).join(", "),
    );
  }
}

const candidates = [];

/* The board and the news often arrive in one publish. Sent as two pushes, the
   90 minute gap puts the second one 19:40-20:00 and leaves the 20:30 ad a
   minute of window. Merged into one notification, the evening is a single push
   and the ad slot gets its room back. Approved by Mostafa, Dec 17, 2026. */
const market = wantMarket ? load("market-prices.json") : null;
const marketHash = market ? hashPrices(market) : "";
const freshNews = wantNews
  ? (load("news.json").items || []).filter((it) => !new Set(today.news || []).has(newsKey(it)))
  : [];
const marketDue = !!market && marketHash !== (today.marketHash || "");
const newsDue = freshNews.length > 0;

if (marketDue && newsDue) {
  candidates.push({
    type: "marketnews",
    hash: marketHash,
    keys: freshNews.map(newsKey),
    factory: (lang) => buildMarketNews(market, freshNews, lang),
  });
} else {
  if (wantMarket) {
    candidates.push({
      type: "market",
      hash: marketHash,
      factory: (lang) => buildMarket(market, lang),
    });
  }
  if (wantNews) {
    candidates.push({
      type: "news",
      items: freshNews,
      keys: freshNews.map(newsKey),
      factory: (lang) => buildNews(freshNews, lang),
    });
  }
}

if (wantOffers) {
  const items = [];
  const keys = [];
  const seen = today.offers || [];
  for (const v of load("vouchers.json").vouchers || []) {
    if (!v.active) continue;
    const key = `v:${v.code}:${v.starts || ""}:${v.ends || ""}`;
    if (seen.includes(key)) continue;
    keys.push(key);
    items.push({ factory: (lang) => buildOfferVoucher(v, lang) });
  }
  for (const p of load("products.json").products || []) {
    if (!activeOffer(p)) continue;
    const o = p.offer;
    const key = `o:${p.slug}:${o.type}:${o.value || (o.packs || []).join("_")}:${o.ends || ""}`;
    if (seen.includes(key)) continue;
    keys.push(key);
    items.push({ factory: (lang) => buildOfferProduct(p, lang) });
  }
  /* One offer per run at most: several offers going live together must not
     arrive as a burst. The rest stay unseen and go out on later runs. */
  if (items.length) candidates.push({ type: "offers", items: [items[0]], keys: [keys[0]] });
}

if (wantArticles) {
  const seen = new Set(today.articles || []);
  const fresh = readArticles()
    .filter((a) => !seen.has(articleKey(a)))
    .sort((x, y) => String(x.date).localeCompare(String(y.date)) || x.slug.localeCompare(y.slug));
  /* A page without a hook is held, not sent: a bare title is exactly what these
     notifications are not for. It stays unseen, so it goes out once a hook
     lands on the page instead of being lost. */
  const ready = fresh.filter((a) => (a.hook_ar || "").trim() && (a.hook_en || "").trim());
  const blocked = fresh.filter((a) => !ready.includes(a));
  if (blocked.length) {
    note(
      `article: ${blocked.length} page(s) with no hook, held: ` +
        blocked.map((a) => a.slug).join(", "),
    );
  }
  /* One article per run, oldest first, so a batch of new pages arrives in the
     order it was published and the rest wait for the next run. */
  const next = ready[0];
  candidates.push({
    type: "article",
    items: next ? [next] : [],
    keys: next ? [articleKey(next)] : [],
    factory: (lang) => buildArticle(next, lang),
  });
}

/* The ad is the only thing that can be skipped, so it is added last. */
if (MODE === "ad" || MODE === "auto") {
  const slot = dueSlot(now, today.slots || []);
  if (slot || MODE === "ad") {
    const list = rotationList(load("products.json").products || [], load("packages.json").packages || []);
    const idx = (Number(today.rotation) || 0) % list.length;
    const entry = list[idx];
    candidates.push({
      type: "ad",
      slot: slot || "manual",
      rotationIndex: idx,
      factory: (lang) => buildAd(entry, lang),
    });
  }
}

const { messages, state: nextState, notes } = planSends({ state: today, now, candidates });
for (const n of notes) note(n);

if (!messages.length) {
  note("nothing to send this run");
  writeState(nextState);
  finish();
}

const jobs = [];
let adJobs = 0;
for (const m of messages) {
  if (m.type === "offers") {
    for (const item of m.items) jobs.push({ factory: item.factory });
    adJobs += m.items.length;
  } else {
    jobs.push({ factory: m.factory });
    if (m.type === "ad") adJobs += 1;
  }
}

const subscribers = await listSubscribers(token);
note(`subscribers on the list: ${subscribers.length}`);

const stats = await sendJobs(jobs, subscribers, token);
note(`done: ${stats.sent} sent, ${stats.gone} dropped as gone, ${stats.failed} failed`);

for (const m of messages) {
  if (m.type === "market") nextState.marketHash = m.hash;
  if (m.type === "marketnews") {
    nextState.marketHash = m.hash;
    nextState.news = [...(today.news || []), ...(m.keys || [])].slice(-50);
  }
  if (m.type === "news") nextState.news = [...(today.news || []), ...(m.keys || [])].slice(-50);
  if (m.type === "offers") nextState.offers = [...(today.offers || []), ...(m.keys || [])].slice(-50);
  if (m.type === "article")
    nextState.articles = [...(today.articles || []), ...(m.keys || [])].slice(-200);
  if (m.type === "ad") {
    nextState.rotation = (Number(m.rotationIndex) || 0) + 1;
    if (m.slot && m.slot !== "manual") nextState.slots = [...(nextState.slots || []), m.slot];
    else
      note(
        "ad: sent on a manual dispatch outside its slot window, so no slot marker was written; it still counted against the daily cap",
      );
  }
}
nextState.count = (Number(today.count) || 0) + jobs.length;
nextState.adCount = (Number(today.adCount) || 0) + adJobs;
/* The two counters, printed in the run summary so the split is visible in the
   run itself and not only in the state file: everything that went out today,
   how much of that was ads and offers, and what this run spent. */
note(
  `counters: ${nextState.count} pushes today, ${nextState.adCount} ads or offers among them, this run spent ${adJobs}`,
);
nextState.lastSentAt = new Date().toISOString();

writeState(nextState);
finish();
