"use client";

import Link from "next/link";
import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { BrandLogo } from "./brand-logo";
import { NetworkLogo } from "./network-logo";
import { ThemeToggle } from "./theme-provider";
import { Icon } from "./ui-icon";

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

const emptyAfaDetails = {
  fullName: "",
  ghanaCardNumber: "",
  dateOfBirth: "",
  location: "",
  region: "",
  occupation: "",
};

const networkColors: Record<string, string> = {
  mtn: "#f6c445",
  telecel: "#e34c58",
  airteltigo: "#e64e70",
};

export default function HomePage() {
  const [networks, setNetworks] = useState<Network[]>([]);
  const [networkId, setNetworkId] = useState("");
  const [orderModalOpen, setOrderModalOpen] = useState(false);
  const [selected, setSelected] = useState<Product | null>(null);
  const [recipient, setRecipient] = useState("");
  const [afa, setAfa] = useState(emptyAfaDetails);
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
  const orderDialogRef = useRef<HTMLElement>(null);
  const loadingRef = useRef(loading);
  loadingRef.current = loading;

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
  const afaNetwork = networks.find((network) => network.products.some((product) => product.kind === "afa"));
  const afaProduct = afaNetwork?.products.find((product) => product.kind === "afa");

  function resetOrderForm() {
    setSelected(null);
    setRecipient("");
    setAfa(emptyAfaDetails);
    setAccepted(false);
    setMessage("");
    setOrderRef("");
    setSandboxPayment(false);
    setOtpRequired(false);
    setOtpCode("");
    setPaymentPromptSent(false);
  }

  function chooseNetwork(id: string) {
    setNetworkId(id);
    resetOrderForm();
    setOrderModalOpen(true);
  }

  function chooseAfa() {
    const network = networks.find((item) => item.products.some((product) => product.kind === "afa"));
    const product = network?.products.find((item) => item.kind === "afa");
    if (!network || !product) return;
    setNetworkId(network.id);
    resetOrderForm();
    setSelected(product);
    setOrderModalOpen(true);
  }

  function chooseProduct(code: string) {
    setSelected(currentNetwork?.products.find((product) => product.code === code) ?? null);
    setAccepted(false);
    setMessage("");
    setOrderRef("");
    setSandboxPayment(false);
    setOtpRequired(false);
    setOtpCode("");
    setPaymentPromptSent(false);
  }

  useEffect(() => {
    if (!orderModalOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !loadingRef.current) {
        setOrderModalOpen(false);
        return;
      }
      if (event.key !== "Tab") return;
      const focusable = orderDialogRef.current?.querySelectorAll<HTMLElement>(
        'button:not(:disabled), select:not(:disabled), input:not(:disabled), a[href]',
      );
      if (!focusable?.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [orderModalOpen]);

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
            <Link href="/register" onClick={() => setMobileNavOpen(false)}>Create reseller account <Icon name="arrowRight" size={15} /></Link>
          </section>
          <span className="store-sidebar-label store-menu-label">MENU</span>
        <nav id="store-main-nav" className={`store-nav ${mobileNavOpen ? "open" : ""}`} aria-label="Main navigation">
          <a className="active" href="#networks" onClick={() => setMobileNavOpen(false)}><span><Icon name="bundle" size={16} /></span> Buy data</a>
          {networks.some((item) => item.products.some((product) => product.kind === "afa")) && (
            <a href="#networks" onClick={(event) => { event.preventDefault(); setMobileNavOpen(false); chooseAfa(); }}><span><Icon name="idCard" size={16} /></span> AFA registration</a>
          )}
          <a href="#track-order" onClick={() => setMobileNavOpen(false)}><span><Icon name="search" size={16} /></span> Track order</a>
          <Link href="/login" onClick={() => setMobileNavOpen(false)}><span><Icon name="partners" size={16} /></span> Partner sign in</Link>
          <Link href="/docs" onClick={() => setMobileNavOpen(false)}><span><Icon name="api" size={16} /></span> API documentation</Link>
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
              <a href="#track-order"><Icon name="search" size={15} /> Track order</a>
              <Link href="/portal"><Icon name="partners" size={15} /> Partner portal</Link>
              <ThemeToggle />
            </div>
          </div>
        </header>

      <main className="store-content">
      <section className="storefront-start">
        {noticeVisible && (
          <div className="store-policy-alert" role="note">
            <span className="store-alert-icon"><Icon name="alertTriangle" size={15} /></span>
            <p><strong>Before you order:</strong> Confirm the recipient number and AFA details. Orders are non-refundable once submitted, except verified system or provider failures reviewed by operations.</p>
            <button type="button" onClick={() => setNoticeVisible(false)} aria-label="Dismiss notice"><Icon name="close" size={17} /></button>
          </div>
        )}

        <div className="start-section-heading">
          <div>
            <span className="eyebrow">QUICK START</span>
            <h2>Choose a service</h2>
            <p>Pick a network bundle or start an AFA registration.</p>
          </div>
          <a className="text-link" href="#track-order">Track an existing order <Icon name="arrowRight" size={15} /></a>
        </div>

        <div id="networks" className="store-network-grid" aria-label="Choose mobile network">
          {networks.filter((network) => network.products.some((product) => product.kind === "data")).map((network) => (
            <button
              type="button"
              key={network.id}
              className={`store-network-card network-${network.id} ${orderModalOpen && selected?.kind !== "afa" && networkId === network.id ? "selected" : ""}`}
              onClick={() => chooseNetwork(network.id)}
              aria-haspopup="dialog"
              aria-expanded={orderModalOpen && selected?.kind !== "afa" && networkId === network.id}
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
              <span className="store-network-cta">Buy now <Icon name="arrowRight" size={17} /></span>
            </button>
          ))}
          {afaNetwork && afaProduct && (
            <button
              type="button"
              className={`store-network-card network-afa ${orderModalOpen && selected?.kind === "afa" ? "selected" : ""}`}
              onClick={chooseAfa}
              aria-haspopup="dialog"
              aria-expanded={orderModalOpen && selected?.kind === "afa"}
            >
              <span className="store-network-top">
                <NetworkLogo
                  networkId={afaNetwork.id}
                  networkName={afaNetwork.name}
                  size={48}
                  style={{ "--network-color": networkColors[afaNetwork.id] ?? "#0c8b59" } as CSSProperties}
                />
                <span className="store-network-tag">{afaNetwork.name} only</span>
              </span>
              <strong className="store-network-name">AFA registration</strong>
              <span className="store-network-detail">Register with {afaNetwork.name} using your Ghana Card details.</span>
              <span className="store-network-cta">Register now <Icon name="arrowRight" size={17} /></span>
            </button>
          )}
          {!networks.length && !catalogError && (
            <div className="network-quick-loading">Loading networks…</div>
          )}
          {catalogError && <div className="network-quick-loading">{catalogError}</div>}
        </div>

        <div className="reseller-promo">
          <div className="promo-icon"><Icon name="externalLink" size={20} /></div>
          <div className="promo-copy">
            <span className="eyebrow">FOR RESELLERS & BUSINESSES</span>
            <h2>Need partner pricing?</h2>
            <p>Sign in for tier prices, wallet orders, account history, and developer API access.</p>
          </div>
          <div className="promo-actions">
            <Link className="primary-button" href="/register">Create account <Icon name="arrowRight" size={16} /></Link>
            <Link className="promo-docs-link" href="/login">Partner sign in</Link>
            <a className="promo-docs-link" href="/docs">Explore the API</a>
          </div>
        </div>
      </section>

      {orderModalOpen && currentNetwork && (
        <div
          className="store-order-modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !loading) setOrderModalOpen(false);
          }}
        >
          <section
            className={`store-order-modal network-${currentNetwork.id}`}
            ref={orderDialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="store-order-modal-title"
            aria-describedby="store-order-modal-description"
          >
            <header className="store-order-modal-header">
              <div className="store-order-modal-network">
                <NetworkLogo
                  networkId={currentNetwork.id}
                  networkName={currentNetwork.name}
                  size={44}
                  style={{ "--network-color": networkColors[currentNetwork.id] ?? "#0c8b59" } as CSSProperties}
                />
                <div>
                  <span className="eyebrow">GUEST CHECKOUT</span>
                  <h2 id="store-order-modal-title">{selected?.kind === "afa" ? "AFA registration" : `${currentNetwork.name} offers`}</h2>
                </div>
              </div>
              <button
                type="button"
                className="store-order-modal-close"
                aria-label="Close order dialog"
                disabled={loading}
                onClick={() => setOrderModalOpen(false)}
              >
                <Icon name="close" size={18} />
              </button>
            </header>
            <p id="store-order-modal-description" className="store-order-modal-description">
              {selected?.kind === "afa"
                ? `Enter the beneficiary number and registration details for ${currentNetwork.name}.`
                : "Choose a data offer and enter the beneficiary number to place your order."}
            </p>
            <form className="store-order-modal-form" onSubmit={submitOrder}>
              {selected?.kind !== "afa" && (
                <label>
                  Select a data offer
                  <select
                    className="field"
                    value={selected?.code ?? ""}
                    onChange={(event) => chooseProduct(event.target.value)}
                    autoFocus
                    required
                  >
                    <option value="" disabled>Choose an offer</option>
                    {currentNetwork.products.filter((product) => product.kind === "data").map((product) => (
                      <option key={product.code} value={product.code}>
                        {product.name}{product.dataAmount && product.dataAmount !== product.name ? ` · ${product.dataAmount}` : ""} · GH₵ {product.price}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {selected && (
                <div className="store-order-modal-summary">
                  <span>{selected.kind === "afa" ? "AFA registration" : selected.dataAmount ?? selected.name}</span>
                  <strong>GH₵ {selected.price}</strong>
                </div>
              )}
              <label>
                Beneficiary number
                <input
                  className="field"
                  value={recipient}
                  onChange={(event) => setRecipient(event.target.value.replace(/[\s()-]/g, ""))}
                  placeholder="0240000000"
                  inputMode="tel"
                  autoComplete="tel"
                  required
                />
                <span className="store-order-modal-hint">Use a Ghana number starting 0 or +233.</span>
              </label>
              {selected?.kind === "afa" && (
                <div className="store-order-modal-afa">
                  <label>Full name<input className="field" value={afa.fullName} onChange={(event) => setAfa({ ...afa, fullName: event.target.value })} required /></label>
                  <label>Ghana Card number<input className="field" value={afa.ghanaCardNumber} onChange={(event) => setAfa({ ...afa, ghanaCardNumber: event.target.value.toUpperCase() })} placeholder="GHA-123456789-0" pattern="GHA-[0-9]{9}-[0-9]" required /></label>
                  <label>Date of birth<input className="field" type="date" value={afa.dateOfBirth} onChange={(event) => setAfa({ ...afa, dateOfBirth: event.target.value })} required /></label>
                  <label>Location<input className="field" value={afa.location} onChange={(event) => setAfa({ ...afa, location: event.target.value })} required /></label>
                  <label>Region<input className="field" value={afa.region} onChange={(event) => setAfa({ ...afa, region: event.target.value })} required /></label>
                  <label>Occupation<input className="field" value={afa.occupation} onChange={(event) => setAfa({ ...afa, occupation: event.target.value })} required /></label>
                </div>
              )}
              <div className="store-order-modal-policy">
                <strong>Important:</strong> Verify the beneficiary number and all AFA details. Orders become non-refundable once submitted, except verified system or provider failures reviewed by operations.
                <label>
                  <input type="checkbox" checked={accepted} onChange={(event) => setAccepted(event.target.checked)} />
                  I confirm these details and accept the non-refundable policy.
                </label>
              </div>
              <button className="primary-button store-order-modal-submit" type="submit" disabled={!canSubmit}>
                {loading ? "Preparing order…" : selected ? `Buy now · GH₵ ${selected.price}` : "Choose an offer"}
              </button>
              {message && <p className="store-order-modal-message" role="status">{message}</p>}
              {orderRef && <p className="store-order-modal-ref">Order reference: {orderRef}</p>}
              {orderRef && <a className="store-order-modal-receipt" href={`/orders/${encodeURIComponent(orderRef)}`}>View order receipt</a>}
              {otpRequired && (
                <div className="store-order-modal-followup">
                  <label>Moolre SMS verification code
                    <input className="field" value={otpCode} onChange={(event) => setOtpCode(event.target.value.replace(/\D/g, "").slice(0, 12))} inputMode="numeric" autoComplete="one-time-code" required />
                  </label>
                  <button className="primary-button store-order-modal-submit" type="button" disabled={loading || otpCode.length < 4} onClick={() => void submitPaymentOtp()}>{loading ? "Verifying…" : "Verify and send payment prompt"}</button>
                </div>
              )}
              {paymentPromptSent && <button className="primary-button store-order-modal-submit" type="button" disabled={loading} onClick={() => void checkPaymentStatus()}>{loading ? "Checking…" : "Check payment status"}</button>}
              {orderRef && !otpRequired && !paymentPromptSent && !sandboxPayment && <button className="primary-button store-order-modal-submit" type="button" disabled={loading} onClick={() => {
                setLoading(true);
                void beginPayment(orderRef).catch((error: unknown) => setMessage(error instanceof Error ? error.message : "Could not retry payment.")).finally(() => setLoading(false));
              }}>{loading ? "Retrying…" : "Retry payment request"}</button>}
              {sandboxPayment && <button className="store-order-modal-sandbox" type="button" disabled={loading} onClick={simulateSandboxPayment}>Simulate sandbox payment</button>}
            </form>
            <p className="store-order-modal-footer">No account needed. Keep your order reference for tracking.</p>
          </section>
        </div>
      )}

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
