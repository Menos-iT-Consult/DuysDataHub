# DuysDataHub

Next.js storefront and TypeScript API foundation for Ghana mobile data bundles and AFA registrations. It includes a guest checkout, catalog, order tracking, reseller/B2B wallet-order API, PostgreSQL/Prisma schema, a signed Moolre webhook handler, and a retryable database-backed worker.

## Requirements

- Node.js 20.9 or later
- PostgreSQL 14 or later
- npm

## Local setup

1. Copy `.env.example` to `.env` and set `DATABASE_URL` to a local PostgreSQL database.
2. Install and generate:

   ```sh
   npm install
   npm run db:generate
   npm run db:deploy
   npm run db:seed
   ```

3. Start the storefront and (in a second terminal) the worker:

   ```sh
   npm run dev
   npm run worker
   ```

4. Set `ADMIN_EMAIL` and a unique `ADMIN_PASSWORD` (at least 8 characters) in your local `.env`, then run `npm run bootstrap:admin` once. The script loads `.env`, creates the first `super_admin`, and hashes the password into the database. After confirming sign-in at `/login`, remove `ADMIN_PASSWORD` from `.env`; the database credential remains active. `SESSION_SECRET` and `API_KEY_PEPPER` must each be long random secrets; do not use the example values.
5. Run checks with `npm test`, `npm run typecheck`, and `npm run lint`.

The seed catalog is **demonstration data**. Prices and AFA product availability are examples only; confirm live retail/tier prices and provider product identifiers with the business and fulfillment provider before accepting real payments.

## Configuration

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | PostgreSQL connection string |
| `APP_URL` | Canonical public application URL to register as the Moolre callback/webhook base; same-origin checks use the current request host so Vercel deployment aliases work |
| `SESSION_SECRET` | Reserved for signed user sessions; use a random 32+ character secret |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | One-time first-super-admin bootstrap credentials; remove the password after account creation |
| `API_KEY_PEPPER` | Secret pepper used for SHA-256 API-key hashes |
| `PAYMENT_PROVIDER` | Set to `mock` only for local sandboxing; defaults to Moolre |
| `MOOLRE_BASE_URL` | Moolre API root; defaults to `https://api.moolre.com`, use `https://sandbox.moolre.com` for sandbox |
| `MOOLRE_API_USER`, `MOOLRE_PUBLIC_KEY`, `MOOLRE_ACCOUNT_NUMBER` | Wallet-specific credentials used for collections, payment status, and recipient validation |
| `MOOLRE_API_KEY` | Private wallet API key used only for ops-approved reseller payouts |
| `MOOLRE_WEBHOOK_SECRET` | Wallet secret for verifying signed Moolre callbacks and payout webhooks |
| `MOOLRE_AUTO_CONFIRM_LIMIT` | GHS threshold above which a paid event requires status confirmation (default `500`) |
| `FULFILLMENT_PROVIDER` | Set to `mock` only for local sandboxing; defaults to Gigzhub |
| `GIGZHUB_BASE_URL` | Documented Gigzhub API root (`https://www.gigzhub.net/api/v1`) |
| `GIGZHUB_API_KEY` | Your private Gigzhub key, sent in the `x-api-key` header |
| `GIGZHUB_WEBHOOK_TOKEN` | Optional 32-128 character URL-safe random token protecting Gigzhub callback URLs; omit to use polling only |
| `WORKER_POLL_INTERVAL_MS` | Worker idle poll interval; minimum 250ms |
| `CRON_SECRET` | Bearer secret protecting the Vercel scheduled worker endpoint |

Never commit `.env` or use mock providers in production. Moolre signs callbacks and webhooks with `X-Moolre-Signature: t=<unix>,v1=<hex>`; verification uses HMAC-SHA256 over `<t>.<exact raw request bytes>` and rejects timestamps more than five minutes old.

The floating help menu is available across the website for order tracking and payment verification. Operations administrators can set the general WhatsApp support number under **Admin → System & support**. Resellers can set a separate number in their portal under **My storefront**; that reseller number is used only on the reseller’s storefront. Both fields accept Ghanaian local or international number formats and may be left blank to disable the WhatsApp link. Apply the `store_support_numbers` database migration before using these settings.

### Provider integration status

The Moolre adapter uses the documented Mobile Money Collection and Payment Status endpoints. First-time payer verification is handled with the documented TP14/TP17 OTP sequence; the payment prompt uses an idempotency key after verification. Orders are paid and dispatched only after a signed callback or a matching Moolre status result. Signed webhook events are deduplicated and payout outcomes are reconciled against withdrawal requests.

Reseller withdrawals are held from the available-earnings balance while pending, require operations approval, and are sent with Moolre's documented Validate Name and Initiate Transfer APIs. The actual Moolre transfer fee is recorded after the payout result and deducted from the reseller's earnings. To initiate payouts, Moolre requires a private API key and a server IP allowlisted for disbursements. Configure a stable outbound IP for the app/worker and allowlist it in the matching Moolre API Service. For Vercel deployments, confirm static egress is available for the project's plan before enabling payouts. Configure Moolre wallet webhooks to `https://<APP_URL>/api/webhooks/moolre` for payout events; callbacks and webhooks share the same wallet signing secret.

Gigzhub data orders use the documented `GET /offers`, `POST /order/:network`, and `GET /order/status/:identifier` endpoints. The admin Catalog page can sync and cache offer slugs/volumes, automatically map unique product matches, and lets an administrator select an exact mapping for ambiguous offers. Orders with unmapped data products are rejected before payment or wallet debit. Gigzhub does not publish wholesale prices in `GET /offers`; the configured site retail and agent prices remain authoritative, and displayed profit is not represented as the provider's cost margin. The admin overview reads the documented `GET /balance` response (`balance`, `currency`, `timestamp`) using the configured `x-api-key`, caches it to respect provider rate limits, and warns when it is at or below the configurable threshold (default GH₵50).

MTN data orders use the documented single/bulk beneficiary check before a payment is created or a reseller wallet is debited. An ineligible recipient is rejected; provider check failures fail closed. Gigzhub data-order callbacks can be enabled by setting `GIGZHUB_WEBHOOK_TOKEN` to a random URL-safe secret of 32-128 characters. The app supplies `https://<APP_URL>/api/webhooks/gigzhub/<token>` as the documented per-order `webhookUrl`. Since the spec does not define a callback-signature header/algorithm, the opaque callback URL token authenticates the notification and the callback only queues a documented order-status lookup; the callback's status is never trusted to transition an order. Polling remains the fallback. Keep access logs from exposing the callback URL. The documented AFA registration endpoint accepts MTN only and does not document a status lookup or callback, so accepted registrations remain in `dispatching` for operations follow-up.

The partner portal and public API support wallet-reserved bulk orders for up to 100 recipients per request, all for the same network and Gigzhub offer. The wallet debit, one append-only batch ledger entry, individual order rows, and dispatch jobs are committed atomically. Each recipient gets its own order reference and idempotent fulfillment job; the worker enforces Gigzhub's documented 20/minute data-order and 5/minute AFA request limits, plus the 100/minute order-status limit. The provider's `type: bulk` response does not document an unambiguous per-recipient reference mapping, so the app intentionally sends its tracked orders individually rather than guessing how to reconcile a provider bulk response.

For local development, set `PAYMENT_PROVIDER=mock` and `FULFILLMENT_PROVIDER=mock`. Use only test numbers and synthetic AFA data. For live Gigzhub fulfillment, set `FULFILLMENT_PROVIDER=gigzhub`, `GIGZHUB_BASE_URL=https://www.gigzhub.net/api/v1`, and a newly issued private `GIGZHUB_API_KEY` in `.env` or Vercel's encrypted environment variables.

## API

The in-app developer reference at `/docs` includes endpoint examples, request and response shapes, scopes, errors, retry guidance, and webhook signature verification.

All responses use JSON. Versioned API errors have the shape:

```json
{ "error": { "code": "invalid_order", "message": "..." } }
```

API keys are bearer secrets stored as SHA-256 hashes with a separately configured pepper. Each key has scopes, an optional IP allowlist, and a per-key limit of 120 requests per minute. Configure the reverse proxy to strip inbound forwarding headers and set trusted client IP headers before enabling IP allowlists.

| Method | Path | Scope | Description |
| --- | --- | --- | --- |
| `GET` | `/api/v1/catalog` | optional `catalog:read` | Active network products and applicable tier price |
| `POST` | `/api/v1/orders` | `orders:create` | Atomic wallet debit, ledger entry, order, and dispatch job |
| `POST` | `/api/v1/bulk-orders` | `orders:create` | Idempotent atomic wallet reservation for 1-100 recipients using one network and provider offer |
| `GET` | `/api/v1/orders/:ref` | `orders:read` | Order belonging to the API key's user |
| `GET` | `/api/v1/wallet/balance` | `wallet:read` | Prepaid wallet balance |
| `GET` | `/api/v1/webhooks` | `webhooks:manage` | List the key owner's outbound webhook endpoints |
| `POST` | `/api/v1/webhooks` | `webhooks:manage` | Create an HTTPS endpoint for supported order events |
| `DELETE` | `/api/v1/webhooks/:id` | `webhooks:manage` | Disable an owned webhook endpoint |

Reseller API keys can be created and revoked in the partner portal; operations can also issue or revoke keys. The raw key is shown once at creation. Available scopes are `catalog:read`, `orders:create`, `orders:read`, `wallet:read`, and `webhooks:manage`. Authenticated keys are limited to 120 requests per minute and can be IP-restricted. Storefront orders are visible to the owning reseller through the portal and `GET /api/v1/orders/:ref`; delivered/failed events use their configured outbound webhooks.

Order creation requires an `Idempotency-Key` header and a server-validated body:

```http
POST /api/v1/orders
Authorization: Bearer dyd_...
Idempotency-Key: retailer-order-000123
Content-Type: application/json

{
  "productCode": "MTN-1GB",
  "recipientMsisdn": "0240000000",
  "acceptNonRefundable": true
}
```

The response contains the order `ref`, `status`, and server-calculated `price`. The first accepted request returns HTTP 201 and `Idempotent-Replay: false`; an identical-key replay returns HTTP 200 and `Idempotent-Replay: true`. Treat a key as one logical purchase and do not reuse it for different order details.

Bulk order creation uses one data product per recipient row (different volumes are accepted only when they map to the same provider offer). A replay with the same idempotency key and identical rows returns the original batch; reusing the key for different rows is rejected. Bulk requests accept 1-100 recipients and data products only; all rows must share the same network and provider offer.

```http
POST /api/v1/bulk-orders
Authorization: Bearer dyd_...
Idempotency-Key: retailer-batch-000123
Content-Type: application/json

{
  "acceptNonRefundable": true,
  "items": [
    { "productCode": "MTN-1GB", "recipientMsisdn": "0240000000" },
    { "productCode": "MTN-2GB", "recipientMsisdn": "0550000000" }
  ]
}
```

Retail guest endpoints are `POST /api/orders`, `GET /api/orders/track?ref=...` (or `?phone=...`), and `POST /api/orders/:ref/payment`. Tracking responses omit AFA details and recipient numbers.

API-key callers may manage HMAC-signed customer webhooks with `GET/POST /api/v1/webhooks` (scope `webhooks:manage`) and disable an endpoint with `DELETE /api/v1/webhooks/:id`. Events are `order.delivered` and `order.failed`; deliveries use a bounded timeout, exponential retries and dead-letter handling. Each delivery sends `x-duys-event-id` and `x-duys-signature: sha256=<hex>`; the signature is HMAC-SHA256 of the exact raw JSON body using the per-endpoint secret. Verify it before parsing the event. Callback targets must be public HTTPS endpoints; DNS is checked and the resolved public IPv4 address is pinned for the outbound request to mitigate DNS rebinding/SSRF. The signing secret is shown once and encrypted at rest using `API_KEY_PEPPER`; rotating that pepper requires reissuing API keys and webhook secrets.

Partner and operations sessions use scrypt password hashes and an 8-hour signed HttpOnly/SameSite cookie. `/login` provides a sign-in/sign-up switch; `/register` redirects to the sign-up view for backwards compatibility. Self-service registration creates an `agent` account only, applies rate limits, and signs the user in automatically. Agents choose a unique username at signup; it is also their public store slug and can be used instead of email to sign in. Existing partners can claim a username in the storefront settings. B2B and administrator roles remain available only through operations provisioning. The theme toggle saves the user's light/dark preference in browser storage. The first super-admin is created using the one-time bootstrap script. Operations routes are role-gated and same-origin checked; the console supports failed-dispatch retry and ledger adjustments. Catalog and account management endpoints are also under `/api/admin`.

Agents and B2B resellers can configure a public storefront from `/portal` at `/store/<slug>`, set customer prices, and issue/revoke up to five API keys. Store prices are recalculated and checked server-side and cannot fall below the current admin-configured agent tier price (or retail price when no agent tier exists). A delivered storefront order records the difference between the customer price and that admin reference in the append-only reseller earnings ledger. Resellers can request Moolre mobile-money withdrawals from the wallet portal after confirming the validated account holder name. Operations approves each payout; the minimum withdrawal amount is configurable from the admin Settlements panel.

## Data integrity and operations

- Wallet operations update the balance and append the immutable-by-convention ledger row inside one serializable transaction. Order debit, order creation, and the dispatch job are committed together.
- The initial migration adds PostgreSQL triggers preventing updates or deletes of wallet ledger rows and rejecting invalid order-state transitions.
- Fulfillment jobs use unique idempotency keys, lease-based claims, exponential retry delays, and a dead-letter state. Never manually edit wallet balances; use a reviewed ledger adjustment workflow.
- Order references and `externalref` are used for provider correlation. Moolre events are deduplicated by `(provider, event_id)`. Amount/currency mismatches and high-value paid notifications are held for status confirmation instead of dispatching.
- Orders show the non-refundable acknowledgement before submission. Only operations staff should handle verified system/provider failures and any exceptional adjustments.
- Avoid logging request bodies, phone numbers, Ghana Card numbers, API keys, or provider credentials. Protect database backups and enable encryption at rest for the database and storage.

## Deployment outline

1. Provision PostgreSQL and apply migrations with `npm run db:deploy`.
2. Set production secrets through the deployment platform's secret manager; set `APP_URL` and `API_KEY_PEPPER`.
3. Seed and review the catalog, update tier prices and provider product mappings, and verify all sample prices before publishing.
4. Configure a newly issued private `GIGZHUB_API_KEY` and the Moolre wallet credentials in the deployment secret manager. Verify offer slugs/prices with Gigzhub and complete a low-value Moolre sandbox payment before launch.
5. Configure HTTPS, rate limiting at the edge, webhook signature secrets, trusted-proxy IP handling, and backups.
6. Deploy the Next.js app and a separate worker process (`npm run worker`). Monitor dead-letter jobs and provider event logs. Run migrations as a release step, not at app startup.

## Vercel hosting

The Next.js app and API can be deployed directly on Vercel. Vercel does not run `npm run worker`; the database worker is invoked once daily at 00:00 UTC by `GET /api/cron/process-jobs` by default to remain compatible with Vercel Hobby plans.

1. Provision a public PostgreSQL database. For serverless connections, use the provider's transaction or session pooling endpoint and set `DATABASE_URL` to that pooled URL. Increase the pool/connection limit for the expected concurrency.
2. Add these Vercel project environment variables for Production and Preview: `DATABASE_URL`, `APP_URL`, `SESSION_SECRET`, `API_KEY_PEPPER`, `CRON_SECRET`, `PAYMENT_PROVIDER`, `FULFILLMENT_PROVIDER`, and the provider secrets.
3. Set `PAYMENT_PROVIDER=mock` and `FULFILLMENT_PROVIDER=mock` only for non-production preview environments. Production must use verified Moolre/Gigzhub configuration.
4. Set `APP_URL=https://<project>.vercel.app` or the custom production domain.
5. Before sending traffic to a deployment, run `npm run db:deploy` locally or in a release CI job with `DATABASE_URL` pointing to the exact production database. Confirm the command succeeds before deploying application code; migrations are not run at build time or at serverless cold starts. If Prisma reports a failed migration, recover its state and clean up any partial schema changes before retrying. This includes the reseller storefront schema migration.
6. Seed the catalog once with `npm run db:seed`, review every price, and configure `ADMIN_EMAIL` / `ADMIN_PASSWORD` in local `.env` before running `npm run bootstrap:admin`. For Vercel, add them as project environment variables, run the bootstrap from a secure shell with the production database URL, then remove `ADMIN_PASSWORD` from Vercel after sign-in is verified.
7. Deploy; Vercel Cron will send requests to `/api/cron/process-jobs` with `CRON_SECRET`. The route verifies the bearer secret and also rejects anonymous direct invocation. Vercel's hosted Cron must remain enabled on a supported plan.
8. Configure the Moolre wallet callback/webhook URL as `https://<APP_URL>/api/webhooks/moolre`, and set the matching wallet secret as `MOOLRE_WEBHOOK_SECRET`. Enable wallet webhooks for payout outcomes. Before enabling automatic payouts, allowlist the server's stable outbound IP for disbursements and test the complete approval/status flow in sandbox.

For local development, use `npm run worker` as the background process. On Vercel Hobby, the daily cron processes up to 20 database jobs per invocation; this is not suitable for timely order fulfillment. Upgrade to Vercel Pro and change the schedule in `vercel.json` to `*/5 * * * *` or `*/1 * * * *` for lower dispatch latency, or run a separate always-on worker if high-volume immediate fulfillment is required.

## Current scope notes

This repository is the initial production-oriented vertical slice, not a finished production launch. Account login, RBAC, wallet-backed B2B orders, ops retry/adjustment, API-key provisioning endpoints, Moolre payment collection, and reseller payout controls are included. Before launch, configure live provider credentials securely, recover/apply all database migrations, validate product catalog/provider mappings, and verify Moolre's callback and disbursement settings.
