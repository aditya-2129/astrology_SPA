import { headers } from "next/headers";
import { signInPage } from "@arthaveda/accounts";
import { AccountStopped } from "@/components/account/parts";
import { SignIn } from "@/components/account/sign-in";
import { pageTitle } from "@/text";

export const generateMetadata = () => pageTitle("signIn");

export default async function SignInPage() {
  const result = await signInPage(await headers());
  if (!result.ok) {
    return <AccountStopped problem={{ code: result.code }} simulated={result.simulated} />;
  }
  return <SignIn data={result.data} simulated={result.simulated} />;
}
