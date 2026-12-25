// Written by the reviewer. Do not weaken or delete these cases. See docs/phase-02/corrections-02.md.
import { expect, it } from "vitest";
import { StoreError, createFixedClock, createSeededIdSource } from "@arthaveda/core";
import {
  MemoryRowStore,
  buildSyntheticOrderInput,
  createJobsRepository,
  createOrdersRepository,
  type Row,
  type RowOperation,
  type RowStore,
} from "@arthaveda/database";
import { handleReportRequest } from "../../functions/report-engine/src/handler.ts";
import { CLEAR_BIRTH, reportWorld } from "./report-fixture.ts";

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

function setup() {
  const clock = createFixedClock(NOW);
  const store = new MemoryRowStore({ now: () => clock.nowIso() });
  const orders = createOrdersRepository({ store, clock, idSource: createSeededIdSource("r2") });
  return { clock, store, orders };
}

it.each<[string, (operations: readonly RowOperation[]) => boolean]>([
  ["claim", (ops) => ops.some((op) => op.kind === "update" && op.data.status === "leased")],
  ["checkpoint", (ops) => ops.some((op) => op.kind === "update" && op.data.stage === "prepare")],
  ["finish", (ops) => ops.some((op) => op.kind === "create" && op.table === "reports")],
])("S-1 recovers an applied %s when the server formats datetimes differently", async (_n, is) => {
  const { store, order, run } = await reportWorld();
  await order(CLEAR_BIRTH);
  let lost = 0;
  const losing: RowStore = {
    get: store.get.bind(store),
    list: store.list.bind(store),
    commit: async (operations) => {
      await store.commit(operations);
      if (lost > 0 || !is(operations)) return;
      lost += 1;
      throw new StoreError("unknown_outcome", "madeup");
    },
  };
  expect(await run(undefined, { store: serverDates(losing) })).toMatchObject({ succeeded: 1 });
  expect(lost).toBe(1);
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

it.each<[string, { succeeded: number; held?: number; failed?: number }, string]>([
  // Before anything is paid: nothing is asked, and a person sees why.
  ["prepare", { succeeded: 1, held: 1 }, "review_hold"],
  // The report is ready. It is not saved.
  ["compose", { succeeded: 1, failed: 1 }, "failed"],
])(
  "S-3 an order cancelled during %s does not stop the rest of the run",
  async (stage, counts, status) => {
    const { clock, store, order, run } = await reportWorld();
    const first = await order(CLEAR_BIRTH);
    clock.advanceSeconds(1);
    await order(CLEAR_BIRTH);
    clock.advanceSeconds(1);
    let isDone = false;
    const cancelling: RowStore = {
      get: store.get.bind(store),
      list: store.list.bind(store),
      commit: async (operations) => {
        await store.commit(operations);
        const isNow = operations.some((op) => op.kind === "update" && op.data.stage === stage);
        if (isNow && !isDone) {
          isDone = true;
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
    expect(await run(undefined, { store: cancelling })).toMatchObject(counts);
    expect((await store.get("jobs", first.jobId))?.status).toBe(status);
    expect(await store.list("reports", {})).toHaveLength(1);
    expect((await store.get("orders", first.order.$id))?.status).toBe("cancelled");
  },
);

it("S-4 one scheduled sweep clears several overdue deliveries", async () => {
  const { order, run, deliver } = await reportWorld();
  for (let n = 0; n < 3; n += 1) await order(CLEAR_BIRTH);
  expect(await run()).toMatchObject({ succeeded: 3 });
  expect(await deliver()).toMatchObject({ claimed: 3, succeeded: 3 });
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
