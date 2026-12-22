"use client";

import Link from "next/link";
import { FormEvent, useState } from "react";

export default function RegisterPage() {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    if (password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }
    setBusy(true);
    try {
      const response = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name, email, password }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Could not create your account.");
      window.location.assign("/portal");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not create your account.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="container max-w-md py-12">
      <Link href="/" className="text-sm font-bold text-[#087147]">← Storefront</Link>
      <span className="eyebrow mt-6 block">RESELLER PARTNER ACCESS</span>
      <h1 className="mt-2 text-3xl font-black">Create your account</h1>
      <p className="mt-2 text-sm leading-6 text-[#64746b]">
        Sign up for an agent account to access reseller pricing, wallet orders, and your order history.
      </p>
      <form className="soft-card mt-6 space-y-4 p-5" onSubmit={submit}>
        <label className="block text-sm font-bold">
          Full name
          <input className="field mt-2" autoComplete="name" value={name} onChange={(event) => setName(event.target.value)} minLength={2} maxLength={120} required />
        </label>
        <label className="block text-sm font-bold">
          Email
          <input className="field mt-2" type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} maxLength={254} required />
        </label>
        <label className="block text-sm font-bold">
          Password
          <input className="field mt-2" type="password" autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} minLength={14} maxLength={200} required />
          <span className="mt-1 block text-xs font-normal text-[#64746b]">Use at least 14 characters.</span>
        </label>
        <label className="block text-sm font-bold">
          Confirm password
          <input className="field mt-2" type="password" autoComplete="new-password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} minLength={14} maxLength={200} required />
        </label>
        {error && <p className="text-sm text-red-700" role="alert">{error}</p>}
        <button className="primary-button w-full" disabled={busy}>{busy ? "Creating account…" : "Create reseller account"}</button>
      </form>
      <p className="mt-5 text-center text-sm text-[#64746b]">
        Already have an account? <Link href="/login" className="font-bold text-[#087147]">Sign in</Link>
      </p>
    </main>
  );
}
