import { ORDER_REFUSALS } from "@arthaveda/database";
import { isAppError, isStoreError } from "@arthaveda/core";
import { CHECKOUT_ERROR_STATUS, type CheckoutErrorCode, type DetailProblems } from "./contract.ts";

/** A refusal. It carries a code only: nothing typed and nothing from the store. */
export class CheckoutError extends Error {
  readonly code: CheckoutErrorCode;
  readonly status: number;
  readonly fields: DetailProblems | undefined;
  readonly retryAfter: number | undefined;

  constructor(
    code: CheckoutErrorCode,
    extra: { readonly fields?: DetailProblems; readonly retryAfter?: number } = {},
  ) {
    super(code);
    this.name = "CheckoutError";
    this.code = code;
    this.status = CHECKOUT_ERROR_STATUS[code];
    this.fields = extra.fields;
    this.retryAfter = extra.retryAfter;
  }
}

/** Anything not understood becomes `unavailable`: refused, never allowed. */
export function toCheckoutError(error: unknown): CheckoutError {
  if (error instanceof CheckoutError) return error;
  if (isStoreError(error)) {
    return new CheckoutError(error.code === "unknown_outcome" ? "unknown_outcome" : "unavailable");
  }
  if (!isAppError(error)) return new CheckoutError("unavailable");
  switch (error.code) {
    case "invalid_request":
      return new CheckoutError("invalid_request");
    case "idempotency_mismatch":
      return new CheckoutError("already_ordered");
    case "unknown_outcome":
      return new CheckoutError("unknown_outcome");
    case "token_invalid":
    case "token_expired":
    case "token_revoked":
    case "token_exhausted":
      return new CheckoutError("order_unavailable");
    case "invalid":
      if (error.detailCode === "config_refused") {
        if (error.message === ORDER_REFUSALS.language) {
          return new CheckoutError("invalid_details", { fields: { language: "missing" } });
        }
        return new CheckoutError(
          error.message === ORDER_REFUSALS.ordering ? "ordering_paused" : "product_unavailable",
        );
      }
      if (error.detailCode === "language_missing") {
        return new CheckoutError("invalid_details", { fields: { language: "missing" } });
      }
      // Settings that cannot be trusted stop orders, and so do texts nobody could make a report of.
      return new CheckoutError(
        /^(config|content)_/.test(error.detailCode ?? "") ? "ordering_paused" : "unavailable",
      );
    default:
      return new CheckoutError("unavailable");
  }
}
