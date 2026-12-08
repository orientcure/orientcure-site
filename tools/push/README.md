# Push notifications

Customers who install the site get a notification when the market board is
published, when a news item is published, when one of the site's own articles
is published, when an offer or promo code goes live, and a product or package
ad at two fixed times a day.

Nothing here can break the site. The service worker has no fetch handler and
no cache, the browser code is one file wrapped in try/catch, and the sender
only ever writes `data/push-state.json`.

## Files

| File | What it is |
| --- | --- |
| `sw.js` | Push-only service worker: `push`, `notificationclick`, `pushsubscriptionchange`. No cache, no fetch. |
| `assets/js/push.js` | The opt-in: a centred card on the first visit, a fixed toast for status, an "الإشعارات" item in the menu. Writes one document to Firestore, and counts an install when the site is opened as an installed app. |
| `assets/js/push-config.js` | The project values (project id, web API key, VAPID public key). Empty until the project exists; while it is empty the whole ask stays switched off. |
| `assets/js/site.js` | Loads `push.js` after the page is up (one small block at the end). |
| `tools/push/lib.mjs` | Content and policy: what a message says, when an ad may go out. Pure functions. |
| `tools/push/send.mjs` | The sender that runs in Actions. |
| `tools/push/test.mjs` | Tests. `node tools/push/test.mjs` (needs `npm i web-push`). |
| `tools/push/stamp.mjs` | Recomputes the `?v=` cache-busting hashes. Run it after editing `push.js` or `site.js`. |
| `tools/push/firestore.rules` | Paste into Firestore > Rules. |
| `data/push-state.json` | Counters: today's total count and how many of those were ads or offers, slots used, last market hash, rotation position, seen news, offers and article slugs. Committed by the workflow. |
| `.github/workflows/push-notify.yml` | The schedule and the triggers. |

## How sending is decided

- A push to `data/market-prices.json` sends the market board, but only if a
  price actually changed since the last one.
- A push to `data/news.json` sends the new items, batched into one message.
- A push to `data/vouchers.json` or `data/products.json` sends any voucher that
  went active or any product offer that appeared, once.
- A push touching `articles/` or `en/articles/` sends one article, oldest
  unpublished first, with the article's own title and a link to its page. The
  feed is read from the committed pages themselves (title, description,
  canonical url and published date in the page head), because there is no site
  build in this repo to write a data file. An article is identified by its slug
  alone, so a rebuild, a rewritten title or a corrected date never sends again.
- The article message body is the article's hook, not its description: one
  short line written for the notification, read from
  `<meta name="push-hook" content="...">` in the page head, in the same
  language as the page. Nothing is appended to it, and the description is
  never used as the body. A page without a hook is held rather than sent as a
  bare title: it stays unseen and goes out once a hook lands, and the run
  summary names it.
- A cron every 10 minutes checks the two ad slots, 12:30 and 20:30 Cairo time.
  The ad is the only thing the cron can send: market, news and articles are
  decided from the files a push changed, and a cron run changes nothing.
- Two limits, and they cover different things. Ads and offers (product and
  package ads, the rotating ad, promo codes) share a ceiling of 4 a day; one
  offer in a bundle of two counts as two. The board, news and articles sit
  outside that ceiling: they are the reason someone installs the app, so a full
  day of ads can never keep them back. Everything, ads included, is at least 90
  minutes after the previous push, and nothing goes out between 22:00 and 06:00.
  Anything held is not marked as sent, so the next run picks it up instead of
  losing it.
- Rotation alternates product, package, product, package across all 19 items,
  so the same one comes round about every 9-10 days.

Times and limits live at the top of `tools/push/lib.mjs`
(`AD_SLOTS`, `MAX_ADS_PER_DAY`, `MIN_GAP_MIN`, `QUIET_FROM`, `QUIET_TO`).

## Setup, once

1. Firebase project, Spark plan, no billing. Firestore database, production
   mode. Register a web app; the `firebaseConfig` values and the VAPID public
   key go into `assets/js/push-config.js`. Nothing else changes when they do.
2. Authentication > Sign-in method > Email/Password: enable. Create the sender
   account `push-bot-7f3a91c2@orientcure.site` (the rules name it; only that
   account can read the subscriber list).
3. Firestore > Rules: paste `tools/push/firestore.rules` and publish.
4. Repo secrets (Settings > Secrets and variables > Actions):
   - `OC_FIREBASE`: one line of JSON with `projectId`, `apiKey`, `senderEmail`
     and `senderPassword`.
   - `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` (a `mailto:`).

   Generate the VAPID pair once with `npx web-push generate-vapid-keys`.
5. `node tools/push/stamp.mjs`, then commit.

## Testing before customers see anything

Actions > Push notifications > Run workflow, mode `test`. It sends only to
devices that subscribed with `?ocpush=test` in the URL, and it does not move
the counters.

Other modes: `market`, `news`, `articles`, `offers`, `ad` force one kind,
`auto` decides from the files that changed.

Two one-off modes belong to the article rollout: `articles-baseline` records
every page that exists now as already sent and sends nothing (run it once
before the automatic path is switched on, so the back catalogue never goes
out), and `articles-proof` sends the newest article to every subscriber
without touching the counters (run once to see a real article notification).

## Notes

- A scheduled workflow in a public repo is switched off after 60 days with no
  repository activity. This repo gets commits twice a day, so that does not
  apply, but if publishing ever stops for two months, re-enable it.
- 404/410 answers from a push service mean the device is gone: the subscriber
  document is deleted.
- The site is static; it can never send a notification by itself. Everything
  goes through this workflow.
