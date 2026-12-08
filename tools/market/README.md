# tools/market — market board snapshot generator

`market/index.html` ships a static, no-JavaScript copy of the price board. It used
to be edited by hand, so it drifted from the real data: it kept an old timestamp
and old numbers whenever the JSON moved and the HTML was forgotten.

`snapshot.mjs` rebuilds that copy from `data/market-prices.json`. The JSON is the
only source; the HTML is derived. Nothing here changes a price value — it copies
whatever the JSON holds.

## Run it

```sh
node tools/market/snapshot.mjs          # rewrite the board block in market/index.html
node tools/market/snapshot.mjs --check  # exit 1 if the block is stale, 0 if in sync
```

Run it after every change to `data/market-prices.json`, in the same commit. The
`--check` mode is what a CI step should call.

## What it rewrites

Only the `<div class="oc-board" data-board> … </div>` block in `market/index.html`:
the timestamp line, the four tab panels and their rows (name, unit, published
date, price, average label). Tab icons are read from `assets/js/site.js` so the
static and live boards stay identical. Everything else on the page is untouched.

Rows render their `published_at` as a day (`٧ ديسمبر ٢٠٢٦`), matching the live
board. A row with no date prints no date line.

## Automation status

The generator is deterministic and safe to re-run. It is not yet wired to CI:
`.github/workflows/push-notify.yml` already triggers on `data/market-prices.json`
pushes and is the natural home for a `--check` step, but adding it needs a commit
to a workflow file, which the deploy token cannot do (no `workflow` scope).
Until that step exists, run the generator as part of every market data commit.

# The share card images

`assets/img/market/card-ar.png` and `card-en.png` are the `og:image` of
`/market/` and `/en/market/`. They are what anyone sees when the board is shared
on WhatsApp, so a card rendered from an old data file previews yesterday's
prices. They used to be rendered by hand, and they drifted.

`card.mjs` renders both cards from `data/market-prices.json`: same eleven rows,
same four-column grid, the read time taken from the JSON's `updated_at` and
nothing else. It also writes `assets/img/market/card-stamp.json`, which records
the `updated_at` the cards were rendered from and the SHA-256 of each PNG.

## Run it

```sh
node tools/market/card.mjs          # render both cards, then write the stamp
node tools/market/card.mjs --check  # exit 1 if the cards do not match the data
```

Run it after every change to `data/market-prices.json`, in the same commit as
the data change. It needs a local Chrome; set `CHROME_BIN` if it is not on PATH.

`--check` does not render anything and needs no browser: it fails when the
stamp's `updated_at` is not the data's `updated_at`, when a PNG is missing, or
when a PNG's hash is not the one the generator wrote. That last case catches a
card edited by hand or replaced from somewhere else.

## Automation status

Same limit as the snapshot generator: wiring `node tools/market/card.mjs --check`
into `.github/workflows/market-snapshot.yml` needs a commit to a workflow file,
and the deploy token has no `workflow` scope. Until someone adds that step, the
generator runs as part of every market data commit.
