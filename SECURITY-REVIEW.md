# TICSTO security review (Step 11a)

Reviewed: the whole repository (server and client) on branch `claude/inspiring-franklin-vku7om-security-review`, 2026-11-07, before launch. Money, seller IDs and bank details are involved, so the bar was strict.

**Result:** 0 critical, 3 high, 8 medium, 6 low. All high findings, and three medium ones that were trivial and safe to fix, are fixed in this PR with tests (`server/tests/security.test.js`). The rest are listed under [Follow-up](#follow-up).

Not checked from here (no access): the production host and TLS setup, the deployed client's HTTP headers, MongoDB Atlas network access and database user rights, Flutterwave dashboard settings (webhook URL, IP allow-list, 2FA), backups, and the real email/SMS providers (not connected yet).

| # | Finding | Severity | Status |
|---|---|---|---|
| H1 | Vulnerable dependencies reachable in production (body-parser, multer) | High | Fixed |
| H2 | No global rate limit, no per-account login slow-down, and rate limits wrong behind a proxy | High | Fixed |
| H3 | Seller's legal ID name stored as plain text (twice) | High | Fixed |
| M1 | No security headers on API responses | Medium | Fixed (trivial) |
| M2 | Console mailer/SMS would write verification links and codes to production logs | Medium | Fixed (trivial) |
| M3 | Seller Payouts page said "Checked" for accounts approved without a name check | Medium | Fixed (requested) |
| M4 | No malware scan on uploads | Medium | Open |
| M5 | Seller phone and address stored as plain text | Medium | Open |
| M6 | Private files on local disk; one encryption key, no rotation tool | Medium | Open |
| M7 | No two-factor sign-in for admins | Medium | Open |
| M8 | Sessions can't be revoked one by one (7-day JWT) | Medium | Open |
| L1–L6 | See below | Low | Open |

---

## 1. Authentication

**Checked:** `utils/password.js`, `utils/token.js`, `controllers/auth.controller.js`, `routes/auth.routes.js`, `middleware/auth.js`, `config/env.js`, the client's `api/client.js` and storage use.

- **Password hashing:** scrypt (N=2^15, r=8, p=1, 64-byte key, random 16-byte salt), compared with `timingSafeEqual`, parameters stored with each hash. Passwords 8–128 characters. Sound.
- **JWT:** HS256, secret required to be at least 32 characters and not the example value (the server refuses to start otherwise), 7-day expiry (`JWT_EXPIRES_IN`). Each token carries a session version, and the user is re-read on every request, so a ban or a password reset signs the user out everywhere at once. Sound.
- **Token in the browser:** an `httpOnly`, `SameSite=Lax` cookie, `Secure` in production. Page scripts can't read it, and `localStorage` holds only the cart, a remembered email (opt-in) and a referral code. Sound.
- **User enumeration:** login gives the same message, in about the same time, for an unknown email and a wrong password (a dummy hash is checked). Registration says "An account with this email already exists" (**L1**).
- **Rate limits and lockout (H2, high, fixed):** before this PR there was one per-IP limit of 20 per 15 minutes shared by login and register, nothing per account, and no limit on the rest of the API. A password could be guessed from many IPs without slowing down. Behind a proxy (most hosts) every visitor would also share the proxy's IP, so the limit would block everyone at once. Now:
  - **Global:** 1000 API requests per IP per 15 minutes. The Flutterwave webhook and the health check aren't counted.
  - **Login:** 10 per IP per 15 minutes, and **5 failed sign-ins per account per 15 minutes** from any IP, then a 15-minute pause. Successful sign-ins don't count.
  - **Register:** 10 per IP per hour.
  - **Opening verification links:** 10 per IP per 15 minutes.
  - **Resending the verification email:** 3 per account per hour (unchanged).
  - **SMS codes:** 5 sends per account per hour (unchanged), and now also a cap on tries across codes.
  - **Password-related routes:** none over HTTP yet. Password reset is the `npm run reset-password` command on the server; forgot-password isn't built.
  - **`TRUST_PROXY`** (new) gives the real client IP behind a proxy.
  - **Tests:** global limit and webhook exemption; login per IP; per-account failures across IPs, where a correct password doesn't count; register and verify-email limits; trust proxy.
- **Behaviour change:** after 5 wrong passwords, the account can't sign in for 15 minutes, even with the right password. Someone who knows an email address could use this to pause that account's sign-in (**M8-related trade-off, accepted**).

## 2. Authorization

**Checked:** every route in `src/routes/*` and `src/blog/routes.js` (about 110), the middleware on each, and every controller or service that takes an id from the URL.

- **Admin routes:** `/api/admin/*` is covered by `router.use(requireRole('admin'))` in `admin.routes.js`. The admin routes defined in the payout, dispute, review, report and blog routers each use `requireRole('admin')`. Tested: 27 admin routes give 403 to a buyer and a seller, and 401 when signed out.
- **IDOR:** buyer data is always fetched with the buyer in the query, e.g. `Order.find({ checkoutId, buyer: req.user.id })` and `confirmDelivery(orderId, buyerId)`. Seller data is always fetched with `shop: req.shop._id`, and `req.shop` is the caller's own shop. Disputes go through `disputeFor()`, which allows only the buyer, the shop owner or an admin, and evidence files use the same check. Reviews check the buyer or the shop owner. Payouts are listed only for `req.shop`.
  - Tested: buyer B gets 404 on buyer A's checkout, cancel, confirm-delivery, reviews, dispute (by id and by order) and opening a dispute.
  - Tested: seller B gets 404 shipping, reading, editing or deleting shop A's order or product, and sees none of A's orders, payouts or disputes.
- **Payment verify:** `/api/checkout/:id/verify` first loads the checkout for the signed-in buyer (404 otherwise). The Flutterwave transaction's `tx_ref` must name that same checkout, so a payment can't be used for someone else's order.
- **No issues found.**

## 3. Input handling

**Checked:** `middleware/validate.js`, every zod schema, every use of `req.body`, `req.query` and `req.params`.

- **Validation:** every route that reads a body runs `validateBody(zodSchema)` and replaces `req.body` with the parsed result. Unknown keys are dropped and types are enforced. The routes without a body schema read nothing from the body except:
  - the webhook, which only passes `data.id` back to Flutterwave;
  - verify-email, where the token must match a strict pattern.
- **NoSQL injection:** a value like `{"$gt": ""}` fails the string type and is refused with 400. Query strings use Express 5's simple parser (no nested objects), and every query value is checked against an allow-list or turned into a number. Tested: login with operators in email or password (400, no session), verify-email with an object token, cart quote with an operator id, and product listing with `q[$ne]`.
- **Mass assignment:** registration sets `role: 'buyer'` itself; `role`, `emailVerified`, `isActive` and `sessionVersion` in the body are dropped. Profile updates take only name, country and phone. Products take only title, description, category, price, stock and SKU; the status starts as draft and the shop comes from the session. Checkout recomputes every price on the server. Escrow, ledger and payout fields are never taken from a request. Tested.
- **Regex injection:** admin user search and order search escape the text (`escapeRegex`) and cap it at 100 characters. Product search uses MongoDB's text search, not a regex. Tested with a catastrophic-backtracking pattern.
- **No issues found.**

## 4. File uploads

**Checked:** `middleware/upload.js`, `utils/fileType.js`, `services/privateStorage.js`, `services/imageStore.js`, the application, evidence, image and document routes.

- **Type checks:** by the file's bytes (magic numbers), not its name or the browser's type.
  - ID documents: JPEG, PNG, WebP or PDF.
  - Dispute evidence: the same.
  - Product photos: JPEG, PNG or WebP.
- **Size:** 5 MB per file. Limits on the number of files, the number of fields and field size. Uploads are parsed into memory, never written to disk as uploaded.
- **File names:** never used. Private files get random keys; downloads get a fixed name like `government_id.pdf`.
- **Storage:** ID documents and evidence are encrypted with AES-256-GCM before they're written, with file mode 600 and write-once. They're served only through `GET /api/admin/shops/:id/documents/:docId` (admins) and the dispute evidence route (the dispute's buyer, seller or an admin). Those responses send `Cache-Control: no-store`, `nosniff` and `Content-Security-Policy: default-src 'none'`. There is no public URL. Product photos go to Cloudinary (public by design).
- **Virus scan (M4, medium, open):** there is none. A malicious PDF could be opened by an admin. Mitigations today: admins view files in the browser's own viewer, under a no-script CSP. Follow-up: scan uploads (e.g. ClamAV or a scanning API) before storing them.
- **Location (M6):** private files are on the server's disk (`PRIVATE_UPLOAD_DIR`). On most hosts that disk is temporary, so production needs the S3 bucket already decided (NEEDS 3.6).

## 5. Payments

**Checked:** `services/payments.js`, `controllers/checkout.controller.js`, `services/flutterwave.js`, `services/payouts.js`.

- **Webhook signature:** the `verif-hash` header is compared with `FLW_WEBHOOK_HASH` using `timingSafeEqual`. A missing hash refuses every webhook. The webhook body is never trusted: the transaction or transfer is fetched from Flutterwave again by id.
- **Amounts:** the server asks Flutterwave and checks status `successful`, our `tx_ref`, the currency, and at least the order total (integer kobo). Anything else is flagged as a mismatch and never marked paid.
- **Replay:** marking paid is a conditional update inside a transaction, and the ledger has fixed ids with a unique index. A repeated or concurrent webhook or redirect is a no-op (tests from the transactions PR). A second, different payment for a paid checkout is flagged for a refund.
- **Someone else's order:** see §2. The checkout must be the caller's, and the transaction's `tx_ref` must match it.
- **Live money:** live Flutterwave keys are refused at startup (test mode only), and payouts are off unless `PAYOUTS_ENABLED=true`.
- **No issues found.**

## 6. Web basics

**Checked:** `app.js`, the CORS and cookie settings, the blog renderer, client rendering, body limits.

- **Security headers (M1, medium, fixed):** API responses had no security headers. Now every response sends `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'`, `Referrer-Policy`, `Cross-Origin-Opener-Policy`, `Cross-Origin-Resource-Policy` and `Permissions-Policy`, plus `Strict-Transport-Security` in production. This uses a small middleware, no new dependency. Blog pages keep their own stricter HTML CSP. Tested.
- **CORS:** allowed only for `CLIENT_URL`, with credentials. Tested.
- **Cookies:** see §1.
- **CSRF:** the session cookie is `SameSite=Lax`, so it isn't sent on cross-site POSTs, and the API only reads JSON bodies, which need a CORS preflight. Uploads are multipart, but they also need the cookie, which Lax withholds. **L5**: if the site and API ever share a parent domain with untrusted subdomains, add `SameSite=Strict` or a CSRF token.
- **XSS:**
  - React escapes all user text, and no `dangerouslySetInnerHTML` or `innerHTML` is used anywhere in the client.
  - The blog's Markdown renderer escapes everything first, allows links only to `/`, `https:`, `mailto:` and `tel:`, and its pages are served with a CSP that allows no scripts.
- **Request size:** JSON 1 MB; uploads as in §4.
- **Global rate limit:** see §1 (H2).
- **The SPA's own headers:** a CSP for the React app depends on the static host (Vercel, Netlify, Nginx…) and can't be checked from here (**L6**).

## 7. Secrets and logging

**Checked:** the repository, the full git history (`.env*`, keys, Flutterwave key patterns, connection strings), the client production build, every `console.*` call, the error handler, API responses.

- **Repository and history:** no secrets. Only `.env.example` files were ever committed, and `.gitignore` excludes `.env` and `.env.*`.
- **Client bundle:** contains only `VITE_API_URL`. No key names or values.
- **Logs:** no passwords, tokens, full bank numbers or ID names. Payout logs use transfer references and shop ids.
- **Verification links and codes in logs (M2, medium, fixed):** with `MAIL_PROVIDER=console` or `SMS_PROVIDER=console`, the verification link or SMS code would have been printed in production logs. In production these now print only who the message was for and the subject. Tested.
- **API responses:** the user view never includes the password hash. Sellers never see the bank's account name or the ID name check. Payout account numbers are never returned, only the last 4 digits.
- **Errors:** 5xx answers always say "Something went wrong on our side", in every environment, and never include a stack trace or internal message. **L4**: the server log keeps the full error for 5xx, which for a database validation error can include submitted values.

## 8. Data protection

**Checked:** `utils/encryption.js`, `models/ShopVerification.js`, `services/privateStorage.js`, the payout account code, the admin views.

- **ID documents:** AES-256-GCM, random 12-byte IV, auth tag checked, version byte for future key changes. The key is `DATA_ENCRYPTION_KEY` (32 bytes, base64), required at startup and never logged or sent. Sound. **M6**: one key protects documents, names and account numbers, and there is no rotation tool yet (the version byte makes one possible). Back up the key: losing it makes the data unreadable.
- **Bank account numbers:** stored in full, encrypted (same method), plus a keyed hash for "same account" checks. They're decrypted only on the server to create a Flutterwave transfer or check the account name. Nobody (sellers or admins) sees more than the last 4 digits. Sound.
- **Seller's legal ID name (H3, high, fixed):**
  - The legal name was stored as plain text, and copied into the address's name field.
  - It's now encrypted the same way (`legalNameEncrypted`), and the address no longer carries the name.
  - A new or changed application is encrypted when it's saved, and a migration at server start encrypts existing records. The migration is safe to repeat: it only touches plain names and checks the value it read.
  - The name match, the admin shop page and the admin payout review decrypt it on the server. The seller still sees their own application.
  - Tests: no plain copy anywhere in the stored record; the admin page shows it; a new application; the migration, run twice; the name match afterwards.
- **Phone and address (M5, medium, open):** still plain text. They're needed for shipping and admin review. Encrypting them is a follow-up, and the privacy policy should cover them (NEEDS 7.3).
- **Seller Payouts wording (M3, fixed, requested):** an account approved without a matching name said "Checked". It now says "Approved", and only a true match says "Name checked" (client test).

## 9. Dependencies

`npm audit` before this PR:

| Package | Severity | Used in production? | Reachable? | Fix |
|---|---|---|---|---|
| body-parser 2.3.0 (via express) | High: DoS via trailing bytes after a compressed body | Yes, parses every JSON request | Yes | 2.4.0 (safe, in range) |
| multer 2.4.0 | High: DoS via a pending async fileFilter after teardown | Yes, all uploads | Partly (TICSTO uses no fileFilter, but the code path ships) | 2.5.0 (safe, in range) |
| follow-redirects 1.16.1 (via mongodb-memory-server) | High: credentials can follow redirects | No, test dependency only (downloads MongoDB for tests) | No | 1.16.2 (safe) |
| qs 6.16.0 (via express, supertest) | Moderate: DoS in `qs.stringify` with `arrayFormat: 'comma'` | Yes (express) | No: express only parses with qs and TICSTO never stringifies with that option | 6.17.1 (safe) |

- Fixed with plain `npm audit fix`, which only updates within existing version ranges (the lockfile changed, `package.json` didn't). `npm audit fix --force` was not used. **0 vulnerabilities left** in the server.
- The client had 0 to begin with.

## 10. Production readiness

**What changes with `NODE_ENV=production`:**
- **Cookies:** the session cookie gets `Secure` (HTTPS only).
- **Headers:** `Strict-Transport-Security` is sent.
- **Transactions:** the server refuses to start if MongoDB can't run transactions (Atlas can).
- **FX:** `FX_MANUAL_NGN_PER_USD` is refused.
- **Mail and SMS logs:** the console mailer and SMS hide message bodies (links, codes).

**What doesn't change:**
- **CORS:** always `CLIENT_URL` only.
- **Error output:** never shows stack traces, in any environment.
- **Live money:** live Flutterwave keys are refused in every environment until live mode is approved.

**Must be set for launch** (names only):
- **Core:** `NODE_ENV`, `PORT`, `CLIENT_URL`, `SITE_URL`, `MONGO_URI`, `JWT_SECRET`, `DATA_ENCRYPTION_KEY`, `TRUST_PROXY`.
- **Files:** `PRIVATE_UPLOAD_DIR` (until S3: `S3_BUCKET`, `S3_REGION`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`), `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`.
- **Payments:** `FLW_SECRET_KEY`, `FLW_WEBHOOK_HASH`, `PAYOUTS_ENABLED`.
- **Email and SMS:** `MAIL_PROVIDER`, `MAIL_FROM` (plus the provider's key once connected), `PHONE_VERIFICATION`, `SMS_PROVIDER`.
- **Optional:** `JWT_EXPIRES_IN`, `FLW_PUBLIC_KEY`, `FLW_ENCRYPTION_KEY`, `ADMIN_EMAIL`, and the business settings (`COMMISSION_RATE`, `ESCROW_DAYS`, `CONFIRMATION_DISPUTE_HOURS`, `NEW_SELLER_ORDER_COUNT`, `NEW_SELLER_EXTRA_ESCROW_DAYS`, `PAYOUT_MINIMUM_NGN`, `PAYOUT_RUN_HOUR`, `PROCESSOR_FEE_PAYER`, `SELLER_COUNTRIES`, `ALLOW_CROSS_BORDER`, `STOCK_RESERVATION_MINUTES`).
- **Must NOT be set in production:** `FX_MANUAL_NGN_PER_USD`, `FLW_TEST_TRANSFER_SUFFIX`, `TEST_FALLBACK_NGN_RATE`.

---

## Follow-up

Medium:
- **M4** Scan uploads for malware before storing them (ClamAV sidecar or a scanning API).
- **M5** Encrypt the seller's phone and address (and decide what the admin page shows); cover them in the privacy policy.
- **M6** Move private files to S3 (NEEDS 3.6). Add a key-rotation command using the encryption version byte. Back up `DATA_ENCRYPTION_KEY` in a password manager.
- **M7** Two-factor sign-in (TOTP) for admin accounts, since an admin can approve payout accounts and refunds.
- **M8** Revocable sessions: a server-side session list so "log out" ends that token and an admin can end a user's sessions. Consider a shorter token life. The per-account login pause can be triggered by someone who knows the email (15 minutes); revisit if abused.

Low:
- **L1** Registration reveals that an email is registered. Consider a "check your email" flow once email sending is connected.
- **L2** Rate-limit counters live in memory: per server instance, reset on restart. Use a shared store (e.g. Redis or MongoDB) when running more than one instance.
- **L3** No HTTP password routes exist yet. When forgot-password is built, give it the same strict limits as login.
- **L4** Don't log submitted values in 5xx database validation errors (log the error type and path only).
- **L5** CSRF: fine with `SameSite=Lax` and JSON; revisit if the cookie domain is ever shared with untrusted subdomains.
- **L6** Set a Content-Security-Policy and HSTS for the React app on the static host at deployment.

## What you must do by hand

- **No keys need rotating:** no secret was found in the repository, its history or the client build.
- **Back up `DATA_ENCRYPTION_KEY`** in a password manager before launch. Never change it without a rotation step, or encrypted IDs, names and account numbers become unreadable.
- **Set `TRUST_PROXY`** (usually `1`) in production behind your host's proxy or load balancer, so rate limits see real visitor IPs.
- **Restart the server once** after this PR: on start it encrypts existing sellers' ID names (logged as "Encrypted the ID name of N seller(s)"). The migration is safe to repeat.
