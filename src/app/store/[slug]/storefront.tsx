"use client";

import { FormEvent, useMemo, useState } from "react";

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
  const [networkId, setNetworkId] = useState(networks[0]?.id ?? "");
  const [productCode, setProductCode] = useState("");
  const [recipient, setRecipient] = useState("");
  const [afa, setAfa] = useState<AfaDetails>(emptyAfa);
  const [accepted, setAccepted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [orderRef, setOrderRef] = useState("");
  const [sandbox, setSandbox] = useState(false);

  const network = networks.find((item) => item.id === networkId);
  const products = network?.products ?? [];
  const selected = products.find((item) => item.code === productCode);
  const canSubmit = useMemo(() => {
    if (!selected || !accepted || busy || !/^(?:\+233|0)\d{9}$/.test(recipient.trim())) return false;
    if (selected.kind === "data") return true;
    return afa.fullName.trim().length > 1 && /^GHA-\d{9}-\d$/.test(afa.ghanaCardNumber.trim()) &&
      Boolean(afa.dateOfBirth) && afa.location.trim().length > 1 &&
      afa.region.trim().length > 1 && afa.occupation.trim().length > 1;
  }, [selected, accepted, busy, recipient, afa]);

  async function beginPayment(ref: string) {
    const response = await fetch(`/api/orders/${encodeURIComponent(ref)}/payment`, { method: "POST" });
    const result = await response.json();
    if (!response.ok) {
      setMessage(`Order ${ref} is saved as pending payment, but checkout is unavailable: ${result.error}`);
      return;
    }
    if (result.payment.sandbox) {
      setSandbox(true);
      setMessage(`Sandbox payment is ready for ${ref}.`);
    } else if (result.payment.checkoutUrl) {
      window.location.assign(result.payment.checkoutUrl);
    } else {
      setMessage(`Payment initiated for ${ref}.`);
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
        <a href={`/store/${encodeURIComponent(storeSlug)}`} className="public-store-brand"><span>D</span><strong>{storeName}</strong></a>
        <span className="public-store-secure">Ghana data & AFA · Secure order checkout</span>
      </header>
      <section className="public-store-hero">
        <span className="public-store-mark">{storeName.slice(0, 1).toUpperCase()}</span>
        <div><p>RESELLER STOREFRONT</p><h1>Welcome to {storeName}</h1><span>Choose a bundle or AFA registration and enter the recipient details.</span></div>
      </section>
      <div className="public-store-content">
        <section className="public-store-catalog">
          <div className="public-store-title"><div><p>AVAILABLE PRODUCTS</p><h2>Select a network</h2></div><span>Prices in GHS</span></div>
          <div className="public-store-networks">
            {networks.map((item) => <button key={item.id} type="button" className={networkId === item.id ? "active" : ""} onClick={() => { setNetworkId(item.id); setProductCode(""); }}>
              <i className={`network-logo network-${item.id}`}>{item.name.slice(0, 1)}</i><strong>{item.name}</strong>
            </button>)}
          </div>
          <div className="public-store-products">
            {products.map((item) => <button key={item.code} type="button" className={productCode === item.code ? "active" : ""} onClick={() => setProductCode(item.code)}>
              <span><strong>{item.dataAmount ?? item.name}</strong><small>{item.kind === "afa" ? "AFA Registration" : item.code}</small></span><b>GH₵ {item.price}</b>
            </button>)}
            {!products.length && <div className="dashboard-empty">No products are currently available.</div>}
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
          {sandbox && <button className="public-store-sandbox" disabled={busy} onClick={() => void simulatePayment()}>Simulate sandbox payment</button>}
          {orderRef && <a className="public-store-track" href={`/orders/${encodeURIComponent(orderRef)}`}>View order {orderRef}</a>}
          <div className="public-store-refund"><strong>Before you pay</strong><span>Orders using customer-entered phone numbers or AFA information cannot be refunded or changed after submission, except for verified provider or system failures.</span></div>
        </section>
      </div>
      <footer className="public-store-footer">Powered by DuysDataHub · Customer support and order tracking</footer>
    </main>
  );
}
