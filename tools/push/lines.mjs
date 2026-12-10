/* سطور التحفيز في تنبيهات المناديب.
   تلات نكهات: الهدف (بالنسبة اللي فاضلة)، والفلوس بتيجي ليه (أقساط، عربية،
   أهل، مصاريف مدرسة، رحلة)، وتشجيع على طول. كلها قصيرة وودودة — مفيش زعيق
   ولا ضغط، ومفيش سطر بيقول لحد إنه متأخر أو مقصر.

   القواعد (بتتنفذ في الكود مش في النص):
   - رسالة الصبح ورسالة العصر في نفس اليوم مابيشيلوش نفس السطر.
   - مفيش سطر بيتكرر لنفس الجهاز خلال ٧ أيام.
   - الاختيار بيتسجل في push-state، فالجوب اللي يشتغل بعد restart بيكمّل من
     مكانه ومابيرجعش لأول القايمة.
   - سطور الهدف فيها {N} وبتتحول لرقم النسبة اللي فاضلة (الأربعين، العشرين…)،
     وبتتاح للمناديب بس. جهاز صفحة المدير بياخد سطور من غير أي رقم. */

export const TENS = {
  10: "العشرة",
  20: "العشرين",
  30: "التلاتين",
  40: "الأربعين",
  50: "الخمسين",
  60: "الستين",
  70: "السبعين",
  80: "التمنين",
  90: "التسعين",
};

export const LINES = [
  /* ---------- هدف: بيقوله فاضل كام ---------- */
  { id: "t01", k: "target", t: "هانت وتكسب {N}" },
  { id: "t02", k: "target", t: "فاضل {N} بس وتبقى خلصت" },
  { id: "t03", k: "target", t: "قربت.. باقي {N} على الحلم" },
  { id: "t04", k: "target", t: "{N} وتبقى قفلت الأسبوع وأنت مبسوط" },
  { id: "t05", k: "target", t: "خدها واحدة واحدة، فاضل {N} وتبقى في السليم" },
  { id: "t06", k: "target", t: "فاضل {N}.. دول كام زيارة كمان، مش أكتر" },
  { id: "t07", k: "target", t: "فاضل {N} وتقدر تقول لنفسك: عملتها" },
  { id: "t08", k: "target", t: "{N} وحبة صبر النهاردة وتبقى خلصت" },
  { id: "t09", k: "target", t: "باقي {N} على الخير، وربنا يكملها" },
  { id: "t10", k: "target", t: "شد حيلك، فاضل {N} وتخلص" },
  { id: "t11", k: "target", t: "{N} بس.. وخطوتين وتلاقي نفسك وصلت" },
  { id: "t12", k: "target", t: "فاضل {N} وتاخد نفسك براحتك وأنت مطمن" },

  /* ---------- الفلوس بتيجي ليه ---------- */
  { id: "l01", k: "life", t: "شد حيلك عشان تعرف تدفع أقساطك وأنت مرتاح" },
  { id: "l02", k: "life", t: "شد حيلك عشان العربية الجديدة" },
  { id: "l03", k: "life", t: "كل عميل النهاردة حتة من العربية اللي بتحلم بيها" },
  { id: "l04", k: "life", t: "فكر في أول قسط هيدخل جيبك، وابدأ" },
  { id: "l05", k: "life", t: "عشان مصاريف المدرسة تطلع من إيدك وأنت مبسوط" },
  { id: "l06", k: "life", t: "عشان تعزم أهلك على حاجة حلوة من فلوسك" },
  { id: "l07", k: "life", t: "شغل النهاردة هو رحلة الصيف اللي بتحلم بيها" },
  { id: "l08", k: "life", t: "عشان تبعت لأمك حاجة وتقولها: من شغلي" },
  { id: "l09", k: "life", t: "عشان الشهر يعدي وأنت مش محتاج حد" },
  { id: "l10", k: "life", t: "عشان تفرح ولادك بحاجة جاية من تعبك" },
  { id: "l11", k: "life", t: "كل زيارة بتقربك من يوم تكون فيه مرتاح البال" },
  { id: "l12", k: "life", t: "عشان تعرف تبسط نفسك من غير ما تحسب وراك" },

  /* ---------- تشجيع على طول ---------- */
  { id: "e01", k: "push", t: "شد حيلك يا بطل" },
  { id: "e02", k: "push", t: "روق الدنيا عشان تعرف تكسب" },
  { id: "e03", k: "push", t: "يومين تعب وهتلاقي معاك فلوس حلوة تبسط نفسك بيها" },
  { id: "e04", k: "push", t: "أنت أقرب مما تتخيل، كمّل" },
  { id: "e05", k: "push", t: "صباحك فل، النهاردة يومك" },
  { id: "e06", k: "push", t: "خد نفس، وابدأ بأقرب عميل" },
  { id: "e07", k: "push", t: "كل خطوة صغيرة بتحسب، حتى لو مش باينة" },
  { id: "e08", k: "push", t: "اعمل اللي عليك وسيب الباقي" },
  { id: "e09", k: "push", t: "النجاح مش مستعجل، وإنت مش متأخر" },
  { id: "e10", k: "push", t: "لو الشغل زهقك، افتكر إن الفلوس مش بتزهق" },
  { id: "e11", k: "push", t: "اشرب شاي وابدأ، الدنيا كده كده هتحلى" },
  { id: "e12", k: "push", t: "خليها يوم حلو، وابدأ بضحكة" },
];

const DAYMS = 86400000;

export function ymd(p) {
  return `${p.y}-${String(p.m).padStart(2, "0")}-${String(p.d).padStart(2, "0")}`;
}

/* النسبة اللي فاضلة بتحول لكلمة: 40% فاضلة → الأربعين. لو خلّص التارجت
   (فاضل صفر) بنرجع null، وساعتها سطور الهدف مابتتاحش أصلًا. */
export function leftWord(pct) {
  const left = 100 - (Number(pct) || 0);
  if (left <= 0) return null;
  const ten = Math.max(10, Math.min(90, Math.round(left / 10) * 10));
  return TENS[ten];
}

export function fillLine(line, word) {
  return String(line.t).replace("{N}", word || "");
}

function hashStr(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function ageDays(day, today) {
  return Math.round((Date.parse(today + "T00:00:00Z") - Date.parse(day + "T00:00:00Z")) / DAYMS);
}

/* المندوب بيشوف رقمه هو مرة كل يوم: رسالة من الاتنين بتشيل سطر هدف بالنسبة
   اللي فاضلة، والتانية سطر من الفلوس/التشجيع، والتبديل بينهم يوم بيوم عشان
   الصبح مايبقاش دايمًا هو اللي فيه الرقم. جهاز المدير من غير أرقام خالص. */
export function flavourFor({ dev, day, kind, word }) {
  if (!word) return null;
  const targetKind = hashStr(`${day}|${dev}`) % 2 === 0 ? "daily" : "daily2";
  return kind === targetKind ? "target" : "other";
}

/* بيختار سطر لجهاز معين. الاختيار ثابت لنفس (اليوم، الجهاز، النوع) عشان لو
   الجوب أعاد المحاولة بعد فشل جزئي يبعت نفس السطر مش سطر تاني. */
export function pickLine({ dev, day, kind, word, state, flavour }) {
  const hist = (state && state.lines && state.lines[dev]) || [];
  const week = hist.filter((h) => h && h.id && h.day && ageDays(h.day, day) < 7);
  const used = new Set(week.map((h) => h.id));
  const other = week.find((h) => h.day === day && h.kind !== kind);
  const pool = LINES.filter((l) => {
    if (l.k === "target") return !!word && (flavour === "target" || !flavour);
    if (flavour === "target") return false;
    return true;
  });
  let free = pool.filter((l) => !used.has(l.id) && (!other || other.id !== l.id));
  if (!free.length) free = pool.filter((l) => !other || other.id !== l.id);
  if (!free.length) free = pool;
  return free[hashStr(`${day}|${dev}|${kind}`) % free.length];
}

/* بيتسجل بعد ما الرسالة تطلع فعلًا، عشان الفشل مايحرقش سطر على الفاضي. */
export function markLine({ dev, day, kind, line, state }) {
  if (!line || !state) return;
  state.lines = state.lines || {};
  const keep = (state.lines[dev] || []).filter(
    (h) => h && h.id && h.day && ageDays(h.day, day) < 14 && !(h.day === day && h.kind === kind)
  );
  keep.push({ id: line.id, day, kind });
  state.lines[dev] = keep;
}
