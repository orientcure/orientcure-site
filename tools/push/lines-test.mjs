/* اختبار سطور التحفيز: بيتأكد من القواعد من غير نت ولا إرسال.
   التشغيل: node tools/push/lines-test.mjs */
import { LINES, leftWord, fillLine, pickLine, markLine, ymd, flavourFor } from "./lines.mjs";

let fails = 0;
const ok = (cond, msg) => {
  if (!cond) {
    fails++;
    console.log("FAIL: " + msg);
  }
};

ok(LINES.length >= 30, `القايمة فيها ${LINES.length} سطر، والمطلوب 30 على الأقل`);
const kinds = new Set(LINES.map((l) => l.k));
ok(kinds.has("target") && kinds.has("life") && kinds.has("push"), "التلات نكهات موجودة");
ok(new Set(LINES.map((l) => l.id)).size === LINES.length, "كل سطر ليه id مميز");

/* جهاز مندوب (بياخد أرقام) وجهاز صفحة مدير (من غير أرقام). */
const devices = [
  { id: "rep-fayoum", pct: 60 },
  { id: "manager-page", pct: null },
];

let state = { lines: {} };
const seen = {}; /* dev → [{day, kind, id, text}] */

const start = Date.UTC(2026, 11, 12); /* السبت ١٢ ديسمبر ٢٠٢٦ */
for (let d = 0; d < 14; d++) {
  const p = new Date(start + d * 86400000);
  const day = ymd({ y: p.getUTCFullYear(), m: p.getUTCMonth() + 1, d: p.getUTCDate() });
  for (const dev of devices) {
    /* كل يوم نسبة مختلفة شوية عشان نتأكد إن الرقم بيتغير مع الأرقام */
    const pct = dev.pct === null ? null : Math.min(100, 20 + d * 5);
    const word = dev.pct === null ? null : leftWord(pct);
    for (const kind of ["daily", "daily2"]) {
      const flavour = flavourFor({ dev: dev.id, day, kind, word });
      const line = pickLine({ dev: dev.id, day, kind, word, state, flavour });
      const text = fillLine(line, word);
      /* إعادة المحاولة في نفس اليوم لازم تطلع نفس السطر */
      const again = pickLine({ dev: dev.id, day, kind, word, state, flavour });
      ok(again.id === line.id, `${dev.id} ${day} ${kind}: إعادة المحاولة غيّرت السطر`);
      (seen[dev.id] = seen[dev.id] || []).push({ day, kind, id: line.id, text, k: line.k });
      markLine({ dev: dev.id, day, kind, line, state });
    }
  }
  /* restart في نص الأسبوع: الحالة بتتحول JSON وترجع، زي ما البوت بيعمل */
  if (d === 6) state = JSON.parse(JSON.stringify(state));
}

for (const dev of devices) {
  const rows = seen[dev.id];
  /* ١) الصبح ≠ العصر في نفس اليوم */
  const byDay = {};
  for (const r of rows) (byDay[r.day] = byDay[r.day] || []).push(r);
  for (const day of Object.keys(byDay)) {
    const [a, b] = byDay[day];
    ok(a.id !== b.id, `${dev.id} ${day}: الصبح والعصر نفس السطر (${a.id})`);
  }
  /* ٢) مفيش سطر بيتكرر لنفس الجهاز خلال ٧ أيام */
  for (let i = 0; i < rows.length; i++) {
    for (let j = i + 1; j < rows.length; j++) {
      const gap = Math.round((Date.parse(rows[j].day) - Date.parse(rows[i].day)) / 86400000);
      if (gap < 7 && rows[i].id === rows[j].id) {
        ok(false, `${dev.id}: السطر ${rows[i].id} اتكرر بعد ${gap} يوم`);
      }
    }
  }
  /* ٣) جهاز المدير مابياخدش أي رقم ولا سطر هدف */
  if (dev.pct === null) {
    for (const r of rows) {
      ok(r.k !== "target", `${dev.id}: خد سطر هدف (${r.id})`);
      ok(!/[0-9٠-٩]/.test(r.text), `${dev.id}: السطر فيه رقم: ${r.text}`);
    }
  }
  /* ٤أ) المندوب بيشوف رقمه مرة كل يوم بالظبط (سطر هدف واحد من الاتنين) */
  if (dev.pct !== null) for (const day of Object.keys(byDay)) {
    const targets = byDay[day].filter((r) => r.k === "target").length;
    ok(targets === 1, `${dev.id} ${day}: ${targets} سطر هدف في اليوم، المفروض واحد`);
  }
  /* ٤ب) جهاز المندوب بيشوف الرقم اللي فاضل */
  if (dev.pct !== null) {
    const withWord = rows.filter((r) => r.k === "target" && /(الأربعين|العشرين|التلاتين|الخمسين|الستين|السبعين|التمنين|التسعين|العشرة)/.test(r.text));
    ok(withWord.length > 0, `${dev.id}: مفيش ولا سطر هدف فيه الرقم اللي فاضل`);
  }
}

/* ٥) النسبة اللي فاضلة بتتحول صح */
ok(leftWord(60) === "الأربعين", "60% متحصلة → فاضل الأربعين");
ok(leftWord(80) === "العشرين", "80% متحصلة → فاضل العشرين");
ok(leftWord(100) === null, "تارجت مقفول → مفيش رقم");

/* ٦) الحالة بتكبرش بلا نهاية */
const histLen = Math.max(...Object.values(state.lines).map((a) => a.length));
ok(histLen <= 32, `تاريخ السطور كبر لـ ${histLen}، المفروض يتقلم`);

console.log(`\nسطور: ${LINES.length} | أيام: 14 | أجهزة: ${devices.length}`);
console.log("مثال مندوب (فاضل 40%):");
const sampleWord = leftWord(60);
for (const kind of ["daily", "daily2"]) {
  const fl = flavourFor({ dev: "rep-fayoum", day: "2026-12-12", kind, word: sampleWord });
  const l = pickLine({ dev: "rep-fayoum", day: "2026-12-12", kind, word: sampleWord, state: { lines: {} }, flavour: fl });
  console.log(`  ${kind}: ${fillLine(l, sampleWord)}   [${l.id}]`);
}
console.log("مثال صفحة المدير:");
for (const kind of ["daily", "daily2"]) {
  const l = pickLine({ dev: "manager-page", day: "2026-12-12", kind, word: null, state: { lines: {} }, flavour: null });
  console.log(`  ${kind}: ${fillLine(l, null)}   [${l.id}]`);
}
console.log(fails === 0 ? "\nكله تمام: كل القواعد شغالة." : `\n${fails} فشل.`);
process.exit(fails === 0 ? 0 : 1);
