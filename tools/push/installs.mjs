/* Orient Cure — how many devices opened the site as an installed app.

   One number, read straight from Firestore with the sender account. Nothing is
   written and nothing is stored here.

   Environment:
     OC_FIREBASE   JSON: {projectId, apiKey, senderEmail, senderPassword}
     OC_INSTALLS   collection name, defaults to "installs"

   Usage:
     node tools/push/installs.mjs            # the number
     node tools/push/installs.mjs --json     # the number plus a platform split
*/
/* المفتاح بقى مقيّد بـHTTP referrer، والسيرفر مش بيبعت Referer لوحده.
   فبنبعته صريح بنفس دومين الموقع عشان الطلبات دي تفضل مقبولة. */
const REF = process.env.OC_REFERER || "https://orientcure.github.io/orientcure-site/";

const cfg = JSON.parse(process.env.OC_FIREBASE || "{}");
for (const k of ["projectId", "apiKey", "senderEmail", "senderPassword"]) {
  if (!cfg[k]) {
    console.error(`missing OC_FIREBASE.${k}`);
    process.exit(1);
  }
}

const IDENTITY =
  process.env.OC_IDENTITY_BASE || "https://identitytoolkit.googleapis.com/v1";
const FS = `https://firestore.googleapis.com/v1/projects/${cfg.projectId}/databases/(default)/documents`;
const COLLECTION = process.env.OC_INSTALLS || "installs";

/* Not every document is a device. This one was created on 2026-12-07 to prove
   the Firestore rules accept the shape the site sends; it can never be deleted,
   so it is subtracted here and the raw count is printed beside it. */
const PROBE_IDS = new Set(["0000000000000000000000000000beef"]);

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
  if (!r.ok) throw new Error(`firebase sign-in failed ${r.status}: ${await r.text()}`);
  return (await r.json()).idToken;
}

/* A count, not a list: Firestore adds them up server side. */
async function count(token, platform) {
  const query = { from: [{ collectionId: COLLECTION }] };
  if (platform) {
    query.where = {
      fieldFilter: {
        field: { fieldPath: "platform" },
        op: "EQUAL",
        value: { stringValue: platform },
      },
    };
  }
  const r = await fetch(`${FS}:runAggregationQuery`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      Referer: REF,
    },
    body: JSON.stringify({
      structuredAggregationQuery: {
        structuredQuery: query,
        aggregations: [{ alias: "n", count: {} }],
      },
    }),
  });
  if (!r.ok) throw new Error(`firestore count failed ${r.status}: ${await r.text()}`);
  const rows = await r.json();
  const field = rows[0] && rows[0].result && rows[0].result.aggregateFields;
  return Number((field && field.n && field.n.integerValue) || 0);
}

/* How many of those documents are probes rather than devices. */
async function probes(token) {
  let n = 0;
  const byPlatform = {};
  for (const id of PROBE_IDS) {
    const r = await fetch(`${FS}/${COLLECTION}/${id}`, {
      headers: { Authorization: `Bearer ${token}`, Referer: REF },
    });
    if (!r.ok) continue;
    n++;
    const j = await r.json();
    const p = (j.fields && j.fields.platform && j.fields.platform.stringValue) || "other";
    byPlatform[p] = (byPlatform[p] || 0) + 1;
  }
  return { n, byPlatform };
}

const token = await signIn();
const raw = await count(token);
const skip = await probes(token);
const total = raw - skip.n;
const platforms = {};
for (const p of ["android", "ios", "other"]) {
  const n = (await count(token, p)) - (skip.byPlatform[p] || 0);
  if (n) platforms[p] = n;
}

if (process.argv.includes("--json")) {
  console.log(JSON.stringify({ installs: total, platforms, raw, probes: skip.n }, null, 2));
} else {
  const split = Object.entries(platforms)
    .map(([p, n]) => `${p} ${n}`)
    .join(", ");
  const note = skip.n ? `  [raw ${raw}, ${skip.n} rules probe excluded]` : "";
  console.log(`${total} installed${split ? ` (${split})` : ""}${note}`);
}
