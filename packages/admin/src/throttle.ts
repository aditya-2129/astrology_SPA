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
  rowIdFrom,
  type AttemptLimit,
} from "@arthaveda/core";
import type { RowOperation } from "@arthaveda/database";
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

/** An IPv6 address counts by its /64 network. */
export function networkOf(address: string): string {
  const value = address.trim().toLowerCase().split("%")[0]!;
  if (!value.includes(":")) return value;
  // An IPv4 address written as IPv6 counts as itself.
  const mapped = /(\d{1,3}(\.\d{1,3}){3})$/.exec(value);
  if (mapped) return mapped[1]!;
  const [head, tail] = value.split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const gap = tail === undefined ? 0 : Math.max(8 - left.length - right.length, 0);
  return [...left, ...Array<string>(gap).fill("0"), ...right]
    .slice(0, 4)
    .map((group) => group.replace(/^0+(?=.)/, ""))
    .join(":");
}

interface Counter {
  readonly name: string;
  readonly max: number;
  readonly rowId: string;
  readonly key: string;
  readonly start: string;
  readonly end: string;
}

function counter(
  runtime: AdminRuntime,
  name: string,
  subject: string,
  limit: AttemptLimit,
): Counter {
  const windowMs = limit.windowSeconds * 1000;
  const start = Math.floor(runtime.clock.nowMs() / windowMs) * windowMs;
  const key = `adm:${name}:${subject}:${start}`;
  return {
    name,
    max: limit.max,
    key,
    rowId: rowIdFrom("ctr_", key),
    start: new Date(start).toISOString(),
    end: new Date(start + windowMs).toISOString(),
  };
}

function counterRow(input: {
  rowId: string;
  key: string;
  metric: string;
  start: string;
  end: string;
  max: number;
  consumed: number;
}): RowOperation {
  return {
    kind: "create",
    table: "usage_counters",
    rowId: input.rowId,
    data: {
      counterKey: input.key,
      metric: input.metric,
      unit: "count",
      periodStart: input.start,
      periodEnd: input.end,
      hardLimit: input.max,
      consumed: input.consumed,
    },
  };
}

/** One row per lockout and window, however many requests are refused. */
async function recordLockout(
  runtime: AdminRuntime,
  full: Counter,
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
  counters: readonly Counter[],
  account: string,
  requestId: string,
): Promise<void> {
  const store = securityStore(runtime);
  const retryAfter = (c: Counter) =>
    Math.max(1, Math.ceil((Date.parse(c.end) - runtime.clock.nowMs()) / 1000));
  try {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const rows = await Promise.all(counters.map((c) => store.get("usage_counters", c.rowId)));
      // Checked before creating anything, so a locked-out caller cannot add rows.
      const full = counters.find((c, i) => Number(rows[i]?.consumed ?? 0) >= c.max);
      if (full) {
        await recordLockout(runtime, full, account, requestId);
        throw new AdminError("throttled", { retryAfter: retryAfter(full) });
      }
      for (const [i, c] of counters.entries()) {
        if (rows[i]) continue;
        try {
          await store.commit([
            counterRow({ ...c, metric: "admin_attempts", max: c.max, consumed: 0 }),
          ]);
        } catch (error) {
          if (!isStoreError(error) || error.code !== "conflict") throw error;
        }
      }
      try {
        await store.commit(
          counters.map((c) => ({
            kind: "increment" as const,
            table: "usage_counters" as const,
            rowId: c.rowId,
            column: "consumed",
            by: 1,
            max: c.max,
          })),
        );
        return;
      } catch (error) {
        if (!isStoreError(error) || (error.code !== "conflict" && error.code !== "limit")) {
          throw error;
        }
      }
    }
  } catch (error) {
    if (error instanceof AdminError) throw error;
    logCode(runtime, "attempt_counter_unavailable", requestId);
    throw new AdminError("unavailable");
  }
  throw new AdminError("throttled", { retryAfter: 1 });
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

function sessionCounter(runtime: AdminRuntime, sessionId: string): Counter {
  const key = `adm:mfaSession:${keyedTag(runtime, "session", sessionId)}`;
  const start = runtime.clock.nowIso();
  return {
    name: "mfaSession",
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
    return counterRow({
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
