import {
  IdentityError,
  REPORT_PROBLEMS,
  isAppError,
  isStoreError,
  type IdentityErrorCode,
} from "@arthaveda/core";
import { ADMIN_ERROR_STATUS, type AdminErrorCode } from "./contract.ts";

export interface AdminErrorExtra {
  readonly fields?: readonly string[];
  readonly retryAfter?: number;
  /** For the audit log only, when the code does not say which rule refused. Never sent. */
  readonly reason?: "owner_role" | "own_membership" | "not_an_owner";
  /** The request named a reserved row or scope. For the audit log only. */
  readonly reserved?: boolean;
}

/** Refusals that already have their audit row, so no second one is written. */
const audited = new WeakSet<object>();

export function markAudited<T>(error: T): T {
  if (typeof error === "object" && error !== null) audited.add(error);
  return error;
}

export const isAudited = (error: unknown): boolean =>
  typeof error === "object" && error !== null && audited.has(error);

/** A refusal. It carries a code only: nothing from the identity provider or the store. */
export class AdminError extends Error {
  readonly code: AdminErrorCode;
  readonly status: number;
  readonly fields: readonly string[] | undefined;
  readonly retryAfter: number | undefined;
  readonly reason: AdminErrorExtra["reason"];
  readonly reserved: boolean;

  constructor(code: AdminErrorCode, extra: AdminErrorExtra = {}) {
    super(code);
    this.name = "AdminError";
    this.code = code;
    this.status = ADMIN_ERROR_STATUS[code];
    this.fields = extra.fields;
    this.retryAfter = extra.retryAfter;
    this.reason = extra.reason;
    this.reserved = extra.reserved ?? false;
  }
}

const FROM_IDENTITY: Record<IdentityErrorCode, AdminErrorCode> = {
  invalid_credentials: "signin_failed",
  more_factors_required: "mfa_required",
  invalid_code: "code_invalid",
  challenge_expired: "code_invalid",
  challenge_required: "fresh_auth_required",
  session_invalid: "session_required",
  not_permitted: "forbidden",
  refused: "service_refused",
  not_found: "not_found",
  unavailable: "unavailable",
  unknown_outcome: "unknown_outcome",
};

const SAFE_PATH = /^[A-Za-z0-9_.[\]-]{1,100}$/;

/** Anything not understood becomes `unavailable`: refused, never allowed. */
export function toAdminError(error: unknown): AdminError {
  if (error instanceof AdminError) return error;
  if (error instanceof IdentityError) return new AdminError(FROM_IDENTITY[error.code]);
  if (isStoreError(error)) {
    if (error.code === "conflict") return new AdminError("stale");
    if (error.code === "limit") return new AdminError("limit");
    if (error.code === "not_found") return new AdminError("not_found");
    if (error.code === "unknown_outcome") return new AdminError("unknown_outcome");
    return new AdminError("unavailable");
  }
  if (isAppError(error)) {
    switch (error.code) {
      case "stale":
      case "conflict":
        return new AdminError("stale");
      case "idempotency_mismatch":
      case "invalid_transition":
      case "not_found":
      case "limit":
      case "unknown_outcome":
        return new AdminError(error.code);
      case "forbidden":
        return new AdminError(error.detailCode === "owner_only" ? "owner_only" : "forbidden");
      case "invalid": {
        const detail = error.detailCode ?? "";
        if (detail === "site_problems" || detail === "no_pages") return new AdminError(detail);
        if (["definition_missing", "language_missing"].includes(detail)) {
          return new AdminError("product_incomplete");
        }
        if (["config_invalid", "page_languages_differ", "page_claim"].includes(detail)) {
          const path = /at "([^"]*)"/.exec(error.message)?.[1];
          return new AdminError(
            "config_invalid",
            path && SAFE_PATH.test(path) ? { fields: [path] } : {},
          );
        }
        if (["report_damaged", ...REPORT_PROBLEMS].includes(error.detailCode ?? "")) {
          return new AdminError("report_blocked");
        }
        return new AdminError(
          ["config_corrupt", "content_corrupt", "page_corrupt"].includes(error.detailCode ?? "")
            ? "unavailable"
            : "invalid_request",
        );
      }
      default:
        return new AdminError("unavailable");
    }
  }
  return new AdminError("unavailable");
}
