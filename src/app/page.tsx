"use client";

import Link from "next/link";
import { FormEvent, useEffect, useMemo, useState } from "react";
import type { CSSProperties } from "react";
import { BrandLogo } from "./brand-logo";
import { NetworkLogo } from "./network-logo";
import { ThemeToggle } from "./theme-provider";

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
  const [afa, setAfa] = useState({
    fullName: "",
    ghanaCardNumber: "",
    dateOfBirth: "",
    location: "",
    region: "",
    occupation: "",
  });
  const [accepted, setAccepted] = useState(false);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [orderRef, setOrderRef] = useState("");
  const [sandboxPayment, setSandboxPayment] = useState(false);
  const [otpRequired, setOtpRequired] = useState(false);
  const [otpCode, setOtpCode] = useState("");
  const [paymentPromptSent, setPaymentPromptSent] = useState(false);
  const [trackQuery, setTrackQuery] = useState("");
  const [tracked, setTracked] = useState<TrackedOrder[]>([]);
  const [catalogError, setCatalogError] = useState("");
  const [tracking, setTracking] = useState(false);
  const [noticeVisible, setNoticeVisible] = useState(true);
  const [greeting, setGreeting] = useState("Welcome");
  const [today, setToday] = useState("");
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  useEffect(() => {
    const now = new Date();
    setGreeting(now.getHours() < 12 ? "Good morning" : now.getHours() < 18 ? "Good afternoon" : "Good evening");
    setToday(new Intl.DateTimeFormat("en-GH", {
      weekday: "long",
      month: "long",
      day: "numeric",
      year: "numeric",
    }).format(now));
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

  function chooseAfa() {
    const mtn = networks.find((network) => network.id === "mtn");
    const product = mtn?.products.find((item) => item.kind === "afa");
    if (!mtn || !product) return;
    setNetworkId(mtn.id);
    setSelected(product);
    setAccepted(false);
    setMessage("");
    window.setTimeout(() => {
      document.getElementById("afa-picker")?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 0);
  }

  const canSubmit = useMemo(() => {
    if (!selected || !accepted || loading) return false;
    if (selected.kind === "data") return /^(?:\+233|0)\d{9}$/.test(recipient.trim());
    return /^(?:\+233|0)\d{9}$/.test(recipient.trim()) &&
      afa.fullName.trim().length > 1 && afa.ghanaCardNumber.trim().length > 4 &&
      /^GHA-\d{9}-\d$/.test(afa.ghanaCardNumber.trim()) &&
      Boolean(afa.dateOfBirth) && afa.location.trim().length > 1 &&
      afa.region.trim().length > 1 && afa.occupation.trim().length > 1;
  }, [selected, accepted, loading, recipient, afa]);

  async function beginPayment(ref: string, code?: string) {
    const response = await fetch(`/api/orders/${encodeURIComponent(ref)}/payment`, {
      method: "POST",
      headers: code ? { "content-type": "application/json" } : undefined,
      ...(code ? { body: JSON.stringify({ otpCode: code }) } : {}),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error ?? "Could not start payment.");
    if (result.payment.otpRequired) {
      setOtpRequired(true);
      setPaymentPromptSent(false);
      setMessage("Moolre sent a verification code by SMS. Enter it below to continue.");
    } else if (result.payment.sandbox) {
      setSandboxPayment(true);
      setMessage(`Sandbox payment is ready for ${ref}.`);
    } else if (result.payment.promptSent) {
      setOtpRequired(false);
      setPaymentPromptSent(true);
      setOtpCode("");
      setMessage(result.payment.uncertain
        ? "Moolre is still confirming the request. Do not retry; check the payment status shortly."
        : "Payment prompt sent. Approve it on your phone, then check the order status.");
    } else {
      setMessage(`Payment request for ${ref} is being processed.`);
    }
  }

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
      setOtpRequired(false);
      setPaymentPromptSent(false);
      setOtpCode("");
      setMessage("Order created. Preparing your payment...");
      await beginPayment(result.orderRef);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not create the order.");
    } finally {
      setLoading(false);
    }
  }

  async function submitPaymentOtp() {
    if (!orderRef || !otpCode.trim()) return;
    setLoading(true);
    try {
      await beginPayment(orderRef, otpCode.trim());
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not verify the payment code.");
    } finally {
      setLoading(false);
    }
  }

  async function checkPaymentStatus() {
    if (!orderRef) return;
    setLoading(true);
    try {
      const response = await fetch(`/api/orders/${encodeURIComponent(orderRef)}/confirm-payment`, { method: "POST" });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      if (result.status !== "pending") setPaymentPromptSent(false);
      setMessage(result.status === "pending"
        ? "Payment is still pending. Approve the prompt on your phone and check again."
        : `Payment ${result.status}. Track order ${orderRef} for fulfillment updates.`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not check the payment status.");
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
    <div className="store-layout">
      <aside className="store-sidebar">
        <div className="store-sidebar-head">
          <Link href="/" className="store-brand">
            <BrandLogo width={218} height={50} priority />
          </Link>
          <button
            type="button"
            className="store-menu-toggle"
            aria-label={mobileNavOpen ? "Close menu" : "Open menu"}
            aria-expanded={mobileNavOpen}
            aria-controls="store-main-nav"
            onClick={() => setMobileNavOpen((open) => !open)}
          >
            <span /><span /><span />
          </button>
        </div>
        <div className={`store-sidebar-content ${mobileNavOpen ? "open" : ""}`}>
          <section className="store-guest-card">
            <span className="store-sidebar-label">RETAIL CHECKOUT</span>
            <strong>No account needed</strong>
            <span>Pick a bundle and pay securely at checkout.</span>
            <Link href="/register" onClick={() => setMobileNavOpen(false)}>Create reseller account <span aria-hidden="true">→</span></Link>
          </section>
          <span className="store-sidebar-label store-menu-label">MENU</span>
        <nav id="store-main-nav" className={`store-nav ${mobileNavOpen ? "open" : ""}`} aria-label="Main navigation">
          <a className="active" href="#networks" onClick={() => setMobileNavOpen(false)}><span aria-hidden="true">◉</span> Buy data</a>
          {networks.some((item) => item.products.some((product) => product.kind === "afa")) && (
            <a href="#afa-picker" onClick={(event) => { event.preventDefault(); setMobileNavOpen(false); chooseAfa(); }}><span aria-hidden="true">▣</span> AFA registration</a>
          )}
          <a href="#track-order" onClick={() => setMobileNavOpen(false)}><span aria-hidden="true">⌕</span> Track order</a>
          <Link href="/login" onClick={() => setMobileNavOpen(false)}><span aria-hidden="true">♙</span> Partner sign in</Link>
          <Link href="/docs" onClick={() => setMobileNavOpen(false)}><span aria-hidden="true">⌘</span> API documentation</Link>
        </nav>
          <div className="store-sidebar-footer">
            <span className="store-status-dot" />
            <div><strong>Guest checkout</strong><small>Order without creating an account</small></div>
          </div>
        </div>
      </aside>

      <div className="store-main">
        <header className="store-hero">
          <BrandLogo width={78} height={34} className="store-hero-brand-logo" />
          <div className="store-hero-copy">
            <div className="store-greeting-row">
              <h1>{greeting}, Ghana!</h1>
              <span className="store-guest-badge">Guest checkout</span>
            </div>
            <p>{today || "Fast, simple mobile bundles"} <span className="store-online"><i /> No sign-up required</span></p>
            <div className="store-hero-actions">
              <a href="#track-order"><span aria-hidden="true">⌕</span> Track order</a>
              <Link href="/portal"><span aria-hidden="true">♙</span> Partner portal</Link>
              <ThemeToggle />
            </div>
          </div>
        </header>

      <main className="store-content">
      <section className="storefront-start">
        {noticeVisible && (
          <div className="store-policy-alert" role="note">
            <span className="store-alert-icon" aria-hidden="true">!</span>
            <p><strong>Before you order:</strong> Confirm the recipient number and AFA details. Orders are non-refundable once submitted, except verified system or provider failures reviewed by operations.</p>
            <button type="button" onClick={() => setNoticeVisible(false)} aria-label="Dismiss notice">×</button>
          </div>
        )}

        <div className="start-section-heading">
          <div>
            <span className="eyebrow">QUICK START</span>
            <h2>Buy data</h2>
            <p>Pick a network to see its available bundles.</p>
          </div>
          <a className="text-link" href="#track-order">Track an existing order <span aria-hidden="true">→</span></a>
        </div>

        <div id="networks" className="store-network-grid" aria-label="Choose mobile network">
          {networks.map((network) => (
            <button
              type="button"
              key={network.id}
              className={`store-network-card network-${network.id} ${networkId === network.id ? "selected" : ""}`}
              onClick={() => chooseNetwork(network.id)}
              aria-pressed={networkId === network.id}
            >
              <span className="store-network-top">
                <NetworkLogo
                  networkId={network.id}
                  networkName={network.name}
                  size={48}
                  style={{ "--network-color": networkColors[network.id] ?? "#0c8b59" } as CSSProperties}
                />
                <span className="store-network-tag">Available now</span>
              </span>
              <strong className="store-network-name">{network.name} data</strong>
              <span className="store-network-detail">{network.products.filter((item) => item.kind === "data").length} bundles to choose from</span>
              <span className="store-network-cta">{networkId === network.id ? "Selected" : "Buy now"} <b aria-hidden="true">→</b></span>
            </button>
          ))}
          {!networks.length && !catalogError && (
            <div className="network-quick-loading">Loading networks…</div>
          )}
          {catalogError && <div className="network-quick-loading">{catalogError}</div>}
        </div>

        <div className="reseller-promo">
          <div className="promo-icon" aria-hidden="true">↗</div>
          <div className="promo-copy">
            <span className="eyebrow">FOR RESELLERS & BUSINESSES</span>
            <h2>Need partner pricing?</h2>
            <p>Sign in for tier prices, wallet orders, account history, and developer API access.</p>
          </div>
          <div className="promo-actions">
            <Link className="primary-button" href="/register">Create account <span aria-hidden="true">→</span></Link>
            <Link className="promo-docs-link" href="/login">Partner sign in</Link>
            <a className="promo-docs-link" href="/docs">Explore the API</a>
          </div>
        </div>
      </section>

      <section id="bundle-picker" className="store-order-section scroll-mt-6">
        <div>
          <div className="store-section-heading">
            <div>
              <span className="eyebrow">AVAILABLE PRODUCTS</span>
              <h2 className="mt-1 text-xl font-extrabold">Choose your bundle</h2>
              <p className="mt-1 text-sm text-[#64746b]">Select a network and product to continue.</p>
            </div>
            <span className="store-currency">GHS <span>·</span> Ghana</span>
          </div>
          {catalogError ? (
            <div className="soft-card p-5 text-sm text-[#64746b]">{catalogError}</div>
          ) : !networks.length ? (
            <div className="soft-card p-5 text-sm text-[#64746b]">Loading available products…</div>
          ) : (
            <>
              <div className="store-selected-network">
                <NetworkLogo
                  networkId={currentNetwork?.id ?? ""}
                  networkName={currentNetwork?.name ?? "Network"}
                  size={36}
                  style={{ "--network-color": networkColors[currentNetwork?.id ?? ""] ?? "#0c8b59" } as CSSProperties}
                />
                <div><strong>{currentNetwork?.name ?? "Select a network"}</strong><small>Current bundle selection</small></div>
                <a href="#networks">Change network</a>
              </div>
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
                <div id="afa-picker" className="mt-7 scroll-mt-6">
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

        <aside className="store-order-card">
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
                  <label className="block text-sm font-bold">Ghana Card number<input className="field mt-2" value={afa.ghanaCardNumber} onChange={(event) => setAfa({ ...afa, ghanaCardNumber: event.target.value.toUpperCase() })} placeholder="GHA-123456789-0" pattern="GHA-[0-9]{9}-[0-9]" required /></label>
                  <label className="block text-sm font-bold">Date of birth<input className="field mt-2" type="date" value={afa.dateOfBirth} onChange={(event) => setAfa({ ...afa, dateOfBirth: event.target.value })} required /></label>
                  <label className="block text-sm font-bold">Location<input className="field mt-2" value={afa.location} onChange={(event) => setAfa({ ...afa, location: event.target.value })} required /></label>
                  <label className="block text-sm font-bold">Region<input className="field mt-2" value={afa.region} onChange={(event) => setAfa({ ...afa, region: event.target.value })} required /></label>
                  <label className="block text-sm font-bold">Occupation<input className="field mt-2" value={afa.occupation} onChange={(event) => setAfa({ ...afa, occupation: event.target.value })} required /></label>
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
              {otpRequired && <div className="space-y-2">
                <label className="block text-sm font-bold">Moolre SMS verification code
                  <input className="field mt-2" value={otpCode} onChange={(event) => setOtpCode(event.target.value.replace(/\D/g, "").slice(0, 12))} inputMode="numeric" autoComplete="one-time-code" required />
                </label>
                <button className="primary-button w-full" type="button" disabled={loading || otpCode.length < 4} onClick={() => void submitPaymentOtp()}>{loading ? "Verifying…" : "Verify and send payment prompt"}</button>
              </div>}
              {paymentPromptSent && <button className="primary-button w-full" type="button" disabled={loading} onClick={() => void checkPaymentStatus()}>{loading ? "Checking…" : "Check payment status"}</button>}
              {orderRef && !otpRequired && !paymentPromptSent && !sandboxPayment && <button className="primary-button w-full" type="button" disabled={loading} onClick={() => {
                setLoading(true);
                void beginPayment(orderRef).catch((error: unknown) => setMessage(error instanceof Error ? error.message : "Could not retry payment.")).finally(() => setLoading(false));
              }}>{loading ? "Retrying…" : "Retry payment request"}</button>}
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

      <section id="track-order" className="store-tracking-section scroll-mt-6">
        <div className="store-tracking-copy">
          <div>
            <h2 className="text-2xl font-extrabold">Track an order</h2>
            <p className="mt-2 text-sm leading-6 text-[#64746b]">Enter your order reference or the recipient phone number. We only show a short order summary.</p>
            <form className="mt-4 flex gap-2" onSubmit={trackOrder}>
              <input className="field" value={trackQuery} onChange={(event) => setTrackQuery(event.target.value.startsWith("DDH-") ? event.target.value : event.target.value.replace(/[\s()-]/g, ""))} placeholder="DDH-… or 024…" required />
              <button className="primary-button shrink-0" disabled={tracking}>{tracking ? "Looking…" : "Track"}</button>
            </form>
          </div>
        </div>
        <div className="store-tracking-results">
          {tracked.map((order) => (
            <div key={order.ref} className="store-tracked-order">
              <div><div className="font-extrabold">{order.ref}</div><div className="mt-1 text-xs text-[#64746b]">{order.product.network.name} · {order.product.name}</div></div>
              <div className="text-right"><div className="font-bold capitalize">{order.status.replaceAll("_", " ")}</div><div className="mt-1 text-xs text-[#64746b]">GH₵ {order.price} · <a className="font-semibold text-[#087147]" href={`/orders/${encodeURIComponent(order.ref)}`}>Receipt</a></div></div>
            </div>
          ))}
          {!tracked.length && <div className="store-tracking-empty">Your latest order updates will appear here.</div>}
        </div>
      </section>
      </main>
      </div>
    </div>
  );
}
