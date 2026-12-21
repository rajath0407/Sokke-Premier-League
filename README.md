# Sokke Premier League · Season 4 · 2027

Player registration website, with an organizer dashboard and a Razorpay/Supabase backend designed for Vercel. Registration fee: **₹100 (10,000 paise)**.

## Important status

The supplied Google Form requires Google sign-in. The current fields are a provisional, editable player-registration form, not a verified copy. Confirm every question, required field, option, privacy notice and any photo upload before launch. The shared form schema is in `public/fields.js`. The production API refuses to accept registrations until `FORM_APPROVED=true` and `REGISTRATION_OPEN=true`, plus valid configuration.

The Vercel website uses the provided test account for Standard Checkout. Test Mode is not real payment collection. Complete the go-live checklist and configure separate live credentials before enabling real registrations.

## Run locally

Requires Node.js 22 or newer. Install the pinned Razorpay Node SDK using the committed lockfile.

```sh
npm ci
npm run dev
```

Open http://localhost:3000. The demo simulates a ₹100 payment without using real money or Supabase; data is held only in server memory and clears when restarted. For the organizer page, visit http://localhost:3000/admin.html and enter the **demo-only** token `demo-admin`. Do not reuse it in production.

```sh
npm test
npm run build
```

To test a configured backend locally, copy `.env.example` to a gitignored `.env` (or `.env.local` for overrides), fill the server-side values, and run `npm start`. Configured checkout requires your server-only Supabase credential, test Razorpay keys, and approved/open flags. Never commit either environment file.

## Architecture

- Responsive registration UI (four steps), server-side shared field validation, payment status recovery and receipt reference.
- Vercel serverless API at `/api/index?op=...`. Standard Checkout uses POST `?op=create-order` (with registration token and validated player fields), followed by POST `?op=verify-payment`. The order response includes `order_id`, amount in paise, and currency. Existing register/verify operations remain compatible.
- Razorpay creates orders server-side, validates a checkout HMAC against the stored order, fetches provider payment details, and verifies amount, currency, order and captured status. Signed webhooks perform the same checks.
- Supabase stores registrations, unique reference, hashed browser session token, order/payment IDs and status. Row-level security denies anonymous reads/writes; the backend uses a secret key.
- The admin dashboard accepts a private bearer token (32+ characters) via HTTPS only. Lists current payment mode's registrations in pages of 100, with per-page statistics, search/filter and CSV export. Token is not stored in browser persistent storage. The local demo has a separate token.
- Registration fee is server-defined and never trusted from browser requests.
- Real payment mode is disabled by default; demo endpoints are blocked on Vercel.

## Deployment steps

### 1. GitHub

Create a new private repository such as `Sokke-Premier-League` (initialize it with a README if uploading using a GitHub integration).
Push these project files. Do not commit `.env.local`, passwords or API keys. A repository can be kept private while the deployed site is public.

### 2. Supabase

Create a Supabase project in your own account, choosing a suitable region and free tier if available. Retain your database password securely.
Open SQL Editor and execute `supabase/001_registrations.sql`. Verify that the registrations table is present, row-level security is enabled, and anonymous/authenticated roles cannot read it. Use a separate test project if possible; do not mix real player records with test data.

From project settings, obtain the Project URL and server-only secret key. A legacy service-role key is supported as an alternative. Do not expose either secret in client code or Git.

Official documentation: https://supabase.com/docs/guides/getting-started/api-keys

### 3. Razorpay

Sign up or sign in to your own Razorpay merchant dashboard, complete any required merchant onboarding/KYC and ensure you are authorized to collect the player fee. Do not share passwords, OTPs or banking credentials.
Start in test mode, create test API keys, and configure payment capture to automatic. Set the test key ID and secret in Vercel. Use the same payment mode for keys, webhook and database records.

Once deployed, configure a webhook for `payment.captured` and `order.paid`:
```
https://YOUR-VERCEL-PROJECT.vercel.app/api/index?op=webhook
```
Choose a unique random webhook secret and enter the exact same secret in Vercel. Test checkout can work without a webhook via signature verification and polling captured payment status; a signed webhook is mandatory for live checkout. In live mode configure the live webhook separately.

Official integration guide: https://razorpay.com/docs/payments/payment-gateway/quick-integration/integration-steps/

### 4. Vercel

Import the GitHub repository in Vercel. Keep the configured "Other"/static framework, build command `npm run build`, output directory `public`, Node.js 22 or newer. Vercel exposes the `api/index.js` serverless function. Configure Environment Variables under Project Settings:

| Variable | Value |
|---|---|
| SUPABASE_URL | Supabase project URL |
| SUPABASE_SECRET_KEY | Server-only secret key; use SUPABASE_SERVICE_ROLE_KEY only if using legacy key |
| RAZORPAY_KEY_ID | Test key ID initially |
| RAZORPAY_KEY_SECRET | Server-only test secret |
| RAZORPAY_WEBHOOK_SECRET | Unique webhook signing secret; optional in test, required in live |
| PAYMENT_METHOD | checkout |
| PAYMENT_MODE | test |
| REGISTRATION_FEE_INR | 100 |
| FORM_APPROVED | false until actual form fields and terms are approved |
| REGISTRATION_OPEN | false until integration is ready |
| ADMIN_TOKEN | Random 32+ character private token |
| ORGANIZER_EMAIL | Official organizer email address, optional |

Generate a random organizer token on a trusted machine, e.g. `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`. Keep the token within the organizer's secure password manager and Vercel; never put it in the repository.

Redeploy after configuring variables. Test all flows using Razorpay test keys; temporarily set both switches to true only in the test deployment after the exact form is approved.

### 5. Launch checklist

- Confirm Google Form questions, mandatory/optional fields, and any conditional questions or photo uploads.
- Confirm actual tournament registration rules, contact, cancellation/refund policy and privacy notice; add the approved details to the website before going live. Do not collect minors' or identification information without an appropriate consent process.
- Test successful capture, failed or interrupted payments, incorrect signature, duplicate click, callback retries, and webhook retries in Razorpay test mode.
- Confirm a row in Supabase, receipt and organizer dashboard match the captured test payment. Keep the test account/data separate from live.
- Test mobile and desktop layouts on actual devices; ensure accessible keyboard navigation and validation.
- Enable rate limiting / bot protection for registration and admin API route on Vercel, with a suitable abuse threshold. This initial code does not enforce global distributed rate limits or prevent someone intentionally registering multiple times with different tokens. Add a uniqueness rule if the organizer requires one registration per phone.
- Review access logs and alerts, retention and privacy handling, backup/recovery, and organizer permission controls. The initial dashboard uses one shared private token; for multiple organizers use individual authenticated accounts and role-based access.
- Organizer must explicitly authorize actual collection and complete Razorpay account activation before switching to live credentials. Do not treat authorized but uncaptured payments as successful. Refunds require separate reconciliation; this version does not manage or automatically synchronize refunds.
- Set `PAYMENT_MODE=live`, add live Razorpay keys/webhook, verify the database, then set both approval/open switches true and redeploy. Verify a real registration only with proper authorization.

## Source layout

- `public/index.html`: player registration landing page
- `public/styles.css`: responsive cricket theme
- `public/fields.js`: editable field definitions and shared validation
- `public/app.js`: registration wizard / payment / receipt
- `public/admin.html`, `public/admin.js`: dashboard
- `api/index.js`: Vercel function
- `server/payment.js`, `server/storage.js`: payment and database adapters
- `supabase/001_registrations.sql`: database schema
- `vercel.json`, `.env.example`: deployment configuration
- `tests/registration.test.js`: local and mocked backend tests

## Reusable Razorpay Payment Page (optional)

The website can use a reusable organizer-approved Razorpay Payment Page instead of creating individual Checkout orders. Before enabling it, run `supabase/002_hosted_payment_page.sql` after the initial migration. Set `PAYMENT_METHOD=hosted_link`, `HOSTED_PAYMENT_URL` to the approved HTTPS Razorpay short URL, and `PAYMENT_LINK_APPROVED=true` only after checking that the page is active, reusable, belongs to the tournament merchant account and collects the confirmed ₹100 fee. Set `PAYMENT_LINK_MODE` to the independently verified Razorpay page mode (`test` or `live`); it must match `PAYMENT_MODE`. A test page creates test-only records, never real registration confirmations. Set `PAYMENT_MODE=live` only with a verified live page when ready to collect real payments, and configure `SUPABASE_SECRET_KEY` (or legacy service-role key) plus `ADMIN_TOKEN`. The same `FORM_APPROVED` and `REGISTRATION_OPEN` gates remain mandatory. Reset `PAYMENT_LINK_APPROVED=false` whenever the fee or hosted page changes; the external Razorpay page must independently be updated and confirmed before opening registration. Existing records retain their original amounts.

The player registers before opening the hosted page, uses the same contact details and enters the actual Razorpay receipt Payment ID (`pay_...`) afterward. The claim stays pending. The organizer independently checks that payment in Razorpay Dashboard for the exact ID, ₹100 captured amount, correct tournament page, matching player/contact or reference, and no refund/prior use, before manually confirming it. The paid receipt is issued only after the review. A reusable page does not provide a per-registration Checkout order or automatic verification by this integration; payment-page IDs, UPI references and URLs are not payment IDs. Use the original Checkout integration for automatic per-order verification and webhooks.

### Database readiness

After adding the server-only Supabase credential to Vercel and redeploying, GET `/api/index?op=health` returns only `{"ready":true}` when the database responds successfully to a minimal read, or HTTP 503 otherwise. This endpoint never exposes keys or player data; new secret keys use the apikey header only.

Standard Checkout readiness: GET `/api/index?op=checkout-health` performs a cached, read-only Razorpay authentication check and returns only a boolean readiness result. No order is created by this check.
