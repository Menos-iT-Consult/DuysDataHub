"use client";

import Link from "next/link";
import { FormEvent, useState } from "react";
import { PasswordInput } from "@/app/password-input";
import { MIN_PASSWORD_LENGTH } from "@/lib/password-policy";
import { Icon } from "@/app/ui-icon";

type Mode = "login" | "signup";

export function LoginForm({ initialMode }: { initialMode: Mode }) {
  const [mode, setMode] = useState<Mode>(initialMode);
  const [name, setName] = useState("");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  function changeMode(nextMode: Mode) {
    setMode(nextMode);
    setError("");
    window.history.replaceState(null, "", nextMode === "signup" ? "/login?mode=signup" : "/login");
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    if (mode === "signup" && password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }

    setBusy(true);
    try {
      const response = await fetch(mode === "signup" ? "/api/auth/register" : "/api/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(mode === "signup" ? { name, username, email, password } : { identifier: email, password }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Could not continue.");
      if (mode === "signup") {
        window.location.assign("/portal");
      } else {
        window.location.assign(result.user.role === "ops_admin" || result.user.role === "super_admin" ? "/admin" : "/portal");
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not continue.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="auth-page container max-w-md py-12">
      <Link href="/" className="auth-back-link"><Icon name="arrowLeft" size={15} /> Storefront</Link>
      <span className="eyebrow mt-6 block">RESELLER PARTNER ACCESS</span>
      <h1 className="mt-2 text-3xl font-black">{mode === "login" ? "Welcome back" : "Create your account"}</h1>
      <p className="mt-2 text-sm leading-6 text-[#64746b]">
        {mode === "login"
          ? "Sign in to manage reseller pricing, wallet orders, and your order history."
          : "Create an agent account for reseller pricing, wallet orders, and order history."}
      </p>

      <div className="auth-mode-switch" role="tablist" aria-label="Partner account access">
        <button type="button" role="tab" aria-selected={mode === "login"} className={mode === "login" ? "active" : ""} onClick={() => changeMode("login")}>Sign in</button>
        <button type="button" role="tab" aria-selected={mode === "signup"} className={mode === "signup" ? "active" : ""} onClick={() => changeMode("signup")}>Create account</button>
      </div>

      <form className="soft-card auth-form mt-4 space-y-4 p-5" onSubmit={submit}>
        {mode === "signup" && (
          <label className="block text-sm font-bold">
            Full name
            <input className="field mt-2" autoComplete="name" value={name} onChange={(event) => setName(event.target.value)} minLength={2} maxLength={120} required />
          </label>
        )}
        {mode === "signup" && <label className="block text-sm font-bold">
          Username
          <input className="field mt-2" autoComplete="username" value={username} onChange={(event) => setUsername(event.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""))} minLength={3} maxLength={30} pattern="[a-z0-9]+(-[a-z0-9]+)*" required />
          <span className="auth-field-hint">This will also be your public storefront link: /store/{username || "username"}.</span>
        </label>}
        <label className="block text-sm font-bold">
          {mode === "signup" ? "Email" : "Email or username"}
          <input className="field mt-2" type={mode === "signup" ? "email" : "text"} autoComplete={mode === "signup" ? "email" : "username"} value={email} onChange={(event) => setEmail(event.target.value)} maxLength={254} required />
        </label>
        <label className="block text-sm font-bold">
          Password
          <PasswordInput
            className="field mt-2"
            autoComplete={mode === "signup" ? "new-password" : "current-password"}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            minLength={mode === "signup" ? MIN_PASSWORD_LENGTH : undefined}
            maxLength={200}
            required
          />
          {mode === "signup" && <span className="auth-field-hint">Use at least {MIN_PASSWORD_LENGTH} characters.</span>}
        </label>
        {mode === "signup" && (
          <label className="block text-sm font-bold">
            Confirm password
            <PasswordInput className="field mt-2" autoComplete="new-password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} minLength={MIN_PASSWORD_LENGTH} maxLength={200} required />
          </label>
        )}
        {mode === "signup" && <p className="auth-agent-note">New accounts receive agent access. B2B and administrator roles are assigned by operations.</p>}
        {error && <p className="text-sm text-red-700" role="alert">{error}</p>}
        <button className="primary-button w-full" disabled={busy}>
          {busy ? "Please wait…" : mode === "login" ? "Sign in" : "Create reseller account"}
        </button>
      </form>
      <p className="auth-security-note"><span><Icon name="lock" size={13} /></span> Secure access to your partner account</p>
    </main>
  );
}
