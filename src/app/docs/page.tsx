import type { ReactNode } from "react";
import Link from "next/link";
import { Icon } from "@/app/ui-icon";

const catalogRequest = `curl "https://your-domain.example/api/v1/catalog"`;

const orderRequest = `curl "https://your-domain.example/api/v1/orders" \\
  -H "Authorization: Bearer dyd_your_api_key" \\
  -H "Idempotency-Key: retailer-order-000123" \\
  -H "Content-Type: application/json" \\
  -d '{
    "productCode": "MTN-1GB",
    "recipientMsisdn": "0240000000",
    "acceptNonRefundable": true
  }'`;

const afaRequest = `{
  "productCode": "MTN-AFA",
  "recipientMsisdn": "0240000000",
  "acceptNonRefundable": true,
  "afaDetails": {
    "fullName": "Example Customer",
    "ghanaCardNumber": "GHA-000000000-0",
    "dateOfBirth": "1990-01-31",
    "location": "Accra",
    "region": "Greater Accra",
    "occupation": "Trader"
  }
}`;

const bulkRequest = `curl "https://your-domain.example/api/v1/bulk-orders" \\
  -H "Authorization: Bearer dyd_your_api_key" \\
  -H "Idempotency-Key: retailer-batch-000123" \\
  -H "Content-Type: application/json" \\
  -d '{
    "acceptNonRefundable": true,
    "items": [
      { "productCode": "MTN-1GB", "recipientMsisdn": "0240000000" },
      { "productCode": "MTN-2GB", "recipientMsisdn": "0550000000" }
    ]
  }'`;

const webhookRequest = `curl "https://your-domain.example/api/v1/webhooks" \\
  -H "Authorization: Bearer dyd_webhook_enabled_key" \\
  -H "Content-Type: application/json" \\
  -d '{
    "url": "https://merchant.example/hooks/duys",
    "events": ["order.delivered", "order.failed"]
  }'`;

const webhookVerification = `import { createHmac, timingSafeEqual } from "node:crypto";

function isValidDuysSignature(rawBody: Buffer, signatureHeader: string | undefined, secret: string) {
  if (!signatureHeader?.startsWith("sha256=")) return false;
  const receivedHex = signatureHeader.slice("sha256=".length);
  if (!/^[a-f0-9]{64}$/i.test(receivedHex)) return false;
  const received = Buffer.from(receivedHex, "hex");
  const expected = createHmac("sha256", secret).update(rawBody).digest();
  return received.length === expected.length && timingSafeEqual(received, expected);
}`;

function CodeBlock({ children }: { children: string }) {
  return (
    <pre className="mt-3 overflow-x-auto rounded-2xl bg-[#15241d] p-5 text-xs leading-6 text-[#e8f4ec] sm:text-sm">
      <code>{children}</code>
    </pre>
  );
}

function DocSection({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section id={id} className="mt-10 scroll-mt-24">
      <h2 className="text-2xl font-extrabold tracking-tight">{title}</h2>
      <div className="mt-4">{children}</div>
    </section>
  );
}

export default function DocsPage() {
  return (
    <main className="container max-w-5xl py-10 sm:py-12">
      <Link href="/" className="auth-back-link"><Icon name="arrowLeft" size={15} /> Storefront</Link>
      <header className="mt-5">
        <p className="eyebrow">DUYSDATAHUB DEVELOPERS</p>
        <h1 className="mt-2 text-4xl font-black tracking-tight sm:text-5xl">API reference</h1>
        <p className="mt-4 max-w-3xl leading-7 text-[#64746b]">
          Integrate catalog lookup, prepaid wallet orders, order status, balance checks, and delivery webhooks.
          Production integrations must use HTTPS. Requests and responses use JSON. Replace the example host and product codes
          with your deployment and live catalog values.
        </p>
      </header>

      <nav aria-label="API documentation sections" className="mt-6 flex flex-wrap gap-2 text-xs font-bold">
        {[
          ["#quick-start", "Quick start"],
          ["#authentication", "Authentication"],
          ["#endpoints", "Endpoints"],
          ["#catalog", "Catalog"],
          ["#orders", "Orders"],
          ["#errors", "Errors"],
          ["#webhooks", "Webhooks"],
        ].map(([href, label]) => (
          <a key={href} href={href} className="rounded-full border border-[#dfe8e2] bg-white px-3 py-2 text-[#365847] no-underline hover:border-[#9ac9aa]">
            {label}
          </a>
        ))}
      </nav>

      <DocSection id="quick-start" title="Quick start">
        <div className="grid gap-3 md:grid-cols-3">
          {[
            ["01", "Create a key", <>Create an API key in the <Link className="font-bold text-[#087147]" href="/portal">partner portal</Link>. Choose only the scopes your integration needs.</>],
            ["02", "Keep it secret", <>Copy the <code>dyd_…</code> token when issued. It is shown once; store it in a server-side secret manager.</>],
            ["03", "Make a request", <>Use <code>https://&lt;your-domain&gt;/api/v1</code>. Send the bearer token and JSON content type.</>],
          ].map(([number, title, description]) => (
            <section key={String(number)} className="rounded-2xl border border-[#e4ebe6] bg-white p-5">
              <span className="text-xs font-black tracking-widest text-[#168365]">{number}</span>
              <h2 className="mt-2 text-base font-extrabold">{title}</h2>
              <p className="mt-2 text-sm leading-6 text-[#64746b]">{description}</p>
            </section>
          ))}
        </div>
        <div className="mt-4 rounded-xl border border-[#d6e8dc] bg-[#f2f8f4] p-4 text-sm leading-6 text-[#365847]">
          API orders are paid from the authenticated partner’s prepaid wallet. The server calculates the applicable price;
          do not send or rely on a client-calculated amount. Orders are non-refundable after submission except for verified
          provider or system failures reviewed by operations.
        </div>
      </DocSection>

      <DocSection id="authentication" title="Authentication and permissions">
        <p className="leading-7 text-[#53645a]">
          Send the key in the <code>Authorization</code> header. Keys are scoped to a partner account and may optionally
          be restricted by source IP. A key can have up to five active credentials per partner account.
        </p>
        <CodeBlock>{`Authorization: Bearer dyd_your_api_key
Content-Type: application/json`}</CodeBlock>
        <div className="mt-4 overflow-x-auto rounded-2xl border border-[#e6ece8]">
          <table className="w-full min-w-[560px] text-left text-sm">
            <thead className="bg-[#f5f8f6] text-xs uppercase tracking-wide text-[#64746b]">
              <tr><th className="px-4 py-3">Scope</th><th className="px-4 py-3">Grants access to</th></tr>
            </thead>
            <tbody className="divide-y divide-[#e6ece8]">
              <tr><td className="px-4 py-3"><code>catalog:read</code></td><td className="px-4 py-3">Authenticated catalog pricing</td></tr>
              <tr><td className="px-4 py-3"><code>orders:create</code></td><td className="px-4 py-3">Single and bulk wallet orders</td></tr>
              <tr><td className="px-4 py-3"><code>orders:read</code></td><td className="px-4 py-3">Orders belonging to the key owner</td></tr>
              <tr><td className="px-4 py-3"><code>wallet:read</code></td><td className="px-4 py-3">Partner wallet balance</td></tr>
              <tr><td className="px-4 py-3"><code>webhooks:manage</code></td><td className="px-4 py-3">List, create, and disable outbound webhooks</td></tr>
            </tbody>
          </table>
        </div>
        <ul className="mt-4 list-disc space-y-2 pl-5 text-sm leading-6 text-[#64746b]">
          <li>Authenticated API keys are limited to 120 requests per minute per key. A limit response uses HTTP 429.</li>
          <li><code>GET /api/v1/catalog</code> can be called without a key and returns retail prices. If you send a key, it must have <code>catalog:read</code>; the response then uses that account’s applicable tier price.</li>
          <li>Partner self-service allows up to five active API keys per account. Keys can be created or revoked in the partner portal; operations administrators can also issue keys for a partner. The token is only revealed at creation.</li>
          <li>Never put a key in browser code, a public repository, or a storefront URL. Configure <code>API_KEY_PEPPER</code> on the server.</li>
        </ul>
      </DocSection>

      <DocSection id="endpoints" title="Endpoint index">
        <div className="overflow-x-auto rounded-2xl border border-[#e6ece8]">
          <table className="w-full min-w-[700px] text-left text-sm">
            <thead className="bg-[#f5f8f6] text-xs uppercase tracking-wide text-[#64746b]">
              <tr><th className="px-4 py-3">Method</th><th className="px-4 py-3">Path</th><th className="px-4 py-3">Scope</th><th className="px-4 py-3">Purpose</th></tr>
            </thead>
            <tbody className="divide-y divide-[#e6ece8]">
              <tr><td className="px-4 py-3 font-bold">GET</td><td className="px-4 py-3"><code>/api/v1/catalog</code></td><td className="px-4 py-3"><code>catalog:read</code> (optional)</td><td className="px-4 py-3">Active networks, products, prices</td></tr>
              <tr><td className="px-4 py-3 font-bold">POST</td><td className="px-4 py-3"><code>/api/v1/orders</code></td><td className="px-4 py-3"><code>orders:create</code></td><td className="px-4 py-3">Create a single wallet order</td></tr>
              <tr><td className="px-4 py-3 font-bold">POST</td><td className="px-4 py-3"><code>/api/v1/bulk-orders</code></td><td className="px-4 py-3"><code>orders:create</code></td><td className="px-4 py-3">Create 1–100 data orders atomically</td></tr>
              <tr><td className="px-4 py-3 font-bold">GET</td><td className="px-4 py-3"><code>/api/v1/orders/:ref</code></td><td className="px-4 py-3"><code>orders:read</code></td><td className="px-4 py-3">Read an owned order</td></tr>
              <tr><td className="px-4 py-3 font-bold">GET</td><td className="px-4 py-3"><code>/api/v1/wallet/balance</code></td><td className="px-4 py-3"><code>wallet:read</code></td><td className="px-4 py-3">Read wallet balance</td></tr>
              <tr><td className="px-4 py-3 font-bold">GET / POST</td><td className="px-4 py-3"><code>/api/v1/webhooks</code></td><td className="px-4 py-3"><code>webhooks:manage</code></td><td className="px-4 py-3">List or create event subscriptions</td></tr>
              <tr><td className="px-4 py-3 font-bold">DELETE</td><td className="px-4 py-3"><code>/api/v1/webhooks/:id</code></td><td className="px-4 py-3"><code>webhooks:manage</code></td><td className="px-4 py-3">Disable an event subscription</td></tr>
            </tbody>
          </table>
        </div>
      </DocSection>

      <DocSection id="catalog" title="Catalog">
        <p className="text-sm leading-6 text-[#64746b]">
          Catalog product codes are the values required by order requests. Use the returned values rather than hard-coding
          assumptions about availability or pricing. A public request returns retail prices; an authenticated request with
          <code>catalog:read</code> returns the account’s applicable tier price.
        </p>
        <CodeBlock>{catalogRequest}</CodeBlock>
        <CodeBlock>{`{
  "data": [
    {
      "id": "mtn",
      "name": "MTN",
      "products": [
        {
          "code": "MTN-1GB",
          "name": "1 GB",
          "kind": "data",
          "dataAmount": "1 GB",
          "price": "5.00",
          "currency": "GHS"
        }
      ]
    }
  ]
}`}</CodeBlock>
        <p className="mt-3 text-xs leading-5 text-[#78877f]">
          Example product codes, names, and prices are illustrative. The live catalog is authoritative. AFA products identify
          themselves with <code>kind: &quot;afa&quot;</code>; current AFA fulfillment is MTN-only.
        </p>
      </DocSection>

      <DocSection id="orders" title="Create and track orders">
        <h3 className="text-lg font-extrabold">Single order</h3>
        <p className="mt-2 text-sm leading-6 text-[#64746b]">
          Use a fresh, stable <code>Idempotency-Key</code> for each intended order (maximum 128 characters). Repeating
          a key returns its original order, so never reuse a key for a different purchase. A newly created order returns
          HTTP 201 with <code>Idempotent-Replay: false</code>; a replay returns HTTP 200 and
          <code>Idempotent-Replay: true</code>.
        </p>
        <CodeBlock>{orderRequest}</CodeBlock>
        <CodeBlock>{`{
  "data": {
    "ref": "DDH-0123456789ABCDEF",
    "status": "wallet_reserved",
    "price": "5.00"
  }
}`}</CodeBlock>
        <div className="mt-4 rounded-xl border border-[#e6ece8] bg-white p-4 text-sm leading-6 text-[#53645a]">
          <strong>Request fields</strong>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            <li><code>productCode</code>: active code from the catalog.</li>
            <li><code>recipientMsisdn</code>: required Ghanaian number in <code>0240000000</code> or <code>+233240000000</code> format.</li>
            <li><code>acceptNonRefundable</code>: must be <code>true</code>.</li>
            <li><code>afaDetails</code>: required only for an AFA product; provide the six fields in the example below. Use a valid <code>GHA-#########-#</code> Ghana Card number and an ISO date (<code>YYYY-MM-DD</code>). AFA is currently supported for MTN only.</li>
          </ul>
        </div>
        <CodeBlock>{afaRequest}</CodeBlock>
        <p className="mt-3 text-sm leading-6 text-[#64746b]">
          The response price is calculated from the current product and account tier. Wallet debit, immutable ledger entry,
          order, and dispatch job are committed together. Fulfillment is asynchronous; use the returned reference to track status.
        </p>

        <h3 className="mt-8 text-lg font-extrabold">Bulk orders</h3>
        <p className="mt-2 text-sm leading-6 text-[#64746b]">
          Bulk requests accept 1–100 recipients and data products only. Every row must use the same network and the same
          provider offer (different catalog volumes are accepted only when they map to that offer). Each recipient gets its own
          order reference; the wallet debit and ledger entry are atomic for the whole batch. Use a unique
          <code>Idempotency-Key</code> (maximum 128 characters) for each batch.
        </p>
        <CodeBlock>{bulkRequest}</CodeBlock>
        <CodeBlock>{`{
  "data": {
    "batchRef": "DDB-0123456789ABCDEF",
    "totalAmount": "14.00",
    "currency": "GHS",
    "items": [
      {
        "ref": "DDH-0123456789ABCDEF",
        "status": "wallet_reserved",
        "price": "5.00",
        "recipientMsisdn": "0240000000",
        "productCode": "MTN-1GB"
      },
      {
        "ref": "DDH-FEDCBA9876543210",
        "status": "wallet_reserved",
        "price": "9.00",
        "recipientMsisdn": "0550000000",
        "productCode": "MTN-2GB"
      }
    ]
  }
}`}</CodeBlock>
        <p className="mt-3 text-sm leading-6 text-[#64746b]">
          MTN data recipients are checked for eligibility before reservation; failed or unavailable checks reject the batch
          without a wallet debit. Replaying the same key with the same normalized rows returns the original batch (HTTP 200,
          <code>Idempotent-Replay: true</code>). Reusing it for different rows is rejected.
        </p>

        <h3 className="mt-8 text-lg font-extrabold">Read an order</h3>
        <p className="mt-2 text-sm leading-6 text-[#64746b]">
          <code>GET /api/v1/orders/:ref</code> only returns orders owned by the API key’s partner, including their storefront orders.
          The response includes the recipient number; keep the API response private.
        </p>
        <CodeBlock>{`curl "https://your-domain.example/api/v1/orders/DDH-0123456789ABCDEF" \\
  -H "Authorization: Bearer dyd_your_api_key"`}</CodeBlock>
        <CodeBlock>{`{
  "data": {
    "ref": "DDH-0123456789ABCDEF",
    "status": "dispatching",
    "network": { "name": "MTN", "slug": "mtn" },
    "product": "1 GB",
    "recipientMsisdn": "0240000000",
    "price": "5.00",
    "currency": "GHS",
    "createdAt": "2026-12-23T12:00:00.000Z"
  }
}`}</CodeBlock>
        <h3 className="mt-8 text-lg font-extrabold">Read wallet balance</h3>
        <p className="mt-2 text-sm leading-6 text-[#64746b]"><code>GET /api/v1/wallet/balance</code> requires <code>wallet:read</code>.</p>
        <CodeBlock>{`curl "https://your-domain.example/api/v1/wallet/balance" \\
  -H "Authorization: Bearer dyd_your_api_key"`}</CodeBlock>
        <CodeBlock>{`{ "data": { "balance": "125.00", "currency": "GHS" } }`}</CodeBlock>
        <p className="mt-3 text-sm leading-6 text-[#64746b]">
          Common statuses include <code>wallet_reserved</code>, <code>dispatching</code>, <code>delivered</code>, and
          <code>failed_dispatch</code>. A failed dispatch may require operations review.
        </p>
      </DocSection>

      <DocSection id="errors" title="Errors and retry behavior">
        <p className="leading-7 text-[#53645a]">
          Handled API errors use an <code>error</code> object with a stable <code>code</code> and human-readable
          <code>message</code>. Some validation errors also include <code>details</code>.
        </p>
        <CodeBlock>{`{
  "error": {
    "code": "insufficient_balance",
    "message": "Insufficient wallet balance."
  }
}`}</CodeBlock>
        <div className="mt-4 overflow-x-auto rounded-2xl border border-[#e6ece8]">
          <table className="w-full min-w-[600px] text-left text-sm">
            <thead className="bg-[#f5f8f6] text-xs uppercase tracking-wide text-[#64746b]">
              <tr><th className="px-4 py-3">HTTP</th><th className="px-4 py-3">Example code</th><th className="px-4 py-3">What to do</th></tr>
            </thead>
            <tbody className="divide-y divide-[#e6ece8]">
              <tr><td className="px-4 py-3">400</td><td className="px-4 py-3"><code>invalid_json</code>, <code>idempotency_key_required</code></td><td className="px-4 py-3">Correct the request, then retry.</td></tr>
              <tr><td className="px-4 py-3">401</td><td className="px-4 py-3"><code>unauthorized</code></td><td className="px-4 py-3">Check the bearer token and that it is active.</td></tr>
              <tr><td className="px-4 py-3">403</td><td className="px-4 py-3"><code>forbidden</code>, <code>ip_not_allowed</code></td><td className="px-4 py-3">Add the required scope or use an allowed IP.</td></tr>
              <tr><td className="px-4 py-3">404</td><td className="px-4 py-3"><code>product_not_found</code>, <code>order_not_found</code></td><td className="px-4 py-3">Check the live catalog code or order reference.</td></tr>
              <tr><td className="px-4 py-3">409</td><td className="px-4 py-3"><code>insufficient_balance</code></td><td className="px-4 py-3">Top up the partner wallet before retrying.</td></tr>
              <tr><td className="px-4 py-3">422</td><td className="px-4 py-3"><code>validation_error</code>, <code>invalid_order</code>, <code>invalid_bulk_order</code>, <code>invalid_webhook_url</code></td><td className="px-4 py-3">Fix the payload; do not retry unchanged.</td></tr>
              <tr><td className="px-4 py-3">429</td><td className="px-4 py-3"><code>rate_limited</code></td><td className="px-4 py-3">Back off before retrying.</td></tr>
              <tr><td className="px-4 py-3">503</td><td className="px-4 py-3"><code>api_auth_unavailable</code>, <code>provider_unavailable</code></td><td className="px-4 py-3">Check server configuration or retry later with the same idempotency key.</td></tr>
            </tbody>
          </table>
        </div>
        <p className="mt-4 text-sm leading-6 text-[#64746b]">
          Do not blindly retry a timed-out order with a new key: the original request may have succeeded. Retry with the same
          idempotency key, then use the returned order reference to check status. Never include a client-supplied price.
        </p>
      </DocSection>

      <DocSection id="webhooks" title="Outbound webhooks">
        <p className="leading-7 text-[#53645a]">
          Keys with <code>webhooks:manage</code> can list endpoints, create subscriptions, and disable them. Subscribe to
          <code>order.delivered</code> and/or <code>order.failed</code>. Delivery is asynchronous and retried on failures;
          acknowledge accepted events with any 2xx response.
        </p>
        <CodeBlock>{webhookRequest}</CodeBlock>
        <p className="mt-3 text-sm leading-6 text-[#64746b]">
          A successful create returns HTTP 201, an endpoint under <code>data</code>, and a signing <code>secret</code>.
          Save that secret immediately; it is not returned when listing endpoints. Targets must use HTTPS and resolve to a public IPv4 address.
        </p>
        <CodeBlock>{`{
  "data": {
    "id": "clxwebhook123",
    "url": "https://merchant.example/hooks/duys",
    "events": ["order.delivered", "order.failed"],
    "createdAt": "2026-12-23T12:00:00.000Z"
  },
  "secret": "save-this-secret-once"
}`}</CodeBlock>
        <p className="mt-4 text-sm leading-6 text-[#64746b]">
          Events include <code>x-duys-event-id</code> and <code>x-duys-signature</code> headers. The signature is
          <code>sha256=&lt;hex&gt;</code>, an HMAC-SHA256 of the exact raw request body using the endpoint secret.
          Verify the signature before parsing or acting on the body.
        </p>
        <CodeBlock>{`{
  "id": "DDH-0123456789ABCDEF:order.delivered",
  "type": "order.delivered",
  "data": {
    "ref": "DDH-0123456789ABCDEF",
    "status": "delivered"
  }
}`}</CodeBlock>
        <h3 className="mt-5 text-base font-extrabold">Node.js signature verification</h3>
        <CodeBlock>{webhookVerification}</CodeBlock>
        <p className="mt-3 text-sm leading-6 text-[#64746b]">
          <code>GET /api/v1/webhooks</code> returns a <code>data</code> array with endpoint <code>id</code>,
          <code>url</code>, <code>events</code>, <code>active</code>, and <code>createdAt</code>. Disable an endpoint with
          <code>DELETE /api/v1/webhooks/:id</code>; its response is <code>{`{ "data": { "disabled": true } }`}</code>.
          Deleting does not affect other partners’ endpoints.
        </p>
        <CodeBlock>{`curl "https://your-domain.example/api/v1/webhooks" \\
  -H "Authorization: Bearer dyd_webhook_enabled_key"

curl -X DELETE "https://your-domain.example/api/v1/webhooks/clxwebhook123" \\
  -H "Authorization: Bearer dyd_webhook_enabled_key"`}</CodeBlock>
      </DocSection>

      <footer className="mt-12 rounded-2xl border border-[#e6ece8] bg-[#f5f8f6] p-5 text-sm leading-6 text-[#53645a]">
        Need a key? Open the <Link className="font-bold text-[#087147]" href="/portal">partner portal</Link>.
        For provider setup, deployment, and database configuration, see the repository <code>README.md</code>.
      </footer>
    </main>
  );
}
