"use client";

export function SignOutButton() {
  async function signOut() {
    await fetch("/api/auth/logout", { method: "POST" });
    window.location.assign("/");
  }
  return <button className="rounded-lg border border-[#dfe7e1] bg-white px-4 py-2 text-sm font-bold" onClick={signOut}>Sign out</button>;
}
