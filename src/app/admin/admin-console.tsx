"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import type { ReactNode } from "react";
import { ThemeToggle } from "@/app/theme-provider";
import { PasswordInput } from "@/app/password-input";
import { MIN_PASSWORD_LENGTH } from "@/lib/password-policy";
import { BrandLogo } from "@/app/brand-logo";
import { Icon } from "@/app/ui-icon";
import type { IconName } from "@/app/ui-icon";

type Tab = "overview" | "orders" | "catalog" | "partners" | "wallet" | "settlements" | "system";
type AdminData = {
  counts: { pendingPayment: number; dispatchReview: number; deadLetters: number; paid: number; dispatching: number; delivered: number; cancelled: number; partners: number; apiKeys: number };
  revenue: string;
  orderCount: number;
  gigzhubBalance:
    | { status: "available"; amount: string; currency: string; timestamp: string; threshold: string; lowBalance: boolean; stale: boolean; message?: string }
    | { status: "unavailable" | "error"; message: string; threshold: string };
  orders: Array<{ ref: string; status: string; price: string; createdAt: string; recipientMsisdn: string | null; product: { name: string; network: { name: string } } }>;
  providerEvents: Array<{ provider: string; eventId: string; eventType: string; orderRef: string | null; createdAt: string }>;
};
type Product = { code: string; name: string; kind: string; networkId: string; network: string; dataAmount: string | null; active: boolean; retailPrice: string; providerProductCode: string | null; tiers: Record<string, string> };
type GigzhubOffer = { name: string; isp: string; type: string; description: string | null; offerSlug: string; volumes: number[] };
type User = { id: string; email: string; name: string | null; role: string; walletBalance: string };
type Network = { id: string; name: string };
type ApiKey = { id: string; name: string; prefix: string; scopes: string[]; active: boolean; lastUsedAt: string | null; createdAt: string };
type Withdrawal = {
  id: string;
  reseller: { id: string; name: string | null; email: string; storeSlug: string | null };
  amount: string;
  fee: string;
  channel: string;
  receiver: string;
  receiverName: string;
  status: string;
  externalRef: string | null;
  transactionId: string | null;
  failureReason: string | null;
  createdAt: string;
};

const tabs: Array<{ id: Tab; label: string; icon: IconName }> = [
  { id: "overview", label: "Overview", icon: "grid" },
  { id: "orders", label: "Orders", icon: "orders" },
  { id: "catalog", label: "Catalog & pricing", icon: "catalog" },
  { id: "partners", label: "Partners & API", icon: "partners" },
  { id: "wallet", label: "Wallet ledger", icon: "wallet" },
  { id: "settlements", label: "Settlements", icon: "settlements" },
  { id: "system", label: "System & support", icon: "settings" },
];

function matchingGigzhubOffers(product: Product, offers: GigzhubOffer[]): GigzhubOffer[] {
  const volumeMatch = product.dataAmount?.trim().match(/^(\d+(?:\.\d+)?)\s*GB$/i);
  if (product.kind !== "data" || !volumeMatch) return [];
  const volume = Number(volumeMatch[1]);
  const normalize = (value: string) => {
    const normalized = value.toLowerCase().replace(/[^a-z0-9]/g, "");
    return normalized === "at" ? "airteltigo" : normalized;
  };
  return offers.filter((offer) =>
    normalize(offer.isp) === normalize(product.network) &&
    offer.type.toLowerCase().includes("data") &&
    offer.volumes.includes(volume),
  );
}

export function AdminConsole() {
  const [tab, setTab] = useState<Tab>("overview");
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [data, setData] = useState<AdminData | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [gigzhubOffers, setGigzhubOffers] = useState<GigzhubOffer[]>([]);
  const [gigzhubCatalogSyncedAt, setGigzhubCatalogSyncedAt] = useState<string | null>(null);
  const [lowBalanceThreshold, setLowBalanceThreshold] = useState("50.00");
  const [priceDrafts, setPriceDrafts] = useState<Record<string, Record<string, string>>>({});
  const [users, setUsers] = useState<User[]>([]);
  const [networks, setNetworks] = useState<Network[]>([]);
  const [apiKeys, setApiKeys] = useState<ApiKey[]>([]);
  const [withdrawals, setWithdrawals] = useState<Withdrawal[]>([]);
  const [minimumWithdrawal, setMinimumWithdrawal] = useState("1.00");
  const [whatsappSupportNumber, setWhatsappSupportNumber] = useState("");
  const [withdrawalReason, setWithdrawalReason] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [statusFilter, setStatusFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [userId, setUserId] = useState("");
  const [amount, setAmount] = useState("");
  const [reference, setReference] = useState("");
  const [reason, setReason] = useState("");
  const [newUser, setNewUser] = useState({ email: "", name: "", password: "", role: "agent" });
  const [newKey, setNewKey] = useState({ userId: "", name: "", scopes: ["catalog:read", "orders:create", "orders:read", "wallet:read"] });
  const [issuedToken, setIssuedToken] = useState("");
  const [newProduct, setNewProduct] = useState({ networkId: "", code: "", name: "", kind: "data", dataAmount: "", retailPrice: "" });

  const refresh = useCallback(async () => {
    const responses = await Promise.all([
      fetch("/api/admin/overview"),
      fetch("/api/admin/catalog/products"),
      fetch("/api/admin/catalog/gigzhub"),
      fetch("/api/admin/users"),
      fetch("/api/admin/catalog/networks"),
      fetch("/api/admin/api-keys"),
      fetch("/api/admin/withdrawals"),
      fetch("/api/admin/settings"),
    ]);
    if (responses.some((response) => !response.ok)) throw new Error("Could not load the admin dashboard.");
    const [overview, catalog, gigzhubCatalog, accounts, carrierNetworks, keys, settlementData, settings] = await Promise.all(responses.map((response) => response.json()));
    setData(overview);
    setProducts(catalog);
    setGigzhubOffers(gigzhubCatalog.offers);
    setGigzhubCatalogSyncedAt(gigzhubCatalog.syncedAt);
    setLowBalanceThreshold(gigzhubCatalog.lowBalanceThreshold);
    setUsers(accounts);
    setNetworks(carrierNetworks);
    setApiKeys(keys);
    setWithdrawals(settlementData.withdrawals);
    setMinimumWithdrawal(settlementData.minimum);
    setWhatsappSupportNumber(settings.whatsappSupportNumber ?? "");
    setNewProduct((value) => ({ ...value, networkId: value.networkId || carrierNetworks[0]?.id || "" }));
  }, []);

  async function syncGigzhubCatalog() {
    setBusy(true);
    try {
      const response = await fetch("/api/admin/catalog/gigzhub", { method: "POST" });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      setMessage(`Gigzhub catalog synced: ${result.offers.length} offers; ${result.mappedProducts} products mapped.`);
      await refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not sync Gigzhub offers.");
    } finally {
      setBusy(false);
    }
  }

  async function saveGigzhubThreshold(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    try {
      const response = await fetch("/api/admin/catalog/gigzhub", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ lowBalanceThreshold: Number(lowBalanceThreshold) }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      setLowBalanceThreshold(result.lowBalanceThreshold);
      setMessage(`Gigzhub low-balance alert threshold set to GH₵ ${result.lowBalanceThreshold}.`);
      await refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not update the Gigzhub threshold.");
    } finally {
      setBusy(false);
    }
  }

  async function saveWithdrawalMinimum(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    try {
      const response = await fetch("/api/admin/withdrawals", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ minimum: minimumWithdrawal }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      setMinimumWithdrawal(result.minimum);
      setMessage(`Minimum withdrawal set to GH₵ ${result.minimum}.`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not update the minimum.");
    } finally {
      setBusy(false);
    }
  }

  async function saveWhatsappSupportNumber(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    try {
      const response = await fetch("/api/admin/settings", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ whatsappSupportNumber }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      setWhatsappSupportNumber(result.whatsappSupportNumber ?? "");
      setMessage(result.whatsappSupportNumber
        ? "General WhatsApp support number saved."
        : "General WhatsApp support number cleared.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not update the WhatsApp support number.");
    } finally {
      setBusy(false);
    }
  }

  async function processWithdrawal(withdrawal: Withdrawal, action: "approve" | "reject" | "check") {
    if (action === "approve" && !window.confirm(
      `Send GH₵ ${withdrawal.amount} to ${withdrawal.receiverName} (${withdrawal.channel}, ${withdrawal.receiver})? Moolre will deduct its actual fee from the reseller's earnings.`,
    )) return;
    if (action === "reject" && withdrawalReason.trim().length < 8) {
      setMessage("Enter a rejection reason of at least 8 characters.");
      return;
    }
    setBusy(true);
    try {
      const response = await fetch("/api/admin/withdrawals", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          withdrawalId: withdrawal.id,
          action,
          ...(action === "reject" ? { reason: withdrawalReason.trim() } : {}),
        }),
      });
      const result = await response.json();
      if (!response.ok && response.status !== 202) throw new Error(result.error);
      setMessage(result.message ?? `Withdrawal ${result.status}.`);
      setWithdrawalReason("");
      await refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not update the withdrawal.");
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    void refresh().catch((error: unknown) => setMessage(error instanceof Error ? error.message : "Could not load dashboard."));
  }, [refresh]);

  async function retryOrder(ref: string) {
    setBusy(true);
    try {
      const response = await fetch(`/api/admin/orders/${encodeURIComponent(ref)}/retry`, { method: "POST" });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      setMessage(`Retry queued for ${ref}.`);
      await refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Retry failed.");
    } finally {
      setBusy(false);
    }
  }

  async function adjustWallet(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    try {
      const response = await fetch("/api/admin/wallet/adjustments", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ userId, amount, reference, reason }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      setMessage(`Ledger entry recorded: ${result.reference}`);
      setAmount(""); setReference(""); setReason("");
      await refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Adjustment failed.");
    } finally {
      setBusy(false);
    }
  }

  async function createUser(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    try {
      const response = await fetch("/api/admin/users", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(newUser),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      setMessage(`Partner account created: ${result.email}`);
      setNewUser({ email: "", name: "", password: "", role: "agent" });
      await refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Account creation failed.");
    } finally {
      setBusy(false);
    }
  }

  async function createKey(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setIssuedToken("");
    try {
      const response = await fetch("/api/admin/api-keys", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(newKey),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      setIssuedToken(result.token);
      setMessage(`API key issued for ${result.prefix}. Copy it now.`);
      await refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "API key creation failed.");
    } finally {
      setBusy(false);
    }
  }

  async function createProduct(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    try {
      const response = await fetch("/api/admin/catalog/products", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          ...newProduct,
          retailPrice: Number(newProduct.retailPrice),
          ...(newProduct.kind === "afa" ? { afaFields: ["fullName", "ghanaCardNumber", "dateOfBirth", "region"] } : {}),
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      setMessage(`Catalog item created: ${result.code}`);
      setNewProduct((value) => ({ ...value, code: "", name: "", dataAmount: "", retailPrice: "" }));
      await refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Catalog item could not be created.");
    } finally {
      setBusy(false);
    }
  }

  async function updateProduct(product: Product, updates: Record<string, unknown>) {
    const response = await fetch(`/api/admin/catalog/products/${encodeURIComponent(product.code)}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(updates),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error);
    setMessage(`Updated ${product.code}.`);
    await refresh();
  }

  async function toggleProduct(product: Product) {
    await updateProduct(product, { active: !product.active });
  }

  async function revokeKey(id: string) {
    setBusy(true);
    try {
      const response = await fetch(`/api/admin/api-keys/${encodeURIComponent(id)}`, { method: "PATCH" });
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

  const filteredOrders = (data?.orders ?? []).filter((order) =>
    (statusFilter === "all" || order.status === statusFilter) &&
    (!search || `${order.ref} ${order.product.name} ${order.product.network.name}`.toLowerCase().includes(search.toLowerCase())),
  );

  return (
    <div className="admin-layout">
      <aside className="admin-sidebar">
        <div className="admin-sidebar-brand"><BrandLogo width={174} height={42} /></div>
        <nav className={`admin-nav ${mobileNavOpen ? "mobile-open" : ""}`} aria-label="Admin sections">
          {tabs.map((item) => (
            <button key={item.id} type="button" className={tab === item.id ? "active" : ""} onClick={() => { setTab(item.id); setMobileNavOpen(false); }}>
              <span><Icon name={item.icon} size={17} /></span>{item.label}
            </button>
          ))}
        </nav>
        <button className="admin-back" onClick={() => window.location.assign("/")}><Icon name="arrowLeft" size={16} /> Back to storefront</button>
      </aside>

      <section className="admin-main">
        <header className="admin-header">
          <div><p>Operations workspace</p><h1>{tabs.find((item) => item.id === tab)?.label}</h1></div>
          <div className="admin-header-actions">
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
            <button type="button" onClick={() => void refresh()} disabled={busy}>Refresh</button>
            <span className="admin-avatar">AD</span>
          </div>
        </header>

        {message && <div className="dashboard-alert" role="status"><span>{message}</span><button type="button" aria-label="Dismiss message" onClick={() => setMessage("")}><Icon name="close" size={16} /></button></div>}

        {tab === "overview" && (
          <div className="dashboard-stack">
            <div className="metric-grid">
              <Metric label="Total orders" value={String(data?.orderCount ?? 0)} detail="All-time" accent="green" />
              <Metric label="Order value" value={`GH₵ ${data?.revenue ?? "0.00"}`} detail="Gross recorded" accent="blue" />
              <Metric label="Delivered" value={String(data?.counts.delivered ?? 0)} detail="Successfully fulfilled" accent="purple" />
              <Metric label="Partners" value={String(data?.counts.partners ?? 0)} detail={`${data?.counts.apiKeys ?? 0} active API keys`} accent="orange" />
            </div>
            <section className="dashboard-panel admin-provider-balance">
              <PanelTitle title="Gigzhub balance" detail="Live provider account balance" action={<button type="button" onClick={() => void refresh()}>Refresh</button>} />
              {data?.gigzhubBalance.status === "available" ? (
                <div className="admin-provider-balance-value">
                  <strong>{data.gigzhubBalance.currency === "GHS" ? "GH₵" : data.gigzhubBalance.currency} {data.gigzhubBalance.amount}</strong>
                  <small>Updated {new Date(data.gigzhubBalance.timestamp).toLocaleString()}{data.gigzhubBalance.stale ? " · cached" : ""}</small>
                  {data.gigzhubBalance.lowBalance && (
                    <p className="policy-box">Low Gigzhub balance: GH₵ {data.gigzhubBalance.amount} is at or below your GH₵ {data.gigzhubBalance.threshold} alert threshold.</p>
                  )}
                  {data.gigzhubBalance.message && <small>{data.gigzhubBalance.message}</small>}
                </div>
              ) : (
                <p className="dashboard-help">{data?.gigzhubBalance.message ?? "Loading live Gigzhub balance…"} Alert threshold: GH₵ {data?.gigzhubBalance.threshold ?? "50.00"}.</p>
              )}
            </section>
            <div className="dashboard-grid-wide">
              <section className="dashboard-panel">
                <PanelTitle title="Fulfillment pipeline" detail="Current order workload" />
                <div className="pipeline">
                  <Pipeline label="Paid" value={data?.counts.paid ?? 0} />
                  <Pipeline label="Dispatching" value={data?.counts.dispatching ?? 0} />
                  <Pipeline label="Delivered" value={data?.counts.delivered ?? 0} />
                  <Pipeline label="Failed" value={data?.counts.dispatchReview ?? 0} />
                  <Pipeline label="Cancelled" value={data?.counts.cancelled ?? 0} />
                </div>
              </section>
              <section className="dashboard-panel">
                <PanelTitle title="Attention required" detail="Items that need operations review" />
                <div className="attention-list">
                  <Attention label="Awaiting payment" value={data?.counts.pendingPayment ?? 0} onClick={() => { setStatusFilter("pending_payment"); setTab("orders"); }} />
                  <Attention label="Failed dispatches" value={data?.counts.dispatchReview ?? 0} onClick={() => { setStatusFilter("failed_dispatch"); setTab("orders"); }} />
                  <Attention label="Dead-letter jobs" value={data?.counts.deadLetters ?? 0} onClick={() => setTab("system")} />
                </div>
              </section>
            </div>
            <section className="dashboard-panel">
              <PanelTitle title="Recent orders" detail="Latest website and partner activity" action={<button onClick={() => setTab("orders")}>View all</button>} />
              <OrderTable orders={(data?.orders ?? []).slice(0, 8)} busy={busy} onRetry={retryOrder} />
            </section>
          </div>
        )}

        {tab === "orders" && (
          <section className="dashboard-panel">
            <PanelTitle title="Order management" detail={`${filteredOrders.length} matching orders`} />
            <div className="dashboard-toolbar">
              <input className="dashboard-search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search reference, network or product" />
              <select className="dashboard-select" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
                <option value="all">All statuses</option>
                <option value="pending_payment">Pending payment</option>
                <option value="paid">Paid</option>
                <option value="wallet_reserved">Wallet reserved</option>
                <option value="dispatching">Dispatching</option>
                <option value="delivered">Delivered</option>
                <option value="failed_dispatch">Failed dispatch</option>
                <option value="cancelled">Cancelled</option>
              </select>
            </div>
            <OrderTable orders={filteredOrders} busy={busy} onRetry={retryOrder} />
          </section>
        )}

        {tab === "catalog" && (
          <div className="dashboard-grid-wide">
            <section className="dashboard-panel">
              <PanelTitle
                title="Products & tier pricing"
                detail={`${products.length} active and inactive catalog items`}
                action={<button type="button" onClick={() => void syncGigzhubCatalog()} disabled={busy}>Sync Gigzhub offers</button>}
              />
              <div className="provider-catalog-controls">
                <p>
                  {gigzhubOffers.length
                    ? `${gigzhubOffers.length} offers available${gigzhubCatalogSyncedAt ? ` · synced ${new Date(gigzhubCatalogSyncedAt).toLocaleString()}` : ""}.`
                    : "No Gigzhub offer snapshot yet. Sync to load current networks and volumes."}
                  {" "}Gigzhub publishes volumes, not wholesale prices; configured site prices remain authoritative.
                </p>
                <form className="dashboard-form" onSubmit={saveGigzhubThreshold}>
                  <label>Low-balance warning threshold (GHS)<input type="number" min="0" max="1000000" step="0.01" value={lowBalanceThreshold} onChange={(event) => setLowBalanceThreshold(event.target.value)} required /></label>
                  <button className="dashboard-primary" disabled={busy}>Save threshold</button>
                </form>
              </div>
              <div className="product-admin-list">
                {products.map((product) => {
                  const retailDraft = priceDrafts[product.code]?.retailPrice;
                  const agentDraft = priceDrafts[product.code]?.agent;
                  const retailPrice = Number(retailDraft?.trim() ? retailDraft : product.retailPrice);
                  const agentPrice = Number(agentDraft?.trim() ? agentDraft : product.tiers.agent ?? product.retailPrice);
                  const margin = retailPrice - agentPrice;
                  const availableOffers = matchingGigzhubOffers(product, gigzhubOffers);
                  const mappingAvailable = availableOffers.some((offer) => offer.offerSlug === product.providerProductCode);
                  return (
                    <div className="product-admin-row" key={product.code}>
                      <div><strong>{product.network} · {product.dataAmount ?? product.name}</strong><span>{product.code} · {product.kind}</span></div>
                      <div className="price-grid">
                        {(["retailPrice", "agent", "b2b"] as const).map((tier) => {
                          const savedPrice = tier === "retailPrice" ? product.retailPrice : product.tiers[tier] ?? "";
                          const value = priceDrafts[product.code]?.[tier] ?? savedPrice;
                          return (
                            <label key={tier}>
                              <span>{tier === "retailPrice" ? "Retail (live)" : tier}</span>
                              <input
                                value={value}
                                type="number"
                                min="0"
                                step="0.01"
                                onChange={(event) => setPriceDrafts((drafts) => ({
                                  ...drafts,
                                  [product.code]: { ...drafts[product.code], [tier]: event.target.value },
                                }))}
                                onBlur={(event) => {
                                  if (!event.currentTarget.value.trim()) return;
                                  const nextPrice = Number(event.currentTarget.value);
                                  const previousPrice = Number(savedPrice || product.retailPrice);
                                  if (!Number.isFinite(nextPrice) || nextPrice === previousPrice) return;
                                  void updateProduct(
                                    product,
                                    tier === "retailPrice" ? { retailPrice: nextPrice } : { tierPrices: { [tier]: nextPrice } },
                                  ).then(() => setPriceDrafts((drafts) => {
                                    const nextDrafts = { ...drafts };
                                    const productDraft = { ...nextDrafts[product.code] };
                                    delete productDraft[tier];
                                    if (Object.keys(productDraft).length) nextDrafts[product.code] = productDraft;
                                    else delete nextDrafts[product.code];
                                    return nextDrafts;
                                  })).catch((error: unknown) => setMessage(error instanceof Error ? error.message : "Price update failed."));
                                }}
                              />
                              {tier === "retailPrice" && (
                                <small className={margin >= 0 ? "price-profit-notice" : "price-profit-notice warning"}>
                                  {Number.isFinite(margin) ? `Margin vs agent price: GH₵ ${margin.toFixed(2)}` : "Set valid prices to calculate margin."}
                                </small>
                              )}
                            </label>
                          );
                        })}
                      </div>
                      {product.kind === "data" ? (
                        <label className="provider-offer-mapping">
                          <span>Gigzhub offer slug</span>
                          <select
                            value={product.providerProductCode ?? ""}
                            onChange={(event) => void updateProduct(product, { providerProductCode: event.target.value || null }).catch((error: unknown) => setMessage(error instanceof Error ? error.message : "Offer mapping failed."))}
                          >
                            <option value="">Unmapped</option>
                            {product.providerProductCode && !mappingAvailable && (
                              <option value={product.providerProductCode}>Current mapping unavailable · {product.providerProductCode}</option>
                            )}
                            {availableOffers.map((offer) => (
                              <option key={`${offer.offerSlug}:${offer.name}`} value={offer.offerSlug}>{offer.name} · {offer.offerSlug}</option>
                            ))}
                          </select>
                          <small className={product.providerProductCode && !mappingAvailable ? "price-profit-notice warning" : ""}>
                            {product.providerProductCode && mappingAvailable ? "Mapped for fulfillment" : product.providerProductCode ? "Mapping is not in the latest offer catalog" : "Map before accepting orders"}
                          </small>
                        </label>
                      ) : (
                        <span className="provider-offer-mapping"><span>Fulfillment</span><small>Uses the documented AFA registration endpoint</small></span>
                      )}
                      <button className={product.active ? "status-toggle active" : "status-toggle"} onClick={() => void toggleProduct(product)}>{product.active ? "Active" : "Inactive"}</button>
                    </div>
                  );
                })}
              </div>
            </section>
            <section className="dashboard-panel">
              <PanelTitle title="Add catalog item" detail="Server-side pricing remains authoritative" />
              <form className="dashboard-form" onSubmit={createProduct}>
                <label>Network<select value={newProduct.networkId} onChange={(event) => setNewProduct({ ...newProduct, networkId: event.target.value })}>{networks.map((network) => <option key={network.id} value={network.id}>{network.name}</option>)}</select></label>
                <label>Product code<input value={newProduct.code} onChange={(event) => setNewProduct({ ...newProduct, code: event.target.value.toUpperCase() })} placeholder="MTN-10GB" required /></label>
                <label>Display name<input value={newProduct.name} onChange={(event) => setNewProduct({ ...newProduct, name: event.target.value })} placeholder="10 GB" required /></label>
                <label>Type<select value={newProduct.kind} onChange={(event) => setNewProduct({ ...newProduct, kind: event.target.value })}><option value="data">Data bundle</option><option value="afa">AFA registration</option></select></label>
                {newProduct.kind === "data" && <label>Data amount<input value={newProduct.dataAmount} onChange={(event) => setNewProduct({ ...newProduct, dataAmount: event.target.value })} placeholder="10 GB" /></label>}
                <label>Retail price (GHS)<input type="number" min="0" step="0.01" value={newProduct.retailPrice} onChange={(event) => setNewProduct({ ...newProduct, retailPrice: event.target.value })} required /></label>
                <button className="dashboard-primary" disabled={busy}>Add catalog item</button>
              </form>
            </section>
          </div>
        )}

        {tab === "partners" && (
          <div className="dashboard-grid-wide">
            <section className="dashboard-panel">
              <PanelTitle title="Partner accounts" detail={`${users.filter((user) => user.role === "agent" || user.role === "b2b").length} reseller accounts`} />
              <div className="partner-list">
                {users.filter((user) => user.role === "agent" || user.role === "b2b").map((user) => (
                  <button key={user.id} type="button" onClick={() => setUserId(user.id)}>
                    <span className="partner-avatar">{(user.name ?? user.email).slice(0, 2).toUpperCase()}</span>
                    <span><strong>{user.name ?? user.email}</strong><small>{user.email} · {user.role}</small></span>
                    <b>GH₵ {user.walletBalance}</b>
                  </button>
                ))}
                {!users.some((user) => user.role === "agent" || user.role === "b2b") && <div className="dashboard-empty">No partner accounts yet.</div>}
              </div>
            </section>
            <div className="dashboard-stack">
              <section className="dashboard-panel">
                <PanelTitle title="Create partner" detail="Agent or B2B account" />
                <form className="dashboard-form" onSubmit={createUser}>
                  <label>Name<input value={newUser.name} onChange={(event) => setNewUser({ ...newUser, name: event.target.value })} required /></label>
                  <label>Email<input type="email" value={newUser.email} onChange={(event) => setNewUser({ ...newUser, email: event.target.value })} required /></label>
                  <label>Initial password<PasswordInput minLength={MIN_PASSWORD_LENGTH} maxLength={200} value={newUser.password} onChange={(event) => setNewUser({ ...newUser, password: event.target.value })} required /></label>
                  <label>Role<select value={newUser.role} onChange={(event) => setNewUser({ ...newUser, role: event.target.value })}><option value="agent">Agent</option><option value="b2b">B2B</option></select></label>
                  <button className="dashboard-primary" disabled={busy}>Create account</button>
                </form>
              </section>
              <section className="dashboard-panel">
                <PanelTitle title="Issue API key" detail="The secret is shown once" />
                <form className="dashboard-form" onSubmit={createKey}>
                  <label>Partner account<select value={newKey.userId} onChange={(event) => setNewKey({ ...newKey, userId: event.target.value })} required><option value="">Select partner</option>{users.filter((user) => user.role === "agent" || user.role === "b2b").map((user) => <option value={user.id} key={user.id}>{user.email}</option>)}</select></label>
                  <label>Key name<input value={newKey.name} onChange={(event) => setNewKey({ ...newKey, name: event.target.value })} placeholder="Production API" required /></label>
                  <label className="dashboard-check"><input type="checkbox" checked={newKey.scopes.includes("webhooks:manage")} onChange={(event) => setNewKey({ ...newKey, scopes: event.target.checked ? [...newKey.scopes, "webhooks:manage"] : newKey.scopes.filter((scope) => scope !== "webhooks:manage") })} />Allow webhook management</label>
                  <button className="dashboard-primary" disabled={busy}>Issue API key</button>
                  {issuedToken && <textarea className="issued-token" readOnly value={issuedToken} />}
                </form>
              </section>
              <section className="dashboard-panel">
                <PanelTitle title="Active API keys" detail={`${apiKeys.filter((key) => key.active).length} keys`} />
                <div className="admin-key-list">
                  {apiKeys.filter((key) => key.active).map((key) => (
                    <div key={key.id}>
                      <span><strong>{key.name}</strong><small>{key.prefix}… · {key.scopes.join(", ")}</small></span>
                      <button type="button" disabled={busy} onClick={() => void revokeKey(key.id)}>Revoke</button>
                    </div>
                  ))}
                  {!apiKeys.some((key) => key.active) && <div className="dashboard-empty">No active API keys.</div>}
                </div>
              </section>
            </div>
          </div>
        )}

        {tab === "wallet" && (
          <div className="dashboard-grid-wide">
            <section className="dashboard-panel">
              <PanelTitle title="Partner wallets" detail="Balances are derived from append-only ledger entries" />
              <div className="partner-list">
                {users.filter((user) => user.role === "agent" || user.role === "b2b").map((user) => (
                  <button key={user.id} type="button" className={userId === user.id ? "selected" : ""} onClick={() => setUserId(user.id)}>
                    <span className="partner-avatar">{(user.name ?? user.email).slice(0, 2).toUpperCase()}</span>
                    <span><strong>{user.name ?? user.email}</strong><small>{user.id}</small></span>
                    <b>GH₵ {user.walletBalance}</b>
                  </button>
                ))}
              </div>
            </section>
            <section className="dashboard-panel">
              <PanelTitle title="Record manual adjustment" detail="Verified payment or provider exception only" />
              <form className="dashboard-form" onSubmit={adjustWallet}>
                <label>Account user ID<input value={userId} onChange={(event) => setUserId(event.target.value)} required /></label>
                <label>Amount (GHS)<input type="number" step="0.01" value={amount} onChange={(event) => setAmount(event.target.value)} required /></label>
                <label>Unique reference<input value={reference} onChange={(event) => setReference(event.target.value)} required /></label>
                <label>Verified reason<textarea value={reason} onChange={(event) => setReason(event.target.value)} minLength={8} required /></label>
                <button className="dashboard-primary" disabled={busy}>Record ledger entry</button>
              </form>
            </section>
          </div>
        )}

        {tab === "settlements" && (
          <div className="dashboard-stack">
            <section className="dashboard-panel">
              <PanelTitle title="Withdrawal policy" detail="Requests are reserved immediately and require operations approval" />
              <form className="dashboard-form" onSubmit={saveWithdrawalMinimum}>
                <label>Minimum withdrawal (GHS)<input type="number" min="0.01" step="0.01" value={minimumWithdrawal} onChange={(event) => setMinimumWithdrawal(event.target.value)} required /></label>
                <p className="dashboard-help">Moolre&apos;s actual payout fee is recorded after transfer and deducted from the reseller&apos;s earnings.</p>
                <button className="dashboard-primary" disabled={busy}>Save minimum</button>
              </form>
            </section>
            <section className="dashboard-panel">
              <PanelTitle title="Withdrawal requests" detail={`${withdrawals.length} recent requests`} />
              <div className="dashboard-table-wrap">
                <table className="dashboard-table">
                  <thead><tr><th>Partner</th><th>Destination</th><th>Amount / fee</th><th>Status</th><th>Requested</th><th>Actions</th></tr></thead>
                  <tbody>
                    {withdrawals.map((withdrawal) => <tr key={withdrawal.id}>
                      <td><strong>{withdrawal.reseller.name ?? withdrawal.reseller.email}</strong><small>{withdrawal.reseller.email}</small></td>
                      <td><strong>{withdrawal.receiverName}</strong><small>{withdrawal.channel} · {withdrawal.receiver}</small></td>
                      <td><strong>GH₵ {withdrawal.amount}</strong><small>Fee: GH₵ {withdrawal.fee}</small></td>
                      <td><span className={`order-status ${withdrawal.status}`}>{withdrawal.status}</span>{withdrawal.failureReason && <small>{withdrawal.failureReason}</small>}</td>
                      <td>{new Date(withdrawal.createdAt).toLocaleString()}</td>
                      <td>
                        {withdrawal.status === "requested" && <div className="withdrawal-actions">
                          <button type="button" disabled={busy} onClick={() => void processWithdrawal(withdrawal, "approve")}>Approve & pay</button>
                          <input aria-label="Rejection reason" value={withdrawalReason} onChange={(event) => setWithdrawalReason(event.target.value)} placeholder="Rejection reason" />
                          <button type="button" disabled={busy} onClick={() => void processWithdrawal(withdrawal, "reject")}>Reject</button>
                        </div>}
                        {withdrawal.status === "processing" && <button type="button" disabled={busy} onClick={() => void processWithdrawal(withdrawal, "check")}>Check status</button>}
                        {withdrawal.status !== "requested" && withdrawal.status !== "processing" && <small>{withdrawal.externalRef ?? withdrawal.transactionId ?? "—"}</small>}
                      </td>
                    </tr>)}
                    {!withdrawals.length && <tr><td colSpan={6}><div className="dashboard-empty">No reseller withdrawals yet.</div></td></tr>}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        )}

        {tab === "system" && (
          <div className="dashboard-stack">
            <section className="dashboard-panel">
              <PanelTitle title="General WhatsApp support" detail="Used across the public site, except on reseller storefronts." />
              <form className="dashboard-form" onSubmit={saveWhatsappSupportNumber}>
                <label>WhatsApp number<input type="tel" value={whatsappSupportNumber} onChange={(event) => setWhatsappSupportNumber(event.target.value)} placeholder="+233 24 123 4567" maxLength={40} autoComplete="tel" /><small>Ghanaian number. Leave blank and save to disable WhatsApp support.</small></label>
                <div><button className="dashboard-primary" disabled={busy}>{busy ? "Saving…" : "Save support number"}</button></div>
              </form>
            </section>
            <div className="dashboard-grid-wide">
              <section className="dashboard-panel">
                <PanelTitle title="Provider event log" detail="Raw payloads are hidden" />
                <div className="event-list">
                  {data?.providerEvents.map((event) => (
                    <div key={`${event.provider}-${event.eventId}`}><span className="event-dot" /><div><strong>{event.provider} · {event.eventType}</strong><small>{event.orderRef ?? "Unmatched event"} · {new Date(event.createdAt).toLocaleString()}</small></div></div>
                  ))}
                  {!data?.providerEvents.length && <div className="dashboard-empty">No provider events recorded.</div>}
                </div>
              </section>
              <section className="dashboard-panel">
                <PanelTitle title="System health" detail="Database-backed asynchronous processing" />
                <div className="health-list">
                  <Health label="Waiting for payment" value={data?.counts.pendingPayment ?? 0} />
                  <Health label="Dispatch review" value={data?.counts.dispatchReview ?? 0} />
                  <Health label="Dead-letter jobs" value={data?.counts.deadLetters ?? 0} />
                  <Health label="Active API keys" value={data?.counts.apiKeys ?? 0} />
                </div>
              </section>
            </div>
          </div>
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
function Pipeline({ label, value }: { label: string; value: number }) {
  return <div className="pipeline-item"><div><span>{label}</span><strong>{value}</strong></div><div className="pipeline-bar"><i style={{ width: `${Math.min(100, value * 8)}%` }} /></div></div>;
}
function Attention({ label, value, onClick }: { label: string; value: number; onClick: () => void }) {
  return <button type="button" className="attention-item" onClick={onClick}><span>{label}</span><b>{value}</b><Icon name="arrowRight" size={14} /></button>;
}
function Health({ label, value }: { label: string; value: number }) {
  return <div className="health-item"><span>{label}</span><b>{value}</b></div>;
}
function OrderTable({ orders, busy, onRetry }: { orders: AdminData["orders"]; busy: boolean; onRetry: (ref: string) => void }) {
  return (
    <div className="dashboard-table-wrap">
      <table className="dashboard-table">
        <thead><tr><th>Reference</th><th>Customer / product</th><th>Recipient</th><th>Amount</th><th>Status</th><th /></tr></thead>
        <tbody>
          {orders.map((order) => (
            <tr key={order.ref}>
              <td><strong>{order.ref}</strong><small>{new Date(order.createdAt).toLocaleString()}</small></td>
              <td><strong>{order.product.network.name}</strong><small>{order.product.name}</small></td>
              <td>{order.recipientMsisdn ?? "AFA registration"}</td>
              <td><strong>GH₵ {order.price}</strong></td>
              <td><span className={`order-status ${order.status}`}>{order.status.replaceAll("_", " ")}</span></td>
              <td>{order.status === "failed_dispatch" ? <button className="table-action" disabled={busy} onClick={() => onRetry(order.ref)}>Retry</button> : <a href={`/orders/${encodeURIComponent(order.ref)}`}>Open</a>}</td>
            </tr>
          ))}
          {!orders.length && <tr><td colSpan={6}><div className="dashboard-empty">No orders match this view.</div></td></tr>}
        </tbody>
      </table>
    </div>
  );
}
