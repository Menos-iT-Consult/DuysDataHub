import Link from "next/link";

const code = `curl https://your-domain.example/api/v1/orders \\
  -H "Authorization: Bearer dyd_your_key" \\
  -H "Idempotency-Key: order-12345" \\
  -H "Content-Type: application/json" \\
  -d '{
    "productCode": "MTN-1GB",
    "recipientMsisdn": "0240000000",
    "acceptNonRefundable": true
  }'`;

const bulkCode = `curl https://your-domain.example/api/v1/bulk-orders \\
  -H "Authorization: Bearer dyd_your_key" \\
  -H "Idempotency-Key: retailer-batch-12345" \\
  -H "Content-Type: application/json" \\
  -d '{
    "acceptNonRefundable": true,
    "items": [
      { "productCode": "MTN-1GB", "recipientMsisdn": "0240000000" },
      { "productCode": "MTN-2GB", "recipientMsisdn": "0550000000" }
    ]
  }'`;

export default function DocsPage() {
  return (
    <main className="container max-w-4xl py-12">
      <Link href="/" className="text-sm font-bold text-[#087147]">← Storefront</Link>
      <h1 className="mt-5 text-4xl font-black">Developer API</h1>
      <p className="mt-3 max-w-2xl leading-7 text-[#64746b]">
        Versioned JSON endpoints for catalog discovery, prepaid single/bulk orders, order status and balance checks.
        TLS is required for every production request.
      </p>
      <section className="mt-8 rounded-2xl border border-[#e6ece8] p-6">
        <h2 className="text-xl font-extrabold">Authentication and retries</h2>
        <p className="mt-3 leading-7 text-[#53645a]">
          Send an API key in <code>Authorization: Bearer …</code>. Keys are scoped and rate-limited per key.
          Order creation must include a stable <code>Idempotency-Key</code>; retrying it returns the original order
          and never debits the wallet twice. The wallet debit, ledger row, order, and dispatch job are atomic.
        </p>
      </section>
      <section className="mt-5 overflow-hidden rounded-2xl border border-[#e6ece8]">
        <div className="border-b border-[#e6ece8] bg-[#f5f8f6] px-5 py-3 font-extrabold">Endpoints</div>
        <div className="divide-y divide-[#e6ece8] text-sm">
          {[
            ["GET", "/api/v1/catalog", "List active networks and products; authenticated catalog keys also receive their tier prices."],
            ["POST", "/api/v1/orders", "Create a wallet-funded data or AFA order with an idempotency key."],
            ["POST", "/api/v1/bulk-orders", "Reserve wallet funds atomically and create 1-100 individually tracked data orders."],
            ["GET", "/api/v1/orders/:ref", "Read an order owned by the authenticated API-key account."],
            ["GET", "/api/v1/wallet/balance", "Read the prepaid wallet balance."],
          ].map(([method, path, detail]) => (
            <div key={path} className="grid gap-2 px-5 py-4 sm:grid-cols-[70px_230px_1fr]">
              <span className="font-black text-[#087147]">{method}</span>
              <code className="font-bold">{path}</code>
              <span className="leading-6 text-[#64746b]">{detail}</span>
            </div>
          ))}
        </div>
      </section>
      <section className="mt-5">
        <h2 className="text-xl font-extrabold">Create an order</h2>
        <pre className="mt-3 overflow-x-auto rounded-2xl bg-[#15241d] p-5 text-sm leading-6 text-[#e8f4ec]"><code>{code}</code></pre>
        <p className="mt-3 text-sm leading-6 text-[#64746b]">
          The server looks up current product and tier prices; client-supplied prices are ignored. Invalid inputs return
          HTTP 422, insufficient wallet balance returns 409, and provider processing is asynchronous.
        </p>
      </section>
      <section className="mt-7">
        <h2 className="text-xl font-extrabold">Create a bulk order</h2>
        <pre className="mt-3 overflow-x-auto rounded-2xl bg-[#15241d] p-5 text-sm leading-6 text-[#e8f4ec]"><code>{bulkCode}</code></pre>
        <p className="mt-3 text-sm leading-6 text-[#64746b]">
          Send 1-100 recipients for the same network and Gigzhub offer. Every recipient receives an individual order
          reference. A repeated key with identical rows replays the original batch; using it with different rows is rejected.
          MTN eligibility checks run before wallet reservation. The batch debit, ledger entry, orders and dispatch jobs are atomic.
        </p>
      </section>
      <section className="mt-7 rounded-2xl border border-[#f1dfab] bg-[#fff9e9] p-5 text-sm leading-6 text-[#6a541c]">
        API keys are provisioned by operations. Gigzhub credentials remain server-side; products must be mapped to a synced
        provider offer before ordering. See the repository README for callback verification and deployment requirements.
      </section>
    </main>
  );
}
