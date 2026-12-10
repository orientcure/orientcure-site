#!/usr/bin/env node
/* نشر تطبيق التارجت على target-orientcure.surge.sh من نسخة المستودع.
   المصدر الوحيد هو _data/target-app/ — بيتنسخ لمجلد نضيف، وبنراجع الملفات
   المطلوبة وملف البيانات قبل الرفع. أي نقص بيوقف النشر بدل ما الصفحة تطلع
   ناقصة على المستخدم (ده اللي حصل 10 ديسمبر: data/targets.json كان بره النسخة).
   التشغيل محتاج TTY للوجين: script -qec 'node tools/deploy/publish-target.mjs' /dev/null
   أو SURGE_LOGIN و SURGE_TOKEN في البيئة. */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const SRC = path.join(ROOT, "_data/target-app");
const DOMAIN = process.env.TARGET_DOMAIN || "target-orientcure.surge.sh";
const REQUIRED = [
  "index.html", "target.js", "admin.js", "push.js", "sw.js", "target.css",
  "manifest.webmanifest", "redirect.js", "assets/js/push-config.js",
  "data/targets.json",
];

if (!fs.existsSync(SRC)) {
  console.error("target: مفيش مصدر في " + SRC);
  process.exit(1);
}

const out = fs.mkdtempSync(path.join(os.tmpdir(), "target-publish-"));
fs.cpSync(SRC, out, { recursive: true });

const missing = REQUIRED.filter((f) => !fs.existsSync(path.join(out, f)));
if (missing.length) {
  console.error("target: ملفات ناقصة، النشر وقف: " + missing.join(", "));
  process.exit(1);
}

/* التطبيق بيقرا data/targets.json أول ما يفتح. لو مش سليم بيفضل على شاشة
   الخطأ، فبنفحصه هنا قبل أي رفع. */
let cfg = null;
try {
  cfg = JSON.parse(fs.readFileSync(path.join(out, "data/targets.json"), "utf8"));
} catch (e) {
  console.error("target: data/targets.json مش JSON سليم: " + e.message);
  process.exit(1);
}
if (!cfg || !Array.isArray(cfg.products) || cfg.products.length === 0) {
  console.error("target: data/targets.json مفيهوش منتجات، النشر وقف");
  process.exit(1);
}

console.log("target: بنشر " + out + " على " + DOMAIN);
const r = spawnSync("npx", ["--yes", "surge", out, DOMAIN], { stdio: "inherit", env: process.env });
fs.rmSync(out, { recursive: true, force: true });
if (r.status !== 0) {
  console.error("target: النشر فشل (exit " + r.status + ")");
  process.exit(r.status || 1);
}
console.log("target: تم النشر على https://" + DOMAIN + "/");
