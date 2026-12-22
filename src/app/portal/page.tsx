import Link from "next/link";
import { getSessionUser } from "@/lib/session";
import { PartnerConsole } from "./partner-console";

export const dynamic = "force-dynamic";

export default async function PartnerPortalPage() {
  const user = await getSessionUser();
  if (!user || (user.role !== "agent" && user.role !== "b2b")) {
    return (
      <main className="container max-w-3xl py-12">
        <Link href="/" className="text-sm font-bold text-[#087147]">← Storefront</Link>
        <h1 className="mt-5 text-4xl font-black">Reseller portal</h1>
        <p className="mt-3 leading-7 text-[#64746b]">The partner portal provides tier pricing, prepaid wallet orders, transaction history and API-key visibility.</p>
        <div className="mt-6 grid gap-4 sm:grid-cols-3">
          {[["Tier pricing", "Server-calculated agent and B2B prices."], ["Wallet orders", "Atomic wallet debit and order creation."], ["API ready", "Secure keys for automated integrations."]].map(([title, detail]) => (
            <section className="soft-card p-5" key={title}><h2 className="font-extrabold">{title}</h2><p className="mt-2 text-sm leading-6 text-[#64746b]">{detail}</p></section>
          ))}
        </div>
        <div className="mt-6 flex flex-wrap gap-3">
          <Link className="primary-button" href="/register">Create reseller account</Link>
          <Link className="rounded-xl border border-[#d4dfd7] bg-white px-4 py-3 text-sm font-bold text-[#087147]" href="/login">Partner sign in</Link>
        </div>
      </main>
    );
  }
  return (
    <main className="partner-page">
      <PartnerConsole />
    </main>
  );
}
