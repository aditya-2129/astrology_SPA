import { describe, expect, it } from "vitest";
import {
  ALLOWED_LOG_KEYS,
  createFixedClock,
  createLogger,
  createSeededIdSource,
} from "@arthaveda/core";
import {
  MemoryRowStore,
  buildSyntheticOrderInput,
  createOrdersRepository,
} from "@arthaveda/database";
import { handleReportRequest } from "../../functions/report-engine/src/handler.ts";
import { handleDeliveryRequest } from "../../functions/delivery-engine/src/handler.ts";

const NOW = "2026-12-23T12:00:00.000Z";

describe("function handlers (T-F2 to T-F7)", () => {
  it("completes synthetic report -> delivery -> order completed, idempotently (T-F2 to T-F4)", async () => {
    const clock = createFixedClock(NOW);
    const store = new MemoryRowStore({ now: () => clock.nowIso() });
    const orders = createOrdersRepository({
      store,
      clock,
      idSource: createSeededIdSource("fn-flow"),
    });
    const logs: string[] = [];
    const logger = createLogger((line) => logs.push(line));

    const { order } = await orders.createWithJob(buildSyntheticOrderInput("syn-fn-key-000001"));

    // Report engine runs and queues exactly one synthetic_delivery job
    const r1 = await handleReportRequest(
      { method: "POST", body: JSON.stringify({ version: 1, action: "drain", limit: 1 }) },
      { store, clock, idSource: createSeededIdSource("r1"), logger },
    );
    expect(r1.status).toBe(200);
    expect(r1.body.counts).toEqual({
      claimed: 1,
      succeeded: 1,
      retried: 0,
      held: 0,
      failed: 0,
    });
    expect((await orders.getById(order.$id))?.status).toBe("delivery_pending");
    const allJobsAfterReport = await store.list("jobs", {});
    expect(allJobsAfterReport).toHaveLength(2);
    expect(allJobsAfterReport.filter((j) => j.kind === "synthetic_delivery")).toHaveLength(1);

    // Running report engine again does nothing (T-F4)
    const writesAfterReport = store.writeCount;
    const r2 = await handleReportRequest(
      { method: "POST", body: "" },
      { store, clock, idSource: createSeededIdSource("r2"), logger },
    );
    expect(r2.status).toBe(200);
    expect(r2.body.counts.claimed).toBe(0);
    expect(store.writeCount).toBe(writesAfterReport);

    // Delivery engine completes order (T-F3)
    const d1 = await handleDeliveryRequest(
      { method: "POST", body: JSON.stringify({ version: 1, action: "sweep", limit: 1 }) },
      { store, clock, idSource: createSeededIdSource("d1"), logger },
    );
    expect(d1.status).toBe(200);
    expect(d1.body.counts).toEqual({
      claimed: 1,
      succeeded: 1,
      retried: 0,
      held: 0,
      failed: 0,
    });
    expect((await orders.getById(order.$id))?.status).toBe("completed");

    // Running delivery engine again does nothing (T-F4)
    const writesAfterDelivery = store.writeCount;
    const d2 = await handleDeliveryRequest(
      { method: "POST", body: "" },
      { store, clock, idSource: createSeededIdSource("d2"), logger },
    );
    expect(d2.status).toBe(200);
    expect(d2.body.counts.claimed).toBe(0);
    expect(store.writeCount).toBe(writesAfterDelivery);

    // Check response and log allowlists (T-F7)
    expect(Object.keys(r1.body).sort()).toEqual(["counts", "ok", "requestId"]);
    expect(JSON.stringify(r1.body)).not.toContain(order.$id);
    expect(logs.length).toBeGreaterThan(0);
    for (const line of logs) {
      const obj = JSON.parse(line) as Record<string, unknown>;
      expect(
        Object.keys(obj).every((k) => (ALLOWED_LOG_KEYS as readonly string[]).includes(k)),
      ).toBe(true);
      expect(line).not.toContain(order.$id);
    }
  });

  it("rejects bad method, body, version, action, and unknown fields with 400 (T-F5)", async () => {
    const cases = [
      { method: "GET", body: "" },
      { method: "POST", body: "{not json" },
      { method: "POST", body: JSON.stringify({ version: 2, action: "drain" }) },
      { method: "POST", body: JSON.stringify({ version: 1, action: "delete" }) },
      { method: "POST", body: JSON.stringify({ version: 1, action: "drain", extra: true }) },
      { method: "POST", body: JSON.stringify({ version: 1, action: "drain", limit: 99 }) },
    ];
    for (const req of cases) {
      const rr = await handleReportRequest(req, { store: null });
      expect(rr.status).toBe(400);
      expect(rr.body.code).toBe("invalid_request");

      const dr = await handleDeliveryRequest(req, { store: null });
      expect(dr.status).toBe(400);
      expect(dr.body.code).toBe("invalid_request");
    }
    // report-engine also rejects delivery-only "sweep" action
    expect(
      (
        await handleReportRequest(
          { method: "POST", body: JSON.stringify({ version: 1, action: "sweep" }) },
          { store: null },
        )
      ).status,
    ).toBe(400);
  });

  it("never claims non-synthetic jobs (T-F6)", async () => {
    const clock = createFixedClock(NOW);
    const store = new MemoryRowStore({ now: () => clock.nowIso() });
    await store.commit([
      {
        kind: "create",
        table: "jobs",
        rowId: "job_real_1",
        data: {
          jobKey: "ord_real:report_generate:1",
          orderId: "ord_real",
          queue: "report",
          kind: "report_generate",
          status: "queued",
          stage: "start",
          attempt: 0,
          maxAttempts: 5,
          nextActionAt: NOW,
          isSynthetic: false,
          rev: 0,
        },
      },
      {
        kind: "create",
        table: "jobs",
        rowId: "job_real_2",
        data: {
          jobKey: "ord_real:synthetic_report:1",
          orderId: "ord_real",
          queue: "report",
          kind: "synthetic_report",
          status: "queued",
          stage: "start",
          attempt: 0,
          maxAttempts: 5,
          nextActionAt: NOW,
          isSynthetic: false,
          rev: 0,
        },
      },
    ]);

    const res = await handleReportRequest(
      { method: "POST", body: JSON.stringify({ version: 1, action: "drain", limit: 5 }) },
      { store, clock, idSource: createSeededIdSource("f6") },
    );
    expect(res.status).toBe(200);
    expect(res.body.counts.claimed).toBe(0);
    expect((await store.get("jobs", "job_real_1"))?.status).toBe("queued");
    expect((await store.get("jobs", "job_real_2"))?.status).toBe("queued");
  });

  it("yields on low timeout budget and logs failed wake-ups without failing (C6)", async () => {
    const clock = createFixedClock(NOW);
    const store = new MemoryRowStore({ now: () => clock.nowIso() });
    const orders = createOrdersRepository({
      store,
      clock,
      idSource: createSeededIdSource("c6-yield"),
    });
    const logs: string[] = [];
    const logger = createLogger((line) => logs.push(line));
    await orders.createWithJob(buildSyntheticOrderInput("syn-c6-key-000001"));

    // timeoutSeconds 59 with margin 60 forces skip before first claim.
    const yielded = await handleReportRequest(
      { method: "POST", body: JSON.stringify({ version: 1, action: "drain", limit: 1 }) },
      {
        store,
        clock,
        idSource: createSeededIdSource("y1"),
        logger,
        timeoutSeconds: 59,
        budgetMarginSeconds: 60,
      },
    );
    expect(yielded.status).toBe(200);
    expect(yielded.body.counts.claimed).toBe(0);

    // Budget expires right after claim: yields without consuming attempt or setting error.
    let calls = 0;
    const stepClock = {
      nowMs: () => {
        calls += 1;
        return Date.parse(NOW) + (calls > 2 ? 120_000 : 0);
      },
      nowIso: () => NOW,
    };
    const res = await handleReportRequest(
      { method: "POST", body: JSON.stringify({ version: 1, action: "drain", limit: 1 }) },
      {
        store,
        clock: stepClock,
        idSource: createSeededIdSource("y2"),
        logger,
        timeoutSeconds: 150,
        budgetMarginSeconds: 60,
      },
    );
    expect(res.status).toBe(200);
    const jobsAfter = await store.list("jobs", {});
    expect(jobsAfter[0]?.status).toBe("retry_wait");
    expect(jobsAfter[0]?.attempt).toBe(0);

    // Now finish with a failing wakeDeliveryEngine: run still returns 200 and logs wake.failed.
    const fin = await handleReportRequest(
      { method: "POST", body: JSON.stringify({ version: 1, action: "drain", limit: 1 }) },
      {
        store,
        clock,
        idSource: createSeededIdSource("y3"),
        logger,
        wakeDeliveryEngine: async () => {
          throw new Error("wake boom");
        },
      },
    );
    expect(fin.status).toBe(200);
    expect(fin.body.counts.succeeded).toBe(1);
    expect(logs.some((l) => l.includes('"event":"wake.failed"'))).toBe(true);
  });
});
