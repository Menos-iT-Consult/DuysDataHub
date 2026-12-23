"use client";

import { useCallback, useEffect, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import Link from "next/link";
import { ThemeToggle } from "@/app/theme-provider";
import { BrandLogo } from "@/app/brand-logo";
import { Icon } from "@/app/ui-icon";
import type { IconName } from "@/app/ui-icon";

type Tab = "overview" | "place" | "bulk" | "orders" | "wallet" | "store" | "api";
type Overview = {
  account: { id: string; name: string | null; email: string; role: string; balance: string };
  stats: { orderCount: number; spend: string; productCount: number; earnings: string; availableEarnings: string; minimumWithdrawal: string };
  orders: Array<{ ref: string; status: string; recipient: string; amount: string; network: string; product: string; createdAt: string }>;
  ledger: Array<{ id: string; amount: string; kind: string; reference: string; description: string; createdAt: string }>;
  apiKeys: Array<{ id: string; name: string; prefix: string; scopes: string[]; lastUsedAt: string | null; createdAt: string }>;
  earnings: Array<{ id: string; orderRef: string; amount: string; createdAt: string }>;
  withdrawals: Array<{ id: string; amount: string; fee: string; channel: string; receiver: string; receiverName: string; status: string; failureReason: string | null; createdAt: string }>;
};
type CatalogProduct = { code: string; name: string; kind: string; dataAmount: string | null; price: string };
type Network = { id: string; name: string; products: CatalogProduct[] };
type StoreProfile = { storeName: string; storeSlug: string; whatsappNumber: string };
type StoreProduct = { code: string; name: string; kind: string; network: string; dataAmount: string | null; basePrice: string; price: string };
type BulkResult = { ref: string; status: string; price: string; recipientMsisdn: string; productCode: string };

function bulkPhoneLines(value: string): string[] {
  const rows = value.split(/\r?\n/).map((line) => line.replace(/^\uFEFF/, "").trim()).filter(Boolean);
  if (rows.length && /^(phone(?:\s+number)?|recipient|msisdn)$/i.test(rows[0].split(",")[0].replace(/^"|"$/g, "").trim())) rows.shift();
  return rows.map((line) => line.split(",")[0].replace(/^"|"$/g, "").trim().replace(/[\s()-]/g, ""));
}

export function PartnerConsole() {
  const [tab, setTab] = useState<Tab>("overview");
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [data, setData] = useState<Overview | null>(null);
  const [networks, setNetworks] = useState<Network[]>([]);
  const [network, setNetwork] = useState("");
  const [productCode, setProductCode] = useState("");
  const [recipient, setRecipient] = useState("");
  const [bulkProductCode, setBulkProductCode] = useState("");
  const [bulkRecipients, setBulkRecipients] = useState("");
  const [bulkIdempotencyKey, setBulkIdempotencyKey] = useState("");
  const [bulkBatchRef, setBulkBatchRef] = useState("");
  const [bulkResults, setBulkResults] = useState<BulkResult[]>([]);
  const [bulkAcknowledged, setBulkAcknowledged] = useState(false);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [storeProfile, setStoreProfile] = useState<StoreProfile>({ storeName: "", storeSlug: "", whatsappNumber: "" });
  const [storeProducts, setStoreProducts] = useState<StoreProduct[]>([]);
  const [storeLinkCopied, setStoreLinkCopied] = useState(false);
  const [newKeyName, setNewKeyName] = useState("");
  const [newKeyScopes, setNewKeyScopes] = useState(["catalog:read", "orders:create", "orders:read", "wallet:read"]);
  const [issuedToken, setIssuedToken] = useState("");
  const [withdrawal, setWithdrawal] = useState({ amount: "", channel: "MTN", receiver: "" });
  const [verifiedRecipientName, setVerifiedRecipientName] = useState("");

  const refresh = useCallback(async () => {
    const [overviewResponse, catalogResponse, storeResponse, pricesResponse] = await Promise.all([
      fetch("/api/portal/overview"),
      fetch("/api/portal/catalog"),
      fetch("/api/portal/store"),
      fetch("/api/portal/store/prices"),
    ]);
    if ([overviewResponse, catalogResponse, storeResponse, pricesResponse].some((response) => !response.ok)) {
      throw new Error("Could not load the partner dashboard.");
    }
    const [overview, catalog, profile, priceList] = await Promise.all([
      overviewResponse.json(), catalogResponse.json(), storeResponse.json(), pricesResponse.json(),
    ]);
    setData(overview);
    setNetworks(catalog.networks);
    setStoreProfile({
      storeName: profile.storeName,
      storeSlug: profile.storeSlug,
      whatsappNumber: profile.whatsappNumber,
    });
    setStoreProducts(priceList.products);
    setNetwork((current) => current || catalog.networks[0]?.id || "");
    setBulkProductCode((current) => current || catalog.networks.flatMap((item: Network) => item.products).find((item: CatalogProduct) => item.kind === "data")?.code || "");
  }, []);

  useEffect(() => {
    void refresh().catch((error: unknown) => setMessage(error instanceof Error ? error.message : "Could not load dashboard."));
  }, [refresh]);

  const currentNetwork = networks.find((item) => item.id === network);
  const products = currentNetwork?.products.filter((item) => item.kind === "data") ?? [];
  const selectedProduct = products.find((item) => item.code === productCode);
  const bulkProducts = networks.flatMap((item) => item.products.filter((product) => product.kind === "data").map((product) => ({ ...product, networkName: item.name })));
  const selectedBulkProduct = bulkProducts.find((item) => item.code === bulkProductCode);
  const bulkPhoneCount = bulkPhoneLines(bulkRecipients).length;
  const bulkTotal = selectedBulkProduct ? (Number(selectedBulkProduct.price) * bulkPhoneCount).toFixed(2) : "0.00";

  async function placeOrder(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedProduct) return;
    setBusy(true);
    setMessage("");
    try {
      const idempotencyKey = `portal-${globalThis.crypto.randomUUID()}`;
      const response = await fetch("/api/portal/orders", {
        method: "POST",
        headers: { "content-type": "application/json", "idempotency-key": idempotencyKey },
        body: JSON.stringify({ productCode, recipientMsisdn: recipient.replace(/[\s()-]/g, "") }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      setMessage(`Order ${result.ref} created with status ${result.status.replaceAll("_", " ")}.`);
      setRecipient("");
      setProductCode("");
      await refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Order could not be created.");
    } finally {
      setBusy(false);
    }
  }

  async function submitBulkOrders(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const phones = bulkPhoneLines(bulkRecipients);
    if (!bulkProductCode || phones.length === 0) {
      setMessage("Choose a data bundle and provide at least one recipient number.");
      return;
    }
    if (!bulkAcknowledged) {
      setMessage("Confirm the non-refundable policy before submitting the bulk order.");
      return;
    }
    if (phones.length > 100) {
      setMessage("A bulk order can contain at most 100 recipient numbers.");
      return;
    }
    const invalidPhone = phones.find((phone) => !/^(?:\+233|0)\d{9}$/.test(phone));
    if (invalidPhone) {
      setMessage(`Invalid Ghanaian phone number: ${invalidPhone}. No order was submitted.`);
      return;
    }

    const idempotencyKey = bulkIdempotencyKey || `portal-bulk-${globalThis.crypto.randomUUID()}`;
    setBulkIdempotencyKey(idempotencyKey);
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/portal/bulk-orders", {
        method: "POST",
        headers: { "content-type": "application/json", "idempotency-key": idempotencyKey },
        body: JSON.stringify({
          items: phones.map((recipientMsisdn) => ({ productCode: bulkProductCode, recipientMsisdn })),
          acceptNonRefundable: bulkAcknowledged,
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      setBulkBatchRef(result.batchRef);
      setBulkResults(result.items);
      setMessage(`${result.replayed ? "Existing batch" : "Bulk batch"} ${result.batchRef} reserved GH₵ ${result.totalAmount}.`);
      await refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Bulk order could not be submitted.");
    } finally {
      setBusy(false);
    }
  }

  async function loadBulkFile(file: File | undefined) {
    if (!file) return;
    try {
      setBulkRecipients(await file.text());
      setBulkIdempotencyKey("");
      setBulkBatchRef("");
      setBulkResults([]);
      setBulkAcknowledged(false);
    } catch {
      setMessage("The CSV file could not be read. Paste the recipient numbers instead.");
    }
  }

  async function saveStore(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setMessage("");
    try {
      const profileResponse = await fetch("/api/portal/store", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(storeProfile),
      });
      const profileResult = await profileResponse.json();
      if (!profileResponse.ok) throw new Error(profileResult.error);
      const pricesResponse = await fetch("/api/portal/store/prices", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          prices: storeProducts.map((item) => ({ productCode: item.code, price: Number(item.price) })),
        }),
      });
      const pricesResult = await pricesResponse.json();
      if (!pricesResponse.ok) throw new Error(pricesResult.error);
      setMessage(`Storefront saved: ${window.location.origin}${profileResult.url}`);
      await refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not save your storefront.");
    } finally {
      setBusy(false);
    }
  }

  async function copyStoreLink() {
    const url = new URL(`/store/${encodeURIComponent(storeProfile.storeSlug)}`, window.location.origin).toString();
    try {
      await navigator.clipboard.writeText(url);
      setStoreLinkCopied(true);
      window.setTimeout(() => setStoreLinkCopied(false), 2000);
    } catch {
      setMessage(`Could not copy the storefront link. Copy it manually: ${url}`);
    }
  }

  async function createApiKey(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setIssuedToken("");
    try {
      const response = await fetch("/api/portal/api-keys", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: newKeyName, scopes: newKeyScopes }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      setIssuedToken(result.token);
      setNewKeyName("");
      setMessage("API key created. Copy and save it now; the secret will not be shown again.");
      await refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not create API key.");
    } finally {
      setBusy(false);
    }
  }

  async function revokeApiKey(id: string) {
    setBusy(true);
    try {
      const response = await fetch(`/api/portal/api-keys/${encodeURIComponent(id)}`, { method: "DELETE" });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      setMessage("API key revoked.");
      await refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not revoke API key.");
    } finally {
      setBusy(false);
    }
  }

  async function requestWithdrawal(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/portal/withdrawals", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          ...withdrawal,
          ...(verifiedRecipientName ? { confirmedRecipientName: verifiedRecipientName } : {}),
        }),
      });
      const result = await response.json();
      if (result.requiresConfirmation && result.recipientName) {
        setVerifiedRecipientName(result.recipientName);
        setMessage(`Confirm that ${result.recipientName} is the account holder before requesting this withdrawal.`);
        return;
      }
      if (!response.ok) throw new Error(result.error);
      setMessage(`Withdrawal request created for GH₵ ${result.amount}. Operations must approve it before payout.`);
      setWithdrawal({ amount: "", channel: "MTN", receiver: "" });
      setVerifiedRecipientName("");
      await refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not request a withdrawal.");
    } finally {
      setBusy(false);
    }
  }

  async function signOut() {
    await fetch("/api/auth/logout", { method: "POST" });
    window.location.assign("/");
  }

  const tabs: Array<[Tab, string, IconName]> = [
    ["overview", "Overview", "grid"], ["place", "Place order", "plus"], ["bulk", "Bulk upload", "upload"], ["orders", "Order history", "orders"],
    ["wallet", "Wallet", "wallet"], ["store", "My storefront", "store"], ["api", "API access", "api"],
  ];

  return (
    <div className="store-layout partner-store-layout">
      <aside className="store-sidebar partner-store-sidebar">
        <div className="store-sidebar-head">
          <Link href="/" className="store-brand"><BrandLogo width={218} height={50} priority /></Link>
          <button
            type="button"
            className="store-menu-toggle"
            aria-label={mobileNavOpen ? "Close menu" : "Open menu"}
            aria-expanded={mobileNavOpen}
            aria-controls="partner-store-nav"
            onClick={() => setMobileNavOpen((open) => !open)}
          >
            <span /><span /><span />
          </button>
        </div>
        <div className={`store-sidebar-content ${mobileNavOpen ? "open" : ""}`}>
          <section className="store-guest-card partner-store-wallet">
            <span className="store-sidebar-label">PARTNER WALLET</span>
            <strong>GH₵ {data?.account.balance ?? "0.00"}</strong>
            <span>Available for orders and API purchases.</span>
            <button type="button" onClick={() => { setTab("wallet"); setMobileNavOpen(false); }}>View wallet details <Icon name="arrowRight" size={15} /></button>
          </section>
          <span className="store-sidebar-label store-menu-label">PARTNER TOOLS</span>
          <nav id="partner-store-nav" className="store-nav partner-store-nav" aria-label="Partner tools">
            {tabs.map(([id, label, icon]) => (
              <button type="button" key={id} className={tab === id ? "active" : ""} onClick={() => { setTab(id); setMobileNavOpen(false); }}>
                <span><Icon name={icon} size={17} /></span>{label}
              </button>
            ))}
          </nav>
          <div className="store-sidebar-footer">
            <span className="store-status-dot" />
            <div><strong>Partner account</strong><small>{data?.account.role ?? "Reseller"} · Tier pricing enabled</small></div>
          </div>
        </div>
      </aside>
      <div className="store-main">
        <header className="store-hero partner-store-hero">
          <div className="store-hero-copy">
            <div className="store-greeting-row">
              <h1>{tab === "overview" ? `Welcome back, ${data?.account.name ?? "Partner"}!` : tabs.find(([id]) => id === tab)?.[1]}</h1>
              <span className="store-guest-badge">{data?.account.role ?? "Partner"}</span>
            </div>
            <p>{tab === "overview" ? "Manage orders, earnings, and your reseller business." : "Secure partner tools and storefront pricing."}</p>
            <div className="store-hero-actions partner-store-actions">
              <ThemeToggle />
              <button type="button" onClick={() => setTab("wallet")}>View wallet</button>
              <button type="button" onClick={() => setTab("orders")}>Track orders</button>
              <button type="button" onClick={() => void signOut()}>Sign out</button>
            </div>
          </div>
        </header>
        <main className="store-content partner-store-content">
        {message && <div className="dashboard-alert"><span>{message}</span><button type="button" aria-label="Dismiss message" onClick={() => setMessage("")}><Icon name="close" size={16} /></button></div>}

        {tab === "overview" && (
          <div className="dashboard-stack">
            <div className="metric-grid">
              <Metric label="Wallet balance" value={`GH₵ ${data?.account.balance ?? "0.00"}`} detail="Available for orders" accent="green" />
              <Metric label="All orders" value={String(data?.stats.orderCount ?? 0)} detail="Wallet and storefront orders" accent="blue" />
              <Metric label="Available earnings" value={`GH₵ ${data?.stats.availableEarnings ?? "0.00"}`} detail={`Minimum payout GH₵ ${data?.stats.minimumWithdrawal ?? "1.00"}`} accent="purple" />
              <Metric label="Catalog items" value={String(data?.stats.productCount ?? 0)} detail="Available products" accent="orange" />
            </div>
            <section className="dashboard-panel">
              <PanelTitle title="Recent orders" detail="Wallet and storefront activity" action={<button onClick={() => setTab("orders")}>View history</button>} />
              <PartnerOrderTable orders={data?.orders.slice(0, 8) ?? []} />
            </section>
          </div>
        )}

        {tab === "place" && (
          <div className="dashboard-grid-wide">
            <section className="dashboard-panel">
              <PanelTitle title="Choose a bundle" detail="Tier pricing has been applied" />
              <div className="partner-network-tabs">
                {networks.map((item) => <button key={item.id} type="button" className={network === item.id ? "active" : ""} onClick={() => { setNetwork(item.id); setProductCode(""); }}>{item.name}</button>)}
              </div>
              <div className="partner-product-grid">
                {products.map((item) => (
                  <button type="button" key={item.code} className={productCode === item.code ? "selected" : ""} onClick={() => setProductCode(item.code)}>
                    <span>{item.dataAmount ?? item.name}</span><strong>GH₵ {item.price}</strong><small>{item.code}</small>
                  </button>
                ))}
              </div>
            </section>
            <section className="dashboard-panel">
              <PanelTitle title="Order details" detail="Customer-entered details are final" />
              <form className="dashboard-form" onSubmit={placeOrder}>
                <label>Selected bundle<input value={selectedProduct ? `${selectedProduct.name} · GH₵ ${selectedProduct.price}` : "Choose a bundle"} readOnly /></label>
                <label>Recipient phone number<input value={recipient} onChange={(event) => setRecipient(event.target.value.replace(/[\s()-]/g, ""))} placeholder="0240000000" required /></label>
                <div className="policy-box p-3 text-xs leading-5">This submission is non-refundable once submitted. Verify the network and recipient number before payment.</div>
                <button className="dashboard-primary" disabled={!selectedProduct || !recipient || busy}>{busy ? "Creating order…" : "Place wallet order"}</button>
              </form>
            </section>
          </div>
        )}

        {tab === "bulk" && (
          <div className="dashboard-grid-wide">
            <section className="dashboard-panel">
              <PanelTitle title="Bulk data orders" detail="Submit up to 100 recipients for one data bundle in a single wallet-reserved batch" />
              <form className="dashboard-form partner-bulk-form" onSubmit={submitBulkOrders}>
                <label>Data bundle
                  <select value={bulkProductCode} onChange={(event) => {
                    setBulkProductCode(event.target.value);
                    setBulkIdempotencyKey("");
                    setBulkBatchRef("");
                    setBulkResults([]);
                    setBulkAcknowledged(false);
                  }}>
                    <option value="">Choose a data bundle</option>
                    {bulkProducts.map((item) => <option key={item.code} value={item.code}>{item.networkName} · {item.dataAmount ?? item.name} · GH₵ {item.price}</option>)}
                  </select>
                </label>
                <label>Upload a CSV (recipient number in the first column)
                  <input type="file" accept=".csv,text/csv" onClick={(event) => { event.currentTarget.value = ""; }} onChange={(event) => void loadBulkFile(event.target.files?.[0])} />
                </label>
                <label>Recipient numbers, one per line or CSV row
                  <textarea
                    value={bulkRecipients}
                    onChange={(event) => {
                      setBulkRecipients(event.target.value);
                      setBulkIdempotencyKey("");
                      setBulkBatchRef("");
                      setBulkResults([]);
                      setBulkAcknowledged(false);
                    }}
                    placeholder={"0240000000\n0550000000"}
                    required
                  />
                </label>
                <div className="policy-box p-3 text-xs leading-5">
                  Review each recipient before submitting. Once submitted, orders are non-refundable. {selectedBulkProduct?.networkName === "MTN" ? "MTN recipient eligibility is checked before any wallet debit." : "Every row is charged at the current agent tier price."}
                </div>
                <label className="dashboard-check">
                  <input type="checkbox" checked={bulkAcknowledged} onChange={(event) => setBulkAcknowledged(event.target.checked)} />
                  I confirm these customer-entered numbers and accept the non-refundable policy.
                </label>
                <p className="dashboard-help">{bulkPhoneCount} recipients · Estimated wallet debit: GH₵ {bulkTotal}. Maximum 100 per batch.</p>
                <button className="dashboard-primary" disabled={busy || !selectedBulkProduct || !bulkPhoneCount || bulkPhoneCount > 100 || !bulkAcknowledged}>
                  {busy ? "Submitting batch…" : `Submit ${bulkPhoneCount} orders`}
                </button>
                {bulkIdempotencyKey && <small>Retrying this unchanged batch is safe; its idempotency key is retained.</small>}
              </form>
            </section>
            <section className="dashboard-panel">
              <PanelTitle title={bulkBatchRef ? `Batch ${bulkBatchRef}` : "Batch results"} detail={bulkResults.length ? `${bulkResults.length} individual orders` : "Each recipient receives a separate order reference and status"} />
              {bulkResults.length ? (
                <div className="bulk-order-results">
                  {bulkResults.map((item) => (
                    <div className="bulk-order-result" key={item.ref}>
                      <strong>{item.ref}</strong>
                      <span className="status">{item.status.replaceAll("_", " ")}</span>
                      <small>{item.recipientMsisdn} · {item.productCode} · GH₵ {item.price}</small>
                    </div>
                  ))}
                </div>
              ) : <div className="dashboard-empty">No batch submitted yet.</div>}
              {bulkBatchRef && <button className="dashboard-primary" type="button" onClick={() => {
                setBulkIdempotencyKey("");
                setBulkBatchRef("");
                setBulkResults([]);
                setBulkRecipients("");
                setBulkAcknowledged(false);
              }}>Start another batch</button>}
            </section>
          </div>
        )}

        {tab === "orders" && (
          <section className="dashboard-panel"><PanelTitle title="Order history" detail={`${data?.orders.length ?? 0} orders`} /><PartnerOrderTable orders={data?.orders ?? []} /></section>
        )}

        {tab === "wallet" && (
          <div className="dashboard-stack">
            <div className="dashboard-grid-wide">
              <section className="dashboard-panel"><PanelTitle title="Prepaid wallet" detail="Available for reseller orders" /><div className="partner-balance">GH₵ {data?.account.balance ?? "0.00"}</div></section>
              <section className="dashboard-panel"><PanelTitle title="Store earnings" detail="Available after completed withdrawals and fees" /><div className="partner-balance">GH₵ {data?.stats.availableEarnings ?? "0.00"}</div><p className="dashboard-help">Total earned: GH₵ {data?.stats.earnings ?? "0.00"} · Minimum withdrawal: GH₵ {data?.stats.minimumWithdrawal ?? "1.00"}</p></section>
            </div>
            <div className="dashboard-grid-wide">
              <section className="dashboard-panel">
                <PanelTitle title="Request a withdrawal" detail="Moolre mobile money payout; operations approval required" />
                <form className="dashboard-form" onSubmit={requestWithdrawal}>
                  <label>Amount (GHS)<input type="number" min={data?.stats.minimumWithdrawal ?? "1"} max={data?.stats.availableEarnings ?? "0"} step="0.01" value={withdrawal.amount} onChange={(event) => setWithdrawal({ ...withdrawal, amount: event.target.value })} required /></label>
                  <label>Mobile money network<select value={withdrawal.channel} onChange={(event) => { setWithdrawal({ ...withdrawal, channel: event.target.value, receiver: "" }); setVerifiedRecipientName(""); }}><option value="MTN">MTN</option><option value="TELECEL">Telecel</option><option value="AT">AirtelTigo</option></select></label>
                  <label>Recipient mobile number<input value={withdrawal.receiver} onChange={(event) => { setWithdrawal({ ...withdrawal, receiver: event.target.value.replace(/[\s()-]/g, "") }); setVerifiedRecipientName(""); }} placeholder="0240000000" inputMode="tel" required /></label>
                  {verifiedRecipientName && <div className="policy-box p-3 text-xs leading-5"><strong>Verified account holder:</strong> {verifiedRecipientName}. By submitting, you confirm this is your account.</div>}
                  <p className="dashboard-help">Moolre’s actual transfer fee is recorded after payout and deducted from your earnings.</p>
                  <button className="dashboard-primary" disabled={busy || Number(withdrawal.amount) > Number(data?.stats.availableEarnings ?? 0)}>{busy ? "Submitting…" : verifiedRecipientName ? "Confirm and request withdrawal" : "Verify recipient"}</button>
                </form>
              </section>
              <section className="dashboard-panel">
                <PanelTitle title="Withdrawal history" detail="Status and settlement amounts" />
                <div className="ledger-list">{data?.withdrawals.map((item) => <div key={item.id}>
                  <span className="debit">−GH₵ {item.amount}</span>
                  <div><strong>{item.status.replaceAll("_", " ")} · {item.channel} · {item.receiver}</strong><small>{item.receiverName} · Fee GH₵ {item.fee} · {new Date(item.createdAt).toLocaleString()}{item.failureReason ? ` · ${item.failureReason}` : ""}</small></div>
                </div>)}
                {!data?.withdrawals.length && <div className="dashboard-empty">No withdrawal requests yet.</div>}</div>
              </section>
            </div>
            <section className="dashboard-panel"><PanelTitle title="Prepaid wallet ledger" detail="Immutable transaction history" /><div className="ledger-list">{data?.ledger.map((entry) => <div key={entry.id}><span className={Number(entry.amount) >= 0 ? "credit" : "debit"}>{entry.amount.startsWith("-") ? "" : "+"}GH₵ {entry.amount}</span><div><strong>{entry.kind.replaceAll("_", " ")}</strong><small>{entry.reference} · {new Date(entry.createdAt).toLocaleString()}</small></div></div>)}</div></section>
          </div>
        )}

        {tab === "store" && (
          <div className="dashboard-stack">
            <section className="dashboard-panel">
              <PanelTitle title="Your public storefront" detail="Share this link with customers; edits take effect immediately" />
              <form className="dashboard-form store-profile-form" onSubmit={saveStore}>
                <label>Store name<input value={storeProfile.storeName} onChange={(event) => setStoreProfile({ ...storeProfile, storeName: event.target.value })} maxLength={80} required /></label>
                <label>Username / store link<input value={storeProfile.storeSlug} onChange={(event) => { setStoreLinkCopied(false); setStoreProfile({ ...storeProfile, storeSlug: event.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "") }); }} maxLength={30} required /><small>Your username is also your public store address and login name.</small></label>
                <label>Storefront WhatsApp number<input type="tel" value={storeProfile.whatsappNumber} onChange={(event) => setStoreProfile({ ...storeProfile, whatsappNumber: event.target.value })} placeholder="+233 24 123 4567" maxLength={40} autoComplete="tel" /><small>Optional. Customers on your public storefront will contact this number instead of general support.</small></label>
                <div className="storefront-link-actions">
                  <a className="store-preview-link" href={`/store/${encodeURIComponent(storeProfile.storeSlug)}`} target="_blank" rel="noreferrer">Preview /store/{storeProfile.storeSlug}</a>
                  <button type="button" className="store-copy-link-button" disabled={!storeProfile.storeSlug} onClick={() => void copyStoreLink()}>{storeLinkCopied ? "Copied" : "Copy storefront link"}</button>
                  {storeLinkCopied && <span role="status">Link copied</span>}
                </div>
                <div className="policy-box p-3 text-xs leading-5">Your public prices must be at least the admin-set agent price. Customers pay through Moolre; earnings are credited only after successful delivery and can be requested for withdrawal from your wallet.</div>
                <div><button className="dashboard-primary" disabled={busy}>{busy ? "Saving…" : "Save storefront and prices"}</button></div>
              </form>
            </section>
            <section className="dashboard-panel">
              <PanelTitle title="Set customer prices" detail="Admin agent price is your minimum cost; the difference is your earning" />
              <div className="store-price-list">
                {storeProducts.map((item) => {
                  const profit = Number(item.price) - Number(item.basePrice);
                  const validProfit = Number.isFinite(profit) && profit >= 0;
                  return (
                    <div className="store-price-row" key={item.code}>
                      <span className="store-price-product"><strong>{item.network} · {item.dataAmount ?? item.name}</strong><small>{item.code}</small></span>
                      <span className="store-price-reference"><small>Admin agent price</small><strong>GH₵ {item.basePrice}</strong></span>
                      <div className="store-price-control">
                        <label className="store-custom-price">
                          <span>Your customer price</span>
                          <span className="store-price-input"><span>GH₵</span><input aria-label={`${item.network} ${item.dataAmount ?? item.name} customer price`} type="number" min={item.basePrice} step="0.01" value={item.price} onChange={(event) => setStoreProducts((items) => items.map((product) => product.code === item.code ? { ...product, price: event.target.value } : product))} /></span>
                        </label>
                        <small className={validProfit ? "store-profit-notice" : "store-profit-notice warning"}>
                          {validProfit ? `Estimated profit per delivered order: GH₵ ${profit.toFixed(2)}` : `Set your price to at least GH₵ ${item.basePrice}.`}
                        </small>
                      </div>
                    </div>
                  );
                })}
                {!storeProducts.length && <div className="dashboard-empty">No active catalog products are available.</div>}
              </div>
              <div className="store-earnings-list">
                <PanelTitle title="Recent delivered earnings" detail={`Available for withdrawal: GH₵ ${data?.stats.availableEarnings ?? "0.00"}`} />
                {data?.earnings.map((earning) => <div key={earning.id}><span>GH₵ {earning.amount}</span><small>{earning.orderRef} · {new Date(earning.createdAt).toLocaleString()}</small></div>)}
                {!data?.earnings.length && <div className="dashboard-empty">Store earnings appear after customer orders are delivered.</div>}
              </div>
            </section>
          </div>
        )}

        {tab === "api" && (
          <div className="dashboard-stack">
          <section className="dashboard-panel">
            <PanelTitle title="Create an API key" detail="Keys are private credentials; the secret is shown only once" />
            <form className="dashboard-form api-create-form" onSubmit={createApiKey}>
              <label>Key name<input value={newKeyName} onChange={(event) => setNewKeyName(event.target.value)} minLength={2} maxLength={80} required placeholder="My ordering integration" /></label>
              <fieldset><legend>Permissions</legend>{[
                ["catalog:read", "Read catalog"], ["orders:create", "Create wallet orders"],
                ["orders:read", "Read orders"], ["wallet:read", "Read wallet balance"],
                ["webhooks:manage", "Manage webhooks"],
              ].map(([scope, label]) => <label key={scope}><input type="checkbox" checked={newKeyScopes.includes(scope)} onChange={(event) => setNewKeyScopes((current) => event.target.checked ? [...current, scope] : current.filter((item) => item !== scope))} />{label}</label>)}</fieldset>
              <button className="dashboard-primary" disabled={busy || !newKeyScopes.length}>{busy ? "Creating…" : "Create API key"}</button>
            </form>
            {issuedToken && <div className="issued-token-panel"><strong>Copy this key now</strong><code>{issuedToken}</code><button type="button" onClick={() => void navigator.clipboard.writeText(issuedToken)}>Copy key</button></div>}
          </section>
          <section className="dashboard-panel">
            <PanelTitle title="Active API keys" detail="Revoke a key immediately if it may have been exposed" />
            <div className="api-key-list">
              {data?.apiKeys.map((key) => (
                <div key={key.id}><span className="partner-avatar">API</span><div><strong>{key.name}</strong><small>{key.prefix}… · {key.scopes.join(", ")}</small></div><b>{key.lastUsedAt ? `Used ${new Date(key.lastUsedAt).toLocaleString()}` : "Never used"}</b><button type="button" disabled={busy} onClick={() => void revokeApiKey(key.id)}>Revoke</button></div>
              ))}
              {!data?.apiKeys.length && <div className="dashboard-empty">No active API keys.</div>}
            </div>
            <div className="dashboard-form"><a className="dashboard-primary" href="/docs">Open API documentation</a></div>
          </section>
          </div>
        )}
        </main>
      </div>
    </div>
  );
}

function Metric({ label, value, detail, accent }: { label: string; value: string; detail: string; accent: string }) {
  return <div className={`metric-card ${accent}`}><span>{label}</span><strong>{value}</strong><small>{detail}</small></div>;
}
function PanelTitle({ title, detail, action }: { title: string; detail: string; action?: ReactNode }) {
  return <div className="panel-title"><div><h2>{title}</h2><p>{detail}</p></div>{action}</div>;
}
function PartnerOrderTable({ orders }: { orders: Array<{ ref: string; status: string; recipient: string; amount: string; network: string; product: string; createdAt: string }> }) {
  return (
    <div className="dashboard-table-wrap"><table className="dashboard-table"><thead><tr><th>Reference</th><th>Product</th><th>Recipient</th><th>Amount</th><th>Status</th><th /></tr></thead><tbody>
      {orders.map((order) => <tr key={order.ref}><td><strong>{order.ref}</strong><small>{new Date(order.createdAt).toLocaleString()}</small></td><td><strong>{order.network}</strong><small>{order.product}</small></td><td>{order.recipient}</td><td><strong>GH₵ {order.amount}</strong></td><td><span className={`order-status ${order.status}`}>{order.status.replaceAll("_", " ")}</span></td><td><a href={`/orders/${encodeURIComponent(order.ref)}`}>Open</a></td></tr>)}
      {!orders.length && <tr><td colSpan={6}><div className="dashboard-empty">No wallet orders yet.</div></td></tr>}
    </tbody></table></div>
  );
}
