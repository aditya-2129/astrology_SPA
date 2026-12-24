/**
 * Every admin page calls this itself. A layout does not run again on each navigation, so a check
 * there would not protect anything.
 */
import { cache } from "react";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { authorizePage, type Capability, type PageAccess } from "@arthaveda/admin";

type PageState =
  | Extract<PageAccess, { status: "ok" }>
  | { readonly status: "denied" | "unavailable"; readonly simulated: boolean };

/** Shared within one render only. */
const access = cache(async (capability: Capability) => authorizePage(await headers(), capability));

/**
 * Redirects someone who is not signed in or has not finished the second step. Otherwise returns
 * the person, or a `denied` or `unavailable` state for the page to show.
 */
export async function requireAdminPage(
  capability: Capability,
  path = "/admin",
): Promise<PageState> {
  const result = await access(capability);
  const next = path === "/admin" ? "" : `?next=${encodeURIComponent(path)}`;
  if (result.status === "signin") redirect(`/admin/sign-in${next}`);
  if (result.status === "mfa") redirect(`/admin/verify${next}`);
  return result as PageState;
}
