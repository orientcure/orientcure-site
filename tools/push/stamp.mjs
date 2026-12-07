/* Stamps cache-busting versions. Run after changing push.js or site.js:
     node tools/push/stamp.mjs
   It reads the sha256 of each file, puts the first 8 characters in the ?v=
   query the site uses, and rewrites site.js's own ?v= in every page. */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const hash8 = (rel) =>
  crypto.createHash("sha256").update(fs.readFileSync(path.join(ROOT, rel))).digest("hex").slice(0, 8);

const pushV = hash8("assets/js/push.js");
const sitePath = path.join(ROOT, "assets/js/site.js");
let site = fs.readFileSync(sitePath, "utf8");
const stamped = site.replace(/assets\/js\/push\.js\?v=[A-Za-z0-9_]+|assets\/js\/push\.js\?v=__PUSH_VERSION__/g,
  `assets/js/push.js?v=${pushV}`);
if (stamped !== site) {
  fs.writeFileSync(sitePath, stamped);
  site = stamped;
}
const siteV = hash8("assets/js/site.js");

let pages = 0;
function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name.startsWith(".")) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full);
    else if (entry.name.endsWith(".html")) {
      const before = fs.readFileSync(full, "utf8");
      const after = before.replace(/assets\/js\/site\.js\?v=[a-f0-9]+/g, `assets/js/site.js?v=${siteV}`);
      if (after !== before) {
        fs.writeFileSync(full, after);
        pages++;
      }
    }
  }
}
walk(ROOT);

console.log(`push.js v=${pushV}  site.js v=${siteV}  pages updated: ${pages}`);
