import type { ReactNode } from "react";
import { headers } from "next/headers";
import { authorizePage } from "@arthaveda/admin";
import { ConsoleShell } from "@/components/admin/console";

/**
 * The frame only: each page calls the guard itself. Someone who is not signed in gets no frame,
 * so that nothing competes with the page sending them to sign in.
 */
export default async function AdminLayout({ children }: { children: ReactNode }) {
  const access = await authorizePage(await headers(), "account.self");
  if (access.status === "signin" || access.status === "mfa") return <>{children}</>;
  return <ConsoleShell simulated={access.simulated}>{children}</ConsoleShell>;
}
