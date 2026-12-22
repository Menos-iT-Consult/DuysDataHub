# DuysDataHub

Next.js storefront and TypeScript API foundation for Ghana mobile data bundles and AFA registrations. It includes a guest checkout, catalog, order tracking, reseller/B2B wallet-order API, PostgreSQL/Prisma schema, signed provider webhook handlers, and a retryable database-backed worker.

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

4. To create the first operations account, set `BOOTSTRAP_ADMIN_EMAIL` and a unique `BOOTSTRAP_ADMIN_PASSWORD` (14+ characters) in your local environment and run `npm run bootstrap:admin` once. Remove both variables afterwards. `SESSION_SECRET` and `API_KEY_PEPPER` must each be long random secrets; do not use the example values.
5. Run checks with `npm test`, `npm run typecheck`, and `npm run lint`.

The seed catalog is **demonstration data**. Prices and AFA product availability are examples only; confirm live retail/tier prices and provider product identifiers with the business and fulfillment provider before accepting real payments.

## Configuration

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | PostgreSQL connection string |
| `APP_URL` | Public application URL used in payment return links |
| `SESSION_SECRET` | Reserved for signed user sessions; use a random 32+ character secret |
| `API_KEY_PEPPER` | Secret pepper used for SHA-256 API-key hashes |
| `PAYMENT_PROVIDER` | Set to `mock` only for local sandboxing; defaults to Moolre |
| `MOOLRE_WEBHOOK_SECRET` | HMAC-SHA256 secret for `X-Moolre-Signature` |
| `MOOLRE_BASE_URL`, `MOOLRE_API_KEY`, `MOOLRE_ACCOUNT_NUMBER` | Provider credentials for a future verified Moolre adapter |
| `MOOLRE_AUTO_CONFIRM_LIMIT` | GHS threshold above which a paid event requires status confirmation (default `500`) |
| `FULFILLMENT_PROVIDER` | Set to `mock` only for local sandboxing; defaults to Gigzhub |
| `GIGZHUB_BASE_URL`, `GIGZHUB_API_KEY` | Gigzhub credentials; dispatch stays disabled until its API contract is verified |
| `GIGZHUB_WEBHOOK_SECRET` | HMAC-SHA256 secret for the Gigzhub callback handler |
| `WORKER_POLL_INTERVAL_MS` | Worker idle poll interval; minimum 250ms |
| `CRON_SECRET` | Bearer secret protecting the Vercel scheduled worker endpoint |

Never commit `.env` or use mock providers in production. The Moolre webhook accepts a hex HMAC-SHA256 signature (optionally prefixed with `sha256=`) over the exact raw request bytes. Set webhook secrets independently of API keys.

### Provider integration status

The provider interfaces isolate payment and fulfillment operations. Moolre webhook verification and event idempotency are implemented, but no undocumented Moolre checkout or status-check endpoint is assumed. The checkout adapter returns an explicit service-unavailable error until the exact Moolre endpoint, authentication, and request/response contract are verified and implemented.

Gigzhub submit/status calls are similarly disabled until the vendor contract is verified. Do not configure production fulfillment merely by setting a base URL and key. The callback handler's example payload/signature contract also needs to be checked against Gigzhub documentation before activation. These are deliberate fail-closed boundaries, not successful provider fallbacks.

For local development, set `PAYMENT_PROVIDER=mock` and `FULFILLMENT_PROVIDER=mock`. Use only test numbers and synthetic AFA data.

## API

All responses use JSON. Versioned API errors have the shape:

```json
{ "error": { "code": "invalid_order", "message": "..." } }
```

API keys are bearer secrets stored as SHA-256 hashes with a separately configured pepper. Each key has scopes, an optional IP allowlist, and a per-key limit of 120 requests per minute. Configure the reverse proxy to strip inbound forwarding headers and set trusted client IP headers before enabling IP allowlists.

| Method | Path | Scope | Description |
| --- | --- | --- | --- |
| `GET` | `/api/v1/catalog` | optional `catalog:read` | Active network products and applicable tier price |
| `POST` | `/api/v1/orders` | `orders:create` | Atomic wallet debit, ledger entry, order, and dispatch job |
| `GET` | `/api/v1/orders/:ref` | `orders:read` | Order belonging to the API key's user |
| `GET` | `/api/v1/wallet/balance` | `wallet:read` | Prepaid wallet balance |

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

Retail guest endpoints are `POST /api/orders`, `GET /api/orders/track?ref=...` (or `?phone=...`), and `POST /api/orders/:ref/payment`. Tracking responses omit AFA details and recipient numbers.

API-key callers may manage HMAC-signed customer webhooks with `GET/POST /api/v1/webhooks` (scope `webhooks:manage`) and disable an endpoint with `DELETE /api/v1/webhooks/:id`. Events are `order.delivered` and `order.failed`; deliveries use a bounded timeout, exponential retries and dead-letter handling. Callback targets must be public HTTPS endpoints; DNS is checked and the resolved public IPv4 address is pinned for the outbound request to mitigate DNS rebinding/SSRF. The signing secret is shown once and encrypted at rest using `API_KEY_PEPPER`; rotating that pepper requires reissuing API keys and webhook secrets.

Partner and operations sessions use scrypt password hashes and an 8-hour signed HttpOnly/SameSite cookie. The first super-admin is created using the one-time bootstrap script. Operations routes are role-gated and same-origin checked; the console supports failed-dispatch retry and ledger adjustments. Catalog and account management endpoints are also under `/api/admin`.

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
4. Complete and test the Moolre and Gigzhub adapters against their current official API contracts before enabling production checkout/dispatch.
5. Configure HTTPS, rate limiting at the edge, webhook signature secrets, trusted-proxy IP handling, and backups.
6. Deploy the Next.js app and a separate worker process (`npm run worker`). Monitor dead-letter jobs and provider event logs. Run migrations as a release step, not at app startup.

## Vercel hosting

The Next.js app and API can be deployed directly on Vercel. Vercel does not run `npm run worker`; the database worker is invoked hourly by `GET /api/cron/process-jobs` by default to remain compatible with Vercel Hobby plans.

1. Provision a public PostgreSQL database. For serverless connections, use the provider's transaction or session pooling endpoint and set `DATABASE_URL` to that pooled URL. Increase the pool/connection limit for the expected concurrency.
2. Add these Vercel project environment variables for Production and Preview: `DATABASE_URL`, `APP_URL`, `SESSION_SECRET`, `API_KEY_PEPPER`, `CRON_SECRET`, `PAYMENT_PROVIDER`, `FULFILLMENT_PROVIDER`, and the provider secrets.
3. Set `PAYMENT_PROVIDER=mock` and `FULFILLMENT_PROVIDER=mock` only for non-production preview environments. Production must use verified Moolre/Gigzhub configuration.
4. Set `APP_URL=https://<project>.vercel.app` or the custom production domain.
5. Run `npm run db:deploy` locally or in a release CI job against the production database after each migration. Do not run migrations at every serverless cold start.
6. Seed the catalog once with `npm run db:seed`, review every price, and bootstrap the first super-admin from a secure local/release shell.
7. Deploy; Vercel Cron will send requests to `/api/cron/process-jobs` with `CRON_SECRET`. The route verifies the bearer secret and also rejects anonymous direct invocation. Vercel's hosted Cron must remain enabled on a supported plan.
8. Configure Moolre and Gigzhub webhook URLs as `https://<domain>/api/webhooks/moolre` and `https://<domain>/api/webhooks/gigzhub`.

For local development, use `npm run worker` as the background process. On Vercel Hobby, the hourly cron processes up to 20 database jobs per invocation. Vercel Hobby limits frequently scheduled Cron expressions to once per day. Upgrade to Vercel Pro and change the schedule in `vercel.json` to `*/5 * * * *` or `*/1 * * * *` for lower dispatch latency, or run a separate always-on worker if high-volume immediate fulfillment is required.

## Current scope notes

This repository is the initial production-oriented vertical slice, not a finished production launch. Account login, RBAC, wallet-backed B2B orders, ops retry/adjustment, API-key provisioning endpoints, and outbound webhooks are included. The admin experience is intentionally minimal; verify business approval procedures and complete provider-specific production checkout/fulfillment before launch.
