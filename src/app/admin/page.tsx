import Link from "next/link";
import { getSessionUser } from "@/lib/session";
import { AdminConsole } from "./admin-console";

export const dynamic = "force-dynamic";

export default async function AdminPage() {
  const user = await getSessionUser();
  if (!user || (user.role !== "ops_admin" && user.role !== "super_admin")) {
    return (
      <main className="container max-w-2xl py-14">
        <Link href="/" className="text-sm font-bold text-[#087147]">← Storefront</Link>
        <h1 className="mt-5 text-3xl font-black">Operations console</h1>
        <p className="mt-3 leading-7 text-[#64746b]">Sign in with an operations administrator account to continue.</p>
        <Link className="primary-button mt-5" href="/login">Admin sign in</Link>
      </main>
    );
  }
  return (
    <main className="admin-page">
      <AdminConsole />
    </main>
  );
}
