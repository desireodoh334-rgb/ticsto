# What TICSTO needs from you

Everything the build is waiting on: accounts, keys, decisions and assets.

**Never paste a secret into chat, an issue or a commit.** Put it in the file named in the "Where" column. `server/.env` and `client/.env` are git-ignored; copy them from the `.env.example` next to them.

Status: ⏳ waiting on you · ✅ done · 💤 not needed yet

## Open items

| # | Item | Variable | Where | Status |
|---|---|---|---|---|
| 2.1 | MongoDB database (local install, or a free MongoDB Atlas cluster). Needed to run the app yourself; the automated tests use a temporary database. | `MONGO_URI` | `server/.env` | ⏳ |
| 2.2 | A long random string for signing logins. Generate it on your machine: `node -e "console.log(require('crypto').randomBytes(64).toString('hex'))"`. The server refuses to start without it. | `JWT_SECRET` | `server/.env` | ⏳ |
| 2.6 | The first admin account. After 2.1 and 2.2, run `npm run create-admin` in `server/` and type the password in your terminal (it is hidden and never saved to a file). Optional: set a default email. | `ADMIN_EMAIL` (optional) | `server/.env` | ⏳ |
| 3.1 | Decision: which countries sellers can be in at launch (decides payout currencies). | — | answer in chat | ⏳ |
| 3.2 | Decision: what a seller must provide for approval: business name and phone only, or also an ID or business registration document? | — | answer in chat | ⏳ |
| 3.4 | Cloudinary account (free tier) for shop logos, banners and product photos. Dashboard → API Keys. | `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | `server/.env` | ⏳ before step 3 |
| 4.1 | Starting category list (names, any sub-categories), and any category with a commission other than 5%. | — | answer in chat or a file | ⏳ before step 4 |

## Later steps

| # | Item | Variable | Where | Status |
|---|---|---|---|---|
| 2.5 | Email provider (e.g. Resend, Brevo, SendGrid) for email verification and password reset. Deferred; not needed until we add those. | `EMAIL_API_KEY`, `EMAIL_FROM` | `server/.env` | 💤 |
| 6.1 | Flutterwave account, **test mode** keys only (Dashboard → Settings → API Keys, with test mode on) | `FLW_PUBLIC_KEY`, `FLW_SECRET_KEY`, `FLW_ENCRYPTION_KEY` | `server/.env` | 💤 |
| 6.2 | Flutterwave test public key for the browser checkout | `VITE_FLW_PUBLIC_KEY` | `client/.env` | 💤 |
| 6.3 | Webhook secret hash you choose and enter in the Flutterwave dashboard webhook settings | `FLW_WEBHOOK_HASH` | `server/.env` | 💤 |

## Assets

| # | Item | Where | Status |
|---|---|---|---|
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
| 3.3 | Payout bank / mobile money details are collected in step 8 (payouts), not step 3, so shops need no Flutterwave keys. |
| 4.2 | Changing an approved product's title, description, images or category sends it back to the approval queue; price and stock changes don't. |
| 4.3 | Product photos: up to 8 images, 5 MB each, JPEG/PNG/WebP. |
| 4.4 | Search uses MongoDB's built-in text search for now. |
