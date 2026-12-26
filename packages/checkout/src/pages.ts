/** What the guest pages show before the browser does anything. */
import { checkBurst } from "./read-limits.ts";
import { pageLanguage } from "@arthaveda/core";
import type {
  CheckoutErrorCode,
  CustomerReport,
  Offer,
  OrderViewWithProgress,
} from "./contract.ts";
import { resolveCheckoutRuntime } from "./environment.ts";
import { CheckoutError, toCheckoutError } from "./errors.ts";
import { parseSlug } from "./input.ts";
import { logCode, type CheckoutRuntime } from "./runtime.ts";
import { loadOffer } from "./services/offer.ts";
import { readReport } from "./services/read-report.ts";
import { viewOrder } from "./services/view-order.ts";

export type PageResult<T> =
  | { readonly ok: true; readonly data: T; readonly simulated: boolean }
  | { readonly ok: false; readonly code: CheckoutErrorCode; readonly simulated: boolean };

async function page<T>(
  headers: Headers,
  given: CheckoutRuntime | null | undefined,
  run: (runtime: CheckoutRuntime) => Promise<T>,
): Promise<PageResult<T>> {
  const runtime = given === undefined ? await resolveCheckoutRuntime(process.env, headers) : given;
  if (!runtime) return { ok: false, code: "ordering_paused", simulated: false };
  const simulated = runtime.mode === "simulated";
  try {
    return { ok: true, data: await run(runtime), simulated };
  } catch (error) {
    const refusal = toCheckoutError(error);
    if (refusal.status >= 500) logCode(runtime, refusal.code, "req_page");
    return { ok: false, code: refusal.code, simulated };
  }
}

export const orderFormPage = (headers: Headers, slug: string, runtime?: CheckoutRuntime | null) =>
  page<Offer>(headers, runtime, (r) => {
    checkBurst(r, "form");
    let known: string;
    try {
      known = parseSlug(slug);
    } catch {
      throw new CheckoutError("product_unavailable");
    }
    return loadOffer(r, known, pageLanguage(headers));
  });

export const myOrderPage = (headers: Headers, ref: string, runtime?: CheckoutRuntime | null) =>
  page<OrderViewWithProgress>(headers, runtime, (r) => {
    checkBurst(r, "status");
    return viewOrder(r, headers, ref);
  });

export const myReportPage = (headers: Headers, ref: string, runtime?: CheckoutRuntime | null) =>
  page<CustomerReport>(headers, runtime, (r) => {
    checkBurst(r, "status");
    return readReport(r, headers, ref);
  });
