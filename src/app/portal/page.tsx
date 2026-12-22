import Link from "next/link";
import { getSessionUser } from "@/lib/session";
import { SignOutButton } from "./sign-out-button";

export default async function PartnerPortalPage() {
  const user = await getSessionUser();
  return (
    <main className="container max-w-3xl py-12">
      <Link href="/" className="text-sm font-bold text-[#087147]">← Storefront</Link>
      <h1 className="mt-5 text-4xl font-black">Partner portal</h1>
      {user ? (
        <section className="soft-card mt-6 p-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="text-sm text-[#64746b]">Signed in as</p>
              <h2 className="mt-1 text-xl font-extrabold">{user.name ?? user.email}</h2>
              <p className="mt-1 text-sm capitalize text-[#64746b]">{user.role.replaceAll("_", " ")}</p>
            </div>
            <SignOutButton />
          </div>
          <div className="mt-6 rounded-xl bg-white p-5">
            <p className="text-sm font-semibold text-[#64746b]">Prepaid wallet balance</p>
            <p className="mt-2 text-3xl font-black text-[#087147]">GH₵ {user.walletBalance.toFixed(2)}</p>
          </div>
          <p className="mt-4 text-sm leading-6 text-[#64746b]">
            API-key issuance and wallet funding are managed by operations. Use the API endpoints for automated orders;
            your balance is updated only with a corresponding ledger entry.
          </p>
        </section>
      ) : (
        <>
          <p className="mt-3 leading-7 text-[#64746b]">
            The public API supports reseller and B2B wallet-funded ordering. Retail customers do not need an account.
          </p>
          <div className="mt-7 grid gap-4 sm:grid-cols-3">
            {[
              ["Tier pricing", "Agent and B2B price overrides are recalculated on the server for every order."],
              ["Atomic wallet", "Orders are accepted only when the wallet debit, ledger entry, and job all commit."],
              ["Idempotent API", "Use a stable Idempotency-Key to safely retry network failures."],
            ].map(([title, detail]) => (
              <section key={title} className="soft-card p-5">
                <h2 className="font-extrabold">{title}</h2>
                <p className="mt-2 text-sm leading-6 text-[#64746b]">{detail}</p>
              </section>
            ))}
          </div>
          <div className="mt-6 rounded-xl border border-[#f1dfab] bg-[#fff9e9] p-4 text-sm leading-6 text-[#6a541c]">
            Accounts are provisioned by operations. Sign in to view your account and wallet information.
          </div>
          <Link className="primary-button mt-5" href="/login">Sign in</Link>
        </>
      )}
      <Link className="mt-5 block font-bold text-[#087147]" href="/docs">Read the API documentation →</Link>
    </main>
  );
}
