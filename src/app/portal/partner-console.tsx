"use client";

import { useCallback, useEffect, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { ThemeToggle } from "@/app/theme-provider";

type Tab = "overview" | "place" | "orders" | "wallet" | "api";
type Overview = {
  account: { id: string; name: string | null; email: string; role: string; balance: string };
  stats: { orderCount: number; spend: string; productCount: number };
  orders: Array<{ ref: string; status: string; recipient: string; amount: string; network: string; product: string; createdAt: string }>;
  ledger: Array<{ id: string; amount: string; kind: string; reference: string; description: string; createdAt: string }>;
  apiKeys: Array<{ id: string; name: string; prefix: string; scopes: string[]; lastUsedAt: string | null; createdAt: string }>;
};
type CatalogProduct = { code: string; name: string; kind: string; dataAmount: string | null; price: string };
type Network = { id: string; name: string; products: CatalogProduct[] };

export function PartnerConsole() {
  const [tab, setTab] = useState<Tab>("overview");
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [data, setData] = useState<Overview | null>(null);
  const [networks, setNetworks] = useState<Network[]>([]);
  const [network, setNetwork] = useState("");
  const [productCode, setProductCode] = useState("");
  const [recipient, setRecipient] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    const [overviewResponse, catalogResponse] = await Promise.all([
      fetch("/api/portal/overview"),
      fetch("/api/portal/catalog"),
    ]);
    if (!overviewResponse.ok || !catalogResponse.ok) throw new Error("Could not load the partner dashboard.");
    const [overview, catalog] = await Promise.all([overviewResponse.json(), catalogResponse.json()]);
    setData(overview);
    setNetworks(catalog.networks);
    setNetwork((current) => current || catalog.networks[0]?.id || "");
  }, []);

  useEffect(() => {
    void refresh().catch((error: unknown) => setMessage(error instanceof Error ? error.message : "Could not load dashboard."));
  }, [refresh]);

  const currentNetwork = networks.find((item) => item.id === network);
  const products = currentNetwork?.products.filter((item) => item.kind === "data") ?? [];
  const selectedProduct = products.find((item) => item.code === productCode);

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

  async function signOut() {
    await fetch("/api/auth/logout", { method: "POST" });
    window.location.assign("/");
  }

  const tabs: Array<[Tab, string, string]> = [
    ["overview", "Overview", "▦"], ["place", "Place order", "+"], ["orders", "Order history", "◎"],
    ["wallet", "Wallet", "₵"], ["api", "API access", "⌁"],
  ];

  return (
    <div className="partner-layout">
      <aside className="partner-sidebar">
        <div className="admin-sidebar-brand"><span className="brand-mark">D</span><strong>Duys Partner</strong></div>
        <section className="partner-sidebar-wallet">
          <span>WALLET BALANCE</span>
          <strong>GH₵ {data?.account.balance ?? "0.00"}</strong>
          <button type="button" onClick={() => setTab("wallet")}>View ledger <span aria-hidden="true">→</span></button>
        </section>
        <nav className={`admin-nav ${mobileNavOpen ? "mobile-open" : ""}`}>
          {tabs.map(([id, label, icon]) => <button type="button" key={id} className={tab === id ? "active" : ""} onClick={() => { setTab(id); setMobileNavOpen(false); }}><span>{icon}</span>{label}</button>)}
        </nav>
        <div className="partner-sidebar-status"><i /> Partner account<br /><small>Tier pricing enabled</small></div>
        <button className="admin-back" onClick={() => void signOut()}>Sign out</button>
      </aside>
      <section className="partner-main">
        <header className="partner-header">
          <div className="partner-header-copy">
            <p>{tab === "overview" ? "YOUR PARTNER WORKSPACE" : "PARTNER WORKSPACE"}</p>
            <h1>{tab === "overview" ? `Welcome back, ${data?.account.name ?? "Partner"}!` : tabs.find(([id]) => id === tab)?.[1]}</h1>
            <span className="partner-header-meta">{tab === "overview" ? "Manage orders, wallet activity, and your business in one place." : "Secure partner tools and tier pricing."}</span>
          </div>
          <div className="partner-header-actions">
            <ThemeToggle />
            <button
              type="button"
              className="dashboard-menu-toggle"
              aria-label={mobileNavOpen ? "Close menu" : "Open menu"}
              aria-expanded={mobileNavOpen}
              onClick={() => setMobileNavOpen((open) => !open)}
            >
              <span /><span /><span />
            </button>
            <div className="partner-header-balance"><span>WALLET BALANCE</span><strong>GH₵ {data?.account.balance ?? "0.00"}</strong></div>
            <button type="button" onClick={() => setTab("wallet")}>View wallet</button>
            <button type="button" onClick={() => setTab("orders")}>Track orders</button>
            <div className="partner-user"><span>{data?.account.name?.slice(0, 2).toUpperCase() ?? "P"}</span><div><strong>{data?.account.name ?? data?.account.email}</strong><small>{data?.account.role}</small></div></div>
          </div>
        </header>
        {message && <div className="dashboard-alert"><span>{message}</span><button onClick={() => setMessage("")}>×</button></div>}

        {tab === "overview" && (
          <div className="dashboard-stack">
            <div className="metric-grid">
              <Metric label="Wallet balance" value={`GH₵ ${data?.account.balance ?? "0.00"}`} detail="Available for orders" accent="green" />
              <Metric label="All orders" value={String(data?.stats.orderCount ?? 0)} detail="Wallet-funded orders" accent="blue" />
              <Metric label="Total spend" value={`GH₵ ${data?.stats.spend ?? "0.00"}`} detail="Order value" accent="purple" />
              <Metric label="Catalog items" value={String(data?.stats.productCount ?? 0)} detail="Available products" accent="orange" />
            </div>
            <section className="dashboard-panel">
              <PanelTitle title="Recent orders" detail="Latest wallet purchases" action={<button onClick={() => setTab("orders")}>View history</button>} />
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

        {tab === "orders" && (
          <section className="dashboard-panel"><PanelTitle title="Order history" detail={`${data?.orders.length ?? 0} orders`} /><PartnerOrderTable orders={data?.orders ?? []} /></section>
        )}

        {tab === "wallet" && (
          <div className="dashboard-grid-wide">
            <section className="dashboard-panel"><PanelTitle title="Ledger balance" detail="Immutable transaction history" /><div className="partner-balance">GH₵ {data?.account.balance ?? "0.00"}</div></section>
            <section className="dashboard-panel"><PanelTitle title="Ledger entries" detail="Credits, debits and adjustments" /><div className="ledger-list">{data?.ledger.map((entry) => <div key={entry.id}><span className={Number(entry.amount) >= 0 ? "credit" : "debit"}>{entry.amount.startsWith("-") ? "" : "+"}GH₵ {entry.amount}</span><div><strong>{entry.kind.replaceAll("_", " ")}</strong><small>{entry.reference} · {new Date(entry.createdAt).toLocaleString()}</small></div></div>)}</div></section>
          </div>
        )}

        {tab === "api" && (
          <section className="dashboard-panel">
            <PanelTitle title="API access" detail="Keys are issued and managed by operations" />
            <div className="api-key-list">
              {data?.apiKeys.map((key) => (
                <div key={key.id}><span className="partner-avatar">API</span><div><strong>{key.name}</strong><small>{key.prefix}… · {key.scopes.join(", ")}</small></div><b>{key.lastUsedAt ? `Used ${new Date(key.lastUsedAt).toLocaleString()}` : "Never used"}</b></div>
              ))}
              {!data?.apiKeys.length && <div className="dashboard-empty">No active API keys.</div>}
            </div>
            <div className="dashboard-form"><a className="dashboard-primary" href="/docs">Open API documentation</a></div>
          </section>
        )}
      </section>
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
