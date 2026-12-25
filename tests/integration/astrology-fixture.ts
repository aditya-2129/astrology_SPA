/** A store with made-up orders, budgets and keys for the calculation tests. No network. */
import { randomBytes } from "node:crypto";
import { createFieldCipher, createFixedClock, createSeededIdSource } from "@arthaveda/core";
import {
  MemoryRowStore,
  buildSyntheticOrderInput,
  createJobsRepository,
  createOrdersRepository,
  createProviderCallsRepository,
  scopedStore,
  type CallLimits,
  type CommitFault,
  type JobRecord,
  type Row,
  type RowStore,
  type TableId,
} from "@arthaveda/database";

export const NOW = "2026-12-24T12:00:00.000Z";
export const LEASE = 1_080;
export const RUPEE = 1_000_000;
export const CALL = {
  slot: "planets",
  providerKey: "astrologyapi",
  endpointId: "aep_planets",
  costMicros: 100_000,
  currency: "INR",
};

export function astrologyFixture(options: { faults?: CommitFault[]; now?: string } = {}) {
  const clock = createFixedClock(options.now ?? NOW);
  const store = new MemoryRowStore({
    now: () => clock.nowIso(),
    ...(options.faults ? { faultPlan: options.faults } : {}),
  });
  const keys = {
    cipher: createFieldCipher(new Map([[1, randomBytes(32)]])),
    lookupKey: randomBytes(32),
  };
  const orders = createOrdersRepository({ store, clock, idSource: createSeededIdSource("astro") });
  const jobs = createJobsRepository({ store, clock });
  let count = 0;

  /** A new made-up order, and its job held by a worker. */
  async function claimed(leaseOwner = `w${count + 1}`) {
    count += 1;
    const { order, jobId } = await orders.createWithJob(
      buildSyntheticOrderInput(`syn-astrology-key-${String(count).padStart(4, "0")}`),
    );
    const claim = await jobs.tryClaimJob((await jobs.getById(jobId))!, {
      leaseOwner,
      leaseSeconds: LEASE,
      moveOrderToProcessing: true,
    });
    return { order, job: claim!.job, leaseOwner };
  }
  const calls = (limits: Partial<CallLimits> = {}, on: RowStore = store) =>
    createProviderCallsRepository({
      store: scopedStore(on, "calculation"),
      clock,
      ...keys,
      mode: "simulated",
      limits: {
        reportMicros: 3 * RUPEE,
        dayMicros: 50 * RUPEE,
        monthMicros: 500 * RUPEE,
        ...limits,
      },
      highest: { reportMicros: 3 * RUPEE, dayMicros: 50 * RUPEE, monthMicros: 500 * RUPEE },
      sleep: async () => undefined,
    });
  const rows = (table: TableId): Row[] => Object.values(store.snapshot().tables[table] ?? {});
  const counter = (period: string) =>
    Number(
      rows("usage_counters").find((r) => r.counterKey === `astrology_simulated:${period}`)
        ?.consumed ?? 0,
    );
  const job = async (id: string): Promise<JobRecord> => (await jobs.getById(id))!;
  return { clock, store, keys, orders, jobs, claimed, calls, rows, counter, job };
}
export type AstrologyFixture = ReturnType<typeof astrologyFixture>;
