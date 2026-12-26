import { notFound } from "next/navigation";
import { goTo } from "@arthaveda/checkout/site";

export async function GET(_: Request, { params }: { params: Promise<{ path: string[] }> }) {
  return goTo((await params).path) ?? notFound();
}
