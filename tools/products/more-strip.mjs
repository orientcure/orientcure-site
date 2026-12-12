#!/usr/bin/env node
/**
 * يحقن شريط «تعرّف على باقي منتجات أورينت كيور» في آخر كل صفحة منتج (عربي وإنجليزي).
 * آمن للتشغيل المتكرر: يستبدل البلوك المعلَّم بين <!-- oc-more:start --> و <!-- oc-more:end -->
 * ويضيف ملف الستايل والسكربت مرة واحدة فقط.
 *
 *   node tools/products/more-strip.mjs
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs';

const TITLE = {
  ar: 'تعرّف على باقي منتجات أورينت كيور',
  en: 'Explore the rest of the Orient Cure range',
};
const LABEL = {
  ar: { prev: 'السابق', next: 'التالي' },
  en: { prev: 'Previous', next: 'Next' },
};
const CHEV = (d) =>
  `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;
const CHEV_PREV = CHEV('M15 6l-6 6 6 6');
const CHEV_NEXT = CHEV('M9 6l6 6-6 6');

function cardList(lang) {
  const index = lang === 'ar' ? 'products/index.html' : 'en/products/index.html';
  const html = readFileSync(index, 'utf8');
  const re =
    /<a class="oc-prod__photo" href="([^"]+)"[^>]*>\s*(?:<span[^>]*>[^<]*<\/span>\s*)*<img src="([^"]+)" alt="([^"]*)"/g;
  const out = [];
  let m;
  while ((m = re.exec(html))) {
    const slug = m[1].replace(/\/$/, '');
    const src = m[2].replace(/^(\.\.\/)+/, ''); // assets/img/...
    const alt = m[3];
    const name = lang === 'ar' ? alt.split(' — ')[0].trim() : alt.split(' — ')[0].trim();
    const latin = alt.includes(' — ') ? alt.split(' — ')[1].trim() : '';
    out.push({ slug, src, alt, name, latin });
  }
  return out;
}

function build(lang, currentSlug, assetPrefix) {
  const items = cardList(lang).filter((p) => p.slug !== currentSlug);
  const cards = items
    .map((p) => {
      const latin =
        lang === 'ar' && p.latin ? `<span class="oc-more__latin">${p.latin}</span>` : '';
      return `      <li class="oc-more__item"><a class="oc-more__card" href="../${p.slug}/"><img src="${assetPrefix}${p.src}" alt="${p.alt}" loading="lazy" width="480" height="480"><span class="oc-more__name">${p.name}</span>${latin}</a></li>`;
    })
    .join('\n');
  return `<!-- oc-more:start -->
<section class="oc-more" data-more aria-labelledby="oc-more-title">
  <div class="oc-wrap">
    <div class="oc-more__head">
      <h2 class="oc-more__title" id="oc-more-title">${TITLE[lang]}</h2>
      <div class="oc-more__nav">
        <button class="oc-more__btn" type="button" data-more-prev aria-label="${LABEL[lang].prev}">${CHEV_PREV}</button>
        <button class="oc-more__btn" type="button" data-more-next aria-label="${LABEL[lang].next}">${CHEV_NEXT}</button>
      </div>
    </div>
    <ul class="oc-more__track" data-more-track>
${cards}
    </ul>
  </div>
</section>
<!-- oc-more:end -->`;
}

function patch(file, lang, slug, assetPrefix) {
  let html = readFileSync(file, 'utf8');
  const before = html;
  const block = build(lang, slug, assetPrefix);

  // 1) البلوك نفسه
  const re = /<!-- oc-more:start -->[\s\S]*?<!-- oc-more:end -->/;
  if (re.test(html)) html = html.replace(re, block);
  else html = html.replace(/(\s*)<\/main>/, `\n${block}\n</main>`);

  // 2) ملف الستايل
  if (!html.includes('assets/css/related-products.css')) {
    html = html.replace(
      /(<link rel="stylesheet" href="[^"]*assets\/css\/reviews\.css[^"]*">)/,
      `$1\n<link rel="stylesheet" href="${assetPrefix}assets/css/related-products.css?v=1">`
    );
  }
  // 3) السكربت
  if (!html.includes('assets/js/related.js')) {
    html = html.replace(
      /(<script src="[^"]*assets\/js\/reviews\.js[^"]*" defer><\/script>)/,
      `$1\n<script src="${assetPrefix}assets/js/related.js?v=1" defer></script>`
    );
  }
  if (html === before) return 'unchanged';
  writeFileSync(file, html);
  return 'patched';
}

const langs = [
  { lang: 'ar', dir: 'products', prefix: '../../' },
  { lang: 'en', dir: 'en/products', prefix: '../../../' },
];
let n = 0;
for (const { lang, dir, prefix } of langs) {
  for (const p of cardList(lang)) {
    const file = `${dir}/${p.slug}/index.html`;
    if (!existsSync(file)) {
      console.log('skip (missing):', file);
      continue;
    }
    const r = patch(file, lang, p.slug, prefix);
    console.log(r.padEnd(10), file);
    if (r === 'patched') n++;
  }
}
console.log(`\n${n} page(s) updated`);
