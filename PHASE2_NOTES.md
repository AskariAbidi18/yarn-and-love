# Phase 2: Admin dashboard and e-commerce backend

Everything below was built on the existing Phase 1 codebase. The storefront design, the yarn animation and the Phase 1 cart/product-page behaviour are unchanged; storefront edits are limited to wiring in admin-managed settings and products (see "Files").

## 1. What changed, in one page

| Area | Before | Now |
|---|---|---|
| Products | Markdown files in `.v0-cms/` (read-only at runtime, so no CRUD) | MongoDB `products`. Admin CRUD, uploads, publish/unpublish. `.v0-cms/` kept only as migration seed/backup. `lib/cms.ts` removed so there is a single source of truth. |
| Admin | none | `/admin` with login, dashboard, orders, products, custom requests, settings |
| Orders | created at checkout, and **the success page marked them paid** | Immutable price snapshot at checkout. **Only the verified Stripe webhook can mark an order paid.** Success page is read-only. |
| Payment events | none | Signature-verified, idempotent webhook (paid, failed, expired, refunded, disputed) |
| Custom orders | contact button only | Public form, persisted requests, admin review with notes and status |
| Settings | env vars | Admin Settings page (currency, contact, announcement, availability, shipping, production estimate, socials, categories) |
| Build | `ignoreBuildErrors: true` | Removed. The build now fails on type errors. |

## 2. Admin setup (initial provisioning)

There is no public sign-up and no admin credential in env vars or code. The first admin is created from a terminal by someone who holds the database credentials:

```bash
cp .env.example .env.local        # fill in MONGODB_URI, MONGODB_DB
pnpm install
pnpm migrate:products             # one-time: imports products + creates default settings (safe to re-run)
ADMIN_EMAIL=you@example.com ADMIN_NAME="Your Name" pnpm admin:create
# you are prompted for the password (min 12 characters, not echoed, not stored in any file)
```

- Sign in at `/admin`. To change a password later: `ADMIN_EMAIL=... pnpm admin:create --reset` (this also signs that admin out everywhere).
- Non-interactive use (provisioning pipelines): also set `ADMIN_PASSWORD` for that one command only.
- Adding another admin = running the command again with a different email. There is intentionally no in-app way to create admins.
- Run the same two commands against production with the production `MONGODB_URI`.

### Security model
- Passwords: scrypt (N=32768), per-user random salt, constant-time compare; unknown emails take the same time as wrong passwords.
- Sessions: random 256-bit token in an `httpOnly`, `SameSite=Lax`, `Secure` cookie (`__Host-` prefixed in production). Only the SHA-256 of the token is stored server-side, so a database leak does not yield usable sessions. 7-day absolute and 24-hour idle expiry; logout deletes the server-side session.
- Authorization is checked **on the server for every admin page and every admin API route** (`requireAdmin()` / `requireAdminApi()`); hiding the URL is not relied on. Layouts alone are not trusted because they do not re-run on client navigation.
- CSRF: every mutating admin request must carry a same-origin `Origin` header.
- Brute force: 5 failed sign-ins per email and 20 per IP per 15 minutes (stored in MongoDB, so it holds across serverless instances). IP comes from `x-forwarded-for`; this is accurate behind Vercel or another trusted proxy.
- Admin responses are `Cache-Control: no-store`, `X-Frame-Options: DENY`, `noindex`. Analytics excludes `/admin`.
- Customer data is only reachable through admin routes. Public endpoints never return customer or order data; customer reference photos are stored `private` and served only to admins.

## 3. Database schema (MongoDB)

All collections have indexes and `$jsonSchema` validators (`lib/db/indexes.ts`, applied automatically once per process; validators are best-effort so a least-privilege DB user cannot take the site down). Application code validates every input with zod first.

| Collection | Purpose | Key fields / indexes |
|---|---|---|
| `products` | Catalogue | `slug` (unique, immutable), `name`, `description`, `details`, `images[]` (ordered, first = main), `priceInCents`, `currency`, `category`, `featured`, `status` (`published`/`draft`), `colors[]`, `options[{name,values[]}]`, `availability` (`made-to-order`/`in-stock`/`sold-out`), `inventory` (null = untracked), `productionTime`, `materials[]`, `dimensions`, `care[]`, `sortOrder`. Indexes: slug unique; status+sortOrder; category; availability |
| `orders` | Orders | `orderNumber` (unique, `YL-1001`...), **`fulfillmentStatus`** and **`paymentStatus`** (separate), `items[]` (immutable snapshot: productId, name, description, selections, unitAmount, quantity, lineTotal, currency), `currency`, `subtotal`, `shipping`, `discount`, `total` (cents), `customer{name,email,phone}`, `shippingAddress`, `customerNote`, `stripe{checkoutSessionId,paymentIntentId,chargeId,customerId}`, `tracking`, `internalNotes[]`, `history[]` (timestamp, actor, from, to, message), `refundedAmount`, `needsReview`, timestamps. Indexes: orderNumber unique; createdAt; status+createdAt; payment+createdAt; checkoutSessionId unique (partial); paymentIntentId; **`dedupeKey` unique among `pending_payment` orders** (duplicate-order guard) |
| `custom_requests` | Custom inquiries | `name`, `email`, `phone`, `description`, `preferredColors`, `size`, `occasion`, `notes`, `referenceImageId` (private), `status` (`new`, `reviewing`, `quoted`, `accepted`, `declined`, `completed`, `closed`), `internalNotes[]`, `history[]`, `createdAt`. Indexes: createdAt; status+createdAt |
| `settings` | One doc `_id: "store"` | currency, contactEmail, whatsappNumber, location, announcement, store open/closed, shipping (mode, flat rate, free-over, allowed countries, note), customOrders, productionEstimate, social, categories |
| `admin_users` | Admins | `email` (unique), `name`, `passwordHash` |
| `admin_sessions` | Sessions | `_id` = token hash; TTL index on `expiresAt` |
| `stripe_events` | Webhook idempotency | `_id` = Stripe event id; status `processing`/`processed`/`failed`; 90-day TTL |
| `rate_limits`, `counters` | Rate limit windows (TTL), order-number counter | |
| `media.files` / `media.chunks` | GridFS image storage | `metadata.visibility` = `public` or `private` |

**Immutable price snapshots:** an order copies name, options, unit price and totals at checkout and never re-reads the catalog. Changing or deleting a product cannot change a past order (covered by tests).

## 4. Order lifecycle

`Pending payment -> Confirmed -> Making -> Ready to ship -> Shipped -> Delivered`, with `Cancelled` and `Refunded` as terminal states. Payment status (`unpaid`, `paid`, `failed`, `expired`, `partially_refunded`, `refunded`) is tracked separately.

- Only the webhook moves an order out of Pending payment (to Confirmed). An admin can cancel an unpaid order, or confirm one that is already recorded as paid (the amount-mismatch review case); nobody can push an unpaid order into production.
- Admins cannot skip steps (e.g. Confirmed -> Shipped is rejected). Ready to ship -> Making is allowed as a correction. Shipped orders cannot be cancelled.
- "Refunded" is never set by hand; it is recorded when Stripe reports the refund.
- Every change stores timestamp, admin email/id (or `stripe`/`system`), from, to. Concurrent edits are guarded by compare-and-set, so two admins can never produce a broken history.

## 5. Stripe

### How payment confirmation works
1. `POST /api/checkout` accepts only product ids, options and quantities. Names, prices and shipping come from MongoDB. Client-sent prices/totals/status are ignored.
2. A `pending_payment` order with the price snapshot is saved **before** Stripe is called, then a hosted Checkout Session is created with the order id in its metadata. Stripe collects email, name, phone, shipping address and an optional note.
3. Duplicate protection: one open order per shopper per bag (an httpOnly browser cookie plus a bag fingerprint with a unique database index). A double-click or a re-click returns the same Checkout URL. The Stripe request also uses an idempotency key. If Stripe fails, the order is cancelled and the bag can be retried.
4. The webhook verifies the signature, claims the event id (idempotency), checks that the session belongs to the order and that Stripe's `amount_total`/`currency` equal the stored snapshot, then marks the order paid and confirmed and copies customer details. A mismatch is marked paid but held in "Pending payment" with a **Needs attention** flag.
5. `/checkout/success` is read-only: it displays what the webhook already recorded and polls for a short time if the webhook has not arrived yet. It never writes, and it does not trust the `session_id`.

### Webhook setup
1. Stripe Dashboard -> Developers -> Webhooks -> Add endpoint: `https://<your-domain>/api/stripe/webhook`
2. Select events: `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, `checkout.session.expired`, `payment_intent.payment_failed`, `charge.refunded`, `charge.dispute.created`
3. Copy the signing secret into `STRIPE_WEBHOOK_SECRET` and redeploy.
4. Local testing: `stripe listen --forward-to localhost:3000/api/stripe/webhook` prints a temporary `whsec_...`.
5. The dashboard shows a "Setup needed" banner while the secret or key is missing. With no secret configured the endpoint refuses all requests (500), so Stripe keeps retrying instead of anything being trusted.

Refunds are issued in the Stripe Dashboard; the webhook records them on the order (partial and full).

### Stripe availability
Stripe only supports businesses registered in certain countries. **I have not assumed your registration country.** Check https://stripe.com/global before going live. If your country is not supported, the admin, order model, lifecycle and tests are provider-independent, but this integration is **not** production-ready for you until payment is replaced. A replacement provider must offer: hosted checkout (no card data on your server), server-side verification of a signed webhook, an idempotent unique event id, amount and currency in the verified payload, refund notifications, and support for your settlement currency. The only provider-specific code is `lib/orders/checkout.ts` (session creation) and `lib/payments/stripe-events.ts` (event handling).

## 6. Environment variables

See `.env.example`. Required: `MONGODB_URI`, `MONGODB_DB`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `SITE_URL`. The `NEXT_PUBLIC_*` contact variables from Phase 1 only seed Settings on first run; after you save Settings, MongoDB wins. No secret is exposed to the browser (a test checks that client code never references them).

**Database permissions:** create a MongoDB user limited to the app database with the `readWrite` role. On first deploy, run `pnpm migrate:products` once with a user that can also run `collMod` (e.g. `dbAdmin`) to apply the schema validators; the site still works without them.

## 7. Settings page

Currency, contact email, WhatsApp, announcement bar, shop open/closed, shipping (arranged afterwards / flat rate with optional free-over / free, plus allowed countries), custom orders on/off, default production estimate, social links, product categories. Nothing about the business is invented: **checkout stays off until you enter at least one shipping country**, because Stripe needs the list and it is your decision. The only remaining mention of the shop's location is the optional field you control.

## 8. Migration

`pnpm migrate:products [--dry-run]` reads `.v0-cms/products/*.md` and inserts each product into MongoDB by slug only if missing, so it never overwrites later admin edits and is safe to repeat. Verified: all 3 products imported with title, description, price, category, images, colours/options, availability and production fields; re-running imported 0. The `.v0-cms/` files are untouched as a backup. Existing bundled images stay in `/public/images`; new uploads go to MongoDB GridFS.

## 9. Tests and results

Run: `TEST_MONGODB_URI=mongodb://127.0.0.1:27017 pnpm test` (needs a throwaway MongoDB; without it the database suites are skipped, not faked). Other checks: `pnpm typecheck`, `pnpm lint`, `pnpm build`.

Results from my run (real MongoDB 8.3.7, real route handlers, real Stripe signature verification with Stripe's network calls replaced):

| Check | Result |
|---|---|
| `tsc --noEmit` | clean |
| `eslint .` | clean (one Phase 1 hydration effect annotated with a reason) |
| `vitest run` | **106 passed**, 7 files, stable over 3 consecutive runs |
| `next build` | passes with type-checking enabled |
| HTTP smoke test on `next start` | passed: redirects, 401/403, hardened cookie, all admin pages 200, storefront reflects create/unpublish instantly, logout invalidates the session |

Covered: product CRUD and validation, image upload and type sniffing, admin authorization on every admin endpoint (no/forged/expired/idle/logged-out session, CSRF), login rate limiting, order creation from DB prices, duplicate-order protection (including concurrent double-click), immutable snapshots, webhook signature rejection, **idempotency (replay, different events for one payment, 8 concurrent deliveries)**, claim release after a failed handler, amount-mismatch handling, async payment, expiry, late payment, partial/full refunds, success page unable to mark paid, lifecycle rules, concurrent status edits, search/filter/sort/pagination, CSV export and CSV-injection defence, custom request intake/privacy/rate limit/honeypot, dashboard numbers, settings validation. I also broke the idempotency guard on purpose to confirm the tests fail without it.

## 10. Limits you should know about (not hidden)

- **Never run against real Stripe.** I had no credentials. Webhook handling uses Stripe's real signature code, but Checkout Session creation (`shipping_address_collection`, `custom_fields`, `phone_number_collection`, `expires_at`) is only checked against mocks. **Do one real test-mode purchase (card 4242 4242 4242 4242) and confirm the order shows the address, phone and note before launch.**
- **Admin UI not visually reviewed.** I verified rendering via HTTP status and content checks, not screenshots in a browser. Please click through each admin page once (especially on a phone).
- **Build verified with mocked Google Fonts** because my sandbox blocks `fonts.googleapis.com` (Phase 1's `next/font/google`). It builds normally on Vercel.
- **Variants** are the existing Phase 1 model: colour/option choices are recorded on each order but do not change price or have their own stock. Inventory is per product and applies only to "in stock" pieces.
- **Stock** is reduced when payment is confirmed, not reserved at checkout, so two customers could pay for the last item; the order is then flagged "Stock ran short" for you to resolve.
- No emails are sent to customers (no email provider was specified). Contacting customers uses `mailto:`/`tel:`/WhatsApp links from the admin.
- No in-app refund button or admin-user management by design; use Stripe's dashboard and `pnpm admin:create`.
- Dates in admin are UTC. Search uses case-insensitive substring matching, which is fine for a small shop but not indexed for very large order volumes.
- Phase 1 copy on the success page ("Mum will be in touch to arrange the delivery details") is unchanged.

## 11. Files

**Modified:** `app/api/checkout/route.ts` (rewritten), `app/checkout/success/page.tsx` (now read-only), `app/layout.tsx` (settings provider, dynamic), `app/products/[slug]/page.tsx`, `app/globals.css` (appended custom-order styles), `components/cart-drawer.tsx`, `components/cart-provider.tsx` (lint annotation only), `components/site-chrome.tsx`, `components/storefront.tsx`, `lib/catalog.ts` (MongoDB), `lib/mongodb.ts` (lazy client), `lib/site-config.ts` (settings-driven), `lib/store.ts` (category is a string), `lib/stripe.ts` (lazy), `next.config.mjs` (removed `ignoreBuildErrors`, added headers), `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `.env.example`, `.gitignore`.
**Removed:** `lib/cms.ts` (dead after migration).
**Added:** `app/admin/**` (login, dashboard, orders, products, custom requests, settings), `app/api/admin/**`, `app/api/stripe/webhook`, `app/api/custom-requests`, `app/api/media/[id]`, `app/custom-order`, `components/admin/**`, `components/{analytics,checkout-status-refresh,custom-order-form,settings-provider}.tsx`, `lib/auth/**`, `lib/db/**`, `lib/orders/**`, `lib/payments/stripe-events.ts`, `lib/admin/**`, `lib/{custom-requests,custom-request-labels,http,media,products,settings,settings-defaults}.ts`, `scripts/**`, `tests/**`, `eslint.config.mjs`, `vitest.config.mts`.

## 12. Before you go live (checklist)

1. Set the five required env vars on the host; run `pnpm migrate:products` and `pnpm admin:create` against production.
2. In `/admin` -> Settings: add shipping countries (checkout is off until you do), contact details, currency, categories.
3. Create the Stripe webhook (section 5) and put the secret in `STRIPE_WEBHOOK_SECRET`.
4. Place one test-mode order end to end, then refund it in Stripe and watch the order update.
5. Confirm Stripe supports your business country.
