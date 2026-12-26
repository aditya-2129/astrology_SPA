import { canReuseProfile } from "@arthaveda/accounts";
import { headers } from "next/headers";
import { orderFormPage } from "@arthaveda/checkout";
import { Stopped } from "@/components/checkout/stopped";
import { OrderForm } from "@/components/checkout/order-form";
import { pageTitle } from "@/text";

export const generateMetadata = () => pageTitle("order");

export default async function OrderPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const result = await orderFormPage(await headers(), slug);
  if (!result.ok) return <Stopped code={result.code} simulated={result.simulated} />;
  return <OrderForm canReuse={await canReuseProfile(await headers())} offer={result.data} />;
}
