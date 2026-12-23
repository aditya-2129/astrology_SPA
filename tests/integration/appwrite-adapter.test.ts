import { describe, expect, it } from "vitest";
import { MemoryRowStore, type RowStore, type TableId } from "@arthaveda/database";
import {
  createAppwriteRowStore,
  type TablesDBLike,
} from "../../packages/database/src/appwrite/rows.ts";

function createStatefulStubTablesDb() {
  const mem = new MemoryRowStore({ now: () => "2026-12-23T12:00:00.000Z" });
  const txOps = new Map<string, object[]>();
  const callLog: string[] = [];
  let txSeq = 0;

  const stub: TablesDBLike = {
    async getRow({ tableId, rowId }) {
      callLog.push(`getRow:${tableId}:${rowId}`);
      const row = await mem.get(tableId as TableId, rowId);
      if (!row) {
        throw { type: "row_not_found", code: 404, message: "not found" };
      }
      return row as Record<string, unknown>;
    },
    async listRows({ tableId }) {
      callLog.push(`listRows:${tableId}`);
      const rows = await mem.list(tableId as TableId, {});
      return { rows: rows as Record<string, unknown>[] };
    },
    async createTransaction() {
      txSeq += 1;
      const id = `tx_${txSeq}`;
      txOps.set(id, []);
      callLog.push(`createTransaction:${id}`);
      return { $id: id };
    },
    async createOperations({ transactionId, operations }) {
      callLog.push(`createOperations:${transactionId}:${operations.length}`);
      const list = txOps.get(transactionId) ?? [];
      list.push(...operations);
      txOps.set(transactionId, list);
      return { $id: transactionId };
    },
    async updateTransaction({ transactionId, commit, rollback }) {
      callLog.push(
        `updateTransaction:${transactionId}:${commit ? "commit" : rollback ? "rollback" : "noop"}`,
      );
      const staged = txOps.get(transactionId) ?? [];
      txOps.delete(transactionId);
      if (commit) {
        const mapped = staged.map((raw) => {
          const op = raw as {
            action: string;
            tableId: TableId;
            rowId: string;
            data: Record<string, unknown>;
          };
          if (op.action === "create") {
            return {
              kind: "create" as const,
              table: op.tableId,
              rowId: op.rowId,
              data: op.data as never,
            };
          }
          if (op.action === "update") {
            return {
              kind: "update" as const,
              table: op.tableId,
              rowId: op.rowId,
              data: op.data as never,
            };
          }
          if (op.action === "increment" || op.action === "decrement") {
            const col = op.data.column;
            const value = op.data.value;
            if (typeof col !== "string" || typeof value !== "number") {
              throw {
                type: "general_argument_invalid",
                code: 400,
                message: "missing data.column or data.value",
              };
            }
            if (op.action === "increment") {
              return {
                kind: "increment" as const,
                table: op.tableId,
                rowId: op.rowId,
                column: col,
                by: value,
                max: op.data.max as number,
              };
            }
            return {
              kind: "decrement" as const,
              table: op.tableId,
              rowId: op.rowId,
              column: col,
              by: value,
              min: op.data.min as number,
            };
          }
          throw { type: "general_argument_invalid", code: 400, message: "unknown action" };
        });
        try {
          await mem.commit(mapped);
        } catch (err) {
          const code = (err as { code?: string }).code;
          if (code === "conflict") {
            throw { type: "transaction_conflict", code: 409, message: "conflict" };
          }
          if (code === "limit") {
            throw { type: "column_limit_exceeded", code: 400, message: "limit" };
          }
          throw err;
        }
      }
      return { $id: transactionId };
    },
  };

  return { stub, callLog, txOps };
}

function runSharedContractSuite(label: string, makeStore: () => RowStore) {
  describe(`RowStore contract suite: ${label} (T-G9)`, () => {
    it("supports create, get, list, update, bounded increment/decrement, and rollback", async () => {
      const store = makeStore();
      expect(await store.get("usage_counters", "ctr_missing")).toBeNull();

      await store.commit([
        {
          kind: "create",
          table: "usage_counters",
          rowId: "ctr_1",
          data: {
            counterKey: "k:1",
            metric: "k",
            unit: "count",
            periodStart: "2026-12-01T00:00:00.000Z",
            periodEnd: "2026-12-31T23:59:59.000Z",
            hardLimit: 5,
            consumed: 0,
          },
        },
      ]);
      expect((await store.get("usage_counters", "ctr_1"))?.consumed).toBe(0);
      expect(await store.list("usage_counters", {})).toHaveLength(1);

      // Duplicate create -> conflict
      await expect(
        store.commit([
          {
            kind: "create",
            table: "usage_counters",
            rowId: "ctr_1",
            data: {
              counterKey: "k:2",
              metric: "k",
              unit: "count",
              periodStart: "2026-12-01T00:00:00.000Z",
              periodEnd: "2026-12-31T23:59:59.000Z",
              hardLimit: 5,
              consumed: 0,
            },
          },
        ]),
      ).rejects.toMatchObject({ code: "conflict" });

      // Bounded increment succeeds up to max, rejects above max atomically
      await store.commit([
        {
          kind: "increment",
          table: "usage_counters",
          rowId: "ctr_1",
          column: "consumed",
          by: 3,
          max: 5,
        },
      ]);
      expect((await store.get("usage_counters", "ctr_1"))?.consumed).toBe(3);

      await expect(
        store.commit([
          {
            kind: "update",
            table: "usage_counters",
            rowId: "ctr_1",
            data: { hardLimit: 99 },
          },
          {
            kind: "increment",
            table: "usage_counters",
            rowId: "ctr_1",
            column: "consumed",
            by: 3,
            max: 5,
          },
        ]),
      ).rejects.toMatchObject({ code: "limit" });
      expect((await store.get("usage_counters", "ctr_1"))?.consumed).toBe(3);
      expect((await store.get("usage_counters", "ctr_1"))?.hardLimit).toBe(5);

      // Bounded decrement
      await store.commit([
        {
          kind: "decrement",
          table: "usage_counters",
          rowId: "ctr_1",
          column: "consumed",
          by: 2,
          min: 0,
        },
      ]);
      expect((await store.get("usage_counters", "ctr_1"))?.consumed).toBe(1);
    });
  });
}

runSharedContractSuite(
  "MemoryRowStore",
  () => new MemoryRowStore({ now: () => "2026-12-23T12:00:00.000Z" }),
);
runSharedContractSuite("AppwriteRowStore (stub)", () => {
  const { stub } = createStatefulStubTablesDb();
  return createAppwriteRowStore(stub, "arthaveda");
});

describe("AppwriteRowStore staging order and rollback (T-G8)", () => {
  it("stages operations in order and commits once", async () => {
    const { stub, callLog } = createStatefulStubTablesDb();
    const store = createAppwriteRowStore(stub, "arthaveda");

    await store.commit([
      {
        kind: "create",
        table: "usage_counters",
        rowId: "ctr_order",
        data: {
          counterKey: "ord:1",
          metric: "ord",
          unit: "count",
          periodStart: "2026-12-01T00:00:00.000Z",
          periodEnd: "2026-12-31T23:59:59.000Z",
          hardLimit: 10,
          consumed: 0,
        },
      },
      {
        kind: "increment",
        table: "usage_counters",
        rowId: "ctr_order",
        column: "consumed",
        by: 1,
        max: 10,
      },
    ]);
    expect(callLog).toEqual([
      "createTransaction:tx_1",
      "createOperations:tx_1:2",
      "updateTransaction:tx_1:commit",
    ]);
  });

  it("attempts rollback when staging fails before commit", async () => {
    const { stub, callLog } = createStatefulStubTablesDb();
    stub.createOperations = async () => {
      throw { code: 429, message: "rate limited" };
    };
    const store = createAppwriteRowStore(stub, "arthaveda");
    await expect(
      store.commit([
        { kind: "update", table: "usage_counters", rowId: "ctr_x", data: { consumed: 1 } },
      ]),
    ).rejects.toMatchObject({ code: "unavailable" });
    expect(callLog).toEqual(["createTransaction:tx_1", "updateTransaction:tx_1:rollback"]);
  });
});
