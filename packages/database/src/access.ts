import { AppError } from "@arthaveda/core";
import type { Row, RowOperation, RowQuery, RowStore, TableId } from "./store/port.ts";

export type ServiceIdentity =
  "web_server" | "report_engine" | "delivery_engine" | "migration_operator" | "config_admin";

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
    ],
    write: ["settings", "feature_flags", "languages", "service_providers"],
  },
};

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
      }
      return store.commit(operations);
    },
  };
}
