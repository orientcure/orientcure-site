/* Orient Cure — يزامن أرقام المندوبين الأسبوعية من Firestore إلى
   target/data/entries.json عشان صفحة الإدارة تقراها.
   بيشتغل جوه GitHub Actions. آمن لو اشتغل مرتين: الملف مش بيتكتب
   غير لما الأرقام نفسها تتغير (الوقت لوحده مش تغيير).

   Environment:
     OC_FIREBASE  JSON: {projectId, apiKey, senderEmail, senderPassword}
*/
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const OUT = path.join(ROOT, "target/data/entries.json");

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
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: cfg.senderEmail, password: cfg.senderPassword, returnSecureToken: true }),
  });
  if (!r.ok) throw new Error(`sign-in failed ${r.status}: ${await r.text()}`);
  return (await r.json()).idToken;
}

function intOf(f) {
  const n = Number((f && (f.integerValue || f.doubleValue)) || 0);
  return isFinite(n) && n > 0 ? Math.round(n * 1000) / 1000 : 0;
}

async function listEntries(token) {
  const out = [];
  let pageToken = "";
  for (let guard = 0; guard < 40; guard++) {
    const url = `${FS}/entries?pageSize=300${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ""}`;
    const r = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
    if (r.status === 404) return out;
    if (!r.ok) throw new Error(`firestore list failed ${r.status}: ${await r.text()}`);
    const j = await r.json();
    for (const doc of j.documents || []) {
      const f = doc.fields || {};
      const region = (f.region && f.region.stringValue) || "";
      const week = Number((f.week && f.week.integerValue) || 0);
      if (!region || !week) continue;
      const q = {};
      const qf = (f.q && f.q.mapValue && f.q.mapValue.fields) || {};
      for (const k of Object.keys(qf)) {
        const v = intOf(qf[k]);
        if (v > 0) q[k] = v;
      }
      out.push({
        region,
        week,
        q,
        c: intOf(f.c),
        u: (f.updated && f.updated.timestampValue) || "",
      });
    }
    if (!j.nextPageToken) break;
    pageToken = j.nextPageToken;
  }
  return out;
}

function strip(text) {
  try { const j = JSON.parse(text); delete j.updated; return JSON.stringify(j); } catch (e) { return ""; }
}

const token = await signIn();
const docs = await listEntries(token);
const regions = {};
for (const d of docs) {
  if (!regions[d.region]) regions[d.region] = {};
  regions[d.region][String(d.week)] = { q: d.q, c: d.c, u: d.u };
}
const payload = { updated: new Date().toISOString().replace(/\.\d+Z$/, "Z"), regions };
const text = JSON.stringify(payload, null, 2) + "\n";

let prev = "";
try { prev = fs.readFileSync(OUT, "utf8"); } catch (e) {}
if (prev && strip(prev) === strip(text)) {
  console.log(`entries: مفيش تغيير (${docs.length} مستند)`);
  process.exit(0);
}
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, text);
console.log(`entries: كتبت ${docs.length} مستند في target/data/entries.json`);
