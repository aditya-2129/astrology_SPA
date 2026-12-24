import type { Metadata } from "next";
import { headers } from "next/headers";
import { signInPage } from "@arthaveda/accounts";
import { AccountStopped } from "@/components/account/parts";
import { SignIn } from "@/components/account/sign-in";

export const metadata: Metadata = { title: "Sign in | ArthaVeda" };

export default async function SignInPage() {
  const result = await signInPage(await headers());
  if (!result.ok) {
    return <AccountStopped problem={{ code: result.code }} simulated={result.simulated} />;
  }
  return <SignIn data={result.data} simulated={result.simulated} />;
}
