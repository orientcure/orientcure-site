/* Orient Cure — يزامن أرقام المناديب من Firestore إلى target/data/entries.json
   عشان صفحة الإدارة تقراها لو الحساب مش مفتوح. الأرقام في الملف مجمّعة
   على المنطقة، وكل مندوب ليه مستنداته لوحده في Firestore.
   آمن لو اشتغل مرتين: الملف مش بيتكتب غير لما الأرقام نفسها تتغير.

   Environment:
     OC_FIREBASE  JSON: {projectId, apiKey, senderEmail, senderPassword}
*/
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
/* المفتاح بقى مقيّد بـHTTP referrer، والسيرفر مش بيبعت Referer لوحده.
   فبنبعته صريح بنفس دومين الموقع عشان الطلبات دي تفضل مقبولة. */
const REF = process.env.OC_REFERER || "https://orientcure.github.io/orientcure-site/";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const OUT = path.join(ROOT, "target/data/entries.json");

/* التصدير للمستودع متوقف عن قصد: الملف كان بيتنشر على الإنترنت (GitHub Pages
   وraw.githubusercontent) وفيه أرقام مناديب — دي حاجة تخصهم ومش المفروض تبقى
   عامة. الخطوة في الـworkflow لسه بتشتغل وبتخرج من هنا بنجاح من غير ما تكتب
   أي ملف. لو احتجنا نرجّعه: حط OC_EXPORT_ENTRIES=1 في الخطوة. */
if (process.env.OC_EXPORT_ENTRIES !== "1") {
  console.log("entries: التصدير متوقف، مفيش ملف بيتكتب (OC_EXPORT_ENTRIES مش مضبوط).");
  process.exit(0);
}

let cfg = {};
try { cfg = JSON.parse(process.env.OC_FIREBASE || "{}"); } catch (e) { cfg = {}; }
if (!cfg.projectId || !cfg.apiKey || !cfg.senderEmail || !cfg.senderPassword) {
  console.log("entries: OC_FIREBASE مش مضبوط، مفيش حاجة تتعمل.");
  process.exit(0);
}

const FS = `https://firestore.googleapis.com/v1/projects/${cfg.projectId}/databases/(default)/documents`;
const IDENTITY = process.env.OC_IDENTITY_BASE || "https://identitytoolkit.googleapis.com/v1";

async function signIn() {
  const r = await fetch(`${IDENTITY}/accounts:signInWithPassword?key=${cfg.apiKey}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Referer: REF },
    body: JSON.stringify({ email: cfg.senderEmail, password: cfg.senderPassword, returnSecureToken: true }),
  });
  if (!r.ok) {
    const e = new Error(`sign-in failed ${r.status}: ${await r.text()}`);
    e.status = r.status;
    throw e;
  }
  return (await r.json()).idToken;
}

/* نفس معالجة 503 في target-push و send: ٣ محاولات على أخطاء السيرفر والشبكة. */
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
      console.log(`entries: تسجيل الدخول محاولة ${i} فشلت (${e.status || e.message}) — إعادة بعد ${i * 5} ثانية`);
      await new Promise((r) => setTimeout(r, i * 5000));
    }
  }
  throw last;
}

async function listDocs(coll, token) {
  const out = [];
  let pageToken = "";
  for (let guard = 0; guard < 40; guard++) {
    const url = `${FS}/${coll}?pageSize=300${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ""}`;
    const r = await fetch(url, { headers: { Authorization: `Bearer ${token}`, Referer: REF } });
    if (r.status === 404) return out;
    if (!r.ok) throw new Error(`${coll} list failed ${r.status}: ${await r.text()}`);
    const j = await r.json();
    for (const doc of j.documents || []) out.push(doc);
    if (!j.nextPageToken) break;
    pageToken = j.nextPageToken;
  }
  return out;
}

function intOf(f) {
  const n = Number((f && (f.integerValue || f.doubleValue)) || 0);
  return isFinite(n) && n > 0 ? Math.round(n * 1000) / 1000 : 0;
}

function strip(text) {
  try { const j = JSON.parse(text); delete j.updated; return JSON.stringify(j); } catch (e) { return ""; }
}

/* لو Firestore رفض القراءة (صلاحيات أو حساب البوت)، منكسرش الـworkflow:
   الخطوة اللي بعدينا (تنبيهات المندوبين) بتشتغل من غير أرقام، والعدادات
   بتتحفظ عادي. */
try {
let token = "";
try {
  token = await signInWithRetry();
} catch (e) {
  /* الأرقام بتفضل زي ما هي، والموعد الجاي هيجيبها. مبنفشّلش الجوب عشان
     مفيش إيميل فشل تقني يوصل لصاحب الحساب. */
  console.log(`entries: تسجيل الدخول فشل بعد المحاولات (${e.message}) — الأرقام زي ما هي`);
  process.exit(0);
}

/* المناديب: هاش الكود → المنطقة. أي مستند أرقام مش تابع لمندوب معروف
   بيتم تجاهله (دي مستندات النظام القديم بنظام المناطق). */
const reps = {};
for (const doc of await listDocs("reps", token)) {
  const f = doc.fields || {};
  const id = doc.name.split("/").pop();
  const region = (f.region && f.region.stringValue) || "";
  if (region) reps[id] = region;
}

const regions = {};
let used = 0;
for (const doc of await listDocs("entries", token)) {
  const f = doc.fields || {};
  const k = (f.k && f.k.stringValue) || "";
  const region = reps[k];
  if (!region) continue;
  const week = Number((f.week && f.week.integerValue) || 0);
  if (!week) continue;
  used++;
  if (!regions[region]) regions[region] = {};
  const cell = regions[region][String(week)] || (regions[region][String(week)] = { q: {}, c: 0, u: "" });
  const qf = (f.q && f.q.mapValue && f.q.mapValue.fields) || {};
  for (const pid of Object.keys(qf)) {
    const n = intOf(qf[pid]);
    if (n > 0) cell.q[pid] = (cell.q[pid] || 0) + n;
  }
  cell.c += intOf(f.c);
  const u = (f.updated && f.updated.timestampValue) || "";
  if (u > cell.u) cell.u = u;
}

const payload = { updated: new Date().toISOString().replace(/\.\d+Z$/, "Z"), regions };
const text = JSON.stringify(payload, null, 2) + "\n";

let prev = "";
try { prev = fs.readFileSync(OUT, "utf8"); } catch (e) {}
if (prev && strip(prev) === strip(text)) {
  console.log(`entries: مفيش تغيير (${used} مستند)`);
  process.exit(0);
}
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, text);
console.log(`entries: كتبت ${used} مستند في target/data/entries.json`);
} catch (e) {
  console.log("entries: اتخطى — " + (e && e.message ? e.message.split("\n")[0] : e));
  process.exit(0);
}
