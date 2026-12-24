import type { Metadata } from "next";
import { headers } from "next/headers";
import { orderFormPage } from "@arthaveda/checkout";
import { Stopped } from "@/components/checkout/frame";
import { OrderForm } from "@/components/checkout/order-form";

export const metadata: Metadata = { title: "Order your report | ArthaVeda" };

export default async function OrderPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const result = await orderFormPage(await headers(), slug);
  if (!result.ok) return <Stopped code={result.code} simulated={result.simulated} />;
  return <OrderForm offer={result.data} />;
}
