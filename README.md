# orientcure-site
## Article pages: the mid-article product strip

Every page under `articles/` and `en/articles/` carries one horizontal strip of
the four product banners from the market page, placed after the first couple of
sections. The four cards are read from `market/index.html` and
`en/market/index.html`, so the strip always shows what the market page shows.
It scrolls natively (touch, trackpad, scrollbar), needs no JavaScript, and
`assets/js/article-strip.js` only adds previous/next buttons for mouse users.

    node tools/articles/strip.mjs           # insert the strip where it is missing
    node tools/articles/strip.mjs --check   # fails if any article page lacks it

Run it after adding an article. It is idempotent and leaves pages that already
carry the strip alone. Styles live in `assets/css/article-banners.css`, plus the
market page's own `assets/css/market-banners.css`.
