/* Orient Cure — market board snapshot.
   Rebuilds the static board inside market/index.html from data/market-prices.json,
   so the no-JS / fetch-failed fallback can never drift from the data.
   Run: node tools/market/snapshot.mjs   (add --check to fail if it is out of date) */

import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const PAGE = join(ROOT, "market", "index.html");
const DATA = join(ROOT, "data", "market-prices.json");
const SITE_JS = join(ROOT, "assets", "js", "site.js");

const AR_DIGITS = ["٠", "١", "٢", "٣", "٤", "٥", "٦", "٧", "٨", "٩"];
const AR_MONTHS = ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو",
  "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"];

const ar = (n) => String(n).replace(/[0-9]/g, (d) => AR_DIGITS[Number(d)]);
const pad2 = (n) => (n < 10 ? "0" + n : String(n));
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g,
  (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

/* Dates arrive as a calendar date ("2026-12-07"), a Cairo wall time with no
   offset ("2026-12-07T18:07:00") or a full instant ("2026-12-07T18:07:00+02:00").
   Format them in Africa/Cairo explicitly, never with the machine's own clock, so a
   CI runner in UTC writes exactly the same bytes as a laptop in Cairo. */
const CAIRO_TZ = "Africa/Cairo";
const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::\d{2})?(?:\.\d+)?(Z|[+-]\d{2}:?\d{2})?)?$/;
const CAIRO_PARTS = new Intl.DateTimeFormat("en-GB", {
  timeZone: CAIRO_TZ, year: "numeric", month: "numeric", day: "numeric",
  hour: "2-digit", minute: "2-digit", hour12: false,
});

function cairoParts(value) {
  const raw = String(value || "").trim();
  if (!raw) return null;
  const m = ISO_RE.exec(raw);
  if (!m) return { text: raw };
  const [, y, mo, d, h, mi, off] = m;
  if (h == null) return { y: Number(y), mo: Number(mo), d: Number(d), hasTime: false };
  if (!off) {
    /* Cairo wall time as written: read the digits, involve no clock at all. */
    return { y: Number(y), mo: Number(mo), d: Number(d), h: Number(h), mi: Number(mi), hasTime: true };
  }
  const inst = new Date(raw);
  if (isNaN(inst.getTime())) return { text: raw };
  const parts = {};
  for (const part of CAIRO_PARTS.formatToParts(inst)) parts[part.type] = part.value;
  return {
    y: Number(parts.year), mo: Number(parts.month), d: Number(parts.day),
    h: Number(parts.hour) % 24, mi: Number(parts.minute), hasTime: true,
  };
}

/* Same shape the browser prints: "٧ ديسمبر ٢٠٢٦" for a date,
   "٧ ديسمبر ٢٠٢٦، ٠٦:٠٧ م" when the value carries a time. */
function formatWhen(value) {
  const p = cairoParts(value);
  if (!p) return "";
  if (p.text != null) return p.text;
  const date = `${ar(p.d)} ${AR_MONTHS[p.mo - 1]} ${ar(p.y)}`;
  if (!p.hasTime) return date;
  const h12 = p.h % 12 === 0 ? 12 : p.h % 12;
  return `${date}، ${ar(pad2(h12))}:${ar(pad2(p.mi))} ${p.h < 12 ? "ص" : "م"}`;
}

function formatDay(value) {
  const p = cairoParts(value);
  if (!p) return "";
  if (p.text != null) return p.text;
  return `${ar(p.d)} ${AR_MONTHS[p.mo - 1]} ${ar(p.y)}`;
}

/* Tab icons come from site.js so the snapshot and the live repaint stay identical. */
function tabIcons() {
  const src = readFileSync(SITE_JS, "utf8");
  const m = src.match(/var TAB_ICONS = (\{[\s\S]*?\});/);
  if (!m) throw new Error("TAB_ICONS not found in site.js");
  return JSON.parse(m[1]);
}
const tabIcon = (icons, id) => icons[id]
  ? '<svg class="oc-i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + icons[id] + "</svg>"
  : "";

function rowHtml(row, unit) {
  const price = row.price
    ? '<span class="oc-board__price"><bdi dir="ltr">' + esc(row.price) + "</bdi></span>"
    : '<span class="oc-board__price oc-board__price--none">لم يتم التحديث</span>';
  const avg = row.avg === true ? '<span class="oc-board__avg">متوسط أسعار السوق</span>' : "";
  const when = formatDay(row.published_at);
  const date = when ? '<div class="oc-board__date">' + esc(when) + "</div>" : "";
  return '<div class="oc-board__row"><div><div class="oc-board__name">' + esc(row.ar) +
    '</div><div class="oc-board__unit">' + esc(unit) + "</div>" + date + "</div>" +
    '<div class="oc-board__val">' + price + avg + "</div></div>";
}

function boardHtml(data, icons) {
  const tabs = data.tabs.map((tab, i) =>
    '<button class="oc-tab" type="button" role="tab" id="oc-tab-' + tab.id +
    '" aria-controls="oc-panel-' + tab.id + '" aria-selected="' + (i === 0) +
    '" tabindex="' + (i === 0 ? 0 : -1) + '">' + tabIcon(icons, tab.id) + esc(tab.label_ar) + "</button>"
  ).join("");
  const stamp = '<span class="oc-board__stamp"><span class="oc-board__dot' +
    (data.updated_at ? "" : " oc-board__dot--stale") + '" aria-hidden="true"></span>آخر تحديث: ' +
    '<span dir="auto">' + esc(formatWhen(data.updated_at)) + "</span></span>";
  const panels = data.tabs.map((tab, i) =>
    '<div class="oc-board__panel' + (i === 0 ? " is-active" : "") + '" role="tabpanel" id="oc-panel-' +
    tab.id + '" aria-labelledby="oc-tab-' + tab.id + '"' + (i === 0 ? "" : " hidden") + ">" +
    tab.rows.map((r) => rowHtml(r, tab.unit_ar)).join("") + "</div>"
  ).join("");
  return '<div class="oc-board" data-board>\n' +
    '  <div class="oc-board__bar">\n' +
    '    <div class="oc-tabs" role="tablist" aria-label="فئات بورصة الدواجن">' + tabs + "</div>\n" +
    "    " + stamp + "\n" +
    "  </div>\n" +
    "  " + panels + "\n" +
    "</div>";
}

/* Replace the board element (and only it) with freshly generated markup. */
function rebuild(html, data, icons) {
  const start = html.indexOf('<div class="oc-board" data-board>');
  if (start === -1) throw new Error("market board not found in market/index.html");
  let i = start, depth = 0, end = -1;
  const re = /<div\b|<\/div>/g;
  re.lastIndex = start;
  let m;
  while ((m = re.exec(html))) {
    depth += m[0] === "</div>" ? -1 : 1;
    if (depth === 0) { end = m.index + m[0].length; break; }
  }
  if (end === -1) throw new Error("market board end not found");
  return html.slice(0, start) + boardHtml(data, icons) + html.slice(end);
}

const data = JSON.parse(readFileSync(DATA, "utf8"));
const icons = tabIcons();
const before = readFileSync(PAGE, "utf8");
const after = rebuild(before, data, icons);

if (process.argv.includes("--check")) {
  if (after !== before) {
    console.error("market/index.html snapshot is out of date — run: node tools/market/snapshot.mjs");
    process.exit(1);
  }
  console.log("market snapshot up to date (" + data.updated_at + ")");
} else {
  if (after !== before) writeFileSync(PAGE, after);
  console.log((after === before ? "unchanged" : "written") + " — market snapshot " + data.updated_at);
}
