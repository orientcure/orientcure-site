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
