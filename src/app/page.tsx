"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import type { CSSProperties } from "react";

type Product = {
  code: string;
  name: string;
  kind: "data" | "afa";
  dataAmount: string | null;
  price: string;
  currency: string;
};
type Network = { id: string; name: string; products: Product[] };
type TrackedOrder = {
  ref: string;
  status: string;
  price: string;
  currency: string;
  createdAt: string;
  product: { name: string; network: { name: string } };
};

const networkColors: Record<string, string> = {
  mtn: "#f6c445",
  telecel: "#e34c58",
  airteltigo: "#e64e70",
};

export default function HomePage() {
  const [networks, setNetworks] = useState<Network[]>([]);
  const [networkId, setNetworkId] = useState("");
  const [selected, setSelected] = useState<Product | null>(null);
  const [recipient, setRecipient] = useState("");
  const [afa, setAfa] = useState({ fullName: "", ghanaCardNumber: "", dateOfBirth: "", region: "" });
  const [accepted, setAccepted] = useState(false);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [orderRef, setOrderRef] = useState("");
  const [sandboxPayment, setSandboxPayment] = useState(false);
  const [trackQuery, setTrackQuery] = useState("");
  const [tracked, setTracked] = useState<TrackedOrder[]>([]);
  const [catalogError, setCatalogError] = useState("");
  const [tracking, setTracking] = useState(false);
  const [noticeVisible, setNoticeVisible] = useState(true);

  useEffect(() => {
    fetch("/api/v1/catalog")
      .then(async (response) => {
        if (!response.ok) throw new Error("The catalog is temporarily unavailable.");
        return response.json();
      })
      .then((response: { data: Network[] }) => {
        setNetworks(response.data);
        setNetworkId(response.data[0]?.id ?? "");
      })
      .catch(() => setCatalogError("Catalog is offline. Set up the database and run the seed command to get started."));
  }, []);

  const currentNetwork = networks.find((network) => network.id === networkId);
  const dataProducts = currentNetwork?.products.filter((product) => product.kind === "data") ?? [];
  const afaProducts = currentNetwork?.products.filter((product) => product.kind === "afa") ?? [];

  function chooseNetwork(id: string) {
    setNetworkId(id);
    setSelected(null);
    document.getElementById("bundle-picker")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  const canSubmit = useMemo(() => {
    if (!selected || !accepted || loading) return false;
    if (selected.kind === "data") return /^(?:\+233|0)\d{9}$/.test(recipient.trim());
    return /^(?:\+233|0)\d{9}$/.test(recipient.trim()) &&
      afa.fullName.trim().length > 1 && afa.ghanaCardNumber.trim().length > 4 &&
      Boolean(afa.dateOfBirth) && afa.region.trim().length > 1;
  }, [selected, accepted, loading, recipient, afa]);

  async function submitOrder(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected || !canSubmit) return;
    setLoading(true);
    setMessage("");
    setOrderRef("");
    try {
      const body = {
        productCode: selected.code,
        recipientMsisdn: recipient.trim(),
        ...(selected.kind === "afa" ? { afaDetails: afa } : {}),
        acceptNonRefundable: accepted,
      };
      const response = await fetch("/api/orders", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Could not create the order.");
      setOrderRef(result.orderRef);
      setSandboxPayment(false);
      setMessage("Order created. Preparing your payment...");
      const paymentResponse = await fetch(`/api/orders/${encodeURIComponent(result.orderRef)}/payment`, {
        method: "POST",
      });
      const paymentResult = await paymentResponse.json();
      if (!paymentResponse.ok) {
        setMessage(`Order ${result.orderRef} is ready, but payment is not available yet: ${paymentResult.error}`);
      } else if (paymentResult.payment.sandbox) {
        setSandboxPayment(true);
        setMessage(`Sandbox payment is ready for ${result.orderRef}.`);
      } else if (paymentResult.payment.checkoutUrl) {
        window.location.assign(paymentResult.payment.checkoutUrl);
      } else {
        setMessage(`Payment initiated. Track order ${result.orderRef} below.`);
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not create the order.");
    } finally {
      setLoading(false);
    }
  }

  async function simulateSandboxPayment() {
    if (!orderRef) return;
    setLoading(true);
    try {
      const response = await fetch(`/api/sandbox/payments/${encodeURIComponent(orderRef)}`, { method: "POST" });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      setSandboxPayment(false);
      setMessage(`Sandbox payment confirmed. Order status: ${result.status}.`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Sandbox payment failed.");
    } finally {
      setLoading(false);
    }
  }

  async function trackOrder(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setTracking(true);
    setTracked([]);
    try {
      const query = trackQuery.trim();
      const parameter = query.startsWith("DDH-")
        ? `ref=${encodeURIComponent(query)}`
        : `phone=${encodeURIComponent(query)}`;
      const response = await fetch(`/api/orders/track?${parameter}`);
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      setTracked(result.orders);
      if (!result.orders.length) setMessage("No matching orders found.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not look up the order.");
    } finally {
      setTracking(false);
    }
  }

  return (
    <main className="page-shell">
      <section className="hero">
        <div className="container">
          <div className="mx-auto max-w-3xl text-center">
            <span className="inline-flex rounded-full border border-[#cce8d5] bg-white px-3 py-1 text-xs font-bold uppercase tracking-[.12em] text-[#087147]">
              Ghana data, without the wait
            </span>
            <h1 className="mt-5 text-4xl font-black leading-tight tracking-tight sm:text-6xl">
              Top up in a few taps.<br /><span className="text-[#0c8b59]">Stay connected.</span>
            </h1>
            <p className="mx-auto mt-4 max-w-xl text-base leading-7 text-[#64746b] sm:text-lg">
              Choose a network, pick a bundle or AFA registration, and we’ll take it from there.
              No account needed.
            </p>
            <div className="mt-7 flex flex-wrap justify-center gap-3 text-xs font-semibold text-[#53645a]">
              <span className="rounded-full bg-white px-3 py-2">✓ No sign-up</span>
              <span className="rounded-full bg-white px-3 py-2">✓ Clear prices</span>
              <span className="rounded-full bg-white px-3 py-2">✓ Order tracking</span>
            </div>
          </div>
        </div>
      </section>

      <section className="container storefront-start">
        {noticeVisible && (
          <div className="storefront-notice" role="status">
            <span className="notice-icon" aria-hidden="true">i</span>
            <p><strong>Guest checkout is ready.</strong> Choose a network and bundle below; you can track the order without creating an account.</p>
            <button type="button" onClick={() => setNoticeVisible(false)} aria-label="Dismiss notice">×</button>
          </div>
        )}

        <div className="start-section-heading">
          <div>
            <span className="eyebrow">QUICK START</span>
            <h2>Place a new order</h2>
            <p>Pick your network to see its current bundles.</p>
          </div>
          <a className="text-link" href="#track-order">Track an existing order <span aria-hidden="true">→</span></a>
        </div>

        <div className="storefront-quick-grid" aria-label="Choose mobile network">
          {networks.map((network) => (
            <button
              type="button"
              key={network.id}
              className={`network-quick-card ${networkId === network.id ? "selected" : ""}`}
              onClick={() => chooseNetwork(network.id)}
              aria-pressed={networkId === network.id}
            >
              <span className="network-logo" style={{ "--network-color": networkColors[network.id] ?? "#0c8b59" } as CSSProperties}>
                {network.id === "airteltigo" ? "AT" : network.name.slice(0, 1)}
              </span>
              <span className="network-quick-info"><strong>{network.name}</strong><small>{network.products.filter((item) => item.kind === "data").length} data bundles</small></span>
              <span className="network-quick-cta">{networkId === network.id ? "Selected" : "Choose"} <span aria-hidden="true">→</span></span>
            </button>
          ))}
          {!networks.length && !catalogError && (
            <div className="network-quick-loading">Loading networks…</div>
          )}
        </div>

        <div className="reseller-promo">
          <div className="promo-icon" aria-hidden="true">↗</div>
          <div className="promo-copy">
            <span className="eyebrow">FOR RESELLERS & BUSINESSES</span>
            <h2>Grow your data business with partner pricing</h2>
            <p>Manage a prepaid wallet, view your tier prices, and integrate orders through the developer API.</p>
          </div>
          <div className="promo-actions">
            <a className="primary-button" href="/portal">Partner portal <span aria-hidden="true">→</span></a>
            <a className="promo-docs-link" href="/docs">Explore the API</a>
          </div>
        </div>
      </section>

      <section id="bundle-picker" className="container grid scroll-mt-6 gap-8 pb-16 lg:grid-cols-[1.4fr_.8fr]">
        <div>
          <div className="mb-5 flex items-center justify-between">
            <div>
              <span className="eyebrow">AVAILABLE PRODUCTS</span>
              <h2 className="mt-1 text-xl font-extrabold">Choose your bundle</h2>
              <p className="mt-1 text-sm text-[#64746b]">Select a network and product to continue.</p>
            </div>
            <span className="hidden rounded-full bg-[#f0f5f1] px-3 py-2 text-xs font-bold text-[#53645a] sm:inline">GHS · Ghana</span>
          </div>
          {catalogError ? (
            <div className="soft-card p-5 text-sm text-[#64746b]">{catalogError}</div>
          ) : !networks.length ? (
            <div className="soft-card p-5 text-sm text-[#64746b]">Loading available products…</div>
          ) : (
            <>
              <div className="grid gap-3 sm:grid-cols-2">
                {dataProducts.map((product) => (
                  <button
                    type="button"
                    key={product.code}
                    className="product-card text-left"
                    onClick={() => { setSelected(product); setAccepted(false); setMessage(""); }}
                    aria-pressed={selected?.code === product.code}
                    style={selected?.code === product.code ? { borderColor: "#0c8b59", boxShadow: "0 0 0 2px #cce8d5" } : undefined}
                  >
                    <span className="text-xs font-bold uppercase tracking-wide text-[#64746b]">{product.dataAmount ?? "Data bundle"}</span>
                    <span className="mt-2 block text-lg font-extrabold">{product.name}</span>
                    <span className="mt-2 block text-2xl font-black text-[#087147]">GH₵ {product.price}</span>
                  </button>
                ))}
              </div>
              {afaProducts.length > 0 && (
                <div className="mt-7">
                  <h3 className="mb-3 text-sm font-extrabold uppercase tracking-wide text-[#64746b]">AFA registration</h3>
                  <div className="grid gap-3 sm:grid-cols-2">
                    {afaProducts.map((product) => (
                      <button
                        type="button"
                        key={product.code}
                        className="product-card text-left"
                        onClick={() => { setSelected(product); setAccepted(false); setMessage(""); }}
                        aria-pressed={selected?.code === product.code}
                        style={selected?.code === product.code ? { borderColor: "#0c8b59", boxShadow: "0 0 0 2px #cce8d5" } : undefined}
                      >
                        <span className="text-lg font-extrabold">{product.name}</span>
                        <span className="mt-2 block text-2xl font-black text-[#087147]">GH₵ {product.price}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        <aside className="soft-card h-fit p-5 sm:p-6">
          <h2 className="text-xl font-extrabold">Your order</h2>
          <p className="mt-1 text-sm text-[#64746b]">No account or app required.</p>
          {selected ? (
            <form className="mt-5 space-y-4" onSubmit={submitOrder}>
              <div className="rounded-xl bg-white p-4">
                <div className="flex justify-between gap-3 text-sm">
                  <span className="font-semibold">{selected.name}</span>
                  <span className="font-extrabold">GH₵ {selected.price}</span>
                </div>
                <div className="mt-1 text-xs text-[#64746b]">{currentNetwork?.name} · {selected.kind === "afa" ? "AFA registration" : "Data bundle"}</div>
              </div>
              {selected.kind === "data" ? (
                <label className="block text-sm font-bold">
                  Recipient phone number
                  <input className="field mt-2" value={recipient} onChange={(event) => setRecipient(event.target.value.replace(/[\s()-]/g, ""))} placeholder="0240000000" inputMode="tel" autoComplete="tel" required />
                  <span className="mt-1 block text-xs font-normal text-[#64746b]">Use a Ghana number starting 0 or +233.</span>
                </label>
              ) : (
                <div className="space-y-3">
                  <label className="block text-sm font-bold">AFA contact phone<input className="field mt-2" value={recipient} onChange={(event) => setRecipient(event.target.value.replace(/[\s()-]/g, ""))} placeholder="0240000000" inputMode="tel" autoComplete="tel" required /></label>
                  <label className="block text-sm font-bold">Full name<input className="field mt-2" value={afa.fullName} onChange={(event) => setAfa({ ...afa, fullName: event.target.value })} required /></label>
                  <label className="block text-sm font-bold">Ghana Card number<input className="field mt-2" value={afa.ghanaCardNumber} onChange={(event) => setAfa({ ...afa, ghanaCardNumber: event.target.value })} required /></label>
                  <label className="block text-sm font-bold">Date of birth<input className="field mt-2" type="date" value={afa.dateOfBirth} onChange={(event) => setAfa({ ...afa, dateOfBirth: event.target.value })} required /></label>
                  <label className="block text-sm font-bold">Region<input className="field mt-2" value={afa.region} onChange={(event) => setAfa({ ...afa, region: event.target.value })} required /></label>
                </div>
              )}
              <div className="policy-box p-3 text-xs leading-5 text-[#6a541c]">
                <strong>Important:</strong> Verify the recipient number and all AFA details. Orders become
                non-refundable once submitted, except verified system or provider failures reviewed by operations.
                <label className="mt-2 flex items-start gap-2 font-semibold">
                  <input type="checkbox" className="mt-1" checked={accepted} onChange={(event) => setAccepted(event.target.checked)} />
                  I confirm these details and accept the non-refundable policy.
                </label>
              </div>
              <button className="primary-button w-full" type="submit" disabled={!canSubmit}>
                {loading ? "Preparing order…" : "Continue to payment"}
              </button>
              {message && <p className="break-words text-sm text-[#53645a]" role="status">{message}</p>}
              {orderRef && <p className="text-xs font-bold text-[#087147]">Order reference: {orderRef}</p>}
              {orderRef && <a className="text-sm font-bold text-[#087147] underline" href={`/orders/${encodeURIComponent(orderRef)}`}>View order receipt</a>}
              {sandboxPayment && <button className="w-full rounded-xl border border-[#d4dfd7] bg-white px-4 py-3 text-sm font-bold text-[#087147]" type="button" disabled={loading} onClick={simulateSandboxPayment}>Simulate sandbox payment</button>}
            </form>
          ) : (
            <div className="mt-5 rounded-xl border border-dashed border-[#d4dfd7] bg-white p-6 text-center text-sm text-[#64746b]">
              Choose a product to get started.
            </div>
          )}
          <div className="mt-5 border-t border-[#e1e9e3] pt-4 text-xs leading-5 text-[#64746b]">
            Payments and fulfillment only proceed after provider confirmation. Keep your order reference for tracking.
          </div>
        </aside>
      </section>

      <section id="track-order" className="scroll-mt-6 bg-[#f5f8f6] py-12">
        <div className="container grid gap-8 md:grid-cols-[.8fr_1.2fr]">
          <div>
            <h2 className="text-2xl font-extrabold">Track an order</h2>
            <p className="mt-2 text-sm leading-6 text-[#64746b]">Enter your order reference or the recipient phone number. We only show a short order summary.</p>
            <form className="mt-4 flex gap-2" onSubmit={trackOrder}>
              <input className="field" value={trackQuery} onChange={(event) => setTrackQuery(event.target.value.startsWith("DDH-") ? event.target.value : event.target.value.replace(/[\s()-]/g, ""))} placeholder="DDH-… or 024…" required />
              <button className="primary-button shrink-0" disabled={tracking}>{tracking ? "Looking…" : "Track"}</button>
            </form>
          </div>
          <div className="space-y-2">
            {tracked.map((order) => (
              <div key={order.ref} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#e1e9e3] bg-white p-4 text-sm">
                <div><div className="font-extrabold">{order.ref}</div><div className="mt-1 text-xs text-[#64746b]">{order.product.network.name} · {order.product.name}</div></div>
                <div className="text-right"><div className="font-bold capitalize">{order.status.replaceAll("_", " ")}</div><div className="mt-1 text-xs text-[#64746b]">GH₵ {order.price} · <a className="font-semibold text-[#087147]" href={`/orders/${encodeURIComponent(order.ref)}`}>Receipt</a></div></div>
              </div>
            ))}
            {!tracked.length && <div className="rounded-xl border border-dashed border-[#d4dfd7] bg-white p-5 text-sm text-[#64746b]">Your latest order updates will appear here.</div>}
          </div>
        </div>
      </section>
    </main>
  );
}
