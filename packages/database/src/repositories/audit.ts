/**
 * The audit log. It can add and read rows. There is deliberately no way to change or remove one.
 * It is history only: who has access now is in admin-members.ts, so old rows can be deleted.
 * See docs/phase-04/implementation-plan.md section 6.
 */
import {
  AUDIT_ACTIONS,
  AUDIT_ACTION_GROUPS,
  AUDIT_PAGE_SIZE,
  AppError,
  canonicalJson,
  defaultClock,
  defaultIdSource,
  isStoreError,
  parseAuditDetail,
  rowIdFrom,
  type AuditAction,
  type AuditDetail,
  type AuditGroup,
  type Clock,
  type IdSource,
  type Logger,
} from "@arthaveda/core";
import type { Row, RowFilter, RowOperation, RowStore } from "../store/port.ts";

export type AuditActorType = "admin" | "service" | "customer" | "system";
export type AuditOutcome = "success" | "denied" | "failed";

export interface AuditEntry {
  readonly actorType: AuditActorType;
  readonly actorId: string;
  readonly actionCode: AuditAction;
  readonly resourceType: string;
  readonly resourceId: string;
  readonly outcome: AuditOutcome;
  readonly detail?: AuditDetail;
  readonly requestId: string;
}

export interface AuditRecord extends Required<Omit<AuditEntry, "detail">> {
  readonly id: string;
  readonly detail: AuditDetail;
  readonly occurredAt: string;
  readonly sequence: number;
}

export interface AuditListQuery {
  readonly group?: AuditGroup;
  readonly actorId?: string;
  readonly resource?: { readonly type: string; readonly id: string };
  /** The `nextCursor` of the previous page. */
  readonly cursor?: string;
  readonly limit?: number;
}

export interface AuditDeps {
  readonly store: RowStore;
  readonly clock?: Clock;
  readonly ids?: IdSource;
}

/** One row per actor, action and idempotency key, so a repeated submission cannot write twice. */
export function auditRowId(actorId: string, actionCode: AuditAction, idempotencyKey: string) {
  return rowIdFrom("aud_", canonicalJson([actorId, actionCode, idempotencyKey]));
}

function checkedText(value: string, max: number, field: string): string {
  // Identifiers are codes. This keeps addresses and free text out of every column.
  const ok = typeof value === "string" && value.length <= max && /^[A-Za-z0-9_.:*-]+$/.test(value);
  if (!ok) throw new AppError("invalid", `Audit field "${field}" was refused`);
  return value;
}

function rowFor(entry: AuditEntry, rowId: string, occurredAt: string): RowOperation {
  if (!AUDIT_ACTIONS.includes(entry.actionCode)) {
    throw new AppError("invalid", "Unknown audit action");
  }
  const detail = entry.detail === undefined ? {} : parseAuditDetail(entry.detail);
  return {
    kind: "create",
    table: "audit_logs",
    rowId,
    data: {
      actorType: entry.actorType,
      actorId: checkedText(entry.actorId, 36, "actorId"),
      actionCode: entry.actionCode,
      resourceType: checkedText(entry.resourceType, 64, "resourceType"),
      resourceId: checkedText(entry.resourceId, 36, "resourceId"),
      outcome: entry.outcome,
      ...(Object.keys(detail).length > 0 ? { detailJson: canonicalJson(detail) } : {}),
      requestId: checkedText(entry.requestId, 64, "requestId"),
      occurredAt,
    },
  };
}

function toRecord(row: Row): AuditRecord {
  return {
    id: row.$id,
    actorType: row.actorType as AuditActorType,
    actorId: String(row.actorId),
    actionCode: row.actionCode as AuditAction,
    resourceType: String(row.resourceType),
    resourceId: String(row.resourceId),
    outcome: row.outcome as AuditOutcome,
    detail: row.detailJson ? (JSON.parse(String(row.detailJson)) as AuditDetail) : {},
    requestId: String(row.requestId),
    occurredAt: String(row.occurredAt),
    sequence: Number(row.$sequence ?? 0),
  };
}

export function createAuditRepository(deps: AuditDeps) {
  const { store } = deps;
  const clock = deps.clock ?? defaultClock;
  const ids = deps.ids ?? defaultIdSource;

  const newRowId = () => `aud_${ids.randomHex(16)}`;

  /** The row as an operation, to be committed in the same transaction as the change. */
  function appendOp(entry: AuditEntry, rowId: string = newRowId()): RowOperation {
    return rowFor(entry, rowId, clock.nowIso());
  }

  async function get(id: string): Promise<AuditRecord | null> {
    const row = await store.get("audit_logs", id);
    return row ? toRecord(row) : null;
  }

  /** Throws unless the row is known to be saved. */
  async function append(entry: AuditEntry, rowId: string = newRowId()): Promise<void> {
    const operation = appendOp(entry, rowId);
    try {
      await store.commit([operation]);
    } catch (error) {
      if (!isStoreError(error)) throw error;
      if (error.code !== "unknown_outcome" && error.code !== "conflict") throw error;
      const saved = await get(rowId);
      if (!saved) throw error;
      const same =
        saved.actorId === entry.actorId &&
        saved.actionCode === entry.actionCode &&
        saved.resourceId === entry.resourceId &&
        saved.outcome === entry.outcome &&
        canonicalJson(saved.detail) === canonicalJson(entry.detail ?? {});
      if (!same) throw new AppError("idempotency_mismatch", "Audit row holds another event");
    }
  }

  /**
   * For events that must go ahead anyway: refusals and sign-out. A failure is logged by code.
   */
  async function appendBestEffort(
    entry: AuditEntry,
    logger: Logger,
    rowId?: string,
  ): Promise<boolean> {
    try {
      await append(entry, rowId);
      return true;
    } catch {
      logger.write({
        time: clock.nowIso(),
        level: "error",
        event: "audit",
        code: "audit_write_failed",
        requestId: entry.requestId,
      });
      return false;
    }
  }

  /**
   * For changes made in the identity service, which cannot share a transaction. The request is
   * recorded first, and nothing happens if that fails. `recorded: false` means the change was
   * made but its result could not be saved.
   */
  async function recordedChange<T>(input: {
    readonly requested: AuditEntry;
    readonly change: () => Promise<T>;
    readonly result: Omit<AuditEntry, "outcome">;
  }): Promise<{ value: T; recorded: boolean }> {
    await append(input.requested);
    let value: T;
    try {
      value = await input.change();
    } catch (error) {
      // An unknown outcome stays unfinished: neither result would be true.
      if ((error as { code?: unknown }).code !== "unknown_outcome") {
        await append({ ...input.result, outcome: "failed" }).catch(() => undefined);
      }
      throw error;
    }
    try {
      await append({ ...input.result, outcome: "success" });
      return { value, recorded: true };
    } catch {
      return { value, recorded: false };
    }
  }

  /** Newest first. Every query starts with resource, actor or action, matching an index. */
  async function list(
    query: AuditListQuery = {},
  ): Promise<{ records: AuditRecord[]; nextCursor: string | null }> {
    const limit = query.limit ?? AUDIT_PAGE_SIZE;
    const actions = query.group ? AUDIT_ACTION_GROUPS[query.group] : AUDIT_ACTIONS;
    const filters: RowFilter[] = [];
    if (query.resource) {
      filters.push(
        { field: "resourceType", op: "eq", value: query.resource.type },
        { field: "resourceId", op: "eq", value: query.resource.id },
      );
    }
    if (query.actorId !== undefined) {
      filters.push({ field: "actorId", op: "eq", value: query.actorId });
    }
    if (query.group || filters.length === 0) {
      filters.push({ field: "actionCode", op: "in", value: [...actions] });
    }
    const rows = await store.list("audit_logs", {
      filters,
      orderBy: { field: "occurredAt", direction: "desc" },
      limit,
      ...(query.cursor !== undefined ? { cursorAfter: query.cursor } : {}),
    });
    return {
      records: rows.map(toRecord),
      nextCursor: rows.length === limit ? rows[rows.length - 1]!.$id : null,
    };
  }

  return {
    append,
    appendOp,
    appendBestEffort,
    recordedChange,
    get,
    list,
  };
}

export type AuditRepository = ReturnType<typeof createAuditRepository>;

export interface AuditedEntry {
  readonly actorType: AuditActorType;
  readonly actorId: string;
  readonly actionCode: AuditAction;
  readonly requestId: string;
  readonly idempotencyKey: string;
  /** SHA-256 of what was asked, so one key cannot stand for two requests. */
  readonly requestHash: string;
  /** Built from the operations about to be committed, which name the row and its new version. */
  readonly describe: (operations: readonly RowOperation[]) => {
    readonly resourceType: string;
    readonly resourceId: string;
    readonly detail?: AuditDetail;
  };
}

export type AuditedResult<T> =
  | { readonly replayed: false; readonly value: T }
  | { readonly replayed: true; readonly record: AuditRecord };

/** Stops a repository's retry loop: this change already committed. Deliberately not a StoreError. */
class AlreadyRecorded extends AppError {
  constructor() {
    super("conflict", "This change was already recorded");
  }
}

/**
 * A store that puts one audit row in the same transaction as each change. If the row cannot be
 * saved, neither is the change. Hand `store` to a repository, then run the change through `run`.
 */
export function auditedStore(
  store: RowStore,
  entry: AuditedEntry,
  deps: { readonly clock?: Clock } = {},
) {
  if (entry.idempotencyKey.length < 16 || entry.idempotencyKey.length > 64) {
    throw new AppError("invalid", "idempotencyKey must be 16 to 64 characters");
  }
  const audit = createAuditRepository({ store, ...deps });
  const rowId = auditRowId(entry.actorId, entry.actionCode, entry.idempotencyKey);

  async function earlier(): Promise<AuditRecord | null> {
    const record = await audit.get(rowId);
    if (record && record.detail.requestHash !== entry.requestHash) {
      throw new AppError("idempotency_mismatch", "Idempotency key reused with a different request");
    }
    return record;
  }

  const wrapped: RowStore = {
    get: (table, id) => store.get(table, id),
    list: (table, query) => store.list(table, query),
    async commit(operations) {
      const { resourceType, resourceId, detail } = entry.describe(operations);
      const row = audit.appendOp(
        {
          actorType: entry.actorType,
          actorId: entry.actorId,
          actionCode: entry.actionCode,
          requestId: entry.requestId,
          outcome: "success",
          resourceType,
          resourceId,
          detail: { ...detail, requestHash: entry.requestHash },
        },
        rowId,
      );
      try {
        await store.commit([...operations, row]);
      } catch (error) {
        if (isStoreError(error) && error.code === "conflict" && (await earlier())) {
          throw new AlreadyRecorded();
        }
        throw error;
      }
    },
  };

  async function run<T>(change: () => Promise<T>): Promise<AuditedResult<T>> {
    const before = await earlier();
    if (before) return { replayed: true, record: before };
    try {
      return { replayed: false, value: await change() };
    } catch (error) {
      // The same submission may have committed while this call was working.
      const after = await earlier();
      if (after) return { replayed: true, record: after };
      throw error;
    }
  }

  return { store: wrapped, rowId, run };
}
