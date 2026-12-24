import { AppError } from "@arthaveda/core";
import type { Row, RowOperation, RowQuery, RowStore, TableId } from "./store/port.ts";

export type ServiceIdentity =
  | "web_server"
  | "report_engine"
  | "delivery_engine"
  | "migration_operator"
  | "config_admin"
  | "admin_security"
  | "admin_members";

export interface TableAccessRule {
  readonly read: readonly TableId[];
  readonly write: readonly TableId[];
}

export const SERVICE_ACCESS_MATRIX: Record<ServiceIdentity, TableAccessRule> = {
  web_server: {
    read: [],
    write: [],
  },
  report_engine: {
    read: ["orders", "jobs", "usage_counters", "product_versions"],
    write: ["orders", "jobs", "usage_counters"],
  },
  delivery_engine: {
    read: ["orders", "jobs", "usage_counters", "access_tokens"],
    write: ["orders", "jobs", "usage_counters", "access_tokens"],
  },
  migration_operator: {
    read: [
      "settings",
      "feature_flags",
      "languages",
      "service_providers",
      "products",
      "product_versions",
      "usage_counters",
    ],
    write: [
      "settings",
      "feature_flags",
      "languages",
      "service_providers",
      "products",
      "product_versions",
      "usage_counters",
    ],
  },
  // Configuration workflows. No web route uses it until admin authentication exists.
  config_admin: {
    read: [
      "settings",
      "feature_flags",
      "languages",
      "service_providers",
      "products",
      "product_versions",
      "audit_logs",
    ],
    write: ["settings", "feature_flags", "languages", "service_providers", "audit_logs"],
  },
  // Admin sign-in, membership and attempt counting.
  admin_security: {
    read: ["audit_logs", "usage_counters"],
    write: ["audit_logs", "usage_counters"],
  },
  // The current state of each admin member. In `settings` it may write those rows and no others.
  admin_members: {
    read: ["settings", "audit_logs"],
    write: ["settings", "audit_logs"],
  },
};

/** Rows in `settings` that say who has admin access. */
const isMemberStateRow = (rowId: string) => rowId.startsWith("adm_");

const FORBIDDEN_ROLE_PATTERN = /^(any|guests|users|user|team|member|label)(\b|:|\/)/i;

export function hasForbiddenRole(permissions: readonly string[]): boolean {
  return permissions.some((p) => {
    const trimmed = p.trim();
    const match = trimmed.match(/\("([^"]+)"\)/);
    const role = match?.[1] ?? trimmed;
    return FORBIDDEN_ROLE_PATTERN.test(role);
  });
}

export function scopedStore(store: RowStore, identity: ServiceIdentity): RowStore {
  const rule = SERVICE_ACCESS_MATRIX[identity];
  const readSet = new Set<string>(rule.read);
  const writeSet = new Set<string>(rule.write);

  const assertRead = (table: TableId) => {
    if (!readSet.has(table)) {
      throw new AppError("forbidden_table", `Identity "${identity}" cannot read table "${table}"`);
    }
  };
  const assertWrite = (table: TableId) => {
    if (!writeSet.has(table)) {
      throw new AppError("forbidden_table", `Identity "${identity}" cannot write table "${table}"`);
    }
  };

  return {
    async get(table: TableId, rowId: string): Promise<Row | null> {
      assertRead(table);
      return store.get(table, rowId);
    },
    async list(table: TableId, query: RowQuery): Promise<Row[]> {
      assertRead(table);
      return store.list(table, query);
    },
    async commit(operations: readonly RowOperation[]): Promise<void> {
      for (const op of operations) {
        assertWrite(op.table);
        // The audit log is append-only for every identity.
        if (op.table === "audit_logs" && op.kind !== "create") {
          throw new AppError("forbidden_table", `Table "audit_logs" only accepts new rows`);
        }
        // Configuration code cannot change who has access, and member code cannot change settings.
        if (
          op.table === "settings" &&
          isMemberStateRow(op.rowId) !== (identity === "admin_members")
        ) {
          throw new AppError("forbidden_table", `Identity "${identity}" cannot write this row`);
        }
      }
      return store.commit(operations);
    },
  };
}
