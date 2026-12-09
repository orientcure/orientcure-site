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
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import webpush from "web-push";
/* المفتاح بقى مقيّد بـHTTP referrer، والسيرفر مش بيبعت Referer لوحده.
   فبنبعته صريح بنفس دومين الموقع عشان الطلبات دي تفضل مقبولة. */
const REF = process.env.OC_REFERER || "https://orientcure.github.io/orientcure-site/";

/* الخطوة دي بتشتغل قبل "Save the counters" في الـworkflow، وأي throw هنا
   بيمنع حفظ العدادات فيعيد نفس الإشعار للعملاء. فمهما حصل بنسجل ونخرج بـ0. */
const softFail = (e) => {
  console.log("target-push: اتخطى — " + (e && e.message ? String(e.message).split("\n")[0] : e));
  process.exit(0);
};
process.on("unhandledRejection", softFail);
process.on("uncaughtException", softFail);

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const STATE = path.join(ROOT, "target/data/push-state.json");
/* الملف ده فيه تارجت المناطق وأكوادها، فمكانه في _data عشان GitHub Pages
   مينشرُهوش (Jekyll بيستثني أي حاجة بتبدأ بـ _). التطبيق ليه نسخته. */
const TARGETS = path.join(ROOT, "_data/targets.json");
/* التطبيق على دومينه لوحده، فاللينك في التنبيه لازم يكون مطلق، وإلا هيفتح
   مكان الـworker القديم اللي اتشال من الموقع. */
const APP_URL = "https://target-orientcure.surge.sh/";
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

/* الرسائل بتتبعت في أول 10 دقايق من الساعة المستهدفة بس، عشان لو الـ cron
   اتأخر أو اشتغل مرتين مايبعتش مرتين. */
function dueKinds(p, state) {
  const out = [];
  if (p.wd === 5) return out;                       /* الجمعة: مفيش أي حاجة */
  if (p.h >= 22 || p.h < 6) return out;             /* هدوء 22:00–06:00 */
  const day = `${p.y}-${String(p.m).padStart(2, "0")}-${String(p.d).padStart(2, "0")}`;
  const month = `${p.y}-${String(p.m).padStart(2, "0")}`;
  /* مش شرط اللقطة تكون في أول 10 دقايق: جدولة GitHub بتأخر التشغيل أو
     بتسيبه خالص، ورسالة الصبح وعد. فالقاعدة بقت: أي تشغيل بعد 9:00 وفي
     وقت النهار يبعت اليومية لو لسه مابعتتهاش. الحالة (state.daily) هي اللي
     بتمنع التكرار، فمفيش رسالة مرتين في نفس اليوم. */
  const afterNine = p.h >= 9;
  if (afterNine && state.daily !== day) out.push("daily");
  /* الأسبوعي: الخميس 9 بالليل، وبرضه لو التأخير عدّى أول 10 دقايق. */
  if (p.wd === 4 && p.h === 21 && state.weekly !== day) out.push("weekly");
  /* الشهري: أول يوم، من 9 الصبح لحد الهدوء. */
  if (p.d === 1 && afterNine && state.monthly !== month) out.push("monthly");
  return out;
}

/* ---------- محتوى الرسائل ---------- */
const DAILY = [
  "صباح الخير. التارجت مش رقم بعيد، هو شغل النهاردة. ابدأ بأقرب عميل.",
  "كل يوم بيعدي من غير زيارة هو فرصة حد تاني بياخدها. النهاردة دورك.",
  "الفرق بين اللي وصل واللي لسه، إنه كمل لما تعب. كمل النهاردة.",
  "مش مهم تبدأ قوي، المهم ماتقفش. خطوة النهاردة أهم من خطة الشهر.",
  "التارجت بيتقسم أيام. خد يومك وخليه يعدي بحاجة.",
];
function pickDay(p) { return DAILY[(p.y * 372 + p.m * 31 + p.d) % DAILY.length]; }

/* الملف العام مابقاش فيه تارجت ولا أكواد، وأغلب الأرقام بقت في Firestore.
   فلو الملف مش موجود أو ناقص، بنبدأ من هيكل فاضي والدمج مع Firestore هو
   اللي بيجيب المناطق والتارجت. */
function loadTargets() {
  try {
    const c = JSON.parse(fs.readFileSync(TARGETS, "utf8")) || {};
    return Object.assign({ regions: [], targets: {} }, c);
  } catch (e) {
    return { regions: [], targets: {} };
  }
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

function body(kind, p, cfg, lines, rid) {
  const st = lines[rid];
  const head = kind === "weekly" ? "تقرير الأسبوع" : kind === "monthly" ? "تقرير الشهر" : "صباح الخير";
  const bits = [head];
  if (st) {
    if (kind === "daily") bits.push(`أسبوعك ${st.pct}% من تارجت الأسبوع. فاضل ${st.left} وحدة.`);
    if (kind === "weekly") bits.push(`قفلت الأسبوع على ${st.pct}% من التارجت${st.pct < 100 ? ` · فاضل ${st.left} وحدة` : " · كده تمام"}.`);
    if (kind === "monthly") bits.push(`الشهر بدأ. أسبوعك ${st.pct}% من تارجت الأسبوع.`);
  } else {
    bits.push(pickDay(p));
  }
  return { title: "تارجت أورينت كيور", body: bits.join(" "), tag: `target-${kind}` };
}

/* ---------- Firestore ---------- */
let cfgFS = {};
try { cfgFS = JSON.parse(process.env.OC_FIREBASE || "{}"); } catch (e) { cfgFS = {}; }
const FS = cfgFS.projectId
  ? `https://firestore.googleapis.com/v1/projects/${cfgFS.projectId}/databases/(default)/documents`
  : "";
const IDENTITY = process.env.OC_IDENTITY_BASE || "https://identitytoolkit.googleapis.com/v1";

async function signIn() {
  const r = await fetch(`${IDENTITY}/accounts:signInWithPassword?key=${cfgFS.apiKey}`, {
    method: "POST", headers: { "Content-Type": "application/json", Referer: REF },
    body: JSON.stringify({ email: cfgFS.senderEmail, password: cfgFS.senderPassword, returnSecureToken: true }),
  });
  if (!r.ok) throw new Error(`sign-in failed ${r.status}: ${await r.text()}`);
  return (await r.json()).idToken;
}
async function listSubs(token) {
  const out = [];
  let pageToken = "";
  for (let g = 0; g < 20; g++) {
    const url = `${FS}/target-subs?pageSize=300${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ""}`;
    const r = await fetch(url, { headers: { Authorization: `Bearer ${token}`, Referer: REF } });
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
async function mergeRegionsFromFS(token) {
  if (!FS) return;
  const docs = [];
  let pageToken = "";
  for (let g = 0; g < 10; g++) {
    const url = `${FS}/regions?pageSize=300${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ""}`;
    const r = await fetch(url, { headers: { Authorization: `Bearer ${token}`, Referer: REF } });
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
    if (!cfg.regions.some((x) => x.id === id)) {
      cfg.regions.push({ id, name, sheet: (f.sheet && f.sheet.stringValue) || "" });
    }
    const tf = (f.targets && f.targets.mapValue && f.targets.mapValue.fields) || {};
    cfg.targets = cfg.targets || {};
    cfg.targets[id] = {};
    for (const pid of Object.keys(tf)) {
      const n = Number(tf[pid].integerValue || 0);
      if (n > 0) cfg.targets[id][pid] = n;
    }
  }
}

async function dropSub(token, id) {
  await fetch(`${FS}/target-subs/${id}`, { method: "DELETE", headers: { Authorization: `Bearer ${token}` } });
}

/* ---------- التشغيل ---------- */
const now = FAKE ? new Date(`${FAKE}:00+02:00`) : new Date();
const p = cairoParts(now);
let state = { daily: "", weekly: "", monthly: "" };
try { state = Object.assign(state, JSON.parse(fs.readFileSync(STATE, "utf8"))); } catch (e) {}
const kinds = dueKinds(p, state);

console.log(`target-push: القاهرة ${p.y}-${p.m}-${p.d} ${p.h}:${String(p.min).padStart(2, "0")} · يوم ${p.wd} · مستحق: ${kinds.join(",") || "مفيش"}`);

if (!kinds.length) process.exit(0);
if (!cfgFS.projectId || !process.env.VAPID_PRIVATE_KEY) {
  console.log("target-push: مفاتيح ناقصة، مفيش إرسال.");
  process.exit(0);
}

const cfg = loadTargets();
const token = await signIn();
try { await mergeRegionsFromFS(token); } catch (e) { console.log(`target-push: مناطق Firestore مش متاحة (${e.message})`); }
const lines = regionLines(cfg);
const subs = await listSubs(token);
console.log(`target-push: ${subs.length} مشترك`);

if (subs.length) {
  webpush.setVapidDetails(process.env.VAPID_SUBJECT || "mailto:push-bot@orientcure.site",
    process.env.VAPID_PUBLIC_KEY, process.env.VAPID_PRIVATE_KEY);
}
let sent = 0, dropped = 0;
for (const kind of kinds) {
  for (const s of subs) {
    const payload = JSON.stringify(Object.assign(body(kind, p, cfg, lines, s.region), { url: APP_URL }));
    if (DRY) { console.log(`  [dry] ${kind} → ${s.region || "?"}: ${payload}`); sent++; continue; }
    try {
      await webpush.sendNotification(s.sub, payload, { TTL: 3600 });
      sent++;
    } catch (e) {
      if (e.statusCode === 404 || e.statusCode === 410) { await dropSub(token, s.id); dropped++; }
      else console.log(`  ! ${s.region || "?"} ${e.statusCode || e.message}`);
    }
  }
  const day = `${p.y}-${String(p.m).padStart(2, "0")}-${String(p.d).padStart(2, "0")}`;
  if (kind === "daily") state.daily = day;
  if (kind === "weekly") state.weekly = day;
  if (kind === "monthly") state.monthly = `${p.y}-${String(p.m).padStart(2, "0")}`;
}

if (DRY) { console.log(`target-push: [dry] ${sent} رسالة، ${dropped} مشترك اتشال`); process.exit(0); }
fs.mkdirSync(path.dirname(STATE), { recursive: true });
fs.writeFileSync(STATE, JSON.stringify(state, null, 2) + "\n");
console.log(`target-push: ${sent} رسالة، ${dropped} مشترك اتشال`);
