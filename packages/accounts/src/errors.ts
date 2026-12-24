import { isAppError, isStoreError } from "@arthaveda/core";
import { ACCOUNT_ERROR_STATUS, type AccountErrorCode } from "./contract.ts";

/** A refusal. It carries a code only: nothing typed and nothing from the store. */
export class AccountError extends Error {
  readonly code: AccountErrorCode;
  readonly status: number;
  readonly retryAfter: number | undefined;

  constructor(code: AccountErrorCode, retryAfter?: number) {
    super(code);
    this.name = "AccountError";
    this.code = code;
    this.status = ACCOUNT_ERROR_STATUS[code];
    this.retryAfter = retryAfter;
  }
}

/** Anything not understood becomes `unavailable`: refused, never allowed. */
export function toAccountError(error: unknown): AccountError {
  if (error instanceof AccountError) return error;
  const code = isStoreError(error) || isAppError(error) ? error.code : null;
  if (code === "invalid_request" || code === "unknown_outcome") return new AccountError(code);
  return new AccountError("unavailable");
}
