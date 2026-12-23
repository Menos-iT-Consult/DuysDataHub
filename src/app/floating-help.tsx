"use client";

import { FormEvent, useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { Icon } from "./ui-icon";

type TrackedOrder = {
  ref: string;
  status: string;
  price: string;
  currency: string;
  product: { name: string; network: { name: string } };
};
type HelpMode = "track" | "verify" | null;

export function FloatingHelp() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<HelpMode>(null);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [orders, setOrders] = useState<TrackedOrder[]>([]);
  const [supportContact, setSupportContact] = useState<{
    key: string;
    number: string | null;
    status: "loading" | "ready" | "error";
  }>({ key: "", number: null, status: "loading" });
  const storeSlug = pathname.match(/^\/store\/([^/]+)\/?$/)?.[1] ?? null;
  const supportContactKey = storeSlug ? `store:${storeSlug}` : "general";
  const supportNumber = supportContact.key === supportContactKey ? supportContact.number : null;
  const supportContactStatus = supportContact.key === supportContactKey ? supportContact.status : "loading";

  useEffect(() => {
    const controller = new AbortController();
    setSupportContact({ key: supportContactKey, number: null, status: "loading" });
    const queryString = storeSlug ? `?storeSlug=${encodeURIComponent(storeSlug)}` : "";
    void fetch(`/api/support${queryString}`, { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        const result = await response.json();
        if (!response.ok) throw new Error(result.error ?? "Could not load support contact.");
        if (result.whatsappNumber !== null &&
          (typeof result.whatsappNumber !== "string" || !/^233\d{9}$/.test(result.whatsappNumber))) {
          throw new Error("Support contact response was invalid.");
        }
        setSupportContact({
          key: supportContactKey,
          number: result.whatsappNumber,
          status: "ready",
        });
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        console.error("Could not load WhatsApp support contact:", error);
        setSupportContact({ key: supportContactKey, number: null, status: "error" });
      });
    return () => controller.abort();
  }, [storeSlug, supportContactKey]);

  useEffect(() => {
    if (!open) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [open]);

  function chooseMode(nextMode: HelpMode) {
    setMode(nextMode);
    setQuery("");
    setOrders([]);
    setMessage("");
  }

  async function handleTrack(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = query.trim();
    const isReference = value.toUpperCase().startsWith("DDH-");
    const phone = value.replace(/[\s()-]/g, "");
    if (!isReference && !/^(?:\+233|0)\d{9}$/.test(phone)) {
      setMessage("Enter an order reference or a valid Ghanaian phone number.");
      return;
    }

    setBusy(true);
    setMessage("");
    setOrders([]);
    try {
      const parameter = isReference
        ? `ref=${encodeURIComponent(value.toUpperCase())}`
        : `phone=${encodeURIComponent(phone)}`;
      const response = await fetch(`/api/orders/track?${parameter}`);
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Could not track this order.");
      setOrders(result.orders);
      if (!result.orders.length) setMessage("No matching orders found.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not track this order.");
    } finally {
      setBusy(false);
    }
  }

  async function handleVerify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const ref = query.trim().toUpperCase();
    if (!/^DDH-[A-Z0-9]{16}$/.test(ref)) {
      setMessage("Enter the order reference shown on your receipt (DDH- followed by 16 characters).");
      return;
    }

    setBusy(true);
    setMessage("");
    try {
      const response = await fetch(`/api/orders/${encodeURIComponent(ref)}/confirm-payment`, { method: "POST" });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Could not verify this payment.");
      setMessage(result.status === "pending"
        ? "Payment is still pending. Approve the payment prompt, then check again."
        : result.status === "paid"
          ? "Payment confirmed. Your order is being processed."
          : `Payment status: ${String(result.status).replaceAll("_", " ")}.`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not verify this payment.");
    } finally {
      setBusy(false);
    }
  }

  const whatsappUrl = supportNumber
    ? `https://wa.me/${supportNumber}?text=${encodeURIComponent("Hi, I need help with an order on DuysDataHub.")}`
    : null;
  const unavailableSupportMessage = supportContactStatus === "loading"
    ? "Loading support contact…"
    : supportContactStatus === "error"
      ? "Support contact could not be loaded. Please try again later."
      : storeSlug
        ? "This reseller has not configured a WhatsApp number."
        : "Support contact is not configured yet.";

  return (
    <div className="floating-help">
      {open && (
        <section id="floating-help-panel" className="floating-help-panel" aria-labelledby="floating-help-title">
          <header className="floating-help-header">
            <div>
              <span className="floating-help-kicker">DUYSDATAHUB SUPPORT</span>
              <h2 id="floating-help-title">How can we help?</h2>
            </div>
            <button type="button" className="floating-help-close" aria-label="Close help" onClick={() => setOpen(false)}>
              <Icon name="close" size={18} />
            </button>
          </header>

          <div className="floating-help-actions">
            {whatsappUrl ? (
              <a className="floating-help-action" href={whatsappUrl} target="_blank" rel="noopener noreferrer">
                <span className="floating-help-action-icon whatsapp"><Icon name="whatsapp" size={19} /></span>
                <span><strong>WhatsApp support</strong><small>Chat with our support team</small></span>
                <Icon name="externalLink" size={16} className="floating-help-action-arrow" />
              </a>
            ) : (
              <div className="floating-help-action unavailable" aria-disabled="true">
                <span className="floating-help-action-icon whatsapp"><Icon name="whatsapp" size={19} /></span>
                <span>
                  <strong>WhatsApp support</strong>
                  <small>{unavailableSupportMessage}</small>
                </span>
              </div>
            )}
            <button type="button" className={`floating-help-action ${mode === "track" ? "active" : ""}`} onClick={() => chooseMode(mode === "track" ? null : "track")}>
              <span className="floating-help-action-icon"><Icon name="search" size={19} /></span>
              <span><strong>Track an order</strong><small>Check the latest order status</small></span>
              <Icon name="arrowRight" size={16} className="floating-help-action-arrow" />
            </button>
            <button type="button" className={`floating-help-action ${mode === "verify" ? "active" : ""}`} onClick={() => chooseMode(mode === "verify" ? null : "verify")}>
              <span className="floating-help-action-icon"><Icon name="checkCircle" size={19} /></span>
              <span><strong>Verify payment</strong><small>Check payment confirmation</small></span>
              <Icon name="arrowRight" size={16} className="floating-help-action-arrow" />
            </button>
          </div>

          {mode && (
            <form className="floating-help-form" onSubmit={mode === "track" ? handleTrack : handleVerify}>
              <label htmlFor="floating-help-query">{mode === "track" ? "Order reference or phone number" : "Order reference"}</label>
              <input
                id="floating-help-query"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={mode === "track" ? "DDH-… or 024…" : "DDH-…"}
                autoComplete="off"
                required
              />
              <button type="submit" disabled={busy || !query.trim()}>
                {busy ? "Checking…" : mode === "track" ? "Track order" : "Verify payment"}
              </button>
            </form>
          )}

          {message && <p className="floating-help-message" role="status">{message}</p>}
          {orders.length > 0 && (
            <div className="floating-help-results" aria-live="polite">
              {orders.map((order) => (
                <a className="floating-help-result" key={order.ref} href={`/orders/${encodeURIComponent(order.ref)}`}>
                  <span><strong>{order.ref}</strong><small>{order.product.network.name} · {order.product.name}</small></span>
                  <span><strong className={`floating-help-status ${order.status}`}>{order.status.replaceAll("_", " ")}</strong><small>{order.currency} {order.price}</small></span>
                </a>
              ))}
            </div>
          )}
          <p className="floating-help-footnote">For your privacy, order lookups show only a short status summary.</p>
        </section>
      )}
      <button
        type="button"
        className="floating-help-launcher"
        aria-expanded={open}
        aria-controls="floating-help-panel"
        aria-label={open ? "Close help and support" : "Open help and support"}
        onClick={() => setOpen((value) => !value)}
      >
        <Icon name={open ? "close" : "message"} size={22} />
        <span>{open ? "Close" : "Help"}</span>
      </button>
    </div>
  );
}
