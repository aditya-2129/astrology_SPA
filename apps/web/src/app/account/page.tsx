import type { Metadata } from "next";
import { headers } from "next/headers";
import { accountPage } from "@arthaveda/accounts";
import { Account } from "@/components/account/account";
import { AccountStopped } from "@/components/account/parts";

export const metadata: Metadata = { title: "Your account | ArthaVeda" };

export default async function AccountPage() {
  const result = await accountPage(await headers());
  if (result.ok) return <Account view={result.data} simulated={result.simulated} />;
  return <AccountStopped problem={{ code: result.code }} simulated={result.simulated} />;
}
