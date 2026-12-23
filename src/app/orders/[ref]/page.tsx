import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { Icon } from "@/app/ui-icon";

export const dynamic = "force-dynamic";

export default async function OrderReceiptPage({ params }: { params: Promise<{ ref: string }> }) {
  const { ref } = await params;
  const order = await prisma.order.findUnique({
    where: { ref },
    include: { product: { include: { network: { select: { name: true } } } } },
  });
  if (!order) notFound();

  return (
    <main className="container max-w-2xl py-12">
      <Link href="/" className="auth-back-link"><Icon name="arrowLeft" size={15} /> Storefront</Link>
      <div className="soft-card mt-6 p-6 sm:p-8">
        <p className="text-sm font-bold uppercase tracking-wide text-[#087147]">Order receipt</p>
        <h1 className="mt-2 text-3xl font-black">{order.ref}</h1>
        <div className="mt-6 grid gap-4 border-y border-[#e1e9e3] py-5 sm:grid-cols-2">
          <div><p className="text-xs text-[#64746b]">Product</p><p className="mt-1 font-bold">{order.product.network.name} · {order.product.name}</p></div>
          <div><p className="text-xs text-[#64746b]">Status</p><p className="mt-1 font-bold capitalize">{order.status.replaceAll("_", " ")}</p></div>
          <div><p className="text-xs text-[#64746b]">Recipient</p><p className="mt-1 font-bold">{order.recipientMsisdn ? `••••••${order.recipientMsisdn.slice(-4)}` : "AFA registration"}</p></div>
          <div><p className="text-xs text-[#64746b]">Order amount</p><p className="mt-1 font-bold">GH₵ {order.price.toFixed(2)}</p></div>
          <div><p className="text-xs text-[#64746b]">Created</p><p className="mt-1 font-bold">{order.createdAt.toLocaleString("en-GH", { timeZone: "Africa/Accra" })}</p></div>
        </div>
        <div className="policy-box mt-5 p-4 text-sm leading-6 text-[#6a541c]">
          <strong>Non-refundable order.</strong> Customer-entered phone numbers and AFA details cannot be changed or
          refunded after submission, except for verified system or provider failures reviewed by operations.
          {order.nonRefundableAck ? " Your confirmation was recorded." : " This order has no recorded confirmation."}
        </div>
        <p className="mt-4 text-sm text-[#64746b]">Save this reference to check your order status. AFA registration details are not displayed on this receipt.</p>
      </div>
    </main>
  );
}
