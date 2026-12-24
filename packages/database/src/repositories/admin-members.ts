/**
 * The current state of each admin member: role, authenticator, setup window and which sessions
 * still count. One row per person in `settings`, under the reserved `system` scope. The audit log
 * is history only, so its old rows can be deleted. See docs/phase-04/implementation-plan.md
 * section 5.
 */
import {
  AppError,
  auditRetentionCutoff,
  canonicalJson,
  defaultClock,
  defaultIdSource,
  digest,
  isStoreError,
  rowIdFrom,
  type Clock,
  type IdSource,
} from "@arthaveda/core";
import type { Row, RowData, RowOperation, RowStore } from "../store/port.ts";
import { createAuditRepository, type AuditEntry } from "./audit.ts";
import { listAll } from "./configuration-rows.ts";

export const MEMBER_STATE_KEY = "admin.member";
const MEMBER_STATE_GUARD_KEY = "admin.member.guard";
const ATTEMPTS = 4;

export interface AdminMemberState {
  readonly userId: string;
  /** Empty once the member was removed. */
  readonly roles: readonly string[];
  /** The authenticator this person has now was set up through this app. */
  readonly authenticator: boolean;
  readonly enrolmentOpenUntil: string | null;
  /** A session counts only while it carries this number. Raising it ends every session here. */
  readonly sessionEpoch: number;
}

export type AdminMemberChange = Partial<Omit<AdminMemberState, "userId">>;

/** As saved. `auditId` is the row written in the same transaction. */
interface SavedState extends AdminMemberState {
  readonly rev: number;
  readonly changedAt: string;
  readonly auditId: string;
}

export interface AdminMemberDeps {
  readonly store: RowStore;
  readonly clock?: Clock;
  readonly ids?: IdSource;
  /** Called when a row exists but cannot be trusted, so the refusal can be logged. */
  readonly onRefused?: () => void;
}

export const memberStateRowId = (userId: string) => rowIdFrom("adm_", `admin-member:${userId}`);

export const enrolmentIsOpen = (state: AdminMemberState | null, nowMs: number): boolean =>
  state?.enrolmentOpenUntil != null && Date.parse(state.enrolmentOpenUntil) > nowMs;

function parse(row: Row): SavedState | null {
  const json = String(row.valueJson);
  if (row.checksum !== digest(json)) return null;
  let saved: SavedState;
  try {
    saved = JSON.parse(json) as SavedState;
  } catch {
    return null;
  }
  const valid =
    row.$id === memberStateRowId(String(saved?.userId)) &&
    row.scopeId === saved.userId &&
    row.rev === saved.rev &&
    Array.isArray(saved.roles) &&
    typeof saved.authenticator === "boolean" &&
    Number.isSafeInteger(saved.sessionEpoch) &&
    typeof saved.auditId === "string" &&
    !Number.isNaN(Date.parse(saved.changedAt));
  return valid ? saved : null;
}

export function createAdminMemberRepository(deps: AdminMemberDeps) {
  const { store } = deps;
  const clock = deps.clock ?? defaultClock;
  const ids = deps.ids ?? defaultIdSource;
  const history = createAuditRepository({ store, clock, ids });

  /**
   * A row counts only if its audit row says the same. Once that audit row is old enough to have
   * been deleted, it may be missing.
   */
  async function trusted(row: Row): Promise<SavedState | null> {
    const state = parse(row);
    if (state) {
      const record = await history.get(state.auditId);
      const agrees = record
        ? record.outcome === "success" &&
          record.resourceId === state.userId &&
          record.detail.checksum === row.checksum
        : Date.parse(state.changedAt) < Date.parse(auditRetentionCutoff(clock.nowIso()));
      if (agrees) return state;
    }
    deps.onRefused?.();
    return null;
  }

  /** Null when there is no state, or when it is damaged or disagrees with the audit log. */
  async function get(userId: string): Promise<AdminMemberState | null> {
    const row = await store.get("settings", memberStateRowId(userId));
    return row ? trusted(row) : null;
  }

  /** Every recorded person by user ID. Null marks a row that cannot be trusted. */
  async function list(): Promise<ReadonlyMap<string, AdminMemberState | null>> {
    const rows = await listAll(store, "settings", [
      { field: "scope", op: "eq", value: "system" },
      { field: "settingKey", op: "eq", value: MEMBER_STATE_KEY },
    ]);
    const states = await Promise.all(
      rows.map(async (row) => [String(row.scopeId), await trusted(row)] as const),
    );
    return new Map(states);
  }

  const systemRow = (scopeId: string, key: string, version: number, json: string): RowData => ({
    scope: "system",
    scopeId,
    settingKey: key,
    version,
    status: "published",
    valueType: "json",
    valueJson: json,
    checksum: digest(json),
    isPublic: false,
    rev: 0,
  });

  /**
   * Changes the state and writes its audit row in one transaction: both are saved or neither is.
   * `next` sees the state as it is now and runs again if someone else changed it first. A row
   * that cannot be trusted counts as no access, so changing it can never restore any.
   */
  async function change(input: {
    readonly userId: string;
    readonly next: (current: AdminMemberState) => AdminMemberChange;
    readonly entry: AuditEntry;
    readonly auditId?: string;
    /** Further audit rows for the same change. */
    readonly also?: readonly AuditEntry[];
  }): Promise<AdminMemberState> {
    const { userId } = input;
    const rowId = memberStateRowId(userId);
    const auditId = input.auditId ?? `aud_${ids.randomHex(16)}`;
    for (let attempt = 1; ; attempt += 1) {
      const row = await store.get("settings", rowId);
      const rev = row ? Number(row.rev) + 1 : 0;
      const current: AdminMemberState = (row && (await trusted(row))) ?? {
        userId,
        roles: [],
        authenticator: false,
        enrolmentOpenUntil: null,
        // Above any number already given out: each change raises it by one at most.
        sessionEpoch: 2 * rev + 1,
      };
      const wanted = { ...current, ...input.next(current) };
      const changedAt = clock.nowIso();
      const state: SavedState = {
        userId,
        roles: [...wanted.roles].sort(),
        authenticator: wanted.authenticator,
        enrolmentOpenUntil: wanted.enrolmentOpenUntil,
        sessionEpoch: wanted.sessionEpoch,
        rev,
        changedAt,
        auditId,
      };
      const json = canonicalJson(state);
      const data = { ...systemRow(userId, MEMBER_STATE_KEY, 1, json), rev };
      const entry = {
        ...input.entry,
        detail: { ...input.entry.detail, checksum: digest(json) },
      };
      const operations: RowOperation[] = row
        ? [
            // The store has no conditional update. Two writers from the same `rev` conflict here.
            {
              kind: "create",
              table: "settings",
              rowId: rowIdFrom("adm_", `admin-member-guard:${userId}:${rev}`),
              data: systemRow(userId, MEMBER_STATE_GUARD_KEY, rev, "{}"),
            },
            { kind: "update", table: "settings", rowId, data },
          ]
        : [{ kind: "create", table: "settings", rowId, data }];
      operations.push(history.appendOp(entry, auditId));
      for (const other of input.also ?? []) operations.push(history.appendOp(other));
      try {
        await store.commit(operations);
        return state;
      } catch (error) {
        if (!isStoreError(error)) throw error;
        if (error.code !== "conflict" && error.code !== "unknown_outcome") throw error;
        // This very change was saved, although the answer was lost or it was sent twice.
        const saved = await history.get(auditId);
        if (saved) {
          if (saved.actionCode === entry.actionCode && saved.resourceId === entry.resourceId) {
            return (await get(userId)) ?? state;
          }
          throw new AppError("idempotency_mismatch", "Audit row holds another change");
        }
        if (error.code === "unknown_outcome" || attempt >= ATTEMPTS) throw error;
      }
    }
  }

  return { get, list, change };
}

export type AdminMemberRepository = ReturnType<typeof createAdminMemberRepository>;
