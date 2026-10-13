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

Runs on http://localhost:5000 and restarts automatically when files change.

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

## Client pages

Routes are in `client/src/routes/AppRoutes.jsx` (React Router). Areas and their side-nav links are in `client/src/routes/areas.js`:

- Public: `/`, `/products`, `/products/:slug`, `/shops/:slug`, `/cart`, `/checkout`, `/login`, `/register`
- Buyer: `/account`, `/account/orders`, `/account/profile`
- Seller: `/seller`, `/seller/shop`, `/seller/products`, `/seller/orders`, `/seller/payouts`
- Admin: `/admin`, `/admin/shops`, `/admin/products`, `/admin/orders`, `/admin/payouts`, `/admin/disputes`, `/admin/reports`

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
- [ ] Auth (register, login, roles)
- [ ] Shops and seller approval
- [ ] Products, categories, search
- [ ] Checkout and Flutterwave payments
- [ ] Escrow, payouts, ledger
- [ ] Disputes, reviews, listing reports
