import { StoreError, type StoreErrorCode } from "@arthaveda/core";

export type AppwriteErrorPhase = "read" | "before_commit" | "during_commit";

interface ErrorLike {
  readonly type?: unknown;
  readonly code?: unknown;
  readonly cause?: unknown;
}

const NETWORK_REFUSED_CODES = new Set(["ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN"]);
const NETWORK_LOST_CODES = new Set([
  "ECONNRESET",
  "EPIPE",
  "ETIMEDOUT",
  "UND_ERR_CONNECT_TIMEOUT",
  "UND_ERR_SOCKET",
  "ABORT_ERR",
]);

function readErrorType(err: ErrorLike): string | undefined {
  return typeof err.type === "string" && err.type.length > 0 ? err.type : undefined;
}

function readHttpCode(err: ErrorLike): number | undefined {
  return typeof err.code === "number" ? err.code : undefined;
}

function readNetCode(err: unknown): string | undefined {
  if (typeof err !== "object" || err === null) return undefined;
  const rec = err as ErrorLike;
  if (typeof rec.code === "string") return rec.code;
  if (rec.cause && typeof rec.cause === "object") {
    const c = (rec.cause as ErrorLike).code;
    if (typeof c === "string") return c;
  }
  return undefined;
}

export function mapAppwriteError(error: unknown, phase: AppwriteErrorPhase): StoreError {
  if (error instanceof StoreError) return error;

  const rec = (typeof error === "object" && error !== null ? error : {}) as ErrorLike;
  const type = readErrorType(rec);
  const httpCode = readHttpCode(rec);
  const netCode = readNetCode(error);
  const name = error instanceof Error ? error.name : undefined;

  let code: StoreErrorCode = phase === "during_commit" ? "unknown_outcome" : "unavailable";

  if (
    type === "transaction_conflict" ||
    type === "row_already_exists" ||
    type === "row_unique_constraint_violation" ||
    type === "database_already_exists" ||
    type === "table_already_exists" ||
    type === "column_already_exists" ||
    type === "index_already_exists" ||
    type === "bucket_already_exists" ||
    type === "team_already_exists" ||
    httpCode === 409
  ) {
    code = "conflict";
  } else if (type === "column_limit_exceeded") {
    code = "limit";
  } else if (
    type === "row_not_found" ||
    type === "database_not_found" ||
    type === "table_not_found" ||
    type === "bucket_not_found" ||
    type === "team_not_found" ||
    httpCode === 404
  ) {
    code = "not_found";
  } else if (httpCode === 429) {
    code = "unavailable";
  } else if (httpCode === 408 && phase === "during_commit") {
    code = "unknown_outcome";
  } else if (httpCode !== undefined && httpCode >= 400 && httpCode < 500) {
    code = "invalid";
  } else if (phase === "during_commit") {
    if (
      (httpCode !== undefined && httpCode >= 500) ||
      (netCode !== undefined &&
        (NETWORK_LOST_CODES.has(netCode) || NETWORK_REFUSED_CODES.has(netCode))) ||
      name === "AbortError" ||
      name === "TimeoutError" ||
      httpCode === undefined
    ) {
      code = "unknown_outcome";
    }
  } else if (
    (netCode !== undefined && NETWORK_REFUSED_CODES.has(netCode)) ||
    (httpCode !== undefined && httpCode >= 500)
  ) {
    code = "unavailable";
  } else if (
    (netCode !== undefined && NETWORK_LOST_CODES.has(netCode)) ||
    name === "AbortError" ||
    name === "TimeoutError"
  ) {
    code = phase === "before_commit" ? "unavailable" : "unknown_outcome";
  }

  // Deliberately drop the raw provider message so no secrets or details leak.
  return new StoreError(code, `Appwrite store error (${code})`, type);
}
