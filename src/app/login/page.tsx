"use client";

import Link from "next/link";
import { FormEvent, useState } from "react";

export default function LoginPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      window.location.assign(result.user.role === "ops_admin" || result.user.role === "super_admin" ? "/admin" : "/portal");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Sign-in failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="container max-w-md py-14">
      <Link href="/" className="text-sm font-bold text-[#087147]">← Storefront</Link>
      <h1 className="mt-5 text-3xl font-black">Partner sign in</h1>
      <p className="mt-2 text-sm leading-6 text-[#64746b]">Sign in to your reseller account to access tier pricing, wallet orders, and order history.</p>
      <form className="soft-card mt-6 space-y-4 p-5" onSubmit={submit}>
        <label className="block text-sm font-bold">Email<input className="field mt-2" type="email" autoComplete="username" value={email} onChange={(event) => setEmail(event.target.value)} required /></label>
        <label className="block text-sm font-bold">Password<input className="field mt-2" type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} required /></label>
        {error && <p className="text-sm text-red-700" role="alert">{error}</p>}
        <button className="primary-button w-full" disabled={busy}>{busy ? "Signing in…" : "Sign in"}</button>
      </form>
      <p className="mt-5 text-center text-sm text-[#64746b]">
        New reseller? <Link href="/register" className="font-bold text-[#087147]">Create an account</Link>
      </p>
    </main>
  );
}
