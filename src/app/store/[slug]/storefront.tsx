"use client";

import { FormEvent, useMemo, useState } from "react";
import { BrandLogo } from "@/app/brand-logo";
import { Icon } from "@/app/ui-icon";
import { NetworkLogo } from "@/app/network-logo";

type StoreProduct = { code: string; name: string; kind: "data" | "afa"; dataAmount: string | null; price: string };
type StoreNetwork = { id: string; name: string; products: StoreProduct[] };
type Props = { storeName: string; storeSlug: string; networks: StoreNetwork[] };
type AfaDetails = {
  fullName: string;
  ghanaCardNumber: string;
  dateOfBirth: string;
  location: string;
  region: string;
  occupation: string;
};

const emptyAfa: AfaDetails = {
  fullName: "",
  ghanaCardNumber: "",
  dateOfBirth: "",
  location: "",
  region: "",
  occupation: "",
};

export function Storefront({ storeName, storeSlug, networks }: Props) {
  const [networkId, setNetworkId] = useState(
    networks.find((item) => item.products.some((product) => product.kind === "data"))?.id ?? networks[0]?.id ?? "",
  );
  const [serviceKind, setServiceKind] = useState<StoreProduct["kind"]>("data");
  const [productCode, setProductCode] = useState("");
  const [recipient, setRecipient] = useState("");
  const [afa, setAfa] = useState<AfaDetails>(emptyAfa);
  const [accepted, setAccepted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [orderRef, setOrderRef] = useState("");
  const [sandbox, setSandbox] = useState(false);
  const [otpRequired, setOtpRequired] = useState(false);
  const [otpCode, setOtpCode] = useState("");
  const [paymentPromptSent, setPaymentPromptSent] = useState(false);

  const network = networks.find((item) => item.id === networkId);
  const products = network?.products ?? [];
  const serviceProducts = products.filter((item) => item.kind === serviceKind);
  const selected = serviceProducts.find((item) => item.code === productCode);
  const afaNetwork = networks.find((item) => item.products.some((product) => product.kind === "afa"));
  const afaProducts = afaNetwork?.products.filter((product) => product.kind === "afa") ?? [];
  const canSubmit = useMemo(() => {
    if (!selected || !accepted || busy || !/^(?:\+233|0)\d{9}$/.test(recipient.trim())) return false;
    if (selected.kind === "data") return true;
    return afa.fullName.trim().length > 1 && /^GHA-\d{9}-\d$/.test(afa.ghanaCardNumber.trim()) &&
      Boolean(afa.dateOfBirth) && afa.location.trim().length > 1 &&
      afa.region.trim().length > 1 && afa.occupation.trim().length > 1;
  }, [selected, accepted, busy, recipient, afa]);

  function chooseNetwork(item: StoreNetwork) {
    setNetworkId(item.id);
    setServiceKind("data");
    setProductCode("");
    setAccepted(false);
  }

  function chooseAfa() {
    if (!afaNetwork || !afaProducts.length) return;
    setNetworkId(afaNetwork.id);
    setServiceKind("afa");
    setProductCode(afaProducts[0].code);
    setAccepted(false);
  }

  function chooseProduct(code: string) {
    setProductCode(code);
    setAccepted(false);
  }

  async function beginPayment(ref: string, code?: string) {
    const response = await fetch(`/api/orders/${encodeURIComponent(ref)}/payment`, {
      method: "POST",
      headers: code ? { "content-type": "application/json" } : undefined,
      ...(code ? { body: JSON.stringify({ otpCode: code }) } : {}),
    });
    const result = await response.json();
    if (!response.ok) {
      setMessage(`Order ${ref} is saved as pending payment, but checkout is unavailable: ${result.error}`);
      return;
    }
    if (result.payment.otpRequired) {
      setOtpRequired(true);
      setPaymentPromptSent(false);
      setMessage("Moolre sent a verification code by SMS. Enter it below to continue.");
    } else if (result.payment.sandbox) {
      setSandbox(true);
      setMessage(`Sandbox payment is ready for ${ref}.`);
    } else if (result.payment.promptSent) {
      setOtpRequired(false);
      setPaymentPromptSent(true);
      setOtpCode("");
      setMessage(result.payment.uncertain
        ? "Moolre is still confirming the request. Do not retry; check the payment status shortly."
        : "Payment prompt sent. Approve it on your phone, then check the order status.");
    } else {
      setMessage(`Payment initiated for ${ref}.`);
    }
  }

  async function submitPaymentOtp() {
    if (!orderRef || !otpCode.trim()) return;
    setBusy(true);
    try {
      await beginPayment(orderRef, otpCode.trim());
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not verify the payment code.");
    } finally {
      setBusy(false);
    }
  }

  async function checkPaymentStatus() {
    if (!orderRef) return;
    setBusy(true);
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
      setBusy(false);
    }
  }

  async function submitOrder(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected || !canSubmit) return;
    setBusy(true);
    setMessage("");
    setOrderRef("");
    try {
      const response = await fetch(`/api/stores/${encodeURIComponent(storeSlug)}/orders`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          productCode: selected.code,
          recipientMsisdn: recipient.trim(),
          ...(selected.kind === "afa" ? { afaDetails: afa } : {}),
          acceptNonRefundable: accepted,
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      setOrderRef(result.orderRef);
      setOtpRequired(false);
      setPaymentPromptSent(false);
      setOtpCode("");
      setMessage("Order created. Preparing checkout…");
      await beginPayment(result.orderRef);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not create the order.");
    } finally {
      setBusy(false);
    }
  }

  async function simulatePayment() {
    setBusy(true);
    try {
      const response = await fetch(`/api/sandbox/payments/${encodeURIComponent(orderRef)}`, { method: "POST" });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      setSandbox(false);
      setMessage(`Sandbox payment confirmed. Order status: ${result.status.replaceAll("_", " ")}.`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Sandbox payment failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="public-store-layout">
      <header className="public-store-header">
        <a href={`/store/${encodeURIComponent(storeSlug)}`} className="public-store-brand"><BrandLogo width={132} height={36} /><strong>{storeName}</strong></a>
        <span className="public-store-secure">Ghana data & AFA · Secure order checkout</span>
      </header>
      <section className="public-store-hero">
        <span className="public-store-mark">{storeName.slice(0, 1).toUpperCase()}</span>
        <div><p>RESELLER STOREFRONT</p><h1>Welcome to {storeName}</h1><span>Choose a bundle or AFA registration and enter the recipient details.</span></div>
      </section>
      <div className="public-store-content">
        <section className="public-store-catalog">
          <div className="public-store-title"><div><p>AVAILABLE PRODUCTS</p><h2>Choose a service</h2></div><span>Prices in GHS</span></div>
          <div className="store-network-grid" aria-label="Choose a service">
            {networks.filter((item) => item.products.some((product) => product.kind === "data")).map((item) => {
              const bundleCount = item.products.filter((product) => product.kind === "data").length;
              const active = serviceKind === "data" && networkId === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  className={`store-network-card network-${item.id} ${active ? "selected" : ""}`}
                  onClick={() => chooseNetwork(item)}
                  aria-expanded={active}
                  aria-controls="public-store-products"
                >
                  <span className="store-network-top">
                    <NetworkLogo networkId={item.id} networkName={item.name} size={48} />
                    <span className="store-network-tag">Available now</span>
                  </span>
                  <strong className="store-network-name">{item.name} data</strong>
                  <span className="store-network-detail">{bundleCount} {bundleCount === 1 ? "bundle" : "bundles"} to choose from</span>
                  <span className="store-network-cta">View bundles <Icon name="arrowRight" size={17} /></span>
                </button>
              );
            })}
            {afaNetwork && afaProducts.length > 0 && (
              <button
                type="button"
                className={`store-network-card network-afa ${serviceKind === "afa" ? "selected" : ""}`}
                onClick={chooseAfa}
                aria-expanded={serviceKind === "afa"}
                aria-controls="public-store-products"
              >
                <span className="store-network-top">
                  <NetworkLogo networkId={afaNetwork.id} networkName={afaNetwork.name} size={48} />
                  <span className="store-network-tag">{afaNetwork.name} only</span>
                </span>
                <strong className="store-network-name">AFA registration</strong>
                <span className="store-network-detail">Register with {afaNetwork.name} using your Ghana Card details.</span>
                <span className="store-network-cta">Register now <Icon name="arrowRight" size={17} /></span>
              </button>
            )}
          </div>
          <div className="public-store-products" id="public-store-products">
            {serviceProducts.map((item) => <button key={item.code} type="button" className={productCode === item.code ? "active" : ""} onClick={() => chooseProduct(item.code)}>
              <span><strong>{item.dataAmount ?? item.name}</strong><small>{item.kind === "afa" ? "AFA Registration" : item.code}</small></span><b>GH₵ {item.price}</b>
            </button>)}
            {!serviceProducts.length && <div className="dashboard-empty">No products are currently available.</div>}
          </div>
        </section>
        <section className="public-store-checkout">
          <h2>Checkout</h2>
          <p>Verify all details before submitting.</p>
          <form onSubmit={submitOrder}>
            <label>Selected product<input readOnly value={selected ? `${selected.name} · GH₵ ${selected.price}` : "Choose a product"} /></label>
            <label>Recipient phone number<input value={recipient} onChange={(event) => setRecipient(event.target.value.replace(/[\s()-]/g, ""))} placeholder="0240000000" inputMode="tel" required /></label>
            {selected?.kind === "afa" && <div className="public-store-afa">
              <label>Full name<input value={afa.fullName} onChange={(event) => setAfa({ ...afa, fullName: event.target.value })} required /></label>
              <label>Ghana Card number<input value={afa.ghanaCardNumber} onChange={(event) => setAfa({ ...afa, ghanaCardNumber: event.target.value.toUpperCase() })} placeholder="GHA-000000000-0" required /></label>
              <label>Date of birth<input type="date" value={afa.dateOfBirth} onChange={(event) => setAfa({ ...afa, dateOfBirth: event.target.value })} required /></label>
              <label>Location<input value={afa.location} onChange={(event) => setAfa({ ...afa, location: event.target.value })} required /></label>
              <label>Region<input value={afa.region} onChange={(event) => setAfa({ ...afa, region: event.target.value })} required /></label>
              <label>Occupation<input value={afa.occupation} onChange={(event) => setAfa({ ...afa, occupation: event.target.value })} required /></label>
            </div>}
            <label className="public-store-policy"><input type="checkbox" checked={accepted} onChange={(event) => setAccepted(event.target.checked)} /><span>I accept that this order is non-refundable after submission. I verified the recipient and details.</span></label>
            <button type="submit" disabled={!canSubmit}>{busy ? "Preparing order…" : "Continue to payment"}</button>
          </form>
          {message && <div className="public-store-message" role="status">{message}</div>}
          {otpRequired && <div className="public-store-otp">
            <label>Moolre SMS verification code<input value={otpCode} onChange={(event) => setOtpCode(event.target.value.replace(/\D/g, "").slice(0, 12))} inputMode="numeric" autoComplete="one-time-code" /></label>
            <button type="button" disabled={busy || otpCode.length < 4} onClick={() => void submitPaymentOtp()}>{busy ? "Verifying…" : "Verify and send payment prompt"}</button>
          </div>}
          {paymentPromptSent && <button className="public-store-sandbox" type="button" disabled={busy} onClick={() => void checkPaymentStatus()}>{busy ? "Checking…" : "Check payment status"}</button>}
          {orderRef && !otpRequired && !paymentPromptSent && !sandbox && <button className="public-store-sandbox" type="button" disabled={busy} onClick={() => {
            setBusy(true);
            void beginPayment(orderRef)
              .catch((error: unknown) => setMessage(error instanceof Error ? error.message : "Could not retry payment."))
              .finally(() => setBusy(false));
          }}>{busy ? "Retrying…" : "Retry payment request"}</button>}
          {sandbox && <button className="public-store-sandbox" disabled={busy} onClick={() => void simulatePayment()}>Simulate sandbox payment</button>}
          {orderRef && <a className="public-store-track" href={`/orders/${encodeURIComponent(orderRef)}`}>View order {orderRef}</a>}
          <div className="public-store-refund"><strong>Before you pay</strong><span>Orders using customer-entered phone numbers or AFA information cannot be refunded or changed after submission, except for verified provider or system failures.</span></div>
        </section>
      </div>
      <footer className="public-store-footer">Powered by DuysDataHub · Customer support and order tracking</footer>
    </main>
  );
}
