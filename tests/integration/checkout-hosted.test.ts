/** Hosted mode through the real Appwrite adapter, with a made-up service behind it. */
import { loadOffer } from "../../packages/checkout/src/services/offer.ts";
import { describe, expect, it } from "vitest";
import type { Row, RowFilter, RowOperation, RowStore, TableId } from "@arthaveda/database";
import {
  createAppwriteRowStore,
  type TablesDBLike,
} from "../../packages/database/src/appwrite/rows.ts";
import { createCheckoutRuntime } from "@arthaveda/checkout";
import { Shopper, checkoutFixture } from "./checkout-fixture.ts";

const OPS: Record<string, RowFilter["op"]> = {
  equal: "eq",
  lessThan: "lt",
  lessThanEqual: "lte",
  greaterThan: "gt",
  greaterThanEqual: "gte",
  isNull: "isNull",
};

function stubFor(rows: RowStore): TablesDBLike {
  const staged = new Map<string, RowOperation[]>();
  return {
    async getRow({ tableId, rowId }) {
      const row = await rows.get(tableId as TableId, rowId);
      if (!row) throw { type: "row_not_found", code: 404, message: "not found" };
      return row as Record<string, unknown>;
    },
    async listRows({ tableId, queries }) {
      const filters: RowFilter[] = [];
      const rest: Record<string, unknown> = {};
      for (const text of queries ?? []) {
        const q = JSON.parse(text) as { method: string; attribute?: string; values?: never[] };
        if (OPS[q.method]) {
          const many = (q.values?.length ?? 0) > 1;
          filters.push({
            field: q.attribute!,
            op: many ? "in" : OPS[q.method]!,
            value: many ? q.values : q.values?.[0],
          } as RowFilter);
        } else if (q.method === "limit") rest.limit = q.values![0];
        else if (q.method === "cursorAfter") rest.cursorAfter = q.values![0];
        else if (q.method.startsWith("order")) {
          rest.orderBy = {
            field: q.attribute,
            direction: q.method === "orderDesc" ? "desc" : "asc",
          };
        } else throw new Error(`Unknown query ${q.method}`);
      }
      const found: Row[] = await rows.list(tableId as TableId, { filters, ...rest });
      return { rows: found as Record<string, unknown>[] };
    },
    async createTransaction() {
      const $id = `tx_${staged.size + 1}`;
      staged.set($id, []);
      return { $id };
    },
    async createOperations({ transactionId, operations }) {
      for (const raw of operations) {
        const op = raw as {
          action: "create" | "update" | "increment";
          tableId: TableId;
          rowId: string;
          data: Record<string, never>;
        };
        const base = { table: op.tableId, rowId: op.rowId };
        staged.get(transactionId)!.push(
          op.action === "increment"
            ? {
                ...base,
                kind: op.action,
                column: op.data.column!,
                by: op.data.value!,
                max: op.data.max!,
              }
            : { ...base, kind: op.action, data: op.data },
        );
      }
      return { $id: transactionId };
    },
    async updateTransaction({ transactionId, commit }) {
      if (commit) {
        try {
          await rows.commit(staged.get(transactionId)!);
        } catch (error) {
          const code = (error as { code?: string }).code;
          if (code === "conflict") throw { type: "transaction_conflict", code: 409, message: "" };
          throw error;
        }
      }
      return { $id: transactionId };
    },
  };
}

describe("hosted mode", () => {
  it("places, repeats, opens and closes an order through the adapter", async () => {
    const f = await checkoutFixture();
    const runtime = createCheckoutRuntime({
      ...f.runtime,
      mode: "appwrite",
      store: createAppwriteRowStore(stubFor(f.store), "arthaveda"),
    });
    const shopper = new Shopper(f, runtime);
    const product = "syn-dhan-yog";
    const offer = (await loadOffer(runtime, product, "en")).fingerprints.en!;
    const { ref } = (
      await shopper.call("POST checkout/start", "", {
        body: { product, language: "en", noticeLanguage: "en", offer },
      })
    ).data;
    // Browsers accept this name only with Secure, Path=/ and no Domain.
    expect([...shopper.cookies.keys()]).toEqual([`__Host-av_order_${ref}`]);
    const answers = await Promise.all([
      shopper.submit(ref, { offer }),
      shopper.submit(ref, { offer }),
    ]);
    expect(answers.map((a) => a.status)).toEqual([200, 200]);
    expect(answers[0]!.data).toEqual(answers[1]!.data);
    expect(f.rows("orders")).toHaveLength(1);
    expect(f.rows("customers")).toHaveLength(1);
    expect((await shopper.view(ref)).status).toBe(200);
    expect((await shopper.call("POST orders/[ref]/forget", ref)).status).toBe(200);
    expect(f.rows("access_tokens")[0]!.revokedCode).toBe("guest_removed");
  });
});
