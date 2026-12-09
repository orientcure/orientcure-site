/* Orient Cure — تنبيه تجريبي لجهاز واحد بس.
   بيشتغل يدوي من GitHub Actions (workflow: Push test)، وبيقدر يعمل حاجتين:
     --mode audit   يقول كام جهاز في القائمة، ومين فيهم متعلّم test
     --mode send    يبعت تنبيه تجريبي لجهاز واحد بالظبط

   قواعد صارمة: لو عدد الأجهزة المطابقة مش واحد بالظبط، مفيش إرسال خالص.
   مفيش أي رجوع للقائمة كلها في أي حالة. السكربت ده مابيلمسش
   data/push-state.json ولا أي عدادات.

   Environment: OC_FIREBASE, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT
   مثال: node tools/push/test-one.mjs --app site --mode audit
*/
import webpush from "web-push";
/* المفتاح بقى مقيّد بـHTTP referrer، والسيرفر مش بيبعت Referer لوحده.
   فبنبعته صريح بنفس دومين الموقع عشان الطلبات دي تفضل مقبولة. */
const REF = process.env.OC_REFERER || "https://orientcure.github.io/orientcure-site/";

const argv = process.argv.slice(2);
const arg = (name, dflt) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : dflt;
};
const APP = (arg("app", "") || "").trim();
const MODE = (arg("mode", "audit") || "audit").trim();
const DOC = (arg("doc", "") || "").trim();

if (!["site", "rep"].includes(APP)) {
  console.log("استخدم --app site أو --app rep");
  process.exit(2);
}
if (!["audit", "send"].includes(MODE)) {
  console.log("استخدم --mode audit أو --mode send");
  process.exit(2);
}

let cfg = {};
try { cfg = JSON.parse(process.env.OC_FIREBASE || "{}"); } catch (e) { cfg = {}; }
if (!cfg.projectId || !cfg.apiKey || !cfg.senderEmail || !cfg.senderPassword) {
  console.log("OC_FIREBASE مش مضبوط.");
  process.exit(2);
}

const FS = `https://firestore.googleapis.com/v1/projects/${cfg.projectId}/databases/(default)/documents`;
const IDENTITY = process.env.OC_IDENTITY_BASE || "https://identitytoolkit.googleapis.com/v1";

async function signIn() {
  const r = await fetch(`${IDENTITY}/accounts:signInWithPassword?key=${cfg.apiKey}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Referer: REF },
    body: JSON.stringify({ email: cfg.senderEmail, password: cfg.senderPassword, returnSecureToken: true }),
  });
  if (!r.ok) throw new Error(`sign-in failed ${r.status}`);
  return (await r.json()).idToken;
}

async function listDocs(coll, token) {
  const out = [];
  let pageToken = "";
  for (let page = 0; page < 20; page++) {
    const url = `${FS}/${coll}?pageSize=300` + (pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : "");
    const r = await fetch(url, { headers: { Authorization: `Bearer ${token}`, Referer: REF } });
    if (!r.ok) throw new Error(`${coll} list failed ${r.status}`);
    const j = await r.json();
    for (const doc of j.documents || []) out.push(doc);
    if (!j.nextPageToken) break;
    pageToken = j.nextPageToken;
  }
  return out;
}

const str = (f, k) => (f[k] && (f[k].stringValue || f[k].timestampValue)) || "";

/* شكل الاشتراك في القائمتين مختلف: قائمة الموقع مسطّحة، وقائمة المناديب
   الاشتراك جواها في sub. */
function subOfSite(doc) {
  const f = doc.fields || {};
  return {
    id: doc.name.split("/").pop(),
    endpoint: str(f, "endpoint"),
    p256dh: str(f, "p256dh"),
    auth: str(f, "auth"),
    test: !!(f.test && f.test.booleanValue === true),
    created: str(f, "created"),
    ua: str(f, "ua"),
  };
}

function subOfRep(doc) {
  const f = doc.fields || {};
  const sub = (f.sub && f.sub.mapValue && f.sub.mapValue.fields) || {};
  const keys = (sub.keys && sub.keys.mapValue && sub.keys.mapValue.fields) || {};
  return {
    id: doc.name.split("/").pop(),
    endpoint: (sub.endpoint && sub.endpoint.stringValue) || "",
    p256dh: (keys.p256dh && keys.p256dh.stringValue) || "",
    auth: (keys.auth && keys.auth.stringValue) || "",
    region: (f.region && f.region.stringValue) || "",
    created: str(f, "created"),
  };
}

const SITE_PAYLOAD = {
  title: "أورينت كيور — تنبيه تجريبي",
  body: "ده تنبيه تجريبي من موقع أورينت كيور (تنبيه العملاء). مش خبر حقيقي، ومتبعتش لحد تاني.",
  tag: "oc-test-site",
  url: "https://orientcure.github.io/orientcure-site/",
};

const REP_PAYLOAD = {
  title: "تارجت أورينت كيور — تنبيه تجريبي",
  body: "ده تنبيه تجريبي من تطبيق التارجت (تنبيه المناديب). مش رسالة حقيقية.",
  tag: "oc-test-rep",
  url: "https://target-orientcure.surge.sh/",
};

const token = await signIn();
const raw = await listDocs(APP === "site" ? "subs" : "target-subs", token);
const all = APP === "site" ? raw.map(subOfSite) : raw.map(subOfRep);

console.log(`app=${APP} mode=${MODE} — الأجهزة في القائمة: ${all.length}`);
for (const s of all) {
  const bits = [`id=${s.id.slice(0, 10)}`, `created=${s.created || "?"}`];
  if (APP === "site") {
    bits.push(`test=${s.test ? "yes" : "no"}`);
    if (s.ua) bits.push(`ua=${s.ua.slice(0, 40)}`);
  } else {
    bits.push(`region=${s.region || "?"}`);
  }
  bits.push(`hasKey=${s.endpoint && s.p256dh && s.auth ? "yes" : "NO"}`);
  console.log("  " + bits.join(" "));
}

if (MODE === "audit") {
  if (APP === "site") {
    const testers = all.filter((s) => s.test);
    console.log(`audit: ${all.length} device(s), ${testers.length} flagged test`);
  } else {
    console.log(`audit: ${all.length} rep device(s)`);
  }
  process.exit(0);
}

/* ---- send: جهاز واحد بالظبط أو مفيش ---- */
let picked;
if (APP === "site") {
  /* With a doc id we address that exact device; without one we take the
     test-flagged device. Either way it has to be exactly one, or nothing. */
  picked = DOC
    ? all.filter((s) => s.id === DOC || s.id.startsWith(DOC))
    : all.filter((s) => s.test);
} else if (DOC) {
  picked = all.filter((s) => s.id === DOC || s.id.startsWith(DOC));
} else {
  picked = all.slice();
}

if (picked.length !== 1) {
  console.log(`مفيش إرسال: المطابق ${picked.length} جهاز، ولازم واحد بالظبط.`);
  process.exit(1);
}
const s = picked[0];
if (!s.endpoint || !s.p256dh || !s.auth) {
  console.log("مفيش إرسال: الاشتراك ناقص مفاتيح.");
  process.exit(1);
}

webpush.setVapidDetails(
  process.env.VAPID_SUBJECT || "mailto:orientcure@orientcure.site",
  process.env.VAPID_PUBLIC_KEY,
  process.env.VAPID_PRIVATE_KEY
);

const payload = JSON.stringify(APP === "site" ? SITE_PAYLOAD : REP_PAYLOAD);
let host = "?";
try { host = new URL(s.endpoint).host; } catch (e) {}
console.log(`بعت لجهاز واحد: id=${s.id.slice(0, 10)} endpointHost=${host}`);
console.log(`vapidSubject=${process.env.VAPID_SUBJECT || "(default)"}`);
try {
  const r = await webpush.sendNotification(
    { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
    payload,
    { TTL: 600, urgency: "high" }
  );
  console.log(`provider: statusCode=${r.statusCode} ok`);
  console.log(`provider body: ${JSON.stringify(r.body || "")}`);
  console.log(`provider headers: ${JSON.stringify(r.headers || {})}`);
  console.log("payload: " + payload);
} catch (e) {
  console.log(`provider: statusCode=${e.statusCode || "?"} ${String(e.body || e.message || e).slice(0, 300)}`);
  console.log(`provider headers: ${JSON.stringify(e.headers || {})}`);
  process.exit(1);
}
