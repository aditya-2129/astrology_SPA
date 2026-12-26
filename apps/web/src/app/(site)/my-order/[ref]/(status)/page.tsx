import { headers } from "next/headers";
import { orderAccount } from "@arthaveda/accounts";
import { myOrderPage } from "@arthaveda/checkout";
import { Stopped } from "@/components/checkout/stopped";
import { OrderStatus } from "@/components/checkout/order-status";
import { pageTitle } from "@/text";

export const generateMetadata = () => pageTitle("myOrder");

export default async function MyOrderPage({ params }: { params: Promise<{ ref: string }> }) {
  const { ref } = await params;
  const sent = await headers();
  const result = await myOrderPage(sent, ref);
  if (!result.ok) return <Stopped code={result.code} simulated={result.simulated} />;
  return (
    <OrderStatus
      order={result.data}
      orderRef={ref}
      simulated={result.simulated}
      account={await orderAccount(sent, ref)}
    />
  );
}
