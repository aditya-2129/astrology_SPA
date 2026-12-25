/** A store with made-up orders, budgets and keys for the calculation tests. No network. */
import { randomBytes } from "node:crypto";
import {
  createFieldCipher,
  createFixedClock,
  createSeededIdSource,
  type BirthTown,
} from "@arthaveda/core";
import {
  MemoryRowStore,
  buildSyntheticBirthOrderInput,
  createJobsRepository,
  createOrdersRepository,
  createProviderCallsRepository,
  scopedStore,
  type CallLimits,
  type CommitFault,
  type JobRecord,
  type MadeUpBirth,
  type MemoryRowStoreSnapshot,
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

/** A made-up town with real-looking numbers. */
export const TOWN: BirthTown = {
  townId: "0",
  name: "Madeup Town",
  district: "Madeup District",
  state: "Madeup State",
  country: "IN",
  near: "",
  latitude: 21.17,
  longitude: 72.83,
  zone: "Asia/Kolkata",
  townsVersion: "test",
};
/** It belongs to nobody. */
export const BIRTH: MadeUpBirth = { birthDate: "1987-11-23", birthTime: "04:47", town: TOWN };

export interface FixtureOptions {
  readonly faults?: CommitFault[];
  readonly now?: string;
  /** Rows that are there from the beginning, like published texts. */
  readonly start?: MemoryRowStoreSnapshot;
}
export function astrologyFixture(options: FixtureOptions = {}) {
  const clock = createFixedClock(options.now ?? NOW);
  const store = new MemoryRowStore({
    now: () => clock.nowIso(),
    ...(options.faults ? { faultPlan: options.faults } : {}),
    ...(options.start ? { start: options.start } : {}),
  });
  const keys = {
    cipher: createFieldCipher(new Map([[1, randomBytes(32)]])),
    lookupKey: randomBytes(32),
  };
  const orders = createOrdersRepository({ store, clock, idSource: createSeededIdSource("astro") });
  const jobs = createJobsRepository({ store, clock });
  let count = 0;

  /** A new made-up order, and its job held by a worker. */
  async function claimed(leaseOwner = `w${count + 1}`, birth: MadeUpBirth = BIRTH) {
    count += 1;
    const { order, jobId } = await orders.createWithJob(
      buildSyntheticBirthOrderInput(
        keys,
        `syn-astrology-key-${String(count).padStart(4, "0")}`,
        birth,
      ),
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
