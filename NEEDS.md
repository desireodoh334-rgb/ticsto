# What TICSTO needs from you

Everything the build is waiting on: accounts, keys, decisions and assets.

**Never paste a secret into chat, an issue or a commit.** Put it in the file named in the "Where" column. `server/.env` and `client/.env` are git-ignored; copy them from the `.env.example` next to them.

Status: ⏳ waiting on you · ✅ done · 💤 not needed yet

## Open items

| # | Item | Variable | Where | Status |
|---|---|---|---|---|
| 2.1 | MongoDB database (a free MongoDB Atlas cluster, or a local install). Needed to run the app yourself; the automated tests use a temporary database. Money movements use database transactions, which every Atlas cluster supports; a local `mongod` needs to run as a replica set (see the README), otherwise transactions are off in development and production refuses to start. | `MONGO_URI` | `server/.env` | ⏳ |
| 2.2 | A long random string for signing logins. Generate it on your machine: `node -e "console.log(require('crypto').randomBytes(64).toString('hex'))"`. The server refuses to start without it. | `JWT_SECRET` | `server/.env` | ⏳ |
| 2.6 | The first admin account. After 2.1 and 2.2, run `npm run create-admin` in `server/` and type the password in your terminal (it is hidden and never saved to a file). Optional: set a default email. | `ADMIN_EMAIL` (optional) | `server/.env` | ⏳ |
| 3.5 | A key that encrypts seller ID documents and payout account numbers. Generate it on your machine: `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`. **Back it up** (e.g. in a password manager): if it's lost, stored documents can't be read. The server refuses to start without it. | `DATA_ENCRYPTION_KEY` | `server/.env` | ⏳ |
| 3.1 | Final list of seller countries, once the client confirms. Default is Nigeria only. | `SELLER_COUNTRIES` (e.g. `NG,GH`) | `server/.env` | ⏳ client to confirm |
| 3.6 | Private storage for seller documents in production: **S3 (decided 2026-10-16)**. Recommended setup: an AWS S3 bucket in `af-south-1` (Cape Town, the closest AWS region to Nigeria) with Block Public Access on, and an access key that can only use that bucket. Alternative: Cloudflare R2. Also worth checking with the client: whether the Nigeria Data Protection Act requires ID documents to stay in Nigeria. | `S3_BUCKET`, `S3_REGION`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | `server/.env` | ⏳ before step 11 (deployment) |
| 3.4 | Cloudinary account for product photos (you're creating it). Dashboard → API Keys. Until these are set, photo uploads show "Photo uploads aren't available yet". Tell me when they're set; don't paste them in chat. | `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | `server/.env` | ⏳ you're setting up |
| 7.1 | Text for the footer pages, from the client. Paste each into its file; until then the page shows "We're preparing this page." **About**, **Contact** (support email, address, hours; the WhatsApp number is in, see S.1), **FAQ**, **Returns** (what can be returned, time limits, who pays return shipping, refunds). | — | `client/src/content/pages/about.md`, `contact.md`, `faq.md`, `returns.md` | ⏳ |
| 7.2 | **Terms of use: pending legal review.** Only paste text a lawyer has approved. | — | `client/src/content/pages/terms.md` | ⏳ pending legal review |
| 7.3 | **Privacy policy: pending legal review.** Only paste text a lawyer has approved. It should cover the seller ID documents and payout details TICSTO stores. | — | `client/src/content/pages/privacy.md` | ⏳ pending legal review |
| 6.1 | Flutterwave **test mode** secret key (Dashboard → Settings → API Keys, test mode on; starts with `FLWSECK_TEST-`). This is the only key the redirect checkout needs. The server refuses to start with a live key. `FLW_PUBLIC_KEY` and `FLW_ENCRYPTION_KEY` are optional (test keys only if set). | `FLW_SECRET_KEY` | `server/.env` | ⏳ you're setting up |
| 6.2 | `VITE_FLW_PUBLIC_KEY` is **not needed**: the redirect flow never loads Flutterwave in the browser. Leave it empty. | — | — | ✅ not needed |
| 6.3 | Webhook secret hash: a long random phrase you choose. Enter the same phrase in the Flutterwave dashboard (Settings → Webhooks → Secret hash). The webhook URL itself is set at deployment (step 11), since Flutterwave can't reach localhost. | `FLW_WEBHOOK_HASH` | `server/.env` | ⏳ |
| 6.4 | Optional, local development only: a fixed exchange rate to use when no Flutterwave key is set, e.g. `1500`. Refused in production. | `FX_MANUAL_NGN_PER_USD` | `server/.env` | 💤 optional |
| 6.5 | **Before live mode:** choose a dedicated exchange-rate source. Flutterwave's transfer-rates endpoint fails on your test account ("Unable to complete request. Please contact admin") and Flutterwave says it isn't meant for FX. Ask Flutterwave support whether it's enabled for your account in test and live mode. Recommendation: Flutterwave's rate as the main source (it's what you'd actually pay out at) once support enables it, plus a second provider (e.g. Open Exchange Rates or a CBN/NAFEM feed) cross-checked within ±3%; if both fail, the last rate is used for up to 60 minutes, then checkout pauses. Not built yet. | (later, e.g. `FX_BACKUP_API_KEY`) | `server/.env` | ⏳ before live mode |
| 7.6 | Your call: keep commission rounded **per line** (current), or round **once on each order's item subtotal** (per rate) as you described? The difference is at most half a cent per line (e.g. 1¢ on a 2-line order). Not changed until you decide. | — | answer in chat | ⏳ |
| R.6 | Your call: the self-referral "ID document" check (R.4) can only match an **identical ID photo file**, because the application collects a photo, not the ID number. To check ID numbers properly, add an "ID number" field (e.g. NIN) to the seller application, stored encrypted like the account number? It's also personal data to cover in the privacy policy (7.3). | — | answer in chat | ⏳ |
| D.1 | **Digital products: client to answer.** Whether sellers may give a link instead of uploading a file, and whether digital sales may be cross-border (decision 5.4 is domestic only). File types are settled in D.3. Not built until answered. | — | answer in chat | ⏳ client to confirm |
| L.1 | **Legal review: digital products.** The Terms of use need a "no returns on digital goods" clause (and download limits) before digital products launch. Lawyer-approved text only (see 7.2). | — | `client/src/content/pages/terms.md` | ⏳ pending legal review |
| L.2 | **Legal review: referral program.** Terms for referral earnings (who qualifies, 12-month limit, reversals, cancellation for abuse), and whether referral income has tax or reporting obligations in Nigeria. | — | lawyer / accountant | ⏳ pending legal review |
| 9.10 | The public site address, for full links in `sitemap.xml` and the blog's share tags, e.g. `https://ticsto.com`. Until it's set, `CLIENT_URL` is used. Needed before deployment (step 11), which also routes `/blog`, `/sitemap.xml` and `/robots.txt` to the API server. | `SITE_URL` | `server/.env` | ⏳ before step 11 |
| 4.6 | After pulling step 4, add the categories once: `npm run seed:categories` in `server/`. | — | your terminal | ⏳ |

## Later steps

| # | Item | Variable | Where | Status |
|---|---|---|---|---|
| 2.5 | Email provider for verification links (built; printed in the terminal until a provider is connected) and later password reset. Choose Resend, Brevo or SMTP; connecting it is a later step, then its key goes in `server/.env` (name given then). | `MAIL_PROVIDER`, `MAIL_FROM` | `server/.env` | 💤 |
| 2.7 | SMS provider for seller phone codes (built behind `PHONE_VERIFICATION=off`). Choose one (e.g. Termii, Africa's Talking, Twilio); connecting it is a later step. | `PHONE_VERIFICATION`, `SMS_PROVIDER` | `server/.env` | 💤 |

## Assets

| # | Item | Where | Status |
|---|---|---|---|
| A.2 | Category tile photos (optional, any or all). Exact filenames are in `client/public/images/categories/README.md`, e.g. `fashion.jpg`, `food.jpg`. JPEG under 150 KB, about 600×450 (all tiles are the same size). Tiles without a photo show an icon. | `client/public/images/categories/` | 💤 optional |
| A.1 | TICSTO logo (SVG preferred). Until then the header shows a red "TICSTO" wordmark. | send the file, it goes in `client/public/` | 💤 optional |

## Working agreement

- After every step, Claude sends a copyable build report (what was built, files, how to run and check it) and a zip of the code.

## Decisions made

Approved by you on 2026-10-13. Ask before changing any of these.

| # | Decision |
|---|---|
| 1.1 | Build roadmap step 1 (routing and page shells) before auth, as its own pull request. |
| 2.3 | The login token is kept in an httpOnly cookie (page scripts can't read it). |
| 2.4 | A login lasts 7 days (`JWT_EXPIRES_IN`, default `7d`). |
| 2.5 | Email verification and password reset come later, once an email provider is chosen. |
| 2.6 | The first admin is created with a one-time `npm run create-admin` script that prompts for the password. |
| 2.7 | Sign-up asks for name, email, password (8–128 characters), country (required) and phone (optional). |
| 3.1 | Seller countries are a config list (`SELLER_COUNTRIES`), Nigeria only by default. (2026-10-16) |
| 3.2 | Sellers submit: full name, phone, business name, address, country, payout account, a government ID photo, and a business registration only if they have one. ID and registration files are private: no public URL, admin-only access, never in a public API response. (2026-10-16) |
| 3.3 | *Updated 2026-10-16:* the payout account is collected with the seller application (step 3), stored encrypted with only the last 4 digits shown. Step 8 registers it with Flutterwave. (Originally planned for step 8.) |
| 3.4 | No shop logos or banners for now; image uploads come in step 4. (2026-10-16) |
| 3.6 | Seller ID documents go to a private AWS S3 bucket before deployment (step 11). (2026-10-16) |
| 4.1 | Categories (flat, 5% default commission, per-category override supported): Fashion, Electronics, Phones & Accessories, Beauty, Home & Kitchen, Furniture, Shoes & Bags, Health & Personal Care, Baby & Kids, Sports, Automotive, Books, Food, Agricultural Products, Other. No Services in v1 (escrow assumes shipping). Seeded as data. (2026-10-16) |
| 4.5 | A product needs at least one photo before it can be sent for review. Only drafts can be deleted; other products are archived. (Claude's default, 2026-10-16; say if you want it different.) |
| 5.1 | Buyers must sign in to check out; the cart works without signing in. (2026-10-16) |
| 5.2 | A cart with several shops becomes one order per shop, paid in one payment. (2026-10-16) |
| 5.3 | Each seller sets one flat shipping fee per order, in US$ (0 = free). Buyers can't order from a shop until it's set. (2026-10-16) |
| 5.4 | Domestic only for v1, as a setting: `ALLOW_CROSS_BORDER=false`. (2026-10-16) |
| 5.5 | Stock is reserved for 15 minutes during payment (`STOCK_RESERVATION_MINUTES`). If payment succeeds after the stock sold out anyway, the order is flagged for refund, shown at Admin > Orders and logged. (2026-10-16) |
| 5.6 | Prices shown in US$ only for now; the local-currency estimate comes with Flutterwave rates in step 6. (2026-10-16) |
| 6.1 | Nigerian buyers are charged in NGN. The exchange rate (from Flutterwave's rates API) is locked at checkout and stored on each order; the seller is paid at that same locked rate, not a payout-time rate, so TICSTO carries no FX risk. *(Replaces the earlier plan of a payout-time rate with TICSTO absorbing FX differences.)* If no rate under 60 minutes old is available, checkout is refused with a clear message. (2026-10-23) |
| 6.2 | `PROCESSOR_FEE_PAYER=platform`: TICSTO pays the Flutterwave fee (a config switch). (2026-10-23) |
| 6.3 | Payment methods: card, bank transfer and USSD. (2026-10-23) |
| 6.4 | Flutterwave redirect (hosted page) flow. (2026-10-23) |
| 6.5 | Every payment is verified server-side with Flutterwave before an order is marked paid; the redirect is never trusted alone. A webhook (with the secret hash) does the same check. Test mode only until you say otherwise. (2026-10-23) |
| 6.7 | Test mode only: if Flutterwave's rate lookup fails and every Flutterwave key is a test key, a fixed fallback rate (`TEST_FALLBACK_NGN_RATE`, default 1500) is used, recorded on the order and shown as "TEST RATE". It never applies with live keys. (2026-10-23) |
| 7.1 | The seller marks an order shipped, with an optional tracking note (free text, up to 300 characters). The escrow timer (`ESCROW_DAYS=14`) starts at shipping. (2026-10-23) |
| 7.2 | *Changed 2026-10-24:* the buyer can confirm delivery once the order is shipped. The seller is paid `CONFIRMATION_DISPUTE_HOURS` (default 48) after the confirmation; during that window the buyer can still report a problem, which freezes the payment. (Replaces "confirming releases the payment at once and is final".) |
| 7.3 | The buyer can report a problem (opens a dispute) while the payment is still held, whether or not the order has shipped. This freezes escrow. Only opening is built now; resolving (refund or release) is step 9. (Claude's default, 2026-10-23.) |
| 7.4 | Every money movement is an append-only double-entry ledger transaction in the order's currency at the locked rate. Commission is recognised when escrow is released, not at payment. (Claude's default, 2026-10-23.) |
| 7.5 | Orders flagged "refund needed" can't be marked shipped. (Claude's default, 2026-10-23.) |
| 7.6 | Commission rounding (as built since step 5): for each order line, 5% of (price × quantity) in US$ cents, rounded half up to a whole cent; the order's commission is the sum of its lines. Shipping is never commissioned. Then converted at the rate locked at checkout, rounded half up to a whole kobo. Seller's net = what the buyer paid − commission. Lines are rounded separately because they can have different rates, so a multi-line order can differ by up to half a cent per line from rounding the whole subtotal once. (Documented 2026-10-24.) |
| 6.6 | Refunds are manual for now (Flutterwave dashboard). (2026-10-23) |
| B.1 | **Blog** (built after step 10; approved by the client 2026-10-31): admins only write posts; Markdown with a preview; no comments; no categories, tags, scheduling or RSS in v1; byline "TICSTO". Public pages `/blog` and `/blog/<slug>`. (2026-10-26) |
| D.2 | **Digital products** (values approved by the client 2026-10-31; built after step 9, once D.1 is answered): a "Digital products" category with no address or shipping, unlimited stock, delivery right after payment as an expiring download (5 downloads within 30 days), escrow `DIGITAL_ESCROW_DAYS=3` from delivery, the 48-hour window after confirming still applies, no returns but problems can be reported, same admin approval queue plus a virus scan. Changes to 4.1 (escrow without shipping), 5.3 (no shipping fee for digital-only orders) and 5.4 are approved only once D.1 is answered. (2026-10-26) |
| D.3 | Digital product files: PDF, ZIP, MP3 or MP4, up to 200 MB (the example in the plan, approved by the client 2026-10-31 with the other recommendations). |
| S.1 | Support: WhatsApp **+234 816 053 1622**, available 24 hours (confirmed by the client 2026-11-03). The Contact page says: "We're available 24 hours a day." |
| 9.1 | Every admin decision (dispute, refund, suspension, ban, hidden review, report outcome) needs a typed reason and is written to an admin action log (who, what, when, why). (2026-11-03) |
| 9.2 | Suspended shop: products hidden, no new orders, money stays owed, transfers stop; the seller can still ship orders already paid. Banned account: can't sign in, signed out everywhere, its shop is suspended, reason required, can be undone; admins can't be banned by admins. A banned buyer's paid orders go through as normal. (2026-11-03) |
| 9.3 | Disputes: evidence (photos/PDF, 5 per person, 5 MB each, private) and messages from buyer, seller and admins; the seller has 3 days to respond, an admin can decide any time. Outcomes: release to the seller (paid at once), full refund, or partial refund (admin enters the ₦ amount; commission only on the items part the seller keeps). A frozen payment is only ever released by an admin. Refunds are done by hand in the Flutterwave dashboard: the decision is recorded first, then "refund sent" with Flutterwave's reference; the same for "refund needed" and "paid twice" flags. TICSTO absorbs the Flutterwave payment fee on refunded orders. (2026-11-03) |
| 9.4 | Refund on a completed order (e.g. a chargeback): an admin records it with a reason; it reduces what the seller is owed and reverses any referral credit. If the seller was already paid, the admin is warned and the shortfall is taken from future payouts. (2026-11-03) |
| 9.5 | Reviews: one per product per completed order (not refunded or partly refunded), 1–5 stars and optional text, no photos in v1; within 90 days of completion, editable for 30 days. One seller reply per review, editable for 7 days. Admins hide reviews with a reason; hidden reviews leave the ratings and the buyer sees "hidden by TICSTO". (2026-11-03) |
| 9.6 | Listing reports: signed-in users, one open report per user per product, 10 per day. Admins dismiss or take action (product back to review with a reason, optionally suspend the shop). No automatic hiding; the queue is sorted by report count; the reporter only sees "Thanks, we'll review it". (2026-11-03) |
| 9.7 | Referral credits: the 12 months start when the referred shop is approved; 2% of the item amount the seller keeps (none on a full refund); the ₦1,000 minimum applies to the combined transfer (seller earnings + referral credits, shown as separate lines); a cancelled referral stops future credits and reverses unpaid ones (paid ones stay); credits go to the referrer's payout account under the same checks. No limit on the number of referrals (confirmed by the client 2026-11-03). |
| 9.8 | Referral codes from links are kept in the browser for 30 days (localStorage, code only, TIC-XXXXXX format checked), prefilled on the seller application and cleared once it's sent. (2026-11-03) |
| 9.9 | Blog: server-rendered `/blog`, `/blog/<slug>`, `sitemap.xml` and `robots.txt` from the API server (routed there at deployment); our own safe Markdown rules (no new package); same design tokens. Needs `SITE_URL` in `server/.env` when built. (2026-11-03) |
| 8.1 | **Payouts are batched:** one Flutterwave transfer per seller per payout run, covering all their released orders. (Replaces "one payout per order".) (2026-10-31) |
| 8.2 | Sellers pick their bank from Flutterwave's bank list (including OPay, PalmPay and other mobile-money banks) instead of typing a name; existing sellers re-select once. (2026-10-31) |
| 8.3 | Bank accounts only for v1; mobile money is hidden. (2026-10-31) |
| 8.4 | A daily payout run, which an admin approves before any money is sent (to be re-decided before going live). Minimum ₦1,000 per seller; smaller amounts carry over. (2026-10-31) |
| 8.5 | TICSTO pays the Flutterwave transfer fee. (2026-10-31) |
| 8.6 | Before a seller's first payout, the account holder's name is checked with Flutterwave; payouts are held for admin review if it doesn't match the seller's name. After a payout account change, payouts pause until an admin approves it. (2026-10-31) |
| 8.7 | Suspended shops: money stays owed; transfers stop until the shop is reinstated. (2026-10-31) |
| 8.8 | A transfer is retried automatically once, and only when Flutterwave confirms it FAILED; never while it's pending or its status is unknown. After that an admin decides. (2026-10-31) |
| 8.9 | Test mode only: Flutterwave's test accounts and status checks; `PAYOUTS_ENABLED=false` by default. Real transfers wait for deployment and your go-ahead. (2026-10-31) |
| R.1 | **Referral program:** referrers earn 2% of the referred seller's item subtotal (shipping excluded), paid out of TICSTO's 5% commission, so sellers are unaffected. In the order's currency at its locked rate, rounded like commission (7.6). (2026-10-26) |
| R.2 | Credited when the order's payment is released to the seller; reversed if the order is refunded (a reversal after payout is taken from the referrer's next earnings). Credits become payable after a 30-day hold; minimum referral payout ₦1,000. (2026-10-26) |
| R.3 | Earnings run for 12 months per referred seller (confirmed by the client 2026-10-31). Only approved sellers can refer. Referrers see totals only (earned, pending, paid, reversed, number of shops referred). (2026-10-26) |
| R.4 | Self-referral is refused when the referrer and the new shop share the user account, email or phone, payout account number (compared as a secret hash), or ID-document number. Admins can cancel a referral. (2026-10-26) |
| R.5 | Order of work: the referral code is captured on the seller application **before step 8** (small step, so early sign-ups can be credited later); credits and payouts are built **after step 9** (they need refunds). (2026-10-26) |
| 4.2 | Changing an approved product's title, description, images or category sends it back to the approval queue; price and stock changes don't. |
| 4.3 | Product photos: up to 8 images, 5 MB each, JPEG/PNG/WebP. |
| 4.4 | Search uses MongoDB's built-in text search for now. |
| T.1 | Payout name match: the bank's account name vs the legal name on the seller's ID. Match = at least 2 name parts agree (case, accents, punctuation, order, titles ignored; extra/missing middle names allowed; one initial may stand for a name). Partial and mismatch need a typed admin reason to approve. The seller is never shown either name. (2026-11-07) |
| T.2 | Email verification before applying and before a shop goes live: single-use link, 24 hours, 3 sends per hour. Existing admins and shop owners marked verified once. Phone: Nigerian format required; SMS code only when `PHONE_VERIFICATION=on` (6 digits, 10 minutes, 5 tries). (2026-11-07) |
| T.3 | New-seller hold: `NEW_SELLER_ORDER_COUNT=3`, `NEW_SELLER_EXTRA_ESCROW_DAYS=7`, stored on the order at shipping, automatic release only; admins can waive it per shop with a reason. (2026-11-07) |
| T.4 | Payout name check result "unchecked" (no name from the bank) is never a match: anything but a match needs an admin reason of at least 10 characters; only a match is approved automatically. Admins can re-check the name. Earlier one-click approvals stay approved and are flagged "Approved without name check" in the action log. (2026-11-07) |
