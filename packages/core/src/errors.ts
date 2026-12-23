export type StoreErrorCode =
  "conflict" | "limit" | "not_found" | "invalid" | "unavailable" | "unknown_outcome";

export type AppErrorCode =
  | StoreErrorCode
  | "stale"
  | "idempotency_mismatch"
  | "lease_lost"
  | "attempts_exhausted"
  | "quota_exhausted"
  | "forbidden_table"
  | "invalid_transition"
  | "invalid_request"
  | "invalid_env"
  | "token_invalid"
  | "token_expired"
  | "token_revoked"
  | "token_exhausted"
  | "drift"
  | "gate_refused"
  | "schema_invalid"
  | "migration_invalid"
  | "seed_conflict"
  | "resource_failed"
  | "resource_stuck"
  | "resource_timeout";

export class AppError extends Error {
  readonly code: AppErrorCode;
  readonly detailCode: string | undefined;

  constructor(code: AppErrorCode, message: string, detailCode?: string) {
    super(message);
    this.name = "AppError";
    this.code = code;
    this.detailCode = detailCode;
  }
}

export class StoreError extends Error {
  readonly code: StoreErrorCode;
  readonly providerType: string | undefined;

  constructor(code: StoreErrorCode, message: string, providerType?: string) {
    super(message);
    this.name = "StoreError";
    this.code = code;
    this.providerType = providerType;
  }
}

export function isStoreError(value: unknown): value is StoreError {
  return value instanceof StoreError;
}

export function isAppError(value: unknown): value is AppError {
  return value instanceof AppError;
}
