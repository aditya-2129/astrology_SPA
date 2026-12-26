import { notifyReports } from "../../packages/database/src/dispatch.ts";
import { checkBurst } from "../../packages/checkout/src/read-limits.ts";
import { expect, it, vi } from "vitest";
import { createSimulatedSender } from "@arthaveda/astrology";
import { MemoryRowStore, MemoryFileStore, type RowStore } from "@arthaveda/database";
import { handleCheckout } from "@arthaveda/checkout";
import { handleReportRequest } from "@arthaveda/report-engine";
import { handleDeliveryRequest } from "@arthaveda/delivery-engine";
import { SOURCE_PLACE, createPdfMaker } from "@arthaveda/pdf";
import { checkoutFixture, Shopper, details } from "./checkout-fixture.ts";

const drain = { method: "POST", body: JSON.stringify({ version: 1, action: "drain", limit: 1 }) };

it("recovers a guest order from each durable job checkpoint and serves one verified PDF", async () => {
  const f = await checkoutFixture();
  const { clock, keys } = f;
  const logger = f.runtime.logger;
  let wakes = 0;
  const guest = new Shopper(f, {
    ...f.runtime,
    wakeReports: async () => {
      wakes++;
      throw new Error("lost hint");
    },
  });
  const input = { subject: { ...details().subject, birthDate: "1987-11-23", birthTime: "10:47" } };
  const ref = await guest.order(input);
  expect((await guest.submit(ref, input)).status).toBe(200);
  expect(wakes).toBe(1);
  const sender = createSimulatedSender();
  const files = new MemoryFileStore();
  const maker = createPdfMaker(SOURCE_PLACE);
  const capture = () => ({
    rows: f.store.snapshot(),
    files: files.snapshot(),
    sent: sender.requests.length,
  });
  const stops = [capture()];
  // Simulate process loss after writing the blob but before recording its metadata.
  const createFile = files.create.bind(files);
  files.create = async (id, content) => {
    await createFile(id, content);
    stops.push(capture());
  };
  const recording: RowStore = {
    get: f.store.get.bind(f.store),
    list: f.store.list.bind(f.store),
    async commit(ops) {
      await f.store.commit(ops);
      if (ops.some((op) => op.table === "jobs")) stops.push(capture());
    },
  };
  async function recover(store: RowStore, storage: MemoryFileStore, provider: typeof sender) {
    const common = { store, logger, keys, clock, files: storage };
    await handleDeliveryRequest(
      { method: "POST", body: JSON.stringify({ version: 1, action: "sweep", limit: 10 }) },
      {
        ...common,
        wakeReportEngine: async () => {
          await handleReportRequest(drain, {
            ...common,
            calculation: { keys, sender: provider, sleep: async () => undefined },
            pdf: { files: storage, maker },
          });
        },
      },
    );
    await handleDeliveryRequest(drain, common);
  }
  await recover(recording, files, sender);
  expect(f.rows("orders")[0]?.status).toBe("completed");
  expect(sender.requests.length).toBeGreaterThan(0);
  expect(stops.length).toBeGreaterThan(8);
  const download = async (store: RowStore, storage: MemoryFileStore) => {
    const response = await handleCheckout(
      "GET orders/[ref]/pdf",
      guest.request("GET orders/[ref]/pdf", ref),
      { runtime: { ...guest.runtime, store, files: storage } },
    );
    expect(response.status).toBe(200);
    return Buffer.from(await response.arrayBuffer());
  };
  const original = await download(f.store, files);
  expect(original.subarray(0, 5).toString()).toBe("%PDF-");
  clock.advanceSeconds(1081);
  for (const stop of stops) {
    const store = new MemoryRowStore({ now: () => clock.nowIso() });
    store.loadSnapshot(stop.rows);
    const storage = new MemoryFileStore();
    storage.loadSnapshot(stop.files);
    const resumed = createSimulatedSender();
    await recover(store, storage, resumed);
    const tables = store.snapshot().tables;
    const order = Object.values(tables.orders!)[0]!;
    const pending = Object.values(stop.rows.tables.jobs!).some((job) => job.pendingOperation);
    if (pending) {
      expect(order.status).toBe("review_hold");
      expect(resumed.requests).toHaveLength(0);
      continue;
    }
    expect(order.status).toBe("completed");
    expect(resumed.requests).toEqual(sender.requests.slice(stop.sent));
    expect(Object.keys(tables.reports!)).toHaveLength(1);
    expect(await download(store, storage)).toEqual(original);
  }
}, 120000);

it("limits repeated reads per network and recovers after the window", async () => {
  const f = await checkoutFixture();
  for (let i = 0; i < 120; i++) checkBurst(f.runtimeFor(), "status");
  expect(() => checkBurst(f.runtime, "status")).toThrow();
  f.clock.advanceSeconds(60);
  expect(() => checkBurst(f.runtime, "status")).not.toThrow();
});

it("bounds a stalled post-commit notification", async () => {
  const f = await checkoutFixture();
  vi.useFakeTimers();
  try {
    const write = vi.fn();
    const hint = notifyReports({
      ...f.runtime,
      logger: { ...f.runtime.logger, write },
      wakeReports: () => new Promise<void>(() => {}),
    });
    await vi.advanceTimersByTimeAsync(1500);
    await hint;
    expect(write).toHaveBeenCalledWith(expect.objectContaining({ code: "wake_failed" }));
  } finally {
    vi.useRealTimers();
  }
});
