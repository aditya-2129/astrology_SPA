/**
 * Attempt limits, counted in the store before the identity service is asked, so they survive
 * restarts and are shared by every instance. Keys hold keyed tags only, never an address or email.
 * See docs/phase-04/implementation-plan.md section 7.
 */
import { createHmac } from "node:crypto";
import {
  ATTEMPT_LIMITS,
  MFA_CODES_PER_SESSION,
  SESSION_LIMITS,
  addSecondsIso,
  isStoreError,
  networkOf,
  rowIdFrom,
  type AttemptLimit,
} from "@arthaveda/core";
import {
  attemptCounter,
  attemptCounterRow,
  takeAttempts,
  type AttemptCounter,
} from "@arthaveda/database";
import { deriveKey } from "./cookies.ts";
import { AdminError } from "./errors.ts";
import { auditOf, logCode, securityStore, type AdminRuntime } from "./runtime.ts";

export function keyedTag(runtime: AdminRuntime, label: string, value: string): string {
  return createHmac("sha256", deriveKey(runtime.secret, "throttle"))
    .update(`${label}:${value}`)
    .digest("hex")
    .slice(0, 32);
}

export const accountTag = (runtime: AdminRuntime, email: string) =>
  keyedTag(runtime, "account", email.trim().toLowerCase());

export { networkOf };

const counter = (
  runtime: AdminRuntime,
  name: string,
  subject: string,
  limit: AttemptLimit,
): AttemptCounter =>
  attemptCounter({
    prefix: "adm",
    metric: "admin_attempts",
    name,
    subject,
    limit,
    nowMs: runtime.clock.nowMs(),
  });

/** One row per lockout and window, however many requests are refused. */
async function recordLockout(
  runtime: AdminRuntime,
  full: AttemptCounter,
  account: string,
  requestId: string,
) {
  try {
    await auditOf(runtime).append(
      {
        actorType: "system",
        actorId: "anonymous",
        actionCode: "signin.throttled",
        resourceType: "account",
        resourceId: account,
        outcome: "denied",
        detail: { reason: full.name },
        requestId,
      },
      rowIdFrom("aud_", `${full.key}:throttled`),
    );
  } catch (error) {
    // A second account hitting a shared limit finds the row already there.
    if ((error as { code?: unknown }).code !== "idempotency_mismatch") {
      logCode(runtime, "audit_write_failed", requestId);
    }
  }
}

/**
 * Takes one attempt from every counter in a single transaction, or none. Counters that cannot be
 * read or written refuse the request: it never continues uncounted.
 */
async function reserve(
  runtime: AdminRuntime,
  counters: readonly AttemptCounter[],
  account: string,
  requestId: string,
): Promise<void> {
  try {
    const result = await takeAttempts(securityStore(runtime), counters, () =>
      runtime.clock.nowMs(),
    );
    if (result.ok) return;
    if (result.full) await recordLockout(runtime, result.full, account, requestId);
    throw new AdminError("throttled", { retryAfter: result.retryAfter });
  } catch (error) {
    if (error instanceof AdminError) throw error;
    logCode(runtime, "attempt_counter_unavailable", requestId);
    throw new AdminError("unavailable");
  }
}

export async function reservePasswordAttempt(
  runtime: AdminRuntime,
  input: { account: string; deviceId: string | null; requestId: string },
): Promise<void> {
  const address = keyedTag(runtime, "address", networkOf(runtime.clientAddress));
  const { account } = input;
  const counters = input.deviceId
    ? [
        counter(
          runtime,
          "passwordKnownDevice",
          keyedTag(runtime, "device", `${account}:${input.deviceId}`),
          ATTEMPT_LIMITS.passwordKnownDevice,
        ),
      ]
    : [
        counter(
          runtime,
          "passwordAccountAddress",
          keyedTag(runtime, "pair", `${account}:${address}`),
          ATTEMPT_LIMITS.passwordAccountAddress,
        ),
        counter(runtime, "passwordAddress", address, ATTEMPT_LIMITS.passwordAddress),
        counter(runtime, "passwordAccount", account, ATTEMPT_LIMITS.passwordAccount),
        counter(runtime, "passwordEveryone", "all", ATTEMPT_LIMITS.passwordEveryone),
      ];
  await reserve(runtime, counters, account, input.requestId);
}

function sessionCounter(runtime: AdminRuntime, sessionId: string): AttemptCounter {
  const key = `adm:mfaSession:${keyedTag(runtime, "session", sessionId)}`;
  const start = runtime.clock.nowIso();
  return {
    name: "mfaSession",
    metric: "admin_attempts",
    max: MFA_CODES_PER_SESSION,
    key,
    rowId: rowIdFrom("ctr_", key),
    start,
    end: addSecondsIso(start, SESSION_LIMITS.absoluteSeconds),
  };
}

export interface CodeAttempt {
  /** A correct code gives its attempt back, so only wrong codes use up the limit. */
  release(): Promise<void>;
  /** True once this session has had its last wrong code. */
  isSessionSpent(): Promise<boolean>;
}

export async function reserveCodeAttempt(
  runtime: AdminRuntime,
  input: {
    sessionId: string;
    userId: string;
    account: string;
    deviceId: string | null;
    requestId: string;
  },
): Promise<CodeAttempt> {
  const perSession = sessionCounter(runtime, input.sessionId);
  const perAccount = input.deviceId
    ? counter(
        runtime,
        "mfaKnownDevice",
        keyedTag(runtime, "mfaDevice", `${input.userId}:${input.deviceId}`),
        ATTEMPT_LIMITS.mfaKnownDevice,
      )
    : counter(
        runtime,
        "mfaAccount",
        keyedTag(runtime, "mfaUser", input.userId),
        ATTEMPT_LIMITS.mfaAccount,
      );
  const counters = [perSession, perAccount];
  await reserve(runtime, counters, input.account, input.requestId);
  const store = securityStore(runtime);
  return {
    async release() {
      await store
        .commit(
          counters.map((c) => ({
            kind: "decrement" as const,
            table: "usage_counters" as const,
            rowId: c.rowId,
            column: "consumed",
            by: 1,
            min: 0,
          })),
        )
        .catch(() => undefined);
    },
    async isSessionSpent() {
      const row = await store.get("usage_counters", perSession.rowId).catch(() => null);
      return Number(row?.consumed ?? MFA_CODES_PER_SESSION) >= MFA_CODES_PER_SESSION;
    },
  };
}

/** A code can be accepted for about 90 seconds. A five minute claim window covers that. */
const CLAIM_MS = 5 * 60 * 1000;

/**
 * Uses up a code before it is sent on, whatever the identity service does with it. An authenticator
 * code is claimed for this window and the next, so a repeat across the boundary also conflicts.
 */
export async function claimCode(
  runtime: AdminRuntime,
  input: { userId: string; code: string; kind: "totp" | "recovery" },
): Promise<boolean> {
  const tag = keyedTag(runtime, "code", `${input.userId}:${input.kind}:${input.code}`);
  const now = runtime.clock.nowMs();
  const bucket = Math.floor(now / CLAIM_MS);
  const buckets = input.kind === "totp" ? [bucket, bucket + 1] : [0];
  const rows = buckets.map((b) => {
    const key = `adm:used:${tag}:${b}`;
    return attemptCounterRow({
      rowId: rowIdFrom("ctr_", key),
      key,
      metric: "admin_used_code",
      start: new Date(now).toISOString(),
      end: new Date(now + 2 * CLAIM_MS).toISOString(),
      max: 1,
      consumed: 1,
    });
  });
  try {
    await securityStore(runtime).commit(rows);
    return true;
  } catch (error) {
    if (isStoreError(error) && error.code === "conflict") return false;
    throw new AdminError("unavailable");
  }
}
