/* Orient Cure — sitemap coverage check.
   Every article page should have its own URL in sitemap.xml, except the pages
   listed in data/sitemap-exclusions.json: those are the older duplicates whose
   canonical points at the newer page, so listing them again would ask Google to
   index a page we are pointing elsewhere.

   The list is data, not code, so the same file can be read by any other checker
   (verify.py included) and there is one place to change when a canonical moves.

   Run: node tools/articles/check-sitemap.mjs          print the report
        node tools/articles/check-sitemap.mjs --check  exit 1 when something is off */

import { readFileSync, readdirSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const BASE = "https://orientcure.github.io/orientcure-site/";
const CHECK = process.argv.includes("--check");

const read = (p) => readFileSync(p, "utf8");
const exclusions = JSON.parse(read(join(ROOT, "data", "sitemap-exclusions.json")));

/* The excluded pages, in both languages, as sitemap URLs. */
const excluded = new Set();
for (const row of exclusions.pages) {
  excluded.add(`${BASE}articles/${row.slug}/`);
  excluded.add(`${BASE}en/articles/${row.slug}/`);
}

/* Every article page that exists on disk. */
const pages = [];
for (const [dir, prefix] of [["articles", "articles/"], ["en/articles", "en/articles/"]]) {
  const abs = join(ROOT, dir);
  if (!existsSync(abs)) continue;
  for (const name of readdirSync(abs, { withFileTypes: true })) {
    if (!name.isDirectory()) continue;
    if (!existsSync(join(abs, name.name, "index.html"))) continue;
    pages.push({ url: `${BASE}${prefix}${name.name}/`, slug: name.name, lang: dir.startsWith("en") ? "en" : "ar" });
  }
}

const locs = new Set(
  [...read(join(ROOT, "sitemap.xml")).matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1])
);

const missing = pages.filter((p) => !locs.has(p.url) && !excluded.has(p.url));
const missingExcluded = pages.filter((p) => excluded.has(p.url) && !locs.has(p.url));
const listedButExcluded = [...excluded].filter((u) => locs.has(u));
/* The two index pages are listed in the sitemap but are not article pages. */
const INDEX = new Set([`${BASE}articles/`, `${BASE}en/articles/`]);
const listedUnknown = [...locs].filter((u) => u.includes("/articles/") && !INDEX.has(u) && !pages.some((p) => p.url === u));

console.log(`article pages on disk: ${pages.length}`);
console.log(`sitemap URLs: ${locs.size}`);
console.log(`excluded by data/sitemap-exclusions.json: ${excluded.size} (${missingExcluded.length} of them are on disk and absent from the sitemap, as intended)`);

let bad = 0;
for (const p of missing) { console.log(`MISSING from sitemap: ${p.url}`); bad++; }
for (const u of listedButExcluded) { console.log(`LISTED but excluded: ${u}`); bad++; }
for (const u of listedUnknown) { console.log(`LISTED with no page on disk: ${u}`); bad++; }

if (bad === 0) console.log("sitemap coverage OK: no unexpected gaps");
else console.log(`${bad} problem(s)`);
process.exit(CHECK && bad > 0 ? 1 : 0);
