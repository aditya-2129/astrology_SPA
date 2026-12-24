import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { authStep, authorizePage } from "@arthaveda/admin";
import { Blocked } from "@/components/admin/frame";
import { Verify } from "@/components/admin/verify";
import { safeNext } from "@/lib/admin-client";

export default async function VerifyPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const request = await headers();
  const next = safeNext((await searchParams).next);
  const { step } = await authStep(request);
  if (step === "unavailable") return <Blocked kind="unavailable" />;
  if (step === "none") redirect("/admin/sign-in?reason=restart");
  if (step === "enrol") redirect("/admin/enrol");
  if (step === "complete") {
    const access = await authorizePage(request, "account.self");
    redirect(access.status === "ok" ? next : "/admin/sign-in?reason=restart");
  }
  return <Verify next={next} />;
}
