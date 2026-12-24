/**
 * Read-only lists for the admin screens, applying the "hidden" rule: system rows, reserved and
 * unregistered keys and the synthetic probes are never shown. Also the member-change guard.
 * See docs/phase-04/implementation-plan.md sections 5 and 8.
 */
import {
  canonicalJson,
  getConfigKey,
  rowIdFrom,
  type FlagRecord,
  type LanguageRecord,
  type ProviderRecord,
} from "@arthaveda/core";
import type { Row, RowFilter, RowOperation, RowStore } from "../store/port.ts";
import { rowToFlag, rowToLanguage, rowToProvider } from "./configuration-live.ts";
import {
  GUARD_KEY,
  latestVersionRow,
  listAll,
  reservedRow,
  rowToRevision,
  type SettingRevision,
} from "./configuration-rows.ts";

export const HIDDEN_LANGUAGE_CODE = "zz";
export const HIDDEN_PROVIDER_KEY = "synthetic-check";
/** `updatedBy` on a switch that a failed hosted check left off. Only `restore-config` clears it. */
export const ORDERING_RECOVERY_MARKER = "hosted-check";

export function isProbeRowId(id: string): boolean {
  return id.startsWith("chk_");
}

function isVisibleSetting(row: Row): boolean {
  const key = String(row.settingKey);
  return (
    row.scope !== "system" &&
    !key.startsWith("config.") &&
    getConfigKey(key) !== undefined &&
    !isProbeRowId(row.$id)
  );
}

export interface AdminRevision extends SettingRevision {
  /** Who last saved it: the author while it is a draft or in review. */
  readonly updatedBy: string;
  readonly updatedAt: string | null;
}

const toAdminRevision = (row: Row): AdminRevision => ({
  ...rowToRevision(row),
  updatedBy: String(row.updatedBy ?? ""),
  updatedAt: row.$updatedAt ?? null,
});

/** Null for a missing or hidden row, so neither can be reached by ID. */
export async function readRevision(store: RowStore, id: string): Promise<AdminRevision | null> {
  const row = await store.get("settings", id);
  return row && isVisibleSetting(row) ? toAdminRevision(row) : null;
}

export async function listRevisions(
  store: RowStore,
  statuses: readonly SettingRevision["status"][],
): Promise<AdminRevision[]> {
  const filters: RowFilter[] = [
    { field: "scope", op: "in", value: ["global", "product", "product_version"] },
    { field: "status", op: "in", value: [...statuses] },
  ];
  const rows = await listAll(store, "settings", filters);
  return rows
    .filter(isVisibleSetting)
    .map(toAdminRevision)
    .sort((a, b) => a.key.localeCompare(b.key) || a.version - b.version);
}

export type AdminFlag = FlagRecord & { readonly id: string; readonly updatedBy: string };
export type AdminLanguage = LanguageRecord & { readonly id: string };
export type AdminProvider = ProviderRecord & { readonly id: string };

export async function listControls(store: RowStore): Promise<{
  flags: AdminFlag[];
  languages: AdminLanguage[];
  providers: AdminProvider[];
}> {
  const visible = async (table: "feature_flags" | "languages" | "service_providers") =>
    (await listAll(store, table)).filter((row) => !isProbeRowId(row.$id));
  const [flags, languages, providers] = await Promise.all([
    visible("feature_flags"),
    visible("languages"),
    visible("service_providers"),
  ]);
  return {
    flags: flags
      .map((row) => ({ ...rowToFlag(row), id: row.$id, updatedBy: String(row.updatedBy ?? "") }))
      .sort((a, b) => `${a.flagKey}|${a.scopeId}`.localeCompare(`${b.flagKey}|${b.scopeId}`)),
    languages: languages
      .map((row) => ({ ...rowToLanguage(row), id: row.$id }))
      .filter((l) => l.code !== HIDDEN_LANGUAGE_CODE)
      .sort((a, b) => a.sortOrder - b.sortOrder || a.code.localeCompare(b.code)),
    providers: providers
      .map((row) => ({ ...rowToProvider(row), id: row.$id }))
      .filter((p) => p.providerKey !== HIDDEN_PROVIDER_KEY)
      .sort((a, b) => a.providerKey.localeCompare(b.providerKey)),
  };
}

const MEMBER_GUARD_SCOPE = "admin-members";

export interface MemberGuard {
  readonly version: number;
  readonly at: string;
  /** Audit row IDs, one of which exists once the guarded change has a recorded result. */
  readonly results: readonly string[];
}

export async function readMemberGuard(store: RowStore): Promise<MemberGuard | null> {
  const row = await latestVersionRow(store, "global", MEMBER_GUARD_SCOPE, GUARD_KEY);
  if (!row) return null;
  const saved = JSON.parse(String(row.valueJson)) as { at: string; results: string[] };
  return { version: Number(row.version), at: saved.at, results: saved.results };
}

/**
 * Throws a `conflict` StoreError when another change claimed this version first. `also` is saved
 * in the same transaction.
 */
export async function claimMemberGuard(
  store: RowStore,
  guard: MemberGuard,
  also: readonly RowOperation[] = [],
): Promise<void> {
  await store.commit([
    reservedRow(
      rowIdFrom("set_", `config-guard:${MEMBER_GUARD_SCOPE}:${guard.version}`),
      MEMBER_GUARD_SCOPE,
      GUARD_KEY,
      guard.version,
      canonicalJson({ at: guard.at, results: [...guard.results] }),
    ),
    ...also,
  ]);
}

/** An unfinished member change blocks the next one for this long. */
const GUARD_HOLD_MS = 2 * 60 * 1000;

/** Whether an earlier member change still has no recorded result and is recent enough to wait. */
export async function memberChangeRunning(
  store: RowStore,
  guard: MemberGuard | null,
  nowMs: number,
): Promise<boolean> {
  if (!guard || nowMs - Date.parse(guard.at) >= GUARD_HOLD_MS) return false;
  const done = await Promise.all(guard.results.map((id) => store.get("audit_logs", id)));
  return done.every((row) => row === null);
}
