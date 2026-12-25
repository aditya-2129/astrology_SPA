/* eslint-disable @typescript-eslint/no-explicit-any -- stubs mimic untyped server responses */
// Written by the reviewer. Do not weaken or delete these cases. See docs/phase-02/corrections-01.md.
import { expect, it } from "vitest";
import { StoreError, createFixedClock, createSeededIdSource } from "@arthaveda/core";
import {
  MemoryAdminStore,
  MemoryRowStore,
  buildSyntheticOrderInput,
  createJobsRepository,
  createOrdersRepository,
  createUsageRepository,
  type AdminPort,
  type RowStore,
} from "@arthaveda/database";
import { handleReportRequest } from "../../functions/report-engine/src/handler.ts";
import { toStagedOperation } from "../../packages/database/src/appwrite/rows.ts";
import { createHostedAdminStore } from "../../infrastructure/appwrite/src/hosted/admin.ts";
import { applyMigrations } from "../../infrastructure/appwrite/src/apply.ts";
import {
  loadMigrationsFromDir,
  DEFAULT_MIGRATIONS_DIR,
} from "../../infrastructure/appwrite/src/generate.ts";
import { buildPlan } from "../../infrastructure/appwrite/src/plan.ts";
import { seedSyntheticFixtures } from "../../infrastructure/appwrite/src/seed.ts";
import { CLEAR_BIRTH, reportWorld } from "./report-fixture.ts";
const NOW = "2026-12-23T12:00:00.000Z";
function setup(fault: any[] = []) {
  const clock = createFixedClock(NOW);
  const store = new MemoryRowStore({ now: () => clock.nowIso(), faultPlan: fault });
  return {
    clock,
    store,
    orders: createOrdersRepository({ store, clock, idSource: createSeededIdSource("p") }),
    jobs: createJobsRepository({ store, clock }),
    usage: createUsageRepository(store),
  };
}
const claimIn = (o: string, s = 60) => ({
  queue: "report" as const,
  allowedKinds: ["synthetic_report" as const],
  leaseOwner: o,
  leaseSeconds: s,
});
const ctr = {
  metric: "m",
  period: "p",
  unit: "count" as const,
  periodStart: NOW,
  periodEnd: NOW,
  hardLimit: 10,
};

it("R-1 increment payload matches documented {column,value,max}", () => {
  expect(
    toStagedOperation("d", {
      kind: "increment",
      table: "jobs",
      rowId: "r",
      column: "rev",
      by: 1,
      max: 1,
    }).data,
  ).toEqual({ column: "rev", value: 1, max: 1 });
  expect(
    toStagedOperation("d", {
      kind: "decrement",
      table: "usage_counters",
      rowId: "r",
      column: "consumed",
      by: 2,
      min: 0,
    }).data,
  ).toEqual({ column: "consumed", value: 2, min: 0 });
});
it("R-2 cancelled order does not block other jobs", async () => {
  const { clock, store, orders, jobs } = setup();
  const a = await orders.createWithJob(buildSyntheticOrderInput("syn-key-aaaaaaaaaaaaaaaa"));
  await store.commit([
    { kind: "update", table: "orders", rowId: a.order.$id, data: { status: "cancelled" } },
  ]);
  clock.advanceSeconds(1);
  await orders.createWithJob(buildSyntheticOrderInput("syn-key-bbbbbbbbbbbbbbbb"));
  const r = await jobs.claimNext(claimIn("w"));
  expect(r?.job.orderId).not.toBe(a.order.$id);
});
it("R-3 exhausted job with unsettled operation is held, not failed", async () => {
  const { clock, store, orders, jobs, usage } = setup();
  const c = await usage.ensureCounter(ctr);
  const o = await orders.createWithJob(
    buildSyntheticOrderInput("syn-key-cccccccccccccccc", { maxAttempts: 1 }),
  );
  const j = (await jobs.claimNext(claimIn("w")))!.job;
  await jobs.beginOperation({
    job: j,
    leaseOwner: "w",
    operationKey: "op",
    counterId: c.$id,
    amount: 1,
    effectiveLimit: 10,
  });
  clock.advanceSeconds(100);
  await jobs.claimNext(claimIn("w2"));
  expect((await store.get("jobs", o.jobId))?.status).toBe("review_hold");
});
it("R-4 second beginOperation is refused while one is pending", async () => {
  const { orders, jobs, usage } = setup();
  const c = await usage.ensureCounter(ctr);
  await orders.createWithJob(buildSyntheticOrderInput("syn-key-dddddddddddddddd"));
  let j = (await jobs.claimNext(claimIn("w")))!.job;
  j = await jobs.beginOperation({
    job: j,
    leaseOwner: "w",
    operationKey: "op1",
    counterId: c.$id,
    amount: 1,
    effectiveLimit: 10,
  });
  await expect(
    jobs.beginOperation({
      job: j,
      leaseOwner: "w",
      operationKey: "op2",
      counterId: c.$id,
      amount: 1,
      effectiveLimit: 10,
    }),
  ).rejects.toBeTruthy();
});
it("R-4b finish is refused while an operation is pending", async () => {
  const { orders, jobs, usage } = setup();
  const c = await usage.ensureCounter(ctr);
  await orders.createWithJob(buildSyntheticOrderInput("syn-key-dddddddddddddddd"));
  let j = (await jobs.claimNext(claimIn("w")))!.job;
  j = await jobs.beginOperation({
    job: j,
    leaseOwner: "w",
    operationKey: "op1",
    counterId: c.$id,
    amount: 1,
    effectiveLimit: 10,
  });
  await expect(jobs.finish({ job: j, leaseOwner: "w", stage: "finalise" })).rejects.toBeTruthy();
});
it("R-4c reservation cannot pass the counter hardLimit", async () => {
  const { orders, jobs, usage } = setup();
  const c = await usage.ensureCounter(ctr);
  await orders.createWithJob(buildSyntheticOrderInput("syn-key-dddddddddddddddd"));
  const j = (await jobs.claimNext(claimIn("w")))!.job;
  await expect(
    jobs.beginOperation({
      job: j,
      leaseOwner: "w",
      operationKey: "op1",
      counterId: c.$id,
      amount: 50,
      effectiveLimit: 100,
    }),
  ).rejects.toBeTruthy();
});
it("R-5 budget yields do not use up attempts", async () => {
  const { orders, jobs } = setup();
  await orders.createWithJob(buildSyntheticOrderInput("syn-key-eeeeeeeeeeeeeeee"));
  for (let i = 0; i < 6; i++) {
    const c = await jobs.claimNext(claimIn("w"));
    expect(c, "claim " + i).not.toBeNull();
    await jobs.yieldForBudget({
      job: c!.job,
      leaseOwner: "w",
      stage: "s",
      checkpointJson: "{}",
      nextActionAt: NOW,
    });
  }
});
it("R-6 applied-but-unknown finish is recognised as success", async () => {
  // The commit that saves the report also ends the job. Its answer is lost here.
  const { store, order, run, orderNow } = await reportWorld();
  const { order: placed } = await order(CLEAR_BIRTH);
  let lost = 0;
  const finishing: RowStore = {
    get: store.get.bind(store),
    list: store.list.bind(store),
    commit: async (operations) => {
      await store.commit(operations);
      if (!operations.some((op) => op.kind === "create" && op.table === "reports")) return;
      lost += 1;
      throw new StoreError("unknown_outcome", "madeup");
    },
  };
  expect(await run(undefined, { store: finishing })).toMatchObject({ succeeded: 1 });
  expect(lost).toBe(1);
  expect((await orderNow(placed.$id)).status).toBe("delivery_pending");
});
it("R-7 handler accepts Appwrite request shape (parsed JSON body, bodyText)", async () => {
  const body = { version: 1, action: "drain", limit: 1 };
  const r = await handleReportRequest(
    { method: "POST", body, bodyText: JSON.stringify(body) } as never,
    { store: null, logger: { write() {} } },
  );
  expect(r.status).toBe(200);
});
it("R-8 seed is a no-op when server returns +00:00 datetimes", async () => {
  const s = new MemoryRowStore();
  await seedSyntheticFixtures(s);
  const wrapped = {
    get: async (t: any, i: any) => {
      const r: any = await s.get(t, i);
      if (r)
        for (const k in r)
          if (typeof r[k] === "string") r[k] = r[k].replace(/^(\d{4}-.*\.\d{3})Z$/, "$1+00:00");
      return r;
    },
    list: s.list.bind(s),
    commit: s.commit.bind(s),
  };
  expect((await seedSyntheticFixtures(wrapped as never)).conflicts).toEqual([]);
});
it("R-9 rerun after a failed index does not report success", async () => {
  const { migrations, checksums } = loadMigrationsFromDir(DEFAULT_MIGRATIONS_DIR);
  const admin = new MemoryAdminStore({
    statusScript: { "index:orders.uq_order_number": Array(9).fill("failed") },
  });
  const rows = new MemoryRowStore();
  const o = {
    target: "mock" as const,
    admin,
    rows,
    migrations,
    checksums,
    pollIntervalMs: 0,
    maxPolls: 3,
  };
  await expect(applyMigrations(o)).rejects.toBeTruthy();
  await expect(applyMigrations(o)).rejects.toBeTruthy();
});
// Shapes follow node-appwrite 33.1.0 models and the server source: enum => type string/format enum; teams have no roles; orders []; lists page at 25
function server() {
  const dbs: any[] = [],
    tables: any[] = [],
    buckets: any[] = [],
    teams: any[] = [];
  const dep: any = {
    tablesDb: {
      list: async () => ({ databases: dbs }),
      listTables: async (p: any) => {
        const q = (p?.queries ?? []).map((x: string) => JSON.parse(x));
        const after = q.find((x: any) => x.method === "cursorAfter")?.values[0];
        const start = after ? tables.findIndex((t) => t.$id === after) + 1 : 0;
        const limit = q.find((x: any) => x.method === "limit")?.values[0] ?? 25;
        return { tables: tables.slice(start, start + limit), total: tables.length };
      },
      create: async (p: any) => {
        dbs.push({ $id: p.databaseId, name: p.name, enabled: p.enabled });
      },
      createTable: async (p: any) => {
        tables.push({
          $id: p.tableId,
          name: p.name,
          $permissions: p.permissions,
          rowSecurity: p.rowSecurity,
          columns: p.columns.map((c: any) => ({
            ...c,
            array: !!c.array,
            default: c.default ?? null,
            ...(c.type === "integer" || c.type === "bigint"
              ? { min: c.min ?? -(2 ** 63), max: c.max ?? 2 ** 63 }
              : {}),
            status: "available",
            ...(c.type === "enum" ? { type: "string", format: "enum" } : {}),
          })),
          indexes: p.indexes.map((i: any) => ({
            key: i.key,
            type: i.type,
            columns: i.attributes,
            orders: [],
            status: "available",
          })),
        });
      },
      getColumn: async () => ({ status: "available" }),
      getIndex: async () => ({ status: "available" }),
    },
    storage: {
      listBuckets: async () => ({ buckets }),
      createBucket: async (p: any) => {
        buckets.push({ ...p, $id: p.bucketId, $permissions: p.permissions });
      },
    },
    teams: {
      list: async () => ({ teams }),
      create: async (p: any) => {
        teams.push({ $id: p.teamId, name: p.name, total: 0, prefs: {} });
      },
    },
  };
  return { dep, tables };
}
it("R-10 second hosted plan against SDK-shaped responses is a no-op", async () => {
  const { migrations, checksums } = loadMigrationsFromDir(DEFAULT_MIGRATIONS_DIR);
  const { dep } = server();
  const admin: AdminPort = createHostedAdminStore(dep);
  await applyMigrations({
    target: "hosted",
    admin,
    rows: new MemoryRowStore(),
    migrations,
    checksums,
    pollIntervalMs: 0,
  });
  const p = buildPlan({
    target: "hosted",
    migrations,
    checksums,
    ledgerEntries: [],
    inspected: await admin.inspect(),
  });
  const n: any = {};
  for (const a of p.actions)
    if (a.kind === "drift") n[a.resourceType] = (n[a.resourceType] ?? 0) + 1;
  expect(n).toEqual({});
});
it("R-11 hosted 409 becomes a store conflict", async () => {
  const { dep } = server();
  dep.teams.create = async () => {
    throw { code: 409, type: "team_already_exists", message: "raw" };
  };
  await expect(
    createHostedAdminStore(dep).createTeam({ id: "a", name: "a", roles: [] }),
  ).rejects.toMatchObject({ name: "StoreError", code: "conflict" });
});
it("R-12 inspection follows pagination", async () => {
  const { dep, tables } = server();
  await dep.tablesDb.create({ databaseId: "arthaveda", name: "arthaveda", enabled: true });
  for (let i = 0; i < 30; i++)
    await dep.tablesDb.createTable({
      tableId: "t" + i,
      name: "t",
      permissions: [],
      columns: [],
      indexes: [],
    });
  expect((await createHostedAdminStore(dep).inspect()).tables.length).toBe(tables.length);
});
