import Link from "next/link";
import { getSessionUser } from "@/lib/session";
import { PartnerConsole } from "./partner-console";
import { Icon } from "@/app/ui-icon";

export const dynamic = "force-dynamic";

export default async function PartnerPortalPage() {
  const user = await getSessionUser();
  if (!user || (user.role !== "agent" && user.role !== "b2b")) {
    return (
      <main className="public-portal-page">
        <div className="public-portal-wrap">
          <Link href="/" className="public-portal-back"><Icon name="arrowLeft" size={15} /> Back to storefront</Link>
          <section className="public-portal-hero">
            <div className="public-portal-hero-copy">
              <span className="eyebrow">DUYSDATAHUB PARTNERS</span>
              <h1>A simpler way to grow your data business.</h1>
              <p>Get clear tier pricing, manage orders from one place, and build a storefront customers can buy from directly.</p>
              <div className="public-portal-actions">
                <Link className="primary-button" href="/register">Create a reseller account <Icon name="arrowRight" size={16} /></Link>
                <Link className="public-portal-login" href="/login">Sign in to your account</Link>
              </div>
            </div>
            <div className="public-portal-highlight">
              <span><Icon name="wallet" size={21} /></span>
              <strong>Know your price before you sell.</strong>
              <small>See admin-configured reference prices and your profit notice while setting your store prices.</small>
            </div>
          </section>
          <div className="public-portal-features">
            {[
              ["01", "Tier pricing", "See server-calculated agent and B2B prices before placing an order."],
              ["02", "Wallet orders", "Pay from your prepaid balance and follow each order from your dashboard."],
              ["03", "Your own storefront", "Share a branded store link so customers can order directly from you."],
            ].map(([number, title, detail]) => (
              <section className="public-portal-feature" key={number}>
                <span>{number}</span>
                <h2>{title}</h2>
                <p>{detail}</p>
              </section>
            ))}
          </div>
          <p className="public-portal-footnote">Have an integration already? <Link href="/docs">Explore the developer API</Link></p>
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
