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
- **Categories**: a bento grid (`features/home/CategoryBento.jsx`).
  - Layout (compact): standard tiles are 140px tall on phones and 160px elsewhere. Fashion, Electronics and Food are large: two columns wide, 180px / 220px tall. Desktop has 6 columns (the three large tiles share the first row), tablets 4 (Food full width at the end), phones 2 (each large tile full width, with four standard tiles between them). Rows never mix heights, so there are no gaps.
  - Surfaces: tiles alternate brand red, near-black and white-with-border. Red tiles carry a faint generic dot-and-diagonal pattern.
  - Icons: Phosphor (MIT, `@phosphor-icons/react`), duotone, 64–80px. The grid and its icons load as a separate chunk, since they're below the fold.
  - Hover and focus: the tile lifts, the icon scales and an arrow slides in. None of that happens with reduced motion; on touch screens the arrow is always shown.
  - Photos: if `client/public/images/categories/<slug>.jpg` exists, the tile shows it with a dark gradient and a white label. A build plugin (`plugins/categoryPhotos.js`) lists the photos, so missing ones are never requested. See the README in that folder for the filenames; each must be under 150 KB.
- **Footer pages**: `/about`, `/contact`, `/faq`, `/returns`, `/terms`, `/privacy`. Their text is Markdown in `client/src/content/pages/*.md`, rendered safely by `components/Markdown.jsx` (headings, paragraphs, lists, bold, links; no raw HTML). An empty file shows "We're preparing this page."
- **Claims**: the trust and how-it-works copy only states what the platform's rules do (ID-checked shops, reviewed listings, one checkout through Flutterwave, payment held until shipping). There are no statistics or testimonials.

## Auth

- `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`, `PATCH /api/auth/me` (name, country, phone).
- The session is a JWT (HS256, `JWT_EXPIRES_IN`, default 7 days) in an httpOnly, SameSite=Lax cookie named `ticsto_session` (`Secure` in production). The client never sees the token.
- The token only holds the user id. Role and active status are read from the database on each request, so promoting, demoting or disabling an account takes effect immediately.
- Passwords are hashed with scrypt (Node's standard library). Login answers the same way for an unknown email and a wrong password. Register and login are limited to 20 attempts per IP per 15 minutes.
- Everyone signs up as a buyer. A user becomes a seller when an admin approves their shop (step 3). Admins are made with `npm run create-admin`.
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
- **Checkout**: needs a signed-in buyer. `POST /api/checkout` creates one order per shop, all sharing one `checkoutId` and one payment reference (`ticsto-<checkoutId>`), so the buyer pays once. Checkout stops (409) if the total differs from what the buyer saw.
- **Domestic only by default**: the delivery address must be in the shop's country. Set `ALLOW_CROSS_BORDER=true` to allow cross-border orders.
- **Money** (USD cents, `server/src/services/pricing.js`):
  - commission is worked out per line on the item price only, with the shop's override first, then the category's, then `COMMISSION_RATE`;
  - rounding is half up in whole-number arithmetic;
  - seller net = items + shipping − commission.

**Stock reservation** (`server/src/services/stock.js`)

- **Placing an order** takes the stock straight away for `STOCK_RESERVATION_MINUTES` (default 15). Each product's stock is updated with a single "only if enough is left" database operation, so two buyers can never both get the last item. If one line fails, the lines already taken are put back.
- **When time runs out**: a job runs every minute and gives the stock back to unpaid orders, which are then cancelled. Cancelling, or starting a new checkout, also releases it.
- **Payment arrives** (step 6 calls `claimStockForPaidOrder`):
  - if the reservation is still held, the stock is kept;
  - if the reservation had expired, it tries to take the stock again;
  - if the stock has sold out meanwhile, the order is **flagged `refund_needed`**. It's listed at `/admin/orders` and logged as `REFUND NEEDED`.
- **Limits**: one active checkout per buyer, and checkouts are rate-limited (20 per 15 minutes), so nobody can hold all the stock.
- **Known limit**: without database transactions, a server crash in the moment between cancelling an order and returning its stock would lose that stock (never double it). Step 11 can add transactions on a MongoDB replica set or Atlas.

## Client pages

Routes are in `client/src/routes/AppRoutes.jsx` (React Router). Areas and their side-nav links are in `client/src/routes/areas.js`:

- Public: `/`, `/products`, `/products/:id/:slug`, `/cart`, `/shops/:slug`, `/cart`, `/checkout`, `/login`, `/register`
- Buyer (signed in): `/account`, `/account/orders`, `/account/profile`, `/checkout`, `/checkout/:checkoutId`
- Seller: `/seller` (any signed-in user: apply, see application status), and for sellers only `/seller/products`, `/seller/products/new`, `/seller/products/:id`, `/seller/orders`, `/seller/payouts`
- Admin (admins only): `/admin`, `/admin/shops`, `/admin/shops/:id`, `/admin/products`, `/admin/products/:id`, `/admin/categories`, `/admin/orders`, `/admin/payouts`, `/admin/disputes`, `/admin/reports`

Pages not built yet show a `PageShell` saying which roadmap step builds them.

## Business rules (config)

Set in `server/.env`, with defaults in `server/src/config/business.js`:

| Variable | Default | Meaning |
|---|---|---|
| `COMMISSION_RATE` | `0.05` | Commission on item subtotal (not shipping). Category and shop overrides are supported. |
| `ESCROW_DAYS` | `14` | Days after "shipped" before escrow auto-releases to the seller. |
| `PROCESSOR_FEE_PAYER` | `platform` | Who pays the Flutterwave fee: `platform`, `seller` or `buyer`. |

Key decisions:

- Buyers pay TICSTO's account in full; sellers are paid by Flutterwave Transfer when an order's escrow releases (one payout per order).
- Prices are in USD (stored as integer cents). Buyers see a local-currency estimate; sellers are paid in their own currency at the rate locked at payout time, and TICSTO absorbs FX differences.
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
- [ ] Flutterwave payments (test mode)
- [ ] Escrow, payouts, ledger
- [ ] Disputes, reviews, listing reports
