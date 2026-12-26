/** What the account pages show before the browser does anything. */
import { pageLanguage } from "@arthaveda/core";
import { publishedNotice, type CustomerReport } from "@arthaveda/checkout";
import type { AccountErrorCode, AccountView, SignInPageData } from "./contract.ts";
import { resolveAccountRuntime } from "./environment.ts";
import { AccountError, toAccountError } from "./errors.ts";
import { logCode, type AccountRuntime } from "./runtime.ts";
import { sessionOf } from "./services/access.ts";
import {
  accountReport,
  orderAccountState,
  viewAccount,
  type OrderAccountState,
} from "./services/account.ts";
import { currentSignin, viewOf } from "./services/challenge.ts";

export type AccountPageResult<T> =
  | { readonly ok: true; readonly data: T; readonly simulated: boolean }
  | { readonly ok: false; readonly code: AccountErrorCode; readonly simulated: boolean };

async function page<T>(
  headers: Headers,
  given: AccountRuntime | null | undefined,
  run: (runtime: AccountRuntime) => Promise<T>,
): Promise<AccountPageResult<T>> {
  const runtime = given === undefined ? await resolveAccountRuntime(process.env, headers) : given;
  if (!runtime) return { ok: false, code: "unavailable", simulated: false };
  const simulated = runtime.checkout.mode === "simulated";
  try {
    return { ok: true, data: await run(runtime), simulated };
  } catch (error) {
    const refusal = error instanceof AccountError ? error : toAccountError(error);
    if (refusal.status >= 500) logCode(runtime, refusal.code, "req_page");
    return { ok: false, code: refusal.code, simulated };
  }
}

export async function canReuseProfile(headers: Headers) {
  const result = await page(headers, undefined, async (runtime) =>
    Boolean(runtime.readOrderConsents && (await sessionOf(runtime, headers))),
  );
  return result.ok && result.data;
}

export const signInPage = (headers: Headers, runtime?: AccountRuntime | null) =>
  page<SignInPageData>(headers, runtime, async (r) => ({
    view: viewOf(r, await currentSignin(r, headers), pageLanguage(headers)),
    notice: await publishedNotice(
      r.checkout.store,
      "account-notice",
      pageLanguage(headers),
      // Someone with an account can still sign in.
    ).catch(() => null),
    signedIn: (await sessionOf(r, headers)) !== null,
  }));

export const accountPage = (headers: Headers, runtime?: AccountRuntime | null) =>
  page<AccountView>(headers, runtime, (r) => viewAccount(r, headers));

export const accountReportPage = (
  headers: Headers,
  orderId: string,
  runtime?: AccountRuntime | null,
) => page<CustomerReport>(headers, runtime, (r) => accountReport(r, headers, orderId));

/** Never stops the order page: with accounts closed or broken there is just nothing to add. */
export async function orderAccount(
  headers: Headers,
  ref: string,
  runtime?: AccountRuntime | null,
): Promise<OrderAccountState> {
  const result = await page(headers, runtime, (r) => orderAccountState(r, headers, ref));
  return result.ok ? result.data : "none";
}
