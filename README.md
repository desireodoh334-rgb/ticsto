# TICSTO

A multi-vendor marketplace for Africa. Sellers list products, buyers pay through the platform, and TICSTO takes a commission and pays sellers out.

Stack: MongoDB, Express, React (Vite), Node. Code lives in `server/` and `client/`.

## Running locally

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
- [ ] Auth (register, login, roles)
- [ ] Shops and seller approval
- [ ] Products, categories, search
- [ ] Checkout and Flutterwave payments
- [ ] Escrow, payouts, ledger
- [ ] Disputes, reviews, listing reports
