import type { ReactNode } from "react";
import { headers } from "next/headers";
import { adminStatus } from "@arthaveda/admin";
import { AuthFrame } from "@/components/admin/frame";

export default async function SignInLayout({ children }: { children: ReactNode }) {
  const { simulated } = await adminStatus(await headers());
  return <AuthFrame simulated={simulated}>{children}</AuthFrame>;
}
