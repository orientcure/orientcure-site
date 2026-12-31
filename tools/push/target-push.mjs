/* Orient Cure — تنبيهات المندوبين (تارجت).
   بيشتغل من GitHub Actions كل 10 دقايق ويبعت:
     · رسالة صباح يومية السبت–الخميس الساعة 9:00
     · تقرير أسبوعي الخميس 9:00 بالليل
     · تقرير شهري أول يوم في الشهر 9:00
   مفيش أي رسالة يوم الجمعة، ومفيش رسالة بين 10 بالليل و6 الصبح.
   الحالة بتتخزن في target/data/push-state.json عشان مفيش رسالة تتكرر.

   Environment: OC_FIREBASE, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT
   Test: node tools/push/target-push.mjs --dry 2026-12-11T09:00  (وقت القاهرة)
*/
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import webpush from "web-push";
import { leftWord, fillLine, pickLine, markLine, flavourFor, ymd } from "./lines.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const STATE = path.join(ROOT, "target/data/push-state.json");
const TARGETS = path.join(ROOT, "target/data/targets.json");
const TZ = "Africa/Cairo";

const argv = process.argv.slice(2);
const DRY = argv.includes("--dry");
const FAKE = (argv.find((a) => /^\d{4}-\d\d-\d\dT\d\d:\d\d/.test(a)) || "").trim() || null;

/* ---------- الوقت في القاهرة ---------- */
function cairoParts(d) {
  const f = new Intl.DateTimeFormat("en-GB", {
    timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", weekday: "short", hour12: false,
  });
  const p = {};
  for (const part of f.formatToParts(d)) p[part.type] = part.value;
  const WD = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  return {
    y: +p.year, m: +p.month, d: +p.day, h: +p.hour % 24, min: +p.minute,
    wd: WD[p.weekday],
  };
}

/* كل نوع رسالة ليه ميعاد، وبيقعد مستحق لحد الميعاد اللي بعده عشان الجوب
   المتأخر مايضيّعش الرسالة. push-state هو اللي بيمنع إنها تتبعت مرتين. */
function dueKinds(p, state) {
  const out = [];
  if (p.h >= 22 || p.h < 6) return out;             /* هدوء 22:00–06:00 */
  /* جدولة GitHub بتتأخر: الجوب اللي مكتوب له 9:00 بيشتغل 9:05 أو 11:00 أو
     بعد كده. فالنافذة مش أول 10 دقايق: الرسالة مستحقة من ميعادها لحد الميعاد
     اللي بعده، وpush-state هو اللي بيمنع التكرار. */
  const day = `${p.y}-${String(p.m).padStart(2, "0")}-${String(p.d).padStart(2, "0")}`;
  const month = `${p.y}-${String(p.m).padStart(2, "0")}`;
  /* تقرير الإدارة بيطلع آخر يوم في الشهر 9:00 بالليل، حتى لو اليوم ده جمعة:
     ده تقرير للإدارة مش رسالة تحفيزية للمندوبين. */
  if (p.h === 21 && p.d === daysInMonth(p.y, p.m) && state.mgrreport !== month) out.push("mgrreport");
  /* تقرير الشهر بيطلع أول الشهر 9–13، حتى لو أول الشهر يوم جمعة: زي تقرير
     الإدارة، ده تقرير مش رسالة تحفيزية للمندوبين. */
  if (p.h >= 9 && p.h < 13 && p.d === 1 && state.monthly !== month) out.push("monthly");
  if (p.wd === 5) return out;                       /* الجمعة: مفيش رسائل مناديب */
  /* التقارير الأول، عشان لو تقرير طلع في نفس ساعة موعد تحفيز، الموعد يعرف
     ويسيب مكانه للتقرير بدل ما الجهاز ياخد رسالتين ورا بعض. */
  if (p.h === 21 && p.wd === 4 && state.weekly !== day) out.push("weekly");
  for (const sl of SLOTS) if (p.h >= sl.from && p.h < sl.to && state[sl.id] !== day) out.push(sl.id);
  return out;
}
function daysInMonth(y, m) { return new Date(Date.UTC(y, m, 0)).getUTCDate(); }

/* ---------- مواعيد الرسائل ----------
   أربع رسائل في اليوم، وكل واحدة ليها علمها في push-state (daily/daily2/
   daily3/daily4). نافذة كل موعد بتقعد لحد الموعد اللي بعده، فالجوب اللي
   يتأخر بيبعت الرسالة متأخرة بدل ما تضيع، والعلم بيمنع التكرار. */
const SLOTS = [
  { id: "daily",  from: 9,  to: 13, fam: "morning", head: "صباح الخير." },
  { id: "daily2", from: 13, to: 17, fam: "midday",  head: "نهارك سعيد." },
  { id: "daily3", from: 17, to: 21, fam: "evening", head: "مساء الخير." },
  { id: "daily4", from: 21, to: 22, fam: "night",   head: "تصبح على خير." },
];
const SLOT_IDS = SLOTS.map((s) => s.id);
const slotOf = (kind) => SLOTS.find((s) => s.id === kind) || null;

/* ---------- محتوى الرسائل ---------- */
/* سطور التحفيز في tools/push/lines.mjs: ٣٦ سطر على تلات نكهات، ومعاها
   قواعد التوزيع (الصبح غير العصر، مفيش تكرار في الأسبوع، والحالة في
   push-state). الاختبار في tools/push/lines-test.mjs. */

function loadTargets() {
  try { return JSON.parse(fs.readFileSync(TARGETS, "utf8")); } catch (e) { return null; }
}
function loadEntries() {
  try { return JSON.parse(fs.readFileSync(path.join(ROOT, "target/data/entries.json"), "utf8")); } catch (e) { return null; }
}

/* نسبة الأسبوع لكل منطقة، من آخر ملف متزامن. لو مفيش أرقام بنبعت رسالة
   تحفيزية من غير أرقام — مبنخترعش رقم. */
function regionLines(cfg) {
  const entries = loadEntries();
  const lines = {};
  if (!entries || !entries.regions) return lines;
  const weeks = Object.keys(entries.regions).reduce((mx, rid) => {
    const ks = Object.keys(entries.regions[rid] || {}).map(Number);
    return Math.max(mx, ...(ks.length ? ks : [0]));
  }, 0);
  const wk = weeks || 1;
  for (const rid of Object.keys(entries.regions)) {
    const rec = entries.regions[rid][String(wk)] || {};
    const q = Object.keys(rec.q || {}).reduce((s, k) => s + (Number(rec.q[k]) || 0), 0);
    const region = (cfg && cfg.regions || []).find((r) => r.id === rid);
    if (!region) continue;
    const rt = (cfg && cfg.targets && cfg.targets[rid]) || {};
    const tot = Object.keys(rt).reduce((s, pid) => s + (Number(rt[pid]) || 0), 0);
    const weekTarget = tot / 52;
    if (!weekTarget) continue;
    const pct = Math.round((q / weekTarget) * 100);
    lines[rid] = { pct, q: Math.round(q * 10) / 10, left: Math.round(Math.max(0, weekTarget - q) * 10) / 10 };
  }
  return lines;
}

/* نسبة الأسبوع من Firestore مباشرة. الملف المحلي target/data/entries.json
   مش موجود أصلًا، فكانت أرقام المناديب عمرها ما وصلتهم. الحساب هنا نفس حساب
   التطبيق في لوحة الإدارة بالحرف: مجموع كميات الأسبوع لمنتجات التارجت بس،
   على تارجت الأسبوع (تارجت السنة / 52)، والأسبوع من currentWeekFrom. */
function regionLinesFS(cfg, months, p) {
  const out = {};
  const m = monthIndexOf(Date.UTC(p.y, p.m - 1, p.d));
  for (const r of cfg.regions || []) {
    const rt = (cfg.targets && cfg.targets[r.id]) || {};
    const pids = Object.keys(rt);
    if (!pids.length) continue;
    const tot = pids.reduce((s, pid) => s + (Number(rt[pid]) || 0), 0);
    const monthTarget = tot / 12;
    if (!monthTarget) continue;
    const rec = ((months && months[r.id]) || [])[m] || { qty: {}, money: 0 };
    const q = pids.reduce((s, pid) => s + (Number(rec.qty[pid]) || 0), 0);
    out[r.id] = {
      m,
      pct: Math.round((q / monthTarget) * 100),
      q: Math.round(q * 10) / 10,
      left: Math.round(Math.max(0, monthTarget - q) * 10) / 10,
    };
  }
  return out;
}

/* جهاز صفحة المدير، وجهاز لسه مسجلش منطقته: مفيش أرقام منطقة، ومفيش كلام
   عن البونص ولا الراتب. تحفيز بس. */
function noRegionDevice(rid) { return !rid || rid === "manager" || rid === "any"; }

function body(kind, p, cfg, lines, rid, dev) {
  const st = noRegionDevice(rid) ? null : lines[rid];
  const slot = slotOf(kind);
  const head = kind === "weekly" ? "تقرير الأسبوع" : kind === "monthly" ? "تقرير الشهر" : slot ? slot.head : "صباح الخير";
  const bits = [head];
  if (st) {
    /* الرقم مرة واحدة في اليوم (رسالة الصبح) عشان مايتكررش أربع مرات. */
    if (kind === "daily") bits.push(`${mLabel(st.m)}: ${st.pct}% من التارجت، فاضل ${st.left} وحدة.`);
    if (kind === "weekly") bits.push(`قفلت الأسبوع على ${st.pct}% من التارجت${st.pct < 100 ? ` · فاضل ${st.left} وحدة` : " · كده تمام"}.`);
    if (kind === "monthly") bits.push(`الشهر بدأ. أسبوعك ${st.pct}% من تارجت الأسبوع.`);
  }
  /* سطر التحفيز لكل الأجهزة. جهاز المندوب بياخد الرقم اللي فاضله هو، وجهاز
     صفحة المدير بياخد كلام من غير أي رقم. */
  let line = null;
  if (slot) {
    const day = ymd(p);
    const word = st ? leftWord(st.pct) : null;
    line = pickLine({ dev, day, kind, word, state, slot: slot.fam, flavour: kind === "daily" ? flavourFor({ dev, day, kind, word }) : null });
    bits.push(fillLine(line, word) + ".");
  }
  /* تذكير البونص مرة واحدة في اليوم (رسالة الصبح). الشريحة بالأرقام في شريط
     البونص جوه التطبيق، لأن الراتب والبونص مشفرين بكود كل منطقة. */
  if (!noRegionDevice(rid) && kind === "daily") {
    bits.push("افتكر البونص: كل ما التحصيل يزيد، الشريحة اللي بعدها بتبقى أقرب. افتح التطبيق وشوف فاضل كام على شريط البونص.");
  }
  return { title: "تارجت أورينت كيور", body: bits.join(" "), tag: `target-${kind}`, line, figures: !!st };
}

/* رسالة تحفيزية بتتبعت يدوي لما المدير يطلبها. نفس قاعدة الجلسة: جهاز
   المندوب بياخد تذكير البونص، وجهاز صفحة المدير تحفيز بس. */
function manualBody(p, cfg, lines, rid, dev) {
  const st = noRegionDevice(rid) ? null : lines[rid];
  const day = ymd(p);
  const word = st ? leftWord(st.pct) : null;
  const line = pickLine({ dev, day, kind: "manual", word, state, flavour: flavourFor({ dev, day, kind: "manual", word }) });
  const bits = ["رسالة من أورينت كيور:", fillLine(line, word) + "."];
  if (st) bits.push(`${mLabel(st.m)}: ${st.pct}% من التارجت، فاضل ${st.left} وحدة.`);
  if (!noRegionDevice(rid)) {
    bits.push("افتكر البونص: كل ما التحصيل يزيد، الشريحة اللي بعدها بتبقى أقرب. افتح التطبيق وشوف فاضل كام على شريط البونص.");
  }
  return { title: "تارجت أورينت كيور", body: bits.join(" "), tag: "target-manual", line };
}

/* ---------- تقرير آخر الشهر (للإدارة) ----------
   نفس حساب التطبيق بالحرف: السنة المالية من 1 ديسمبر، والأسبوع بيتحسب على
   الشهر اللي نصه فيه، وتارجت الشهر = تارجت السنة / 12. */
const DAY = 86400000;
const MONTHS = ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"];
function periodStart() { return Date.UTC(2026, 11, 1); }
function monthIndexOf(ts) {
  const d = new Date(ts), s = new Date(periodStart());
  const diff = (d.getUTCFullYear() - s.getUTCFullYear()) * 12 + (d.getUTCMonth() - s.getUTCMonth());
  return Math.min(11, Math.max(0, diff));
}
function monthOfWeek(w) { return monthIndexOf(periodStart() + (w - 1) * 7 * DAY + 3 * DAY); }
function mLabel(i) {
  const s = new Date(periodStart());
  const d = new Date(Date.UTC(s.getUTCFullYear(), s.getUTCMonth() + i, 1));
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}
function moneyText(n) { return `${Math.round(Number(n) || 0).toLocaleString("en-US")} جنيه`; }
function pctText(part, whole) {
  if (!whole || whole <= 0) return "—";
  const p = (part / whole) * 100;
  if (p <= 0) return "0%";
  if (p < 0.1) return "أقل من 0.1%";
  if (p < 10) return `${Math.round(p * 10) / 10}%`;
  return `${Math.round(p)}%`;
}
const ALT = 0.5;   /* النص لتر = نص وحدة، زي التطبيق */

async function listAll(token, coll) {
  const out = [];
  let pageToken = "";
  for (let g = 0; g < 20; g++) {
    const url = `${FS}/${coll}?pageSize=300${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ""}`;
    const r = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
    if (r.status === 404) break;
    if (!r.ok) throw new Error(`list ${coll} failed ${r.status}`);
    const j = await r.json();
    for (const d of j.documents || []) out.push(d);
    if (!j.nextPageToken) break;
    pageToken = j.nextPageToken;
  }
  return out;
}

/* أرقام كل منطقة من Firestore: كمية ومبلغ لكل شهر، وتارجت المنطقة من مستندها. */
/* كميات ومحصّل كل أسبوع لكل منطقة، بتتجمّع مع regionStats. */
let WEEKS = {};
let ENTRY_STAT = { total: 0, matched: 0 };
async function regionStats(token) {
  const reps = await listAll(token, "reps");
  const regionOf = {};
  for (const d of reps) {
    const id = String(d.name || "").split("/").pop();
    const f = d.fields || {};
    regionOf[id] = (f.region && f.region.stringValue) || "";
  }
  const entries = await listAll(token, "entries");
  const months = {};
  WEEKS = {};
  ENTRY_STAT = { total: entries.length, matched: 0 };
  for (const d of entries) {
    const f = d.fields || {};
    const k = (f.k && f.k.stringValue) || "";
    const rid = regionOf[k];
    if (!rid) continue;
    ENTRY_STAT.matched++;
    const w = Number((f.week && f.week.integerValue) || 0);
    if (!w || w < 1 || w > 52) continue;
    const m = monthOfWeek(w);
    if (!months[rid]) {
      months[rid] = [];
      for (let i = 0; i < 12; i++) months[rid].push({ qty: {}, money: 0 });
    }
    const arr = months[rid];
    const qf = (f.q && f.q.mapValue && f.q.mapValue.fields) || {};
    for (const pid of Object.keys(qf)) {
      const val = Number(qf[pid].integerValue || 0);
      if (pid.slice(-4) === ":alt") {
        const base = pid.slice(0, -4);
        arr[m].qty[base] = (arr[m].qty[base] || 0) + val * ALT;
      } else {
        arr[m].qty[pid] = (arr[m].qty[pid] || 0) + val;
      }
    }
    arr[m].money += Number((f.c && f.c.integerValue) || 0);
    if (!WEEKS[rid]) WEEKS[rid] = {};
    if (!WEEKS[rid][w]) WEEKS[rid][w] = { qty: {}, money: 0 };
    const wk = WEEKS[rid][w];
    for (const pid of Object.keys(qf)) {
      const val = Number(qf[pid].integerValue || 0);
      if (pid.slice(-4) === ":alt") {
        const base = pid.slice(0, -4);
        wk.qty[base] = (wk.qty[base] || 0) + val * ALT;
      } else {
        wk.qty[pid] = (wk.qty[pid] || 0) + val;
      }
    }
    wk.money += Number((f.c && f.c.integerValue) || 0);
  }
  return months;
}

/* الأسبوع اللي نصه في الشهر m — نفس قاعدة التطبيق. لو الشهر جاري والأسبوع
   الحالي نصه فيه بناخده، وإلا آخر أسبوع نصه في الشهر. */
function currentWeekFrom(p) {
  const t = Date.UTC(p.y, p.m - 1, p.d);
  return Math.min(52, Math.max(1, Math.floor((t - periodStart()) / DAY / 7) + 1));
}
function weekOfMonth(m) {
  const cw = currentWeekFrom(p);
  if (monthOfWeek(cw) === m) return cw;
  for (let w = 52; w >= 1; w--) if (monthOfWeek(w) === m) return w;
  return 1;
}

function regionFigures(cfg, months, rid, m) {
  const arr = months[rid] || Array.from({ length: 12 }, () => ({ qty: {}, money: 0 }));
  const tg = (cfg.targets && cfg.targets[rid]) || {};
  const col = (cfg.collection && cfg.collection[rid]) || { month: 0, year: 0 };
  const total = Object.keys(tg).reduce((s, pid) => s + (Number(tg[pid]) || 0), 0);
  const monthT = total / 12;
  const sumQ = (mm) => Object.keys(arr[mm].qty).reduce((s, pid) => s + arr[mm].qty[pid], 0);
  const qM = sumQ(m);
  let qY = 0, cY = 0;
  for (let i = 0; i <= m; i++) { qY += sumQ(i); cY += arr[i].money; }
  return { arr, tg, total, monthT, qM, qY, cM: arr[m].money, cY, col };
}

/* نص واحد لكل منطقة، جاهز للواتساب، بنفس أرقام شاشة التقرير في اللوحة. */
function regionReportText(cfg, months, rid, m) {
  const region = (cfg.regions || []).find((r) => r.id === rid) || { name: rid };
  const f = regionFigures(cfg, months, rid, m);
  const r1 = (n) => Math.round(Number(n) * 10) / 10;
  const L = [];
  L.push(`تقرير ${region.name} — ${mLabel(m)}`);
  L.push(`مبيعات الشهر: ${pctText(f.qM, f.monthT)} (${r1(f.qM)} من ${r1(f.monthT)} وحدة)`);
  L.push(`مبيعات من أول السنة: ${pctText(f.qY, f.total)} (${r1(f.qY)} من ${f.total} وحدة)`);
  L.push(`تحصيل الشهر: ${pctText(f.cM, f.col.month)} (${moneyText(f.cM)} من ${moneyText(f.col.month)})`);
  L.push(`تحصيل من أول السنة: ${pctText(f.cY, f.col.year)} (${moneyText(f.cY)} من ${moneyText(f.col.year)})`);
  const rows = [];
  for (const pid of Object.keys(f.tg)) {
    const ty = Number(f.tg[pid]) || 0;
    if (!(ty > 0)) continue;
    const tm = ty / 12;
    const sm = f.arr[m].qty[pid] || 0;
    let sy = 0;
    for (let i = 0; i <= m; i++) sy += f.arr[i].qty[pid] || 0;
    const p = (cfg.products || []).find((x) => x.id === pid);
    rows.push(`· ${p ? p.name : pid}: ${r1(sm)} من ${r1(tm)} (${pctText(sm, tm)} الشهر) · السنة ${r1(sy)} من ${ty} (${pctText(sy, ty)})`);
  }
  if (rows.length) { L.push(""); L.push("المنتجات:"); L.push(...rows); }
  return L.join("\n");
}

function companyReportText(cfg, months, m, company) {
  const cT = company.targets || {};
  const total = Object.keys(cT).reduce((s, pid) => s + (Number(cT[pid]) || 0), 0);
  let qM = 0, qY = 0, cM = 0, cY = 0;
  for (const rid of Object.keys(months)) {
    const f = regionFigures(cfg, months, rid, m);
    qM += f.qM; qY += f.qY; cM += f.cM; cY += f.cY;
  }
  const r1 = (n) => Math.round(Number(n) * 10) / 10;
  const L = [];
  L.push(`تقرير الشركة — ${mLabel(m)}`);
  L.push(`مبيعات الشهر: ${pctText(qM, total / 12)} (${r1(qM)} من ${r1(total / 12)} وحدة)`);
  L.push(`مبيعات من أول السنة: ${pctText(qY, total)} (${r1(qY)} من ${total} وحدة)`);
  L.push(`تحصيل الشهر: ${pctText(cM, company.collectionMonth)} (${moneyText(cM)} من ${moneyText(company.collectionMonth)})`);
  L.push(`تحصيل من أول السنة: ${pctText(cY, company.collectionYear)} (${moneyText(cY)} من ${moneyText(company.collectionYear)})`);
  L.push("");
  L.push("المناطق:");
  for (const r of cfg.regions || []) {
    const f = regionFigures(cfg, months, r.id, m);
    L.push(`· ${r.name}: ${pctText(f.qM, f.monthT)} مبيعات الشهر · ${pctText(f.cM, f.col.month)} تحصيل الشهر`);
  }
  return L.join("\n");
}

/* ---------- Firestore ---------- */
let cfgFS = {};
try { cfgFS = JSON.parse(process.env.OC_FIREBASE || "{}"); } catch (e) { cfgFS = {}; }
/* OC_FS_BASE بيخلّي السكربت يقدر يتجرب على Firestore وهمي محلي. */
const FS = process.env.OC_FS_BASE
  || (cfgFS.projectId
    ? `https://firestore.googleapis.com/v1/projects/${cfgFS.projectId}/databases/(default)/documents`
    : "");
const IDENTITY = process.env.OC_IDENTITY_BASE || "https://identitytoolkit.googleapis.com/v1";

/* مفتاح Firebase على الويب مقيّد بالدومين، فالسيرفر لازم يبعت Referer
   بتاع الموقع نفسه، وإلا Identity Toolkit بيرد Permission denied. */
const SITE_ORIGIN = "https://target-orientcure.surge.sh";
async function signIn() {
  const r = await fetch(`${IDENTITY}/accounts:signInWithPassword?key=${cfgFS.apiKey}`, {
    method: "POST", headers: { "Content-Type": "application/json", Referer: SITE_ORIGIN + "/", Origin: SITE_ORIGIN },
    body: JSON.stringify({ email: cfgFS.senderEmail, password: cfgFS.senderPassword, returnSecureToken: true }),
  });
  if (!r.ok) {
    const e = new Error(`sign-in failed ${r.status}: ${await r.text()}`);
    e.status = r.status;
    throw e;
  }
  return (await r.json()).idToken;
}

/* جوجل بيرد 503/502/500 لحظيًا (حصل ١٥ ديسمبر ٥ العصر ووقف الإرسال).
   بنعيد المحاولة على أخطاء السيرفر والشبكة بس، ٣ مرات بفاصل قصير.
   أخطاء المصادقة الحقيقية (400/401/403) مابتتكررش. */
const RETRY_STATUS = new Set([429, 500, 502, 503, 504]);
async function withRetry(label, fn, tries = 3) {
  let last = null;
  for (let i = 1; i <= tries; i++) {
    try {
      return await fn();
    } catch (e) {
      last = e;
      const code = e && e.status;
      const transient = RETRY_STATUS.has(code) || (e && e.name === "TypeError");
      if (!transient || i === tries) break;
      console.log(`target-push: ${label} محاولة ${i} فشلت (${code || e.message}) — إعادة بعد ${i * 5} ثانية`);
      await new Promise((r) => setTimeout(r, i * 5000));
    }
  }
  throw last;
}
async function listSubs(token) {
  const out = [];
  let pageToken = "";
  for (let g = 0; g < 20; g++) {
    const url = `${FS}/target-subs?pageSize=300${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ""}`;
    const r = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
    if (r.status === 404) return out;
    if (!r.ok) throw new Error(`list target-subs failed ${r.status}: ${await r.text()}`);
    const j = await r.json();
    for (const doc of j.documents || []) {
      const f = doc.fields || {};
      const sub = f.sub && f.sub.mapValue && f.sub.mapValue.fields;
      if (!sub || !sub.endpoint || !sub.endpoint.stringValue) continue;
      out.push({
        id: doc.name.split("/").pop(),
        region: (f.region && f.region.stringValue) || "",
        created: (f.created && (f.created.timestampValue || f.created.stringValue)) || "",
        v: (f.v && f.v.integerValue) || "",
        fields: Object.keys(f).join(","),
        sub: {
          endpoint: sub.endpoint.stringValue,
          keys: {
            p256dh: (sub.keys && sub.keys.mapValue.fields.p256dh.stringValue) || "",
            auth: (sub.keys && sub.keys.mapValue.fields.auth.stringValue) || "",
          },
        },
      });
    }
    if (!j.nextPageToken) break;
    pageToken = j.nextPageToken;
  }
  return out;
}
/* المناطق اللي الإدارة بتضيفها من التطبيق بتتخزن في Firestore. بنقراها هنا
   وبنحطها فوق اللي في الملف، عشان منطقة جديدة توصلها الرسائل من غير نشر. */
async function mergeRegionsFromFS(token, target) {
  if (!FS) return;
  /* الملف العام مابقاش فيه مناطق ولا تارجت، فالمصدر الوحيد بقى Firestore. */
  const C = target || cfg;
  C.regions = C.regions || [];
  C.targets = C.targets || {};
  C.collection = C.collection || {};
  const docs = [];
  let pageToken = "";
  for (let g = 0; g < 10; g++) {
    const url = `${FS}/regions?pageSize=300${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ""}`;
    const r = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
    if (r.status === 404) break;
    if (!r.ok) throw new Error(`list regions failed ${r.status}: ${await r.text()}`);
    const j = await r.json();
    for (const d of j.documents || []) docs.push(d);
    if (!j.nextPageToken) break;
    pageToken = j.nextPageToken;
  }
  for (const d of docs) {
    const id = String(d.name || "").split("/").pop();
    const f = d.fields || {};
    const name = (f.name && f.name.stringValue) || "";
    if (!id || !name) continue;
    if (!C.regions.some((x) => x.id === id)) {
      C.regions.push({ id, name, sheet: (f.sheet && f.sheet.stringValue) || "" });
    }
    const tf = (f.targets && f.targets.mapValue && f.targets.mapValue.fields) || {};
    C.targets = C.targets || {};
    C.collection = C.collection || {};
    const cm = Number((f.collectionMonth && f.collectionMonth.integerValue) || 0);
    const cy = Number((f.collectionYear && f.collectionYear.integerValue) || 0) || cm * 12;
    C.collection[id] = { month: cm, year: cy };
    C.targets[id] = {};
    for (const pid of Object.keys(tf)) {
      const n = Number(tf[pid].integerValue || 0);
      if (n > 0) C.targets[id][pid] = n;
    }
  }
}

async function dropSub(token, id) {
  await fetch(`${FS}/target-subs/${id}`, { method: "DELETE", headers: { Authorization: `Bearer ${token}` } });
}

/* ---------- التشغيل ---------- */
const now = FAKE ? new Date(`${FAKE}:00+02:00`) : new Date();
const p = cairoParts(now);
const dayKey = ymd(p);
const monthStamp = `${p.y}-${String(p.m).padStart(2, "0")}`;
let state = { daily: "", daily2: "", daily3: "", daily4: "", weekly: "", monthly: "", mgrreport: "", lines: {} };
try { state = Object.assign(state, JSON.parse(fs.readFileSync(STATE, "utf8"))); } catch (e) {}
const kinds = dueKinds(p, state);

console.log(`target-push: القاهرة ${p.y}-${p.m}-${p.d} ${p.h}:${String(p.min).padStart(2, "0")} · يوم ${p.wd} · مستحق: ${kinds.join(",") || "مفيش"}`);

/* --preview: بيطبع نص الصبح ونص العصر لجهاز مندوب وجهاز مدير من غير Firestore
   ومن غير أي إرسال. عشان صاحب الشغل يشوف الكلام قبل ما يوصل لحد.
   node tools/push/target-push.mjs --preview */
if (argv.includes("--preview")) {
  const cfgP = loadTargets() || {};
  const rid = (cfgP.regions && cfgP.regions[0] && cfgP.regions[0].id) || "preview";
  const demo = {};
  demo[rid] = { m: 0, pct: 60, left: 12.5 };
  const pv = { y: 2026, m: 12, d: 12, h: 9, wd: 6 };
  for (const [dev, rg] of [["demo-rep", rid], ["demo-manager", "manager"]]) {
    for (const k of SLOT_IDS) {
      const b = body(k, pv, cfgP, demo, rg, dev);
      console.log(`\n[${k} · ${rg} · ${b.line ? b.line.id : "-"}]\n${b.body}`);
    }
  }
  process.exit(0);
}

/* رسالة يدوية: ملف target/data/manual-send.json فيه id. بتتبعت مرة واحدة،
   والـid بيتحفظ في push-state عشان مفيش تكرار، ومابتلمسش علم اليومية. */
let manual = null;
try {
  const m = JSON.parse(fs.readFileSync(path.join(ROOT, "target/data/manual-send.json"), "utf8"));
  if (m && m.id && state.manual !== m.id) manual = m;
} catch (e) {}

/* المنطقة والتارجت بقوا في Firestore، وtarget/data/targets.json ممكن مايكونش
   موجود أصلًا. بنجهّز الكائن هنا فوق أي وضع تشغيل، لأن mergeRegionsFromFS
   بيرجع له (target || cfg)، وأي قراءة له قبل تعريفه بترمي ReferenceError. */
const cfg = loadTargets() || {};

/* --manager-report: بنطبع نصوص آخر الشهر بس، من غير أي إرسال ولا VAPID.
   ده النص اللي بيتسلّم على الواتساب: رسالة لكل منطقة + رسالة الشركة. */
if (argv.includes("--manager-report")) {
  if (!cfgFS.projectId) { console.log("target-push: مفيش إعداد Firebase، مفيش تقرير."); process.exit(0); }
  const cfgM = loadTargets() || {};
  const tokenM = await signIn();
  await mergeRegionsFromFS(tokenM, cfgM);
  const monthsM = await regionStats(tokenM);
  const compDocM = await fetch(`${FS}/meta/company`, { headers: { Authorization: `Bearer ${tokenM}` } })
    .then((r) => (r.ok ? r.json() : null)).catch(() => null);
  const companyM = companyFrom(compDocM);
  const mIdx = monthIndexOf(Date.UTC(p.y, p.m - 1, 1));
  const outM = [];
  for (const r of cfgM.regions || []) outM.push(regionReportText(cfgM, monthsM, r.id, mIdx));
  outM.push(companyReportText(cfgM, monthsM, mIdx, companyM));
  console.log(outM.join("\n\n———\n\n"));
  process.exit(0);
}

/* --test-report: بيكتب تقرير الشهر الحالي في reports بعلامة إنه تجريبي،
   عشان المدير يشوف الصندوق شغال من غير ما يستنى آخر الشهر. الأرقام نفس
   اللي الشاشة بتحسبها من الإدخالات، والعنوان بيقول إنه تجريبي. */
if (argv.includes("--test-report")) {
  if (!cfgFS.projectId) { console.log("target-push: مفيش إعداد Firebase، مفيش تقرير."); process.exit(1); }
  const cfgT = loadTargets() || {};
  const tokenT = await signIn();
  await mergeRegionsFromFS(tokenT, cfgT);
  const monthsT = await regionStats(tokenT);
  const compDocT = await fetch(`${FS}/meta/company`, { headers: { Authorization: `Bearer ${tokenT}` } })
    .then((r) => (r.ok ? r.json() : null)).catch(() => null);
  const companyT = companyFrom(compDocT);
  const mT = monthIndexOf(Date.UTC(p.y, p.m - 1, 1));
  const docT = reportDoc(cfgT, monthsT, mT, companyT, "تجريبي — مش أرقام حقيقية");
  await saveReport(tokenT, docT);
  console.log(`target-push: تقرير تجريبي اتكتب في reports/${docT.key} · ${docT.fields.label.stringValue}`);
  process.exit(0);
}

if (!kinds.length && !manual) process.exit(0);
if (!cfgFS.projectId || !process.env.VAPID_PRIVATE_KEY) {
  console.log("target-push: مفاتيح ناقصة، مفيش إرسال.");
  process.exit(0);
}

function companyFrom(doc) {
  const f = (doc && doc.fields) || {};
  const tf = (f.targets && f.targets.mapValue && f.targets.mapValue.fields) || {};
  const targets = {};
  for (const pid of Object.keys(tf)) {
    const n = Number(tf[pid].integerValue || 0);
    if (n > 0) targets[pid] = n;
  }
  const cm = Number((f.collectionMonth && f.collectionMonth.integerValue) || 0);
  const cy = Number((f.collectionYear && f.collectionYear.integerValue) || 0) || cm * 12;
  return { targets, collectionMonth: cm, collectionYear: cy };
}

const MGMT = argv.includes("--manager-report");

/* فشل تسجيل الدخول بعد المحاولات = مفيش إرسال، والموعد بيفضل مفتوح للمحاولة
   الجاية. بنخرج بكود ٠ عشان الجوب مايبعتش إيميل فشل تقني لصاحب الحساب؛
   الحالة في push-state هي اللي بتقول إن الموعد مازال مستحق. */
let token = "";
try {
  token = await withRetry("تسجيل الدخول", signIn);
} catch (e) {
  console.log(`target-push: تسجيل الدخول فشل بعد المحاولات (${e.message}) — مفيش إرسال النهاردة، والموعد لسه مستحق للمحاولة الجاية`);
  process.exit(0);
}
try { await mergeRegionsFromFS(token); } catch (e) { console.log(`target-push: مناطق Firestore مش متاحة (${e.message})`); }

/* أرقام الأسبوع من Firestore. لو فشلت القراءة، مفيش أرقام في الرسالة —
   مبنخترعش رقم، والسطور بترجع تحفيز من غير أي حساب. */
/* أرقام الأسبوع بتتحسب من Firestore، بس مبتطلعش في رسالة حد غير لما تتقارن
   برقم التطبيق لنفس المنطقة (طلب صاحب الشغل: رقم غلط في إشعار أسوأ من
   مفيش رقم). الحساب شغال ومطبوع عدده في اللوج، والقفل ده هو اللي بيمنع
   ظهوره في الرسالة. يتحول لـ true بعد المقارنة. */
const FIGURES = false;
let lines = {};
try {
  const monthsFS = await regionStats(token);
  const computed = regionLinesFS(cfg, monthsFS, p);
  /* بصمة مش الأرقام: المستودع عام، فبنطلع هاش لكل منطقة بدل نسبتها. الرقم
     اللي يتقال من التطبيق بيتقارن بالبصمة من غير ما الرقم ينشر. */
  const fp = Object.keys(computed)
    .sort()
    .map((rid) => `${rid}=${crypto.createHash("sha256").update(`${rid}:${computed[rid].pct}`).digest("hex").slice(0, 12)}`)
    .join(" · ");
  console.log(`target-push: أرقام الشهر ${Object.keys(computed).length} منطقة · مستندات ${ENTRY_STAT.matched}/${ENTRY_STAT.total} · في الرسالة: ${FIGURES ? "شغالة" : "مقفولة"} · بصمة: ${fp || "مفيش"}`);
  lines = FIGURES ? computed : {};
} catch (e) {
  console.log(`target-push: أرقام الشهر مش متاحة (${e.message})`);
  lines = FIGURES ? regionLines(cfg) : {};
}
let subs = [];
try {
  subs = await withRetry("قراءة المشتركين", () => listSubs(token));
} catch (e) {
  console.log(`target-push: قراءة المشتركين فشلت بعد المحاولات (${e.message}) — مفيش إرسال، والموعد لسه مستحق`);
  process.exit(0);
}
console.log(`target-push: ${subs.length} مشترك`);

let sent = 0, dropped = 0;
if (subs.length) {
  webpush.setVapidDetails(process.env.VAPID_SUBJECT || "mailto:push-bot@orientcure.site",
    process.env.VAPID_PUBLIC_KEY, process.env.VAPID_PRIVATE_KEY);
}

/* اللي في القائمة دلوقتي: مستند لكل جهاز، بنطبع الميتاداتا بس (مفيش endpoint
   ولا مفاتيح) عشان يتعرف الجهاز ده إيه واتعمل إمتى. */
for (const s of subs) {
  console.log(`  جهاز ${s.id.slice(0, 10)} · منطقة=${s.region || "?"} · اتعمل=${s.created || "?"} · v=${s.v || "?"} · حقول=${s.fields || "?"}`);
}

if (manual) {
  /* manual.kinds بتخلي المدير يطلب نوع معين بالاسم (daily/daily2) عشان
     يشوف نص الصبح ونص العصر من غير ما يلمس علم اليومية. من غيرها بتتبعت
     رسالة تحفيزية واحدة زي الأول. */
  const mkinds = Array.isArray(manual.kinds) && manual.kinds.length ? manual.kinds : ["manual"];
  console.log(`target-push: رسالة يدوية ${manual.id} · ${mkinds.join("+")}`);
  let sentManual = 0;
  for (const mk of mkinds) {
    for (const s of subs) {
      const built = mk === "manual" ? manualBody(p, cfg, lines, s.region, s.id) : body(mk, p, cfg, lines, s.region, s.id);
      const payload = JSON.stringify({ title: built.title, body: built.body, tag: built.tag, url: "./" });
      /* المستودع عام واللوج بيتقرا من بره، فبنطبع النص بأرقام مقنّعة. */
      const shown = String(built.body).replace(/[0-9٠-٩]+(?:[.,][0-9٠-٩]+)?/g, "#");
      console.log(`  ${mk} → ${s.region || "?"} · ${s.id.slice(0, 10)} · ${built.line ? built.line.id : "بدون سطر"} · ${shown}`);
      if (manual.dry) { console.log(`  [جاف] ${mk} → ${s.region || "?"} · ${built.line ? built.line.id : "بدون سطر"} · ${shown}`); continue; }
      if (DRY) { console.log(`  [dry] ${mk} → ${s.region || "?"}: ${payload}`); sentManual++; continue; }
      try {
        await webpush.sendNotification(s.sub, payload, { TTL: 3600 });
        sentManual++;
        sent++;
        markLine({ dev: s.id, day: ymd(p), kind: mk, line: built.line, state });
      } catch (e) {
        if (e.statusCode === 404 || e.statusCode === 410) { await dropSub(token, s.id); dropped++; }
        else console.log(`  ! manual ${s.region || "?"} ${e.statusCode || e.message}`);
      }
    }
  }
  if (manual.dry) { state.manual = manual.id; console.log("target-push: تجربة جافة، مفيش أي إرسال"); }
  else if (sentManual) { state.manual = manual.id; console.log(`target-push: الرسالة اليدوية وصلت ${sentManual} جهاز`); }
  else console.log("target-push: الرسالة اليدوية مستحقة بس مفيش رسالة طلعت");
}
/* ---------- كتابة تقرير الشهر في Firestore ----------
   أرقام الشهر بتتجمد هنا وقت الإقفال، فأي حد يفتح التقرير بعد كده بيشوف
   نفس الأرقام. المستند للإدارة والبوت بس حسب القواعد. */
function intOrDouble(n) {
  const v = Number(n) || 0;
  return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
}
function intMap(o) {
  const fields = {};
  for (const k of Object.keys(o || {})) fields[k] = intOrDouble(o[k]);
  return { mapValue: { fields } };
}
function monthKey(m) {
  const s = new Date(periodStart());
  const idx = s.getUTCMonth() + m;
  const yr = s.getUTCFullYear() + Math.floor(idx / 12);
  return `${yr}-${String((idx % 12) + 1).padStart(2, "0")}`;
}
function regionDocFields(cfg, months, rid, m) {
  const f = regionFigures(cfg, months, rid, m);
  const region = (cfg.regions || []).find((r) => r.id === rid) || { name: rid };
  const qtyM = {}, qtyY = {};
  for (const pid of Object.keys(f.tg)) {
    qtyM[pid] = f.arr[m].qty[pid] || 0;
    let s = 0;
    for (let i = 0; i <= m; i++) s += f.arr[i].qty[pid] || 0;
    qtyY[pid] = s;
  }
  return {
    id: rid, name: region.name, targets: f.tg,
    collectionMonth: f.col.month, collectionYear: f.col.year,
    qtyM, qtyY, cM: Math.round(f.cM), cY: Math.round(f.cY),
  };
}
function reportDoc(cfg, months, m, company, label) {
  const w = weekOfMonth(m);
  const regions = (cfg.regions || []).map((r) => {
    const f = regionDocFields(cfg, months, r.id, m);
    const wk = (WEEKS[r.id] || {})[w] || { qty: {}, money: 0 };
    const qtyW = {};
    for (const pid of Object.keys(f.targets)) qtyW[pid] = wk.qty[pid] || 0;
    f.qtyW = qtyW;
    f.cW = wk.money;
    return f;
  });
  const cq = { qtyM: {}, qtyY: {}, qtyW: {} };
  let cM = 0, cY = 0, cW = 0;
  for (const r of regions) {
    for (const pid of Object.keys(r.qtyM)) {
      cq.qtyM[pid] = (cq.qtyM[pid] || 0) + r.qtyM[pid];
      cq.qtyY[pid] = (cq.qtyY[pid] || 0) + r.qtyY[pid];
      cq.qtyW[pid] = (cq.qtyW[pid] || 0) + (r.qtyW[pid] || 0);
    }
    cM += r.cM; cY += r.cY; cW += r.cW;
  }
  const key = monthKey(m);
  return {
    key,
    fields: {
      month: { stringValue: key },
      week: { integerValue: String(w) },
      label: { stringValue: label || mLabel(m) },
      closedAt: { timestampValue: new Date().toISOString() },
      v: { integerValue: "1" },
      regions: { arrayValue: { values: regions.map((r) => ({ mapValue: { fields: {
        id: { stringValue: r.id },
        name: { stringValue: r.name },
        targets: intMap(r.targets),
        collectionMonth: intOrDouble(r.collectionMonth),
        collectionYear: intOrDouble(r.collectionYear),
        qtyM: intMap(r.qtyM),
        qtyY: intMap(r.qtyY),
        qtyW: intMap(r.qtyW),
        cM: intOrDouble(r.cM),
        cY: intOrDouble(r.cY),
        cW: intOrDouble(r.cW),
      } } })) } },
      company: { mapValue: { fields: {
        targets: intMap(company.targets || {}),
        collectionMonth: intOrDouble(company.collectionMonth),
        collectionYear: intOrDouble(company.collectionYear),
        qtyM: intMap(cq.qtyM),
        qtyY: intMap(cq.qtyY),
        qtyW: intMap(cq.qtyW),
        cM: intOrDouble(cM),
        cY: intOrDouble(cY),
        cW: intOrDouble(cW),
      } } },
    },
  };
}
async function saveReport(token, doc) {
  const r = await fetch(`${FS}/reports/${doc.key}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ fields: doc.fields }),
  });
  if (!r.ok) throw new Error(`report save ${r.status}: ${await r.text()}`);
}

/* تقرير الإدارة: رسالة مختصرة على الموبايل، والنص الكامل بيتسلّم على
   الواتساب من --manager-report. */
let mgrBody = null;
if (kinds.includes("mgrreport")) {
  try {
    const months = await regionStats(token);
    const compDoc = await fetch(`${FS}/meta/company`, { headers: { Authorization: `Bearer ${token}` } })
      .then((r) => (r.ok ? r.json() : null)).catch(() => null);
    const company = companyFrom(compDoc);
    const m = monthIndexOf(Date.UTC(p.y, p.m - 1, 1));
    let qM = 0, cM = 0;
    for (const rid of Object.keys(months)) {
      const f = regionFigures(cfg, months, rid, m);
      qM += f.qM; cM += f.cM;
    }
    const total = Object.keys(company.targets || {}).reduce((s, pid) => s + (Number(company.targets[pid]) || 0), 0);
    try {
      await saveReport(token, reportDoc(cfg, months, m, company));
      console.log(`target-push: تقرير ${mLabel(m)} اتكتب في Firestore.`);
    } catch (e) { console.log(`target-push: تقرير الشهر مش اتكتب (${e.message})`); }
    mgrBody = {
      title: "تقرير آخر الشهر",
      body: `تقرير ${mLabel(m)}: مبيعات الشركة ${pctText(qM, total / 12)} من تارجت الشهر، والتحصيل ${pctText(cM, company.collectionMonth)}. التقرير الكامل لكل منطقة في لوحة الإدارة.`,
      tag: "target-mgrreport",
    };
  } catch (e) { console.log(`target-push: تقرير الإدارة مش جاهز (${e.message})`); }
}

for (const kind of kinds) {
  /* كام رسالة طلعت فعلًا للنوع ده. لو صفر، الحالة مش بتتقدم: الجوب اللي بعد
     كده في نفس النافذة بيحاول تاني، واليوم مبيتحرقش على الفاضي. */
  let sentKind = 0;
  if (kind === "mgrreport") {
    for (const s of subs.filter((x) => x.region === "manager")) {
      if (!mgrBody) break;
      const payload = JSON.stringify(Object.assign({}, mgrBody, { url: "./" }));
      if (DRY) { console.log(`  [dry] mgrreport → manager: ${payload}`); sent++; sentKind++; continue; }
      try { await webpush.sendNotification(s.sub, payload, { TTL: 3600 }); sent++; sentKind++; }
      catch (e) {
        if (e.statusCode === 404 || e.statusCode === 410) { await dropSub(token, s.id); dropped++; }
        else console.log(`  ! manager ${e.statusCode || e.message}`);
      }
    }
    if (!sentKind) { console.log("target-push: mgrreport مستحق بس مفيش رسالة طلعت"); continue; }
    state.mgrreport = `${p.y}-${String(p.m).padStart(2, "0")}`;
    continue;
  }
  /* تقرير الأسبوع (الخميس 21:00) أو تقرير الشهر (أول الشهر 09:00) اللي طلع
     فعلًا في الساعة دي بياخد مكان رسالة التحفيز، عشان الجهاز ماياخدش
     رسالتين ورا بعض. لو التقرير اتخطى (مفيش أرقام) الموعد بيشتغل عادي. */
  if ((kind === "daily4" && state.weekly === dayKey) || (kind === "daily" && p.d === 1 && state.monthly === monthStamp)) {
    state[kind] = dayKey;
    console.log(`target-push: ${kind} اتخطى، التقرير طلع في نفس الساعة`);
    continue;
  }
  for (const s of subs) {
    /* الاشتراك مكتوب فيه المنطقة اللي اتفعّل منها: كود المندوب بيسجّل منطقة
       (زي الفيوم)، وصفحة المدير بتسجّل "manager"، والتفعيل قبل الدخول "any".
       جهاز الإدارة بياخد التحفيز بس — مفيش تقارير منطقة ولا أرقام ولا بونص. */
    if (noRegionDevice(s.region) && !slotOf(kind)) continue;
    const built = body(kind, p, cfg, lines, s.region, s.id);
    /* تقرير من غير أرقام = عنوان لوحده، وده مش تقرير. مبنبعتهوش خالص،
       وعلم اليوم مابيتقدمش، فلو الأرقام رجعت في نفس الساعة الرسالة تطلع. */
    if ((kind === "weekly" || kind === "monthly") && !built.figures) {
      console.log(`target-push: ${kind} → ${s.region || "?"} من غير أرقام، مفيش إرسال`);
      continue;
    }
    const payload = JSON.stringify({ title: built.title, body: built.body, tag: built.tag, url: "./" });
    if (DRY) { console.log(`  [dry] ${kind} → ${s.region || "?"} · ${built.line ? built.line.id : "بدون سطر"}: ${payload}`); sent++; sentKind++; continue; }
    try {
      await webpush.sendNotification(s.sub, payload, { TTL: 3600 });
      sent++;
      sentKind++;
      markLine({ dev: s.id, day: ymd(p), kind, line: built.line, state });
    } catch (e) {
      if (e.statusCode === 404 || e.statusCode === 410) { await dropSub(token, s.id); dropped++; }
      else console.log(`  ! ${s.region || "?"} ${e.statusCode || e.message}`);
    }
  }
  if (!sentKind) { console.log(`target-push: ${kind} مستحق بس مفيش رسالة طلعت`); continue; }
  if (slotOf(kind)) state[kind] = dayKey;
  if (kind === "weekly") state.weekly = dayKey;
  if (kind === "monthly") state.monthly = monthStamp;
}

if (DRY) { console.log(`target-push: [dry] ${sent} رسالة، ${dropped} مشترك اتشال`); process.exit(0); }
fs.mkdirSync(path.dirname(STATE), { recursive: true });
fs.writeFileSync(STATE, JSON.stringify(state, null, 2) + "\n");
console.log(`target-push: ${sent} رسالة، ${dropped} مشترك اتشال`);
