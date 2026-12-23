/** Row encoding for configuration data held in `settings`. */
import {
  AppError,
  canonicalJson,
  digestCanonical,
  revisionChecksum,
  rowIdFrom,
  type ConfigScope,
} from "@arthaveda/core";
import type { Row, RowData, RowFilter, RowOperation, RowStore, TableId } from "../store/port.ts";

export const RELEASE_KEY = "config.release";
export const ACTIVATION_KEY = "config.activation";
export const REQUEST_KEY = "config.request";
export const GUARD_KEY = "config.guard";
export const PART_SIZE = 16_000;
export const MAX_RELEASE_PARTS = 16;
export const VERSION_STRIDE = 32;
const PAGE_SIZE = 100;
const MAX_PAGES = 100;

/** Reads every match. Fails rather than returning a partial set. */
export async function listAll(
  store: RowStore,
  table: TableId,
  filters: readonly RowFilter[] = [],
): Promise<Row[]> {
  const out: Row[] = [];
  let cursorAfter: string | undefined;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const rows = await store.list(table, {
      filters,
      limit: PAGE_SIZE,
      ...(cursorAfter !== undefined ? { cursorAfter } : {}),
    });
    out.push(...rows);
    if (rows.length < PAGE_SIZE) return out;
    cursorAfter = rows[rows.length - 1]!.$id;
  }
  throw new AppError("limit", `Too many rows in "${table}"`);
}

export function settingFilters(scope: string, scopeId: string, key: string): RowFilter[] {
  return [
    { field: "scope", op: "eq", value: scope },
    { field: "scopeId", op: "eq", value: scopeId },
    { field: "settingKey", op: "eq", value: key },
  ];
}

export async function latestVersionRow(
  store: RowStore,
  scope: string,
  scopeId: string,
  key: string,
): Promise<Row | null> {
  const rows = await store.list("settings", {
    filters: settingFilters(scope, scopeId, key),
    orderBy: { field: "version", direction: "desc" },
    limit: 1,
  });
  return rows[0] ?? null;
}

export interface SettingRevision {
  readonly id: string;
  readonly scope: ConfigScope;
  readonly scopeId: string;
  readonly key: string;
  readonly version: number;
  readonly status: "draft" | "in_review" | "published" | "retired";
  readonly value: unknown;
  readonly isPublic: boolean;
  readonly checksum: string;
  readonly rev: number;
}

export function rowToRevision(row: Row): SettingRevision {
  const revision: SettingRevision = {
    id: row.$id,
    scope: row.scope as ConfigScope,
    scopeId: String(row.scopeId),
    key: String(row.settingKey),
    version: Number(row.version),
    status: row.status as SettingRevision["status"],
    value: JSON.parse(String(row.valueJson)) as unknown,
    isPublic: row.isPublic === true,
    checksum: String(row.checksum),
    rev: Number(row.rev),
  };
  if (revision.checksum !== revisionChecksum(revision)) {
    throw new AppError("invalid", "Setting revision checksum mismatch", "config_corrupt");
  }
  return revision;
}

/** A private published row under a reserved key. */
export function reservedRow(
  rowId: string,
  scopeId: string,
  settingKey: string,
  version: number,
  valueJson: string,
  valueType: "json" | "string" = "json",
): RowOperation {
  const data: RowData = {
    scope: "global",
    scopeId,
    settingKey,
    version,
    status: "published",
    valueType,
    valueJson,
    checksum: digestCanonical(valueJson),
    isPublic: false,
    rev: 0,
  };
  return { kind: "create", table: "settings", rowId, data };
}

/**
 * The row store has no conditional update. Creating a unique guard in the same
 * transaction makes two writers from the same `rev` conflict.
 */
export function guardedUpdate(table: TableId, row: { id: string; rev: number }, data: RowData) {
  const nextRev = row.rev + 1;
  const operations: RowOperation[] = [
    reservedRow(
      rowIdFrom("set_", `config-guard:${row.id}:${nextRev}`),
      row.id,
      GUARD_KEY,
      nextRev,
      canonicalJson({ table }),
    ),
    { kind: "update", table, rowId: row.id, data: { ...data, rev: nextRev } },
  ];
  return operations;
}

/** Splits without cutting a surrogate pair. */
export function splitParts(value: string): string[] {
  const parts: string[] = [];
  let start = 0;
  while (start < value.length) {
    let end = Math.min(start + PART_SIZE, value.length);
    const last = value.charCodeAt(end - 1);
    if (end < value.length && last >= 0xd800 && last <= 0xdbff) end -= 1;
    parts.push(value.slice(start, end));
    start = end;
  }
  return parts;
}

export function releaseRowId(releaseNumber: number, part: number): string {
  return rowIdFrom("set_", `config-release:${releaseNumber}:${part}`);
}

export function activationRowId(activation: number): string {
  return rowIdFrom("set_", `config-activation:${activation}`);
}

export interface ActivationRecord {
  readonly activation: number;
  readonly kind: "publish" | "rollback" | "retire";
  /** Null only for a retirement made before anything was published. */
  readonly releaseNumber: number | null;
  readonly releaseChecksum: string | null;
  readonly parts: number;
  readonly actorId: string;
  readonly at: string;
  readonly retiredId?: string;
}

const corruptActivation = () =>
  new AppError("invalid", "Activation record is damaged", "config_corrupt");

/**
 * An activation row that was altered after it was written is refused. A publish
 * creates the release with its own number. A rollback or retirement can only
 * point at an earlier one.
 */
function rowToActivation(row: Row): ActivationRecord {
  const json = String(row.valueJson);
  if (row.settingKey !== ACTIVATION_KEY || row.checksum !== digestCanonical(json)) {
    throw corruptActivation();
  }
  let record: Partial<ActivationRecord> | null;
  try {
    record = JSON.parse(json) as ActivationRecord | null;
  } catch {
    throw corruptActivation();
  }
  const activation = record?.activation;
  if (
    !record ||
    !Number.isSafeInteger(activation) ||
    activation! < 1 ||
    activation !== row.version ||
    row.$id !== activationRowId(activation!)
  ) {
    throw corruptActivation();
  }
  const { kind, releaseNumber, releaseChecksum } = record;
  const hasChecksum = typeof releaseChecksum === "string";
  const earlier =
    Number.isSafeInteger(releaseNumber) && releaseNumber! >= 1 && releaseNumber! < activation!;
  const consistent =
    kind === "publish"
      ? releaseNumber === activation && hasChecksum
      : kind === "rollback"
        ? earlier && hasChecksum
        : kind === "retire" &&
          ((releaseNumber === null && releaseChecksum === null) || (earlier && hasChecksum));
  if (!consistent) throw corruptActivation();
  return record as ActivationRecord;
}

export async function readActivation(
  store: RowStore,
  activation: number,
): Promise<ActivationRecord | null> {
  const row = await store.get("settings", activationRowId(activation));
  if (!row) return null;
  const record = rowToActivation(row);
  if (record.activation !== activation) throw corruptActivation();
  return record;
}

export async function readHead(store: RowStore): Promise<ActivationRecord | null> {
  const row = await latestVersionRow(store, "global", "*", ACTIVATION_KEY);
  return row ? rowToActivation(row) : null;
}
