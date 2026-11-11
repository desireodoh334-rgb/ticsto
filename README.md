# TICSTO

A multi-vendor marketplace for Africa. Sellers list products, buyers pay through the platform, and TICSTO takes a commission and pays sellers out.

Stack: MongoDB, Express, React (Vite), Node. Code lives in `server/` and `client/`.

## Running locally

What we still need from the client (keys, accounts, decisions) is tracked in [NEEDS.md](NEEDS.md).

Requires Node 20+ (developed on Node 26) and a MongoDB database.

### Server (API)

```powershell
cd server
npm install            # first time only
copy .env.example .env # first time only, then fill in values
npm run dev
```

Runs on http://localhost:5000 and restarts automatically when files change. It won't start until `JWT_SECRET` and `DATA_ENCRYPTION_KEY` in `server/.env` are set (see `.env.example`).

Create the first admin once (asks for the password in the terminal, hidden), and add the product categories (safe to run again; it never changes categories that already exist):

```powershell
npm run create-admin
npm run seed:categories
```

Run the API tests (they start a throwaway MongoDB, downloaded on first run):

```powershell
npm test
```

If MongoDB's download site is blocked, point `MONGOMS_SYSTEM_BINARY` at a local `mongod` binary.

The tests run MongoDB as a one-node replica set, so database transactions work as they do on Atlas.

**Database transactions.** Every money movement is saved in a MongoDB transaction (see "Money movements are all-or-nothing" below). Transactions need a replica set: every MongoDB Atlas cluster is one, the free tier included. A plain local `mongod` isn't: in development the server then warns and runs without transactions; in production it refuses to start. To get transactions locally, start `mongod --replSet rs0`, run `rs.initiate()` once in `mongosh`, and add `?replicaSet=rs0` to `MONGO_URI`.

Check it at http://localhost:5000/api/health:

- With MongoDB connected: HTTP 200, `{"status":"ok","service":"TICSTO API","database":"connected",...}`
- Without MongoDB: HTTP 503, `{"status":"degraded",...,"database":"disconnected",...}`. The server keeps retrying the database every 5 seconds.

### Client (web app)

```powershell
cd client
npm install            # first time only
npm run dev
```

Runs on http://localhost:5173.

## Design

White and red. All colors are defined once as CSS variables in `client/src/styles/tokens.css`; components only use `var(--color-…)`.

- White background, near-black text (`#1A1A1A`), grey neutrals for borders and secondary text.
- Red (`#D62828`) is the brand and primary action color: logo, buttons, links, active states.
- Errors and warnings never rely on red alone. Use `components/Alert.jsx`, which shows an icon, a label and a message in a darker red (`--color-error`) or amber (`--color-warning`).
- Text meets WCAG AA contrast (ratios are noted in `tokens.css`). No red text on a red background.
- The brand name is always written TICSTO.

Run `npm run check:colors` in `client/` to catch hard-coded colors outside `tokens.css`.

**Home page** (`client/src/features/home/`): photo hero, trust strip, how it works for buyers and sellers, category grid, seller call-to-action, dark footer.

- **Photos**: `client/public/images/` holds `hero.jpg`, `buyers.jpg`, `sellers.jpg` and `community.jpg`. The current ones are placeholders. The README in that folder says what each photo should show and its size. Replace a file with the same name to swap a photo. `npm run check:images` fails if any image is 300 KB or more.
- **Hero readability**: a dark overlay (`--color-overlay-strong`) sits behind the hero text. It keeps white text at 11.5:1 even over a pure white photo.
- **Motion**: sections fade in on scroll (`hooks/useReveal.js`). With `prefers-reduced-motion`, or without JavaScript, everything is simply visible.
- **Header**: a search bar (goes to `/products?q=…`) on every page. At the top of the home page the header sits over the photo with a dark see-through background and blur (`--color-header-on-photo`), white links (10:1 even over a white photo) and the logo as a red badge. Once you scroll, it turns solid white. It stays at the top from 600px wide; on phones it scrolls away.
- **Categories**: a uniform grid (`features/home/CategoryGrid.jsx`).
  - Size: 15 tiles, all the same size: 130px tall on phones, 150px elsewhere.
  - Columns: 2 on phones, 3 on tablets, 4 on laptops (1200–1366px), 5 on wider screens.
  - Order: the agreed category order, with Other last.
  - Last row: where the last row would be one short (4 and 2 columns), a "View all products" tile fills it; otherwise a "View all products" button sits below.
  - Surfaces: red, near-black and white-with-border, in diagonal bands by row and column, so neighbouring tiles never match at any width. Red tiles carry a faint geometric pattern.
  - Icons: Phosphor duotone (MIT, `@phosphor-icons/react`), loaded as a separate chunk.
  - Hover and focus: the tile lifts, the icon scales and an arrow slides in. None of that happens with reduced motion; on touch screens the arrow is always shown.
  - Photos: if `client/public/images/categories/<slug>.jpg` exists, it fills the tile with a dark gradient and white label (`plugins/categoryPhotos.js` lists them, so missing ones are never requested). Under 150 KB, about 600 × 450; filenames are in that folder's README.
- **Footer pages**: `/about`, `/contact`, `/faq`, `/returns`, `/terms`, `/privacy`. Their text is Markdown in `client/src/content/pages/*.md`, rendered safely by `components/Markdown.jsx` (headings, paragraphs, lists, bold, links; no raw HTML). An empty file shows "We're preparing this page."
- **Claims**: the trust and how-it-works copy only states what the platform's rules do (ID-checked shops, reviewed listings, one checkout through Flutterwave, payment held until shipping). There are no statistics or testimonials.

## Auth

- `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`, `PATCH /api/auth/me` (name, country, phone).
- The session is a JWT (HS256, `JWT_EXPIRES_IN`, default 7 days) in an httpOnly, SameSite=Lax cookie named `ticsto_session` (`Secure` in production). The client never sees the token.
- The token holds the user id and a session version. Role, active status and the current session version are read from the database on each request, so promoting, demoting or disabling an account takes effect immediately, and raising the session version (a password reset) signs the user out everywhere.
- Passwords are hashed with scrypt (Node's standard library). Login answers the same way for an unknown email and a wrong password. Register and login are limited to 20 attempts per IP per 15 minutes.
- Everyone signs up as a buyer. A user becomes a seller when an admin approves their shop (step 3). Admins are made with `npm run create-admin`.
- **Resetting a password** (any account, e.g. a seller who's locked out): on the machine with `server/.env`, run `npm run reset-password` in `server/`. It asks for the account email (refuses if no account uses it), then the new password twice, hidden (8–128 characters). It stores only the new hash, signs that account out on every device, and prints the email, role and time, never the password. There is no web route for it. There is no audit log yet; the change is recorded on the account (`passwordChangedAt`).
- **Sign-in and sign-up forms**: emails are trimmed and lower-cased before sending; email fields use the email keyboard with no auto-capitals or spell-check (`autocomplete="username"` on sign-in, `"email"` on sign-up). Password fields have a show/hide button (Phosphor Eye / EyeSlash, a real button with `aria-label` and `aria-pressed`, 44px); the password is hidden again on submit, so browsers still offer to save it, and when the page is left. **Remember my email** (sign-in) keeps only the email in this browser's `localStorage` (`ticsto.rememberedEmail`); unticking removes it. The password and the session token are never stored by page scripts.
- Server guards: `requireAuth` and `requireRole(...roles)` in `server/src/middleware/auth.js`. Client guards (`client/src/routes/RequireAuth.jsx`) only hide pages; the API enforces access.
- Deployment note: the cookie is SameSite=Lax, so the web app and the API must be on the same site (e.g. `ticsto.com` and `api.ticsto.com`). Behind a proxy, Express's `trust proxy` must be set so rate limiting sees real IPs (step 11).

## Shops and seller approval

- A signed-in buyer applies at `/seller`: business name and description, full name (as on ID), phone, address, country, payout account, a government ID photo (required) and a business registration (optional).
- Seller countries come from `SELLER_COUNTRIES` (default `NG`). Each country needs a payout currency in `PAYOUT_CURRENCIES` (`server/src/config/business.js`).
- Admins review at `/admin/shops`. **Approve** makes the shop public at `/shops/:slug` and turns the owner into a `seller`. **Request changes** needs a reason, which the seller sees; they can then fix the details and resubmit.
- Admin accounts can't apply.

**Private data**

- ID and registration files are checked by their content (JPEG/PNG/WebP for the ID; PDF is also allowed for registration), up to 5 MB each.
- Files are encrypted (AES-256-GCM, `DATA_ENCRYPTION_KEY`) before they're written, under random names, in `PRIVATE_UPLOAD_DIR`. That folder is git-ignored and never served.
- The only way to read a file is `GET /api/admin/shops/:id/documents/:docId`, which requires an admin and responds with `no-store`.
- Private details live in a separate `ShopVerification` collection, so public shop queries can't return them. `GET /api/shops/:slug` returns only name, slug, description, country, rating and join date.
- The full payout account number is stored encrypted. Sellers and admins see only the last 4 digits. Step 8 uses the full number to register the account with Flutterwave.
- When a seller replaces a document, the old file is deleted.
- Before deployment the local-disk storage must be swapped for a private cloud bucket (see NEEDS.md), because files on a server's local disk can be lost on redeploys.

## Products

- **Categories**: the 15 v1 categories live in `server/src/data/categories.js` and are added by `npm run seed:categories`. They're flat, and Services is left out because escrow assumes shipping. Admins can set a per-category commission override, or hide a category, at `/admin/categories`. Empty means the default `COMMISSION_RATE`.
- **Sellers** (approved shop required) manage products at `/seller/products`. A product starts as a draft. It needs at least one photo before it can be sent for review. Only drafts can be deleted; anything else is archived.
- **Prices** are entered in US dollars and stored as whole cents. The conversion parses the text, never floating point, so `0.29` is 29 cents.
- **Re-review rule** (decision 4.2): on a live product, changing the title, description, category or photos (adding, removing or reordering) sends it back to the queue and hides it. Price, stock and SKU changes stay live.
- **Admins** review at `/admin/products`. Approve, or request changes with a reason the seller sees. A product can only go live if its shop is approved.
- **Buyers** browse `/products` with search (MongoDB text search on title and description), category, price range, sort and pages of 24. Product pages are at `/products/:id/:slug`. Shop pages list their products.
- Only approved products from approved shops are ever returned publicly. Suspending a shop hides its products.

**Photos**

- Up to 8 per product, JPEG/PNG/WebP, 5 MB each, checked by content.
- Stored on Cloudinary (`server/src/services/imageStore.js`) with signed uploads; the API secret never leaves the server.
- Until `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY` and `CLOUDINARY_API_SECRET` are set, uploads are refused with "Photo uploads aren't available yet…". The server logs which variables are missing at startup and on each attempt.
- Photos are shown through Cloudinary transformations: resized, compressed, and with metadata such as GPS location stripped.

## Cart and checkout

- **Cart**: kept in the browser (`localStorage`, product ids and quantities only). Every time it's shown, the server prices it (`POST /api/cart/quote`), so prices always come from the database. Lines are grouped by shop, and every problem is listed: sold out, not enough stock, item no longer available, shop has no shipping fee yet, delivery outside the shop's country, buying from your own shop.
- **Shipping**: each seller sets one flat fee per order in US$ on their dashboard (0 = free). Buyers can't check out from a shop until it's set.
- **Checkout**: needs a signed-in buyer. `POST /api/checkout` creates one order per shop, all sharing one `checkoutId`, so the buyer pays once. Checkout stops (409) if the total differs from what the buyer saw.
- **Domestic only by default**: the delivery address must be in the shop's country. Set `ALLOW_CROSS_BORDER=true` to allow cross-border orders.
- **Money** (USD cents, `server/src/services/pricing.js`):
  - commission is worked out per line on the item price only, with the shop's override first, then the category's, then `COMMISSION_RATE`, rounded half up to a whole cent (full rule under "Commission" below);
  - seller net = items + shipping − commission.

**Stock reservation** (`server/src/services/stock.js`)

- **Placing an order** takes the stock straight away for `STOCK_RESERVATION_MINUTES` (default 15). Each product's stock is updated with a single "only if enough is left" database operation, so two buyers can never both get the last item. If one line fails, the lines already taken are put back.
- **When time runs out**: a job runs every minute and gives the stock back to unpaid orders, which are then cancelled. Cancelling, or starting a new checkout, also releases it.
- **Payment arrives** (step 6 calls `claimStockForPaidOrder`):
  - if the reservation is still held, the stock is kept;
  - if the reservation had expired, it tries to take the stock again;
  - if the stock has sold out meanwhile, the order is **flagged `refund_needed`**. It's listed at `/admin/orders` and logged as `REFUND NEEDED`.
- **Limits**: one active checkout per buyer, and checkouts are rate-limited (20 per 15 minutes), so nobody can hold all the stock.
- **Cancelling and returning the stock** are saved in one database transaction, so a crash can't lose stock in between.

## Payments (Flutterwave, test mode only)

- **Test mode only**: the server refuses to start if `FLW_SECRET_KEY`, `FLW_PUBLIC_KEY` or `FLW_ENCRYPTION_KEY` is not a test key (`FLWSECK_TEST-…`, `FLWPUBK_TEST-…`). Without keys it still starts, and "Pay now" says payments aren't set up.
- **Currency**: buyers in Nigeria pay in NGN. Prices stay in US$ cents in the database.
- **Exchange rate** (`server/src/services/fx.js`):
  - fetched from Flutterwave's rates API (`GET /v3/transfers/rates`) and reused for 10 minutes;
  - locked when the order is placed and stored on each order (`charge.fxRate`, `charge.fxLockedAt`), with every amount converted to kobo: total, commission and seller net (commission + seller net = total, exactly);
  - the seller is paid `charge.sellerNetMinor` in step 8, at that same rate, so TICSTO carries no FX risk;
  - if Flutterwave can't be reached, the last rate is used for up to 60 minutes; after that, checkout is refused ("We can't confirm today's exchange rate…", 503) and no stock is held. The cart then shows US$ only;
  - rates outside ₦100–₦100,000 per US$1 are rejected as implausible;
  - **test mode only**: if there's still no rate and all three `FLW_*` keys are set and are test keys, `TEST_FALLBACK_NGN_RATE` (default 1500 NGN per US$1) is used. The order records `charge.fxSource: 'test_fallback'`, and the cart, order page and order lists show **TEST RATE**. With any live key, or a missing key, it never applies;
  - for local development without keys, `FX_MANUAL_NGN_PER_USD` sets a fixed rate (refused when `NODE_ENV=production`).
  - The rates call is `GET /v3/transfers/rates?amount=100&destination_currency=USD&source_currency=NGN`; NGN per US$1 = `source.amount / destination.amount`. Flutterwave documents this endpoint for transfer quotes (updated 3–4 times a day) and says not to use it for FX trading. Before live mode, a dedicated rate source should be added (see NEEDS.md 6.5).
- **Paying** (redirect flow): `POST /api/checkout/:checkoutId/pay` creates a Flutterwave payment (card, bank transfer, USSD) for the whole checkout and returns the link. Each attempt gets its own reference, `ticsto-<checkoutId>-<attempt>`. Only possible while the stock is held.
- **Verifying**: Flutterwave sends the buyer back to `/checkout/:checkoutId?transaction_id=…`. The page calls `POST /api/checkout/:checkoutId/verify`, and the server asks Flutterwave (`GET /v3/transactions/:id/verify`) for the real status, reference, currency and amount. The redirect's own `status` is never trusted. Orders are marked paid (escrow held) only if the payment is successful, belongs to this checkout, is in the order's currency and covers the full total. Too little money or the wrong currency is flagged `payment_mismatch` and logged instead.
- **Webhook**: `POST /api/payments/flutterwave/webhook`. The `verif-hash` header must equal `FLW_WEBHOOK_HASH` (constant-time compare), or it gets 401. For `charge.completed` the server re-verifies with Flutterwave exactly as above and ignores the amounts in the body. Marking paid is a single conditional update per order, so the redirect and the webhook arriving together can't mark an order paid twice.
- **Late payments**: if the 15 minutes ran out first, the stock is taken again; if it sold out meanwhile, the order is flagged `refund_needed` (see stock reservation).
- **Flutterwave fee**: `PROCESSOR_FEE_PAYER=platform`. The fee reported by Flutterwave is stored per order (`charge.processorFeeMinor`) and comes out of TICSTO's commission, not the seller's net.
- **Refunds** are manual for now, in the Flutterwave dashboard.
- **Trying it locally**: set the test keys, place an order, press **Pay now** and use a Flutterwave test card (listed in Flutterwave's docs under "Testing helpers"). The webhook can't reach `localhost`, so locally the return page does the verification; after a "still processing" answer, **Check again** asks Flutterwave once more.

## Admin dashboard

- **`/admin` is the admin dashboard** (admins only). It's computed live from orders, the ledger, payouts, shops, products, disputes, listing reports and users; nothing new is stored.
- **`GET /api/admin/dashboard?range=today|7d|30d`** (default `7d`; `server/src/services/dashboard.js`). Ranges are whole days in Lagos time, up to now; the previous period is the same days shifted back, cut at the same time of day.
  - **Money**, in kobo (NGN orders), each with the previous period and a % change (`null` = nothing to compare with):
    - **sales:** paid orders in the range;
    - **commission:** TICSTO's net commission from the ledger;
    - **in escrow:** counted from the orders whose escrow is held right now, or frozen for an open dispute. Released and refunded orders don't count. It's compared with what was held at the end of the previous period, by the same rule.

      The ledger's escrow balance is returned as `checks` and should be equal. If it isn't, the escrow card shows a warning, and `npm run check:escrow` (in `server/`) lists the orders whose ledger entries don't match their status. It only reads; `npm run check:escrow -- --fix` writes a missing payment or release entry.

      The same check runs on its own when the server starts and once a day. A mismatch is logged as `ESCROW MISMATCH` with the order numbers, counted in `checks.escrowMismatchedOrders`, and shown as the same warning on the escrow card. It is never fixed automatically.
    - **paid out:** confirmed payouts to sellers.
  - **Orders by status:** orders placed in the range, as paid, shipped, delivered, completed, problem reported, or cancelled/refunded.
  - **New buyers and new sellers:** shops approved in the range.
  - **Sales over time:** one point per day, with zeros filled in.
  - **Top 5 shops** by sales.
  - **Needs you:** pending shops and products, open disputes and listing reports, payout accounts to review, and payout runs waiting for approval.
  - Everything uses aggregation pipelines, with indexes on order paid/created dates, user and shop dates, and payout review status.
- **Page** (`client/src/features/admin/dashboard/`, loaded only when an admin opens it):
  - a greeting with a range switcher;
  - 4 KPI cards with count-up and change badges (an arrow plus words, not colour alone);
  - a sales area chart and an orders donut, **hand-built in SVG** (no chart library). The line uses monotone interpolation: it never overshoots the busiest day or dips below zero;
  - top shops, "Needs you" cards linking to each admin page, and new-people chips;
  - skeleton loading, friendly empty states, 4/2/1 columns, and it respects reduced motion.
  - The chart can be read by mouse, by keyboard (arrow keys) and by screen reader (a hidden data table).
  - Icons come from `lucide-react`.
- **Client tests:** `npm test` runs the Node logic tests, then Vitest + Testing Library component tests (`*.spec.jsx`, jsdom).

## Blog, sitemap.xml and robots.txt

- **Writing posts:** admins write posts in **Admin › Blog**, in Markdown, with a Preview tab. The rules are the site's safe subset: headings, paragraphs, lists, bold, links. A post is saved as a draft, then published. The byline is always "TICSTO", and there are no comments, tags, scheduling or RSS (decision B.1). A post's address (`/blog/<slug>`) is fixed once published. Drafts that were never published can be deleted; published posts can be unpublished.
- **Pages served by the API server** (`server/src/blog/`), not the single-page app:
  - `/blog` (10 per page) and `/blog/<slug>` are **server-rendered HTML**, so search engines and link previews see real titles, descriptions and share tags;
  - they're styled with the site's design tokens, run no scripts, and send a strict Content-Security-Policy;
  - post text is escaped, so no HTML in a post ever runs.
- **`/sitemap.xml`** lists the home page, products, categories, approved products and shops, info pages that have text (pages still "being prepared", e.g. Terms and Privacy, are left out), the blog and published posts.
- **`/robots.txt`** blocks /admin, /seller, /account, /checkout, /cart and /api, and points to the sitemap.
- **`SITE_URL`** (e.g. `https://ticsto.com`, in `server/.env`) is used for the full links. It defaults to `CLIENT_URL`.
- **Routing:** in development, Vite passes `/blog`, `/sitemap.xml` and `/robots.txt` through to the API server, so they open on the app's address. At deployment (step 11), the web server must route those paths to the API server the same way.

## Reviews

- **Who:** the buyer of a **completed** order, one review per product per order (not for refunded or partly refunded orders), within **90 days** of completion. It's 1–5 stars with optional text (no photos in v1). The buyer can edit it for **30 days**. Written from the order page.
- **Seller:** one public reply per review, editable for **7 days** (Seller › Reviews).
- **Admin:** **hide** a review with a typed reason (logged), or show it again (Admin › Reviews, with filters for 1–2 stars and hidden). Hidden reviews leave the ratings; the buyer sees "hidden by TICSTO" and never the reason.
- **Public:** product and shop pages list visible reviews, newest first, 20 at a time, with the average rating. Reviewers are shown as first name + initial ("Bola A."). Ratings are recalculated whenever a review is written, edited, hidden or shown.

## Listing reports

- **Reporting:** signed-in users can **report a listing** from its product page, choosing a reason with optional details.
  - one open report per user per product, and at most 10 reports a day;
  - sellers can't report their own listings;
  - the reporter only sees "Thanks, we'll review it".
- **Nothing is hidden automatically.** Admin › Listing reports shows products with open reports, most-reported first, with each report's details.
- **Admin decisions** (reason required, logged):
  - **dismiss**: nothing changes for the listing;
  - **take action**: the product goes back to the seller as "changes needed", with the reason they see. Optionally the shop is suspended too.

## Disputes and refunds

- **Taking part:** a buyer's problem report freezes the order's payment (step 7). The buyer, the seller and admins share one page (`/disputes/:id`, or `/orders/:orderId/dispute`):
  - a message thread;
  - evidence: photos or PDFs, 5 per person, 5 MB each, stored privately and encrypted like seller ID documents, and only shown to those three through the API;
  - the seller is asked to respond within 3 days, and an admin can decide at any time.
- **A frozen payment is never released by the timer.** Only an admin decision (`POST /api/admin/disputes/:id/decide`, reason required) settles it:
  - **release to the seller:** paid at once (normal release, `dispute_resolved`);
  - **full refund:** order Refunded, escrow → refund owed to the buyer, no commission;
  - **partial refund** (₦ amount): the refund comes out of the items first, then shipping. Commission is only on the items the seller keeps (the order's commission scaled down, rounded half up). The rest is released to the seller. Order Partly refunded; `order.settlement` holds the final split (refund + commission + seller net = total).
- **Refunds are sent by hand in the Flutterwave dashboard:** the decision is recorded as owed, then an admin marks it sent with Flutterwave's reference (`POST /api/admin/refunds/:id/sent`, reason required). Admin › Disputes lists the refunds to send.
- **Other refunds** (`POST /api/admin/orders/:id/refund`, from the order's Details in Admin › Orders, reason required):
  - **sold out before payment** (`refund_needed` flag): the whole order is refunded from escrow;
  - **paid twice** (`duplicate_payment`) or **wrong amount or currency** (`payment_mismatch`): that money is recorded as received and owed straight back. These flags now record the amount, currency and Flutterwave transaction.
  - **completed order** (e.g. a chargeback, decision 9.4): reduces what the seller is owed and TICSTO's commission on the refunded items. If the seller was already paid, the admin is warned first. Confirming leaves a debt, which the next payout runs take off the seller's payouts (held as `refund_deduction` while they owe more than they're due). Sellers see "You owe TICSTO …" on Seller › Payouts.
- **Ledger:**

  | Movement | Debit | Credit |
  |---|---|---|
  | Refund decided, money in escrow (`refund:<refund>`) | Escrow | Refund owed to buyer |
  | Rest released after a partial refund (`release:<order>`) | Escrow | Owed to seller + TICSTO commission |
  | Payment not part of the order (`refund:<refund>`) | Buyer payments | Refund owed to buyer |
  | Refund after completion (`refund:<refund>`) | Owed to seller + TICSTO commission | Refund owed to buyer |
  | Refund sent (`refund-sent:<refund>`) | Refund owed to buyer | Refunds |

- Every decision and refund is in the admin action log with its reason.

## Admin action log, suspensions and bans

- **Action log** (`AdminAction`, append-only like the ledger): every admin decision is recorded with the admin, time, target and the typed reason (decision 9.1). This covers shop and product approvals and rejections, suspensions, bans, cancelled referrals and payout decisions, and step 9's dispute, refund, review and report decisions as they're built. See it at **Admin › Activity**, and on each shop's and account's page.
- **Suspend a shop** (`POST /api/admin/shops/:id/suspend`, reason required; **Reinstate** likewise):
  - its products disappear and it can't take new orders;
  - money owed stays owed, and payout runs hold it (8.7);
  - the seller can still see and ship orders already paid, and see payouts.
- **Ban an account** (**Admin › Accounts**, `POST /api/admin/users/:id/ban`, reason required):
  - the account can't sign in and is signed out everywhere (its session version is raised);
  - its shop is suspended, or turned down if still waiting for review;
  - its paid orders as a buyer go through as normal;
  - admins can't be banned here, and nobody can ban themselves.
- **Unban** lets the account sign in again. Its shop stays suspended until an admin reinstates it.

## Payouts (Flutterwave Transfers, test mode only)

Backend: `server/src/services/payouts.js`. Pages: **Seller › Payouts** (owed / on the way / paid, payout account with the bank list, payout history) and **Admin › Payouts** (accounts to review, failed or unknown payouts with Retry or settle, runs; each run's page approves or rejects it and shows every transfer attempt and the held sellers).

- **Switch**: nothing is sent unless `PAYOUTS_ENABLED=true` (default `false`). Live Flutterwave keys are refused at startup, as for payments.
- **Daily run** (from `PAYOUT_RUN_HOUR`, default 9:00 Lagos time; admins can also create one now): each seller's released orders that aren't in a payout yet become **one payout** (sum of their `charge.sellerNetMinor`, at each order's locked rate). Only one active run per day (waiting, approved or sent), and none while another waits for approval. If a day's run was rejected and nothing was sent, an admin can create a new run for that day (the daily job won't do it by itself). A day whose payouts were sent can never get a second run. Older databases have their index updated at startup.
- **Held sellers** (money stays owed, shown in the run): below `PAYOUT_MINIMUM_NGN` (default ₦1,000; carried over), shop not approved (e.g. suspended), no bank chosen from the list yet, payout account changed (waiting for an admin), account name doesn't match. Before a seller's first payout the account holder's name is checked with Flutterwave (`/accounts/resolve`) against the name on their application; a mismatch is held for admin review.
- **Approval**: an admin approves the run (decision 8.4). Each payout is checked again (shop still approved, same account) and sent with `POST /v3/transfers`. The reference is fixed per attempt (`ticsto-po-<payoutId>-<n>`), so the same attempt can never pay twice. TICSTO pays the transfer fee.
- **Status**: a job asks Flutterwave about transfers in progress every 5 minutes, and the webhook handles `transfer.completed` (re-fetching the transfer, as for payments).
  - SUCCESSFUL: paid.
  - FAILED: back to owed, and **retried automatically once**; a second failure is left for an admin (Retry).
  - NEW / PENDING: wait. Never retried.
  - No answer when sending (timeout, 5xx): **unknown**, never retried. An admin checks the reference in the Flutterwave dashboard and settles it as paid or not sent.
  - Refused by Flutterwave (4xx, e.g. low balance): failed, back to owed, no automatic retry.
- **Payout accounts**: sellers pick their bank from Flutterwave's list (`GET /api/banks`, cached a day; includes OPay and PalmPay; bank accounts only, decision 8.3). `PUT /api/seller/payout-account` sets or changes it: choosing a bank for the same account number isn't a change, but a new number or bank holds payouts until an admin approves (`POST /api/admin/shops/:id/payout-account/approve`). If the bank list can't be loaded, the application still accepts a typed bank name; the seller then picks from the list before their first payout.
- **Ledger** (one transaction each, fixed ids):

  | Movement | Debit | Credit |
  |---|---|---|
  | Sent (`payout-sent:<payout>:<reference>`) | Owed to seller | In transit |
  | Paid (`payout-paid:<payout>`) | In transit | Seller paid |
  | Failed / refused / not sent (`payout-failed:<payout>:<reference>`) | In transit | Owed to seller |
  | Transfer fee (`transfer-fee:<payout>`) | Flutterwave fees | Buyer payments (Flutterwave balance) |

- **Testing**: in test mode, Flutterwave leaves transfers PENDING unless the reference ends in `_PMCK` (success) or `_ST_F` (failure), optionally with `DU_<minutes>` (e.g. `_PMCKDU_1`). Set `FLW_TEST_TRANSFER_SUFFIX` to one of those; it's added to TICSTO's reference only while every `FLW_*` key is a test key, and refused at startup if it's anything else. Use Flutterwave's test bank account (Access Bank `044`, `0690000031`). Its account name won't match a test seller, so approve the account once in Admin › Payouts › "Payout accounts to review". Real-world transfers wait for deployment and your go-ahead (decision 8.9).

## Referral codes (program step 1 of 2)

- Every approved shop gets a referral code like `TIC-7KQ2MX` (shown on the seller dashboard with a share link `/seller?ref=CODE`). A valid code from a link on any page is kept in the browser's `localStorage` for 30 days (code only), so it survives signing up or in, and is cleared once the application is sent. Shops approved earlier get one the next time the seller opens their dashboard.
- A new seller can enter a code on their **first** application only; it is recorded as a `Referral` and can't be added or changed afterwards (resubmissions keep it).
- Refused codes: unknown codes, codes of shops that aren't approved, and self-referral: the applicant and the referrer share the user account, email, phone (on the application or the account), payout account number, or the identical government ID photo. Payout account numbers are compared with a keyed hash (`payoutAccountHash`, HMAC with `DATA_ENCRYPTION_KEY`), never in plain text. The message never says which check matched.
- Admins see who referred a shop (and how many shops it referred) on the shop page, and can cancel a referral with a reason.
- **Referral credits** (`server/src/services/referralCredits.js`):
  - **amount:** when an order of a referred shop completes (its payment is released to the seller), the referrer earns **2% of the item amount the seller keeps**. That's after any partial refund, never shipping, rounded half up, at the order's locked rate. It's paid out of TICSTO's commission;
  - **how long:** credits are earned for **12 months from the day the referred shop was approved**. There's no limit on the number of referrals;
  - **when paid:** each credit is held **30 days**, then included in the referrer's next daily payout. It goes in the **same transfer** as their own sales, as a separate line, and the **₦1,000 minimum** applies to the total;
  - **refunds:** a refund on a completed order shrinks or reverses the credit. If the credit was already paid, the referrer owes it back, and it's taken from their next payouts (from their earnings, then their referral credits);
  - **cancelled referrals:** an admin-cancelled referral earns nothing more, and its unpaid credits are reversed; paid ones stay;
  - **what referrers see:** totals only, on the seller dashboard: shops referred, earned, on hold, ready, paid, reversed (`GET /api/seller/referrals`). Admins see the same totals on the shop page.
- **Ledger:**

  | Movement | Debit | Credit |
  |---|---|---|
  | Credit (`referral:<order>`) | Referral expense | Referral payable (referrer's shop) |
  | Reversal, not yet paid | Referral payable | Referral expense |
  | Reversal, already paid | Owed to seller (referrer owes it) | Referral expense |
  | Paid in a payout | Referral payable (as part of "sent") | In transit |

## Orders, escrow and ledger

- **Seller** (`/seller/orders`, `GET /api/seller/orders`): sees their paid orders (never unpaid or cancelled ones), with the delivery address, what the buyer paid, TICSTO's commission and what they receive. **Mark as shipped** (`POST /api/seller/orders/:id/ship`, optional tracking note up to 300 characters) starts the escrow timer: `ESCROW_DAYS` (default 14) from shipping. Orders flagged `refund_needed` can't be shipped.
- **Buyer** (order page): **I've received it** (`POST /api/orders/:id/confirm-delivery`) marks the order delivered. The payment is released to the seller `CONFIRMATION_DISPUTE_HOURS` (default 48) after that; until then the buyer can still report a problem. If the buyer confirms in the last 48 hours of the 14 days, release can be up to 48 hours later than the 14-day date. **Report a problem** (`POST /api/orders/:id/dispute`, reason and description) opens a dispute and **freezes escrow**: no early or automatic release until it's resolved. Resolving disputes (refund or release) comes in step 9.
- **Automatic release**: a job runs every 10 minutes and releases escrow for shipped orders whose `ESCROW_DAYS` have passed, and for delivered orders whose confirmation window has ended (`server/src/services/escrow.js`).
- **Commission** (how the code works; pinned by `server/tests/pricing.test.js`):
  1. For each order line, US$ cents: line total = unit price × quantity. Shipping is never commissioned.
  2. Commission for the line = line total × 5% (`COMMISSION_RATE`; a shop or category override replaces it), **rounded half up to a whole cent**, using whole-number arithmetic (the rate is turned into basis points first). Example: $25.50 → 127.5¢ → **128¢**.
  3. The order's commission is the sum of its lines' commissions. Because each line is rounded, an order with several lines can differ by a cent from rounding the whole subtotal once (two 10¢ lines: 1¢ + 1¢ = 2¢, versus 1¢ on 20¢). This is per line because lines can have different rates.
  4. Converted at the rate locked at checkout: commission in kobo = commission cents × rate, **rounded half up to a whole kobo**. Items and shipping are converted the same way.
  5. Seller's net (kobo) = items + shipping − commission, so commission + seller net = what the buyer paid, exactly. TICSTO pays the Flutterwave fee.
- Every state change is a single conditional database update, so the buyer confirming while the timer fires (or a double click) releases once.
- **Ledger** (`server/src/services/ledger.js`): every money movement is a balanced double-entry transaction, in the order's currency (kobo for NGN):

  | Movement | Debit | Credit |
  |---|---|---|
  | Payment verified (`payment:<orderId>`) | Buyer payments (Flutterwave balance) | Escrow |
  | Flutterwave fee (`fee:<orderId>`) | Flutterwave fees | Buyer payments |
  | Escrow released (`release:<orderId>`) | Escrow | Owed to seller (net) + TICSTO commission |

  Entries can't be edited or deleted (corrections are new entries). The transaction ids are fixed per order and the ledger has a unique index, so recording the same movement twice is impossible. A dispute moves no money, so it writes no entry. Payouts (step 8) will move "owed to seller" to "seller paid".
- **Admin** (`/admin/orders`): "Needs attention" list, then every order with filters (status, escrow, order number / buyer email / shop, date range, needs attention only), 50 per page. **Details** shows the amounts, history and the order's ledger entries.
- **Known limit**: without database transactions, a crash right after an escrow release and before its ledger entry is written would leave that entry missing (step 11 can add transactions; payment entries are re-written on every verification, so those heal).

## Money movements are all-or-nothing

Wherever an order, refund or payout changes state and the ledger is written, both are saved in one MongoDB transaction (`server/src/config/transactions.js`): if anything fails part-way, nothing is saved. Covered: payment confirmed (redirect and webhook), escrow released (job, after the buyer confirms, after a dispute), dispute decisions, refunds recorded and marked sent, payout runs (create, reject, cancel), payout sent / paid / failed / settled by an admin, referral credits (created, reduced, reversed, released from a cancelled payout), and cancelling an unpaid order with its stock.

**Repeats are no-ops.** Each change is guarded by its current state (e.g. "only if the escrow is still held"), and each ledger movement has a fixed id (`payment:<order>`, `release:<order>`, `refund:<refund>`, …) with a unique index. A repeated webhook, a job run twice, or two requests at once: the second finds the state already changed (or conflicts and is retried by MongoDB, then finds it) and books nothing. Refunds also have one-per-dispute and one-per-flag unique indexes. The admin pages send a `requestId` with a refund, a dispute decision and "refund sent": a repeat of the same request (a double-click, a retried request) returns the first result instead of an error.

**Flutterwave is never called inside a transaction.** Sending a payout is three steps: (1) save the attempt as `sending`, with its fixed reference, and move the money to "in transit" in the ledger; (2) create the transfer at Flutterwave with that reference; (3) save the result in a transaction. If the server stops between (2) and (3), the attempt is left `sending` without a transfer id. The payouts job (every 5 minutes) then looks the reference up at Flutterwave: found, it saves the transfer and settles it (paid, or failed and back to owed) exactly once; not found after 10 minutes, the payout becomes `unknown` and an admin checks the Flutterwave dashboard (never re-sent automatically). The transfer webhook also matches by reference.


Routes are in `client/src/routes/AppRoutes.jsx` (React Router). Areas and their side-nav links are in `client/src/routes/areas.js`:

- Public: `/`, `/products`, `/products/:id/:slug`, `/cart`, `/shops/:slug`, `/cart`, `/checkout`, `/login`, `/register`
- Buyer (signed in): `/account`, `/account/orders`, `/account/profile`, `/checkout`, `/checkout/:checkoutId`
- Seller: `/seller` (any signed-in user: apply, see application status), and for sellers only `/seller/products`, `/seller/products/new`, `/seller/products/:id`, `/seller/orders`, `/seller/payouts`
- Admin (admins only): `/admin`, `/admin/shops`, `/admin/shops/:id`, `/admin/products`, `/admin/products/:id`, `/admin/categories`, `/admin/orders`, `/admin/payouts`, `/admin/disputes`, `/admin/reports`

Pages not built yet show a `PageShell` saying which roadmap step builds them.

## Seller trust checks

**Payout name match** (`server/src/utils/nameMatch.js`). When a seller saves a payout account, the name the bank has for it (through Flutterwave) is compared with the legal name on their verified ID: case, accents, punctuation, word order and titles are ignored, extra or missing middle names are fine, and one initial may stand for a name. Two or more parts agreeing is a **match**, one is **partial**, none is a **mismatch**; when the bank returns no name (lookup failed, empty or unavailable) the result is **unchecked**, never a match. The result is stored on the account. Only a match is approved automatically before the first payout; partial or mismatch holds the account, unchecked leaves it waiting while the payout job and the admin's **Re-check name** button try again. Changing the account resets approval and runs the check again. In **Payouts → Payout accounts to review**, admins see a badge, the bank name and the ID name; anything but a match (unchecked, partial, mismatch) can only be approved with a typed reason of at least 10 characters, saved in the admin action log with the result. Approvals made with one click on an unchecked account before this rule were kept, and flagged once in the action log as "Approved without name check" (a migration at server start). The seller only ever sees "The account name doesn't match your verified ID. Use an account in your own name." or, when unchecked, "We couldn't confirm the account name yet. We'll review it." Payouts only go to approved accounts (checked when the run is made and again just before sending).

**Email verification** (`services/emailVerification.js`, `services/mailer`). A seller confirms their email before they can apply, and a shop can't be approved until its owner has. The seller page sends the link (`POST /api/auth/verify-email/send`, 3 per hour per account); it's signed with the server key, works once and expires in 24 hours (`/verify-email?token=…`, `POST /api/auth/verify-email`). With `MAIL_PROVIDER=console` the email, link included, is printed in the server terminal. Admins and the owners of existing shops are marked verified by a one-time migration that runs when the server starts (recorded in the `migrations` collection, so it never repeats). Buyers see no change. The same mailer will send forgot-password emails later.

**Phone numbers.** The application takes a Nigerian number (+234 or 0 followed by 10 digits) and saves it as `+234XXXXXXXXXX`. With `PHONE_VERIFICATION=off` (the default) it is marked "not verified" and blocks nothing. With `on`, the seller page asks for a 6-digit SMS code (valid 10 minutes, 5 tries, 5 codes per hour) and the shop can't be approved until it's entered. The admin shop page shows email verified and phone verified.

**New-seller hold.** When a shop with fewer than `NEW_SELLER_ORDER_COUNT` (3) completed orders marks an order shipped, `NEW_SELLER_EXTRA_ESCROW_DAYS` (7) are added to that order's automatic release, and the days are stored on the order, so later config changes don't alter it. The buyer confirming delivery (then the 48-hour window) and disputes work as before. The seller sees "Your first orders are held a little longer. This helps protect buyers." with the release date; admin order details show "New seller hold". On the admin shop page the hold can be waived for one shop with a reason (logged); orders already shipped with the hold, not yet delivered, drop the extra days.

## Security

See [SECURITY-REVIEW.md](SECURITY-REVIEW.md) for the pre-launch review: what was checked, what was fixed, and the follow-up list. Rate limits: 1000 API requests per IP per 15 minutes; login 10 per IP and 5 failed sign-ins per account per 15 minutes; register 10 per IP per hour; verification links 10 per IP per 15 minutes; resend 3 per account per hour. The seller's legal ID name, ID documents and payout account numbers are stored encrypted (AES-256-GCM, `DATA_ENCRYPTION_KEY`).

## Business rules (config)

Set in `server/.env`, with defaults in `server/src/config/business.js`:

| Variable | Default | Meaning |
|---|---|---|
| `COMMISSION_RATE` | `0.05` | Commission on item subtotal (not shipping). Category and shop overrides are supported. |
| `ESCROW_DAYS` | `14` | Days after "shipped" before escrow auto-releases to the seller. |
| `CONFIRMATION_DISPUTE_HOURS` | `48` | Hours after the buyer confirms delivery during which they can still report a problem; the seller is paid when it ends. |
| `PROCESSOR_FEE_PAYER` | `platform` | Who pays the Flutterwave fee: `platform`, `seller` or `buyer`. |
| `NEW_SELLER_ORDER_COUNT` | `3` | New-seller hold: applies while a shop has fewer completed orders than this. |
| `NEW_SELLER_EXTRA_ESCROW_DAYS` | `7` | New-seller hold: days added to the automatic release, stored on each order at shipping. |
| `MAIL_PROVIDER` | `console` | Email: `console` prints messages in the server terminal; `resend`, `brevo`, `smtp` are accepted but not connected yet. `MAIL_FROM` sets the sender. |
| `TRUST_PROXY` | (none) | Proxy hops to trust for the visitor's IP behind a host's proxy (usually `1` in production), so rate limits count real visitors. |
| `PHONE_VERIFICATION` | `off` | `on` requires the seller's SMS code before their shop can be approved. `SMS_PROVIDER` (default `console`) sends it. |

Key decisions:

- Buyers pay TICSTO's account in full; sellers are paid by Flutterwave Transfer in a daily payout run: one transfer per seller covering all their released orders (decision 8.1).
- Prices are in USD (stored as integer cents). Nigerian buyers pay in NGN at a rate locked at checkout and stored on the order; sellers are paid at that same locked rate, so TICSTO carries no FX risk.
- Sellers (via shop approval) and products both go through admin approval.
- The cart is client-side. No product variants yet.

## Status

- [x] Folder structure, config, `.env.example` files
- [x] Mongoose models: User, Shop, Category, Product, Order, Payout, Dispute, Review, LedgerEntry, ListingReport
- [x] Express app with MongoDB connection and `GET /api/health`
- [x] Minimal Vite + React client
- [x] Design tokens, global styles, layout (header, footer, container) and home page
- [x] Routing and page shells for buyer, seller and admin areas
- [x] Auth (register, login, JWT cookie, roles, create-admin script)
- [x] Shops: seller application with private ID documents, admin approval
- [x] Products: categories, seller CRUD with photos, admin approval queue, search and filters
- [x] Cart (client-side) and checkout: one order per shop, flat shipping per shop, 15-minute stock reservation, domestic-only setting
- [x] Flutterwave payments (test mode): NGN at a rate locked at checkout, redirect flow, server-side verification, webhook
- [x] Orders, escrow and ledger: seller ships, 14-day escrow from shipping, buyer confirms early (paid 48 hours later), disputes freeze escrow, double-entry ledger, admin order list
- [x] Payouts (test mode): daily run, admin approval, Flutterwave transfers, status checks, retry rules, ledger, seller and admin pages
- [x] Disputes, reviews, listing reports
- [x] Admin dashboard (analytics)
