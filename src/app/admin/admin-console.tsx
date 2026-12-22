"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";

type AdminData = {
  counts: { pendingPayment: number; dispatchReview: number; deadLetters: number };
  orders: Array<{
    ref: string;
    status: string;
    price: string;
    createdAt: string;
    recipientMsisdn: string | null;
    product: { name: string; network: { name: string } };
  }>;
  providerEvents: Array<{ provider: string; eventId: string; eventType: string; orderRef: string | null; createdAt: string }>;
};
type Product = { code: string; name: string; kind: string; networkId: string; network: string; active: boolean; retailPrice: string; tiers: Record<string, string> };
type User = { id: string; email: string; name: string | null; role: string; walletBalance: string };
type Network = { id: string; name: string };

export function AdminConsole() {
  const [data, setData] = useState<AdminData | null>(null);
  const [userId, setUserId] = useState("");
  const [amount, setAmount] = useState("");
  const [reference, setReference] = useState("");
  const [reason, setReason] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [products, setProducts] = useState<Product[]>([]);
  const [users, setUsers] = useState<User[]>([]);
  const [networks, setNetworks] = useState<Network[]>([]);
  const [newUser, setNewUser] = useState({ email: "", name: "", password: "", role: "agent" });
  const [newKey, setNewKey] = useState({ userId: "", name: "", scopes: ["catalog:read", "orders:create", "orders:read", "wallet:read"] });
  const [issuedToken, setIssuedToken] = useState("");
  const [newProduct, setNewProduct] = useState({ networkId: "", code: "", name: "", kind: "data", dataAmount: "", retailPrice: "" });

  const refresh = useCallback(async () => {
    const [overviewResponse, productsResponse, usersResponse, networksResponse] = await Promise.all([
      fetch("/api/admin/overview"),
      fetch("/api/admin/catalog/products"),
      fetch("/api/admin/users"),
      fetch("/api/admin/catalog/networks"),
    ]);
    if (!overviewResponse.ok || !productsResponse.ok || !usersResponse.ok || !networksResponse.ok) {
      throw new Error("Could not load operations overview.");
    }
    const [overview, catalog, accounts, carrierNetworks] = await Promise.all([
      overviewResponse.json(), productsResponse.json(), usersResponse.json(), networksResponse.json(),
    ]);
    setData(overview);
    setProducts(catalog);
    setUsers(accounts);
    setNetworks(carrierNetworks);
    if (carrierNetworks[0]) setNewProduct((value) => ({ ...value, networkId: value.networkId || carrierNetworks[0].id }));
  }, []);

  useEffect(() => {
    void refresh().catch((error: unknown) => setMessage(error instanceof Error ? error.message : "Could not load overview."));
  }, [refresh]);

  async function adjustWallet(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/admin/wallet/adjustments", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ userId, amount, reference, reason }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      setMessage(`Ledger entry recorded: ${result.reference}`);
      setAmount("");
      setReference("");
      setReason("");
      await refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Wallet adjustment failed.");
    } finally {
      setBusy(false);
    }
  }

  async function retryOrder(ref: string) {
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch(`/api/admin/orders/${encodeURIComponent(ref)}/retry`, { method: "POST" });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      setMessage(`Retry queued for ${ref}.`);
      await refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Retry could not be queued.");
    } finally {
      setBusy(false);
    }
  }

  async function createUser(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/admin/users", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(newUser),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      setMessage(`Account created: ${result.id}`);
      setNewUser({ email: "", name: "", password: "", role: "agent" });
      await refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Account could not be created.");
    } finally {
      setBusy(false);
    }
  }

  async function createKey(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setMessage("");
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
      setMessage(`API key issued with prefix ${result.prefix}. Copy it now; the secret will not be shown again.`);
      await refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "API key could not be created.");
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
          ...(newProduct.kind === "afa"
            ? { afaFields: ["fullName", "ghanaCardNumber", "dateOfBirth", "region"] }
            : {}),
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      setMessage(`Catalog product created: ${result.code}`);
      setNewProduct((value) => ({ ...value, code: "", name: "", dataAmount: "", retailPrice: "" }));
      await refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Product could not be created.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      {message && <div className="rounded-xl border border-[#cce8d5] bg-[#eaf8ef] p-4 text-sm" role="status">{message}</div>}
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="soft-card p-5"><div className="text-sm text-[#64746b]">Awaiting payment</div><div className="mt-2 text-3xl font-black">{data?.counts.pendingPayment ?? "—"}</div></div>
        <div className="soft-card p-5"><div className="text-sm text-[#64746b]">Failed dispatch / review</div><div className="mt-2 text-3xl font-black">{data?.counts.dispatchReview ?? "—"}</div></div>
        <div className="soft-card p-5"><div className="text-sm text-[#64746b]">Dead-letter jobs</div><div className="mt-2 text-3xl font-black">{data?.counts.deadLetters ?? "—"}</div></div>
      </div>

      <section className="soft-card overflow-hidden">
        <div className="border-b border-[#e1e9e3] px-5 py-4"><h2 className="font-extrabold">Recent orders</h2></div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead className="bg-white text-xs uppercase text-[#64746b]"><tr><th className="px-5 py-3">Reference</th><th className="px-4 py-3">Product</th><th className="px-4 py-3">Recipient</th><th className="px-4 py-3">Amount</th><th className="px-4 py-3">Status</th><th className="px-4 py-3">Action</th></tr></thead>
            <tbody className="divide-y divide-[#e8eee9]">
              {data?.orders.map((order) => (
                <tr key={order.ref}>
                  <td className="px-5 py-3 font-bold">{order.ref}</td>
                  <td className="px-4 py-3">{order.product.network.name} · {order.product.name}</td>
                  <td className="px-4 py-3">{order.recipientMsisdn ?? "AFA details"}</td>
                  <td className="px-4 py-3">GH₵ {order.price}</td>
                  <td className="px-4 py-3 capitalize">{order.status.replaceAll("_", " ")}</td>
                  <td className="px-4 py-3">{order.status === "failed_dispatch" && <button className="font-bold text-[#087147]" disabled={busy} onClick={() => void retryOrder(order.ref)}>Retry</button>}</td>
                </tr>
              ))}
              {!data?.orders.length && <tr><td className="px-5 py-5 text-[#64746b]" colSpan={6}>No orders yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>

      <section className="grid gap-6 lg:grid-cols-[1fr_1fr]">
        <form className="soft-card space-y-3 p-5" onSubmit={adjustWallet}>
          <h2 className="font-extrabold">Record wallet adjustment</h2>
          <p className="text-xs leading-5 text-[#64746b]">This writes an append-only ledger row and changes the balance in one transaction. Include a verified payment or exception reference.</p>
          <label className="block text-sm font-bold">Account user ID<input className="field mt-1" value={userId} onChange={(event) => setUserId(event.target.value)} required /></label>
          <label className="block text-sm font-bold">Amount in GHS<input className="field mt-1" type="number" step="0.01" value={amount} onChange={(event) => setAmount(event.target.value)} required /></label>
          <label className="block text-sm font-bold">Unique reference<input className="field mt-1" value={reference} onChange={(event) => setReference(event.target.value)} required /></label>
          <label className="block text-sm font-bold">Reason<input className="field mt-1" value={reason} onChange={(event) => setReason(event.target.value)} minLength={8} required /></label>
          <button className="primary-button" disabled={busy}>Record ledger entry</button>
        </form>
        <section className="soft-card p-5">
          <h2 className="font-extrabold">Recent provider events</h2>
          <p className="mt-1 text-xs leading-5 text-[#64746b]">Payloads and credentials are omitted from this view.</p>
          <div className="mt-3 space-y-2">
            {data?.providerEvents.map((event) => (
              <div key={`${event.provider}-${event.eventId}`} className="rounded-xl bg-white p-3 text-xs">
                <div className="font-bold">{event.provider} · {event.eventType}</div>
                <div className="mt-1 text-[#64746b]">{event.orderRef ?? "Unmatched event"} · {new Date(event.createdAt).toLocaleString()}</div>
              </div>
            ))}
            {!data?.providerEvents.length && <p className="text-sm text-[#64746b]">No provider events recorded.</p>}
          </div>
        </section>
      </section>

      <section className="grid gap-6 lg:grid-cols-2">
        <form className="soft-card space-y-3 p-5" onSubmit={createUser}>
          <h2 className="font-extrabold">Create partner account</h2>
          <label className="block text-sm font-bold">Name<input className="field mt-1" value={newUser.name} onChange={(event) => setNewUser({ ...newUser, name: event.target.value })} required /></label>
          <label className="block text-sm font-bold">Email<input className="field mt-1" type="email" value={newUser.email} onChange={(event) => setNewUser({ ...newUser, email: event.target.value })} required /></label>
          <label className="block text-sm font-bold">Initial password<input className="field mt-1" type="password" minLength={14} value={newUser.password} onChange={(event) => setNewUser({ ...newUser, password: event.target.value })} required /></label>
          <label className="block text-sm font-bold">Role<select className="field mt-1" value={newUser.role} onChange={(event) => setNewUser({ ...newUser, role: event.target.value })}><option value="agent">Agent</option><option value="b2b">B2B</option></select></label>
          <button className="primary-button" disabled={busy}>Create account</button>
        </form>

        <form className="soft-card space-y-3 p-5" onSubmit={createKey}>
          <h2 className="font-extrabold">Issue API key</h2>
          <label className="block text-sm font-bold">Partner account<select className="field mt-1" value={newKey.userId} onChange={(event) => setNewKey({ ...newKey, userId: event.target.value })} required><option value="">Select account</option>{users.filter((user) => user.role === "agent" || user.role === "b2b").map((user) => <option key={user.id} value={user.id}>{user.email} · {user.role}</option>)}</select></label>
          <label className="block text-sm font-bold">Key name<input className="field mt-1" value={newKey.name} onChange={(event) => setNewKey({ ...newKey, name: event.target.value })} required /></label>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={newKey.scopes.includes("webhooks:manage")} onChange={(event) => setNewKey({ ...newKey, scopes: event.target.checked ? [...newKey.scopes, "webhooks:manage"] : newKey.scopes.filter((scope) => scope !== "webhooks:manage") })} />Allow customer webhook management</label>
          <button className="primary-button" disabled={busy}>Create API key</button>
          {issuedToken && <textarea className="field min-h-24 font-mono text-xs" readOnly value={issuedToken} aria-label="New API token, copy it now" />}
        </form>
      </section>

      <section className="grid gap-6 lg:grid-cols-[1.2fr_.8fr]">
        <div className="soft-card overflow-hidden">
          <div className="border-b border-[#e1e9e3] px-5 py-4"><h2 className="font-extrabold">Catalog pricing</h2></div>
          <div className="max-h-[420px] overflow-auto">
            {products.map((product) => (
              <div key={product.code} className="flex items-center justify-between gap-3 border-b border-[#e8eee9] px-4 py-3 text-sm">
                <div><div className="font-bold">{product.network} · {product.name}</div><div className="text-xs text-[#64746b]">{product.code} · {product.kind} · {product.active ? "active" : "inactive"}</div></div>
                <div className="flex flex-wrap gap-2">
                  {(["retailPrice", "agent", "b2b"] as const).map((tier) => (
                    <label className="flex items-center gap-1 text-[10px] font-bold uppercase" key={tier}>{tier === "retailPrice" ? "Retail" : tier}
                      <input className="field w-[74px] px-2 py-2 text-xs" type="number" step="0.01" defaultValue={tier === "retailPrice" ? product.retailPrice : product.tiers[tier] ?? ""} onBlur={(event) => {
                        const value = Number(event.target.value);
                        const previous = tier === "retailPrice" ? Number(product.retailPrice) : Number(product.tiers[tier] ?? 0);
                        if (Number.isFinite(value) && value !== previous) {
                          const updates = tier === "retailPrice" ? { retailPrice: value } : { tierPrices: { [tier]: value } };
                          void updateProduct(product, updates).catch((error: unknown) => setMessage(error instanceof Error ? error.message : "Price update failed."));
                        }
                }} /></label>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
        <form className="soft-card space-y-3 p-5" onSubmit={createProduct}>
          <h2 className="font-extrabold">Add catalog item</h2>
          <label className="block text-sm font-bold">Network<select className="field mt-1" value={newProduct.networkId} onChange={(event) => setNewProduct({ ...newProduct, networkId: event.target.value })}>{networks.map((network) => <option key={network.id} value={network.id}>{network.name}</option>)}</select></label>
          <label className="block text-sm font-bold">Product code<input className="field mt-1" value={newProduct.code} onChange={(event) => setNewProduct({ ...newProduct, code: event.target.value.toUpperCase() })} required /></label>
          <label className="block text-sm font-bold">Display name<input className="field mt-1" value={newProduct.name} onChange={(event) => setNewProduct({ ...newProduct, name: event.target.value })} required /></label>
          <label className="block text-sm font-bold">Kind<select className="field mt-1" value={newProduct.kind} onChange={(event) => setNewProduct({ ...newProduct, kind: event.target.value })}><option value="data">Data bundle</option><option value="afa">AFA registration</option></select></label>
          {newProduct.kind === "data" && <label className="block text-sm font-bold">Data amount<input className="field mt-1" value={newProduct.dataAmount} onChange={(event) => setNewProduct({ ...newProduct, dataAmount: event.target.value })} /></label>}
          <label className="block text-sm font-bold">Retail price (GHS)<input className="field mt-1" type="number" min="0" step="0.01" value={newProduct.retailPrice} onChange={(event) => setNewProduct({ ...newProduct, retailPrice: event.target.value })} required /></label>
          <button className="primary-button" disabled={busy}>Add catalog item</button>
        </form>
      </section>
    </div>
  );
}
