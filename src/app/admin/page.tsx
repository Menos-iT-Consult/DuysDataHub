import Link from "next/link";
import { getSessionUser } from "@/lib/session";
import { AdminConsole } from "./admin-console";
import { Icon } from "@/app/ui-icon";

export const dynamic = "force-dynamic";

export default async function AdminPage() {
  const user = await getSessionUser();
  if (!user || (user.role !== "ops_admin" && user.role !== "super_admin")) {
    return (
      <main className="admin-access-page">
        <section className="admin-access-card">
          <Link href="/" className="public-portal-back"><Icon name="arrowLeft" size={15} /> Back to storefront</Link>
          <span className="admin-access-icon"><Icon name="settings" size={21} /></span>
          <span className="eyebrow">DUYSDATAHUB OPERATIONS</span>
          <h1>Operations console</h1>
          <p>Sign in with an operations administrator account to manage orders, catalog, partners, and settlements.</p>
          <Link className="primary-button" href="/login">Admin sign in <Icon name="arrowRight" size={16} /></Link>
        </section>
      </main>
    );
  }
  return (
    <main className="admin-page">
      <AdminConsole />
    </main>
  );
}
