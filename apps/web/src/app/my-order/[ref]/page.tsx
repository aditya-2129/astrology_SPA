import type { Metadata } from "next";
import { headers } from "next/headers";
import { myOrderPage } from "@arthaveda/checkout";
import { Stopped } from "@/components/checkout/frame";
import { OrderStatus } from "@/components/checkout/order-status";

export const metadata: Metadata = { title: "Your order | ArthaVeda" };

export default async function MyOrderPage({ params }: { params: Promise<{ ref: string }> }) {
  const { ref } = await params;
  const result = await myOrderPage(await headers(), ref);
  if (!result.ok) return <Stopped code={result.code} simulated={result.simulated} />;
  return <OrderStatus order={result.data} orderRef={ref} simulated={result.simulated} />;
}
