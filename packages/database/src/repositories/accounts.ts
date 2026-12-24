/**
 * Rows of customer accounts. An account is a `customers` row with status `verified`. There is
 * deliberately no way to look one up by number. See docs/phase-06/implementation-plan.md section 9.
 */
import {
  ACCOUNT_RETENTION_DAYS,
  daysAfter,
  defaultClock,
  rowIdFrom,
  type Clock,
} from "@arthaveda/core";
import {
  MAX_QUERY_LIMIT,
  type Row,
  type RowData,
  type RowFilter,
  type RowOperation,
  type RowStore,
  type TableId,
} from "../store/port.ts";
import { auditRowId, createAuditRepository } from "./audit.ts";
import { lostRace, unchanged, update } from "./row-ops.ts";

export type ChallengePurpose = "sign_in" | "change_number";
export type AccessKind = "session" | "browser" | "recovery" | "pending_change";

/** Row IDs come from keyed digests, so an ID never leads back to a code or a cookie. */
export const challengeRowId = (codeDigest: string) => rowIdFrom("sgn_", codeDigest);
export const accessRowId = (kind: AccessKind, secretDigest: string) =>
  rowIdFrom("acc_", `${kind}:${secretDigest}`);
export const accountOrderId = (orderId: string) => rowIdFrom("aor_", orderId);

const EMPTY_CHALLENGE = { browserHash: null, phoneLookup: null, senderLookup: null } as const;

export function failChallengeOps(row: Row, failureCode: string): RowOperation[] {
  return [
    unchanged("signin_challenges", row),
    // The browser stays known, so that it can be told what happened.
    update("signin_challenges", row.$id, {
      ...EMPTY_CHALLENGE,
      browserHash: row.browserHash ?? null,
      status: "failed",
      failureCode,
    }),
  ];
}

export function usedChallengeOps(row: Row, accountId: string): RowOperation[] {
  return [
    unchanged("signin_challenges", row),
    update("signin_challenges", row.$id, {
      phoneLookup: null,
      senderLookup: null,
      status: "used",
      accountId,
    }),
  ];
}

export const createAccessOp = (rowId: string, data: RowData & { kind: AccessKind }) =>
  ({ kind: "create", table: "customer_access", rowId, data }) as const satisfies RowOperation;

/** Ends it at once. What was only needed to recognise someone goes at the same moment. */
export const endAccessOp = (row: Row, nowIso: string): RowOperation =>
  update("customer_access", row.$id, {
    revokedAt: nowIso,
    secretHash: null,
    senderLookup: null,
    newPhoneLookup: null,
    label: null,
  });

export const isLive = (row: Row, nowMs: number) =>
  typeof row.revokedAt !== "string" &&
  (typeof row.expiresAt !== "string" || Date.parse(row.expiresAt) > nowMs);

/**
 * Everything not ended yet, including rows whose time has passed. The numbers of sessions and
 * browsers are limited and every sign-in ends expired rows, so one page always holds them.
 */
export const openAccess = (store: RowStore, accountId: string): Promise<Row[]> =>
  store.list("customer_access", {
    filters: [
      { field: "accountId", op: "eq", value: accountId },
      { field: "revokedAt", op: "isNull" },
    ],
    limit: MAX_QUERY_LIMIT,
  });

export const linkedOrders = (store: RowStore, accountId: string): Promise<Row[]> =>
  store.list("account_orders", {
    filters: [
      { field: "accountId", op: "eq", value: accountId },
      { field: "status", op: "eq", value: "linked" },
    ],
    limit: MAX_QUERY_LIMIT,
  });

export const removeLinkOps = (link: Row): RowOperation[] => [
  unchanged("account_orders", link),
  update("account_orders", link.$id, { status: "removed", accountId: null }),
];

/** Empties the account and ends everything that opens it. Its orders are guest orders again. */
export function eraseAccountOps(
  account: Row,
  access: readonly Row[],
  links: readonly Row[],
  nowIso: string,
): RowOperation[] {
  return [
    unchanged("customers", account),
    update("customers", account.$id, {
      status: "anonymised",
      displayNameSealed: null,
      phoneSealed: null,
      phoneLookup: null,
      emailSealed: null,
      phoneVerifiedAt: null,
      preferredLanguage: null,
      retainUntil: null,
    }),
    ...access.map((row) => endAccessOp(row, nowIso)),
    ...links.map((row) =>
      update("account_orders", row.$id, { status: "removed", accountId: null }),
    ),
  ];
}

export interface AccountRetentionCounts {
  /** Ended sign-ins emptied. */
  readonly challenges: number;
  /** Ended sessions, browsers and recovery codes separated from their account. */
  readonly access: number;
  /** Accounts nobody used for 24 months, deleted. */
  readonly accounts: number;
  /** Changed by someone else at the same moment. Left for the next run. */
  readonly waiting: number;
}

/** One clean-up run for accounts. Without `apply` it does the same reading and saves nothing. */
export async function runAccountRetention(
  deps: { readonly store: RowStore; readonly clock?: Clock },
  options: { readonly apply: boolean; readonly requestId: string; readonly limit?: number },
): Promise<AccountRetentionCounts> {
  const { store } = deps;
  const clock = deps.clock ?? defaultClock;
  const audit = createAuditRepository({ store, clock });
  const nowIso = clock.nowIso();
  const limit = Math.min(options.limit ?? MAX_QUERY_LIMIT, MAX_QUERY_LIMIT);
  const ago = (days: number) => daysAfter(nowIso, -days);
  const counts = { challenges: 0, access: 0, accounts: 0, waiting: 0 };

  /** Emptied rows no longer match, so the next run finds the next ones. */
  const due = (table: TableId, only: RowFilter, date: string, before: string) =>
    store.list(table, {
      filters: [only, { field: date, op: "lte", value: before }],
      orderBy: { field: date, direction: "asc" },
      limit,
    });

  async function save(kind: "challenges" | "access" | "accounts", ops: readonly RowOperation[]) {
    try {
      if (options.apply) await store.commit(ops);
      counts[kind] += 1;
    } catch (error) {
      if (!lostRace(error)) throw error;
      counts.waiting += 1;
    }
  }

  const { challenge, endedAccess } = ACCOUNT_RETENTION_DAYS;
  const notEmpty = (field: string): RowFilter => ({ field, op: "gt", value: "" });
  const old = await due("signin_challenges", notEmpty("browserHash"), "expiresAt", ago(challenge));
  for (const row of old) {
    await save("challenges", [
      unchanged("signin_challenges", row),
      update("signin_challenges", row.$id, { ...EMPTY_CHALLENGE, accountId: null }),
    ]);
  }

  const ended = new Map<string, Row>();
  for (const date of ["revokedAt", "expiresAt"]) {
    const rows = await due("customer_access", notEmpty("accountId"), date, ago(endedAccess));
    for (const row of rows) ended.set(row.$id, row);
  }
  for (const row of ended.values()) {
    const revokedAt = String(row.revokedAt ?? row.expiresAt);
    await save("access", [
      endAccessOp(row, revokedAt),
      update("customer_access", row.$id, { accountId: null }),
    ]);
  }

  const verified: RowFilter = { field: "status", op: "eq", value: "verified" };
  const unused = await due("customers", verified, "retainUntil", nowIso);
  for (const account of unused) {
    const [access, links] = await Promise.all([
      openAccess(store, account.$id),
      linkedOrders(store, account.$id),
    ]);
    await save("accounts", [
      ...eraseAccountOps(account, access, links, nowIso),
      audit.appendOp(
        {
          actorType: "service",
          actorId: "retention",
          actionCode: "account.deleted",
          resourceType: "customer",
          resourceId: account.$id,
          outcome: "success",
          requestId: options.requestId,
          detail: { reason: "retention" },
        },
        auditRowId("retention", "account.deleted", account.$id),
      ),
    ]);
  }

  if (options.apply) {
    await audit.append({
      actorType: "service",
      actorId: "retention",
      actionCode: "account.retention_run",
      resourceType: "retention",
      resourceId: "accounts",
      outcome: "success",
      requestId: options.requestId,
      detail: counts,
    });
  }
  return counts;
}
