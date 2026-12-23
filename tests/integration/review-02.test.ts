// Written by the reviewer. Do not weaken or delete these cases. See docs/phase-02/corrections-02.md.
import { expect, it } from "vitest";
import { createFixedClock, createSeededIdSource } from "@arthaveda/core";
import {
  MemoryRowStore,
  buildSyntheticOrderInput,
  createJobsRepository,
  createOrdersRepository,
  type CommitFault,
  type Row,
  type RowStore,
} from "@arthaveda/database";
import { handleDeliveryRequest } from "../../functions/delivery-engine/src/handler.ts";
import { handleReportRequest } from "../../functions/report-engine/src/handler.ts";

const NOW = "2026-12-23T12:00:00.000Z";
const quiet = { write() {} };

/** Appwrite returns datetimes with +00:00 where our code writes Z. */
function serverDates(store: RowStore): RowStore {
  const convert = (row: Row): Row =>
    Object.fromEntries(
      Object.entries(row).map(([key, value]) => [
        key,
        typeof value === "string"
          ? value.replace(/^(\d{4}-\d\d-\d\dT[\d:.]+)Z$/, "$1+00:00")
          : value,
      ]),
    ) as unknown as Row;
  return {
    get: async (table, id) => {
      const row = await store.get(table, id);
      return row ? convert(row) : null;
    },
    list: async (table, query) => (await store.list(table, query)).map(convert),
    commit: (operations) => store.commit(operations),
  };
}

function setup(faultPlan: CommitFault[] = []) {
  const clock = createFixedClock(NOW);
  const store = new MemoryRowStore({ now: () => clock.nowIso(), faultPlan });
  const orders = createOrdersRepository({ store, clock, idSource: createSeededIdSource("r2") });
  return { clock, store, orders };
}

it.each([
  ["claim", 2],
  ["checkpoint", 3],
  ["finish", 5],
])("S-1 recovers an applied %s when the server formats datetimes differently", async (_n, n) => {
  const { clock, store, orders } = setup([{ commitNumber: n, phase: "after_applied" }]);
  await orders.createWithJob(buildSyntheticOrderInput("syn-key-aaaaaaaaaaaaaaaa"));
  const result = await handleReportRequest(
    { method: "POST", bodyText: "" },
    { store: serverDates(store), clock, idSource: createSeededIdSource("h"), logger: quiet },
  );
  expect(result).toMatchObject({ status: 200, body: { counts: { succeeded: 1 } } });
});

it("S-2 a job whose order is in an unexpected state does not block the queue", async () => {
  const { clock, store, orders } = setup();
  const bad = await orders.createWithJob(buildSyntheticOrderInput("syn-key-bbbbbbbbbbbbbbbb"));
  await store.commit([
    { kind: "update", table: "orders", rowId: bad.order.$id, data: { status: "submitted" } },
  ]);
  clock.advanceSeconds(1);
  const good = await orders.createWithJob(buildSyntheticOrderInput("syn-key-cccccccccccccccc"));
  const jobs = createJobsRepository({ store, clock });
  const claim = await jobs.claimNext({
    queue: "report",
    allowedKinds: ["synthetic_report"],
    leaseOwner: "w",
    leaseSeconds: 60,
  });
  expect(claim?.job.orderId).toBe(good.order.$id);
});

it("S-3 an order cancelled during processing does not stop the rest of the run", async () => {
  const { clock, store, orders } = setup();
  const first = await orders.createWithJob(buildSyntheticOrderInput("syn-key-dddddddddddddddd"));
  clock.advanceSeconds(1);
  await orders.createWithJob(buildSyntheticOrderInput("syn-key-eeeeeeeeeeeeeeee"));
  clock.advanceSeconds(1);
  let commits = 0;
  const cancelling: RowStore = {
    get: store.get.bind(store),
    list: store.list.bind(store),
    commit: async (operations) => {
      await store.commit(operations);
      commits += 1;
      if (commits === 2) {
        await store.commit([
          {
            kind: "update",
            table: "orders",
            rowId: first.order.$id,
            data: { status: "cancelled" },
          },
        ]);
      }
    },
  };
  const result = await handleReportRequest(
    { method: "POST", bodyText: JSON.stringify({ version: 1, action: "drain", limit: 5 }) },
    { store: cancelling, clock, idSource: createSeededIdSource("h"), logger: quiet },
  );
  expect(result).toMatchObject({ status: 200, body: { counts: { succeeded: 1, failed: 1 } } });
  expect((await store.get("jobs", first.jobId))?.status).toBe("failed");
  expect((await store.get("orders", first.order.$id))?.status).toBe("cancelled");
});

it("S-4 one scheduled sweep clears several overdue deliveries", async () => {
  const { clock, store, orders } = setup();
  for (const suffix of ["f", "g", "h"]) {
    const made = await orders.createWithJob(
      buildSyntheticOrderInput(`syn-key-${suffix.repeat(16)}`, {
        jobKind: "synthetic_delivery",
      }),
    );
    await store.commit([
      {
        kind: "update",
        table: "orders",
        rowId: made.order.$id,
        data: { status: "delivery_pending" },
      },
    ]);
  }
  const result = await handleDeliveryRequest(
    { method: "POST", bodyText: "" },
    { store, clock, idSource: createSeededIdSource("h"), logger: quiet },
  );
  expect(result.body.counts.succeeded).toBe(3);
});

it("S-5 a job that yields for time schedules its own continuation", async () => {
  const { clock, store, orders } = setup();
  await orders.createWithJob(buildSyntheticOrderInput("syn-key-iiiiiiiiiiiiiiii"));
  const slow: RowStore = {
    get: store.get.bind(store),
    list: store.list.bind(store),
    commit: async (operations) => {
      await store.commit(operations);
      clock.advanceSeconds(500);
    },
  };
  const scheduled: string[] = [];
  const result = await handleReportRequest(
    { method: "POST", bodyText: "" },
    {
      store: slow,
      clock,
      idSource: createSeededIdSource("h"),
      logger: quiet,
      scheduleRetry: async (at) => {
        scheduled.push(at);
      },
    },
  );
  expect(result.status).toBe(200);
  expect(scheduled).toHaveLength(1);
});
