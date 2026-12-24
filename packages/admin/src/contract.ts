/**
 * Request, response and error types for the admin API. No runtime import, safe for the browser.
 * The endpoint list is in docs/phase-04/admin-api.md.
 */

export const ADMIN_ERROR_STATUS = {
  invalid_request: 400,
  signin_failed: 401,
  code_invalid: 401,
  session_required: 401,
  mfa_required: 403,
  enrolment_closed: 403,
  forbidden: 403,
  fresh_auth_required: 403,
  bad_origin: 403,
  locked_setting: 403,
  self_approval: 403,
  last_owner: 403,
  not_found: 404,
  stale: 409,
  idempotency_mismatch: 409,
  invalid_transition: 409,
  change_in_progress: 409,
  duplicate_code: 409,
  config_invalid: 422,
  limit: 422,
  throttled: 429,
  service_refused: 502,
  admin_unavailable: 503,
  unavailable: 503,
  unknown_outcome: 503,
} as const;

export type AdminErrorCode = keyof typeof ADMIN_ERROR_STATUS;

export type AdminResponse<T> =
  | { readonly ok: true; readonly data: T }
  | {
      readonly ok: false;
      readonly code: AdminErrorCode;
      readonly requestId: string;
      /** For `config_invalid`: the paths that were refused. */
      readonly fields?: readonly string[];
    };

/** Every request other than GET must carry this header with the value `1`. */
export const ADMIN_REQUEST_HEADER = "x-arthaveda-admin";

export type SignInNext = "verify" | "enrol";

export interface Me {
  readonly userId: string;
  readonly displayName: string;
  readonly roles: readonly string[];
  readonly capabilities: readonly string[];
  readonly via: "password" | "totp" | "recovery";
  readonly freshUntil: string | null;
  readonly idleExpiresAt: string;
  readonly absoluteExpiresAt: string;
  readonly recoveryCodesMissing: boolean;
  readonly simulated: boolean;
}

export type SelfApproval = "none" | "allowed" | "refused";

export interface ReleaseDifference {
  readonly kind: "setting" | "flag" | "language" | "provider" | "product" | "productVersion";
  readonly ref: string;
  readonly scope?: string;
  readonly scopeId?: string;
  /** Null when it is new, or when it is removed. */
  readonly before: unknown;
  readonly after: unknown;
}
