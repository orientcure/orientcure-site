/* Orient Cure — market share card.
   Renders assets/img/market/card-ar.png and card-en.png from
   data/market-prices.json. Those two files are the og:image of /market/ and
   /en/market/, so whatever anyone sees when the board is shared on WhatsApp
   comes from here. Left to a hand render they went stale and previewed
   yesterday's prices.
   Run: node tools/market/card.mjs          (needs a local Chrome, see CHROME_BIN)
        node tools/market/card.mjs --check  (exit 1 if the cards do not match the data) */

import { readFileSync, writeFileSync, existsSync, mkdirSync, rmSync } from "node:fs";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const DATA = join(ROOT, "data", "market-prices.json");
const OUT = join(ROOT, "assets", "img", "market");
const STAMP = join(OUT, "card-stamp.json");
const FONT = join(ROOT, "assets", "fonts", "alexandria-arabic.woff2");
const CHECK = process.argv.includes("--check");

const AR_MONTHS = ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو",
  "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"];
const EN_MONTHS = ["January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December"];

const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g,
  (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

/* updated_at arrives as a Cairo wall time ("2026-12-07T18:07:00+02:00").
   Read its own digits and never touch the machine clock or a timezone, so a
   runner in UTC writes exactly the bytes a laptop in Cairo writes. */
const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/;
function stampText(value, lang) {
  const raw = String(value || "").trim();
  const m = ISO_RE.exec(raw);
  if (!m) return raw;
  const [, y, mo, d, h, mi] = m;
  const months = lang === "ar" ? AR_MONTHS : EN_MONTHS;
  const day = String(Number(d));
  const month = months[Number(mo) - 1] || mo;
  if (h == null) return lang === "ar" ? `${day} ${month} ${y}` : `${day} ${month} ${y}`;
  const hour24 = Number(h);
  const hour = hour24 % 12 || 12;
  const mins = String(mi).padStart(2, "0");
  if (lang === "ar") return `${day} ${month} ${y}، ${hour}:${mins} ${hour24 < 12 ? "ص" : "م"}`;
  return `${day} ${month} ${y}, ${hour}:${mins} ${hour24 < 12 ? "AM" : "PM"}`;
}

const SHORT = {
  "جنيه / طبق": "ج/طبق", "جنيه / كجم": "ج/كجم", "جنيه / كتكوت": "ج/كتكوت", "جنيه / طن": "ج/طن",
  "EGP / tray": "EGP/tray", "EGP / kg": "EGP/kg", "EGP / chick": "EGP/chick", "EGP / ton": "EGP/ton",
};

const TEXT = {
  ar: {
    title: "بورصة الدواجن اليوم",
    read: "آخر قراءة",
    ind: "أسعار استرشادية",
    url: "orientcure.github.io/orientcure-site/market/",
    none: "لم يتم التحديث",
  },
  en: {
    title: "Poultry market board",
    read: "Last read",
    ind: "Indicative prices",
    url: "orientcure.github.io/orientcure-site/en/market/",
    none: "Not updated",
  },
};

/* Same eleven rows and the same four-column grid the page's own card draws. */
function cardHtml(d, lang) {
  const t = TEXT[lang];
  const rtl = lang === "ar";
  const rows = [];
  for (const tab of d.tabs || []) {
    for (const r of (tab.rows || []).filter((row) => row.card === true)) {
      const unit = SHORT[tab[lang === "ar" ? "unit_ar" : "unit_en"]] || tab[lang === "ar" ? "unit_ar" : "unit_en"] || "";
      const price = r.price == null || r.price === ""
        ? t.none
        : String(r.price).replace(/ - /g, "\u2013").replace(/ /g, "");
      const consumer = r.consumer ? String(r.consumer).replace(/ - /g, "\u2013").replace(/ /g, "") : "";
      rows.push({ name: r[lang] || r.en || r.ar || "", price, unit, consumer });
    }
  }
  const cells = rows.slice(0, 12).map((r) =>
    `<div class="c"><span class="n">${esc(r.name)}</span>` +
    `<span class="rw"><span class="p">${esc(r.price)}</span><span class="uu">${esc(r.unit)}</span></span>` +
    (r.consumer ? `<span class="cw">${esc(lang === "ar" ? "للمستهلك" : "shop")} ${esc(r.consumer)}</span>` : "") +
    `</div>`
  ).join("");
  return `<!doctype html><html dir="${rtl ? "rtl" : "ltr"}" lang="${lang}"><meta charset="utf-8">
<style>
@font-face{font-family:Alex;src:url("file://${FONT}") format("woff2");font-weight:400 800}
html,body{margin:0;width:1200px;height:630px;overflow:hidden}
body{font-family:Alex,"Noto Sans Arabic",sans-serif;background:linear-gradient(135deg,#07501c 0%,#04380f 55%,#021f09 100%);color:#fff;padding:44px 56px;box-sizing:border-box;position:relative}
.blob{position:absolute;inset-inline-end:-90px;top:-110px;width:430px;height:430px;border-radius:50%;background:rgba(255,255,255,.06)}
h1{margin:0;font-size:50px;font-weight:800;line-height:1.2}
.sub{margin:6px 0 0;font-size:25px;font-weight:600;color:#9fe8ad}
.grid{display:grid;grid-template-columns:repeat(4,1fr);gap:18px 22px;margin-top:20px;position:relative}
.c{display:flex;flex-direction:column;gap:2px}
.rw{display:flex;align-items:baseline;gap:7px;white-space:nowrap}
.n{font-size:21px;font-weight:500;color:#d7ecd0}
.p{font-size:27px;font-weight:800;letter-spacing:.5px;direction:ltr;unicode-bidi:isolate}
html[dir=rtl] .p{text-align:right}
.uu{font-size:16px;font-weight:500;color:#9fe8ad;white-space:nowrap}
.cw{font-size:17px;font-weight:600;color:#9fe8ad;white-space:nowrap;direction:ltr;unicode-bidi:isolate}
html[dir=rtl] .cw{direction:rtl}
.foot{position:absolute;left:56px;right:56px;bottom:30px;display:flex;justify-content:space-between;align-items:center;
  border-top:1px solid rgba(255,255,255,.16);padding-top:14px;font-size:23px;font-weight:600}
.u{color:#ff8f86;direction:ltr;unicode-bidi:isolate} .b{color:#d7ecd0}
</style>
<div class="blob"></div>
<h1>${esc(t.title)}</h1>
<p class="sub">${esc(t.read)}: ${esc(stampText(d.updated_at, lang))}</p>
<div class="grid">${cells}</div>
<div class="foot"><span class="u">${esc(t.url)}</span><span class="b">${esc(t.ind)} · Orient Cure</span></div>
</html>`;
}

function findChrome() {
  if (process.env.CHROME_BIN) return process.env.CHROME_BIN;
  const names = ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "chrome"];
  for (const n of names) {
    try {
      const p = execFileSync("sh", ["-c", `command -v ${n}`], { encoding: "utf8" }).trim();
      if (p) return p;
    } catch { /* try the next one */ }
  }
  for (const p of ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"]) {
    if (existsSync(p)) return p;
  }
  return null;
}

const sha = (buf) => createHash("sha256").update(buf).digest("hex");

function main() {
  const d = JSON.parse(readFileSync(DATA, "utf8"));
  const files = { ar: join(OUT, "card-ar.png"), en: join(OUT, "card-en.png") };

  if (CHECK) {
    const problems = [];
    let stamp = null;
    try { stamp = JSON.parse(readFileSync(STAMP, "utf8")); } catch { /* reported below */ }
    if (!stamp) {
      problems.push("assets/img/market/card-stamp.json is missing; run node tools/market/card.mjs");
    } else {
      if (stamp.updated_at !== d.updated_at) {
        problems.push(`the cards were rendered from ${stamp.updated_at || "(no stamp)"} but the data says ${d.updated_at}`);
      }
      for (const lang of ["ar", "en"]) {
        const f = files[lang];
        const rec = stamp.cards && stamp.cards[lang];
        const rel = `assets/img/market/card-${lang}.png`;
        if (!existsSync(f)) { problems.push(`${rel} is missing`); continue; }
        const got = sha(readFileSync(f));
        if (!rec || rec.sha256 !== got) problems.push(`${rel} does not match the stamp; it was not written by the generator`);
      }
    }
    if (problems.length) {
      console.error("Market share cards are out of date:");
      for (const p of problems) console.error("  - " + p);
      console.error("Run: node tools/market/card.mjs");
      process.exit(1);
    }
    console.log("Market share cards match data/market-prices.json");
    return;
  }

  const chrome = findChrome();
  if (!chrome) {
    console.error("No Chrome found. Set CHROME_BIN to the browser binary and run again.");
    process.exit(2);
  }
  mkdirSync(OUT, { recursive: true });
  const work = join(tmpdir(), "oc-market-card");
  mkdirSync(work, { recursive: true });
  const cards = {};
  for (const lang of ["ar", "en"]) {
    const html = join(work, `card-${lang}.html`);
    writeFileSync(html, cardHtml(d, lang), "utf8");
    const tmpPng = join(work, `card-${lang}.png`);
    rmSync(tmpPng, { force: true });
    execFileSync(chrome, ["--headless=new", "--no-sandbox", "--disable-gpu", "--hide-scrollbars",
      "--force-device-scale-factor=1", "--window-size=1200,630", "--virtual-time-budget=4000",
      `--screenshot=${tmpPng}`, `file://${html}`], { stdio: "ignore" });
    if (!existsSync(tmpPng)) {
      console.error(`Chrome did not write ${tmpPng}`);
      process.exit(3);
    }
    const buf = readFileSync(tmpPng);
    writeFileSync(files[lang], buf);
    cards[lang] = { file: `assets/img/market/card-${lang}.png`, bytes: buf.length, sha256: sha(buf) };
    console.log(`wrote assets/img/market/card-${lang}.png (${buf.length} bytes)`);
  }
  writeFileSync(STAMP, JSON.stringify({
    note: "Written by tools/market/card.mjs from data/market-prices.json. Do not edit by hand.",
    updated_at: d.updated_at,
    source: "data/market-prices.json",
    cards,
  }, null, 2) + "\n", "utf8");
  console.log("wrote assets/img/market/card-stamp.json");
}

main();
