import { headers } from "next/headers";
import { adminStatus } from "@arthaveda/admin";
import { Blocked } from "@/components/admin/frame";
import { SignIn, type SignInReason } from "@/components/admin/sign-in";
import { safeNext } from "@/lib/admin-client";

export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<{ reason?: string; next?: string }>;
}) {
  const { available } = await adminStatus(await headers());
  if (!available) return <Blocked kind="not-configured" />;
  const { reason, next } = await searchParams;
  const known = ["signed-out", "expired", "restart", "replace"].includes(reason ?? "");
  return <SignIn reason={known ? (reason as SignInReason) : null} next={safeNext(next)} />;
}
