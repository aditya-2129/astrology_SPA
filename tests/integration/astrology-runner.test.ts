/** The whole calculation in the report engine: groups R, E and L. No network. */
import { describe, expect, it } from "vitest";
import {
  ALLOWED_LOG_KEYS,
  StoreError,
  createFieldCipher,
  createLogger,
  createSeededIdSource,
} from "@arthaveda/core";
import {
  DHAN_YOG_PLAN,
  createSimulatedSender,
  rebuildResult,
  runCalculation,
  type SimulatedFault,
  type SimulatedSender,
} from "@arthaveda/astrology";
import { aroundSimulated } from "@arthaveda/astrology/testing";
import {
  buildSyntheticBirthOrderInput,
  buildSyntheticOrderInput,
  releaseHeldCalculation,
  scopedStore,
  type CommitFault,
  type MadeUpBirth,
  type RowData,
} from "@arthaveda/database";
import {
  handleReportRequest,
  type ReportHandlerDeps,
} from "../../functions/report-engine/src/handler.ts";
import {
  BIRTH,
  LEASE,
  TOWN,
  astrologyFixture,
  type AstrologyFixture,
} from "./astrology-fixture.ts";
import { filesOf, quickPdf } from "./pdf-fixture.ts";
import { PUBLISHED } from "./published-fixture.ts";

/** None of these may appear outside the encrypted answers. */
const PRIVATE = ["1987", "04:47", "21.17", "72.83", '"hour"', "latitude", "Madeup Town"];

type Calculation = NonNullable<ReportHandlerDeps["calculation"]>;

function world(options: { faults?: CommitFault[]; now?: string } = {}) {
  const f = astrologyFixture({ ...options, start: PUBLISHED.start });
  const logs: string[] = [];
  let orders = 0;
  let runs = 0;
  const order = async (birth: MadeUpBirth = BIRTH) => {
    orders += 1;
    const key = `syn-runner-key-${String(orders).padStart(5, "0")}`;
    const { pin: content, definitions } = PUBLISHED;
    return f.orders.createWithJob(
      buildSyntheticBirthOrderInput(f.keys, key, birth, { content, definitions: definitions.pins }),
    );
  };
  const run = async (
    sender: Calculation["sender"],
    over: Partial<Calculation> = {},
    more: Partial<ReportHandlerDeps> = {},
  ) => {
    runs += 1;
    const response = await handleReportRequest(
      { method: "POST", body: JSON.stringify({ version: 1, action: "drain", limit: 5 }) },
      {
        store: f.store,
        clock: f.clock,
        idSource: createSeededIdSource(`run-${runs}`),
        logger: createLogger((line) => logs.push(line)),
        calculation: {
          sender,
          keys: f.keys,
          timeoutMs: 40,
          sleep: async () => undefined,
          ...over,
        },
        pdf: { maker: quickPdf(), files: filesOf(f.store) },
        ...more,
      },
    );
    return response.body.counts;
  };
  const release = (jobId: string, discardAnswers = false) =>
    releaseHeldCalculation(
      { store: scopedStore(f.store, "calculation_review"), clock: f.clock },
      { jobId, actorId: "owner-1", reason: "checked", requestId: "cli_test", discardAnswers },
    );
  return { ...f, logs, order, run, release };
}
type World = ReturnType<typeof world>;

const total = (w: AstrologyFixture) => w.counter("2026-12-24");
/** How often each path was asked. Two sub-period calls have different paths. */
const most = (sender: SimulatedSender) =>
  Math.max(
    0,
    ...[...new Set(sender.requests)].map((p) => sender.requests.filter((r) => r === p).length),
  );
const faultOn = (path: string, fault: SimulatedFault, times = 1) => {
  let left = times;
  return (asked: string) => (asked.startsWith(path) && left-- > 0 ? fault : undefined);
};

/** Money and requests always agree, and nothing private is outside the encryption. */
function expectSound(w: World, sender: SimulatedSender) {
  const usage = w.rows("provider_usage");
  const counted = usage.filter((u) => u.status !== "released");
  const sum = counted.reduce((all, u) => all + Number(u.estimatedMicros), 0);
  expect(total(w)).toBe(sum);
  // A request without a reservation is impossible. The other way round only money is lost.
  expect(usage.length).toBeGreaterThanOrEqual(sender.requests.length);
  const text = [
    ...w.logs,
    JSON.stringify(
      ["provider_usage", "jobs", "orders", "usage_counters", "audit_logs"].map((t) =>
        w.rows(t as "jobs"),
      ),
    ),
  ]
    .join("\n")
    // Any four digits stand in some random ID by chance.
    .replace(/[0-9a-f]{16,}/g, "(id)");
  for (const value of PRIVATE) expect(text).not.toContain(value);
}

describe("a report with calculations", () => {
  it("asks 8 or 9 questions once, saves the answers and the report, and continues", async () => {
    const w = world();
    const { order, jobId } = await w.order();
    const sender = createSimulatedSender();
    expect(await w.run(sender)).toMatchObject({ claimed: 1, succeeded: 1, held: 0 });
    expect(sender.requests.length).toBeGreaterThanOrEqual(8);
    expect(sender.requests.length).toBeLessThanOrEqual(9);
    expect(sender.requests[0]).toBe("birth_details");
    expect(most(sender)).toBe(1);
    expect(total(w)).toBe(sender.requests.length * 100_000);
    expect(w.rows("calculation_cache")).toHaveLength(sender.requests.length);
    // More than three statements of this birth stand near a border, so a person looks first.
    expect(await w.orders.getById(order.$id)).toMatchObject({
      status: "review_hold",
      failureCode: "many_on_border",
      currentReportId: w.rows("reports")[0]!.$id,
    });
    expect(JSON.parse((await w.job(jobId)).checkpointJson!).completed).toEqual([
      "prepare",
      "calculate",
      "interpret",
      "compose",
      "finalise",
    ]);
    expectSound(w, sender);
    for (const line of w.logs) {
      for (const key of Object.keys(JSON.parse(line))) expect(ALLOWED_LOG_KEYS).toContain(key);
    }
    // The free plan counts writes: about 110 for a report.
    expect(w.store.writeCount).toBeLessThan(170);
  });

  it("asks for the list of a period that may still have been running (audit 6)", async () => {
    const rough: MadeUpBirth = { ...BIRTH, precision: "approximate", marginMinutes: 5 };
    const mainsAt = async (now?: string) => {
      const w = world(now ? { now } : {});
      const { order } = await w.order(rough);
      const sender = createSimulatedSender();
      expect(await w.run(sender)).toMatchObject({ succeeded: 1 });
      const rebuilt = await rebuildResult(w, order);
      if (rebuilt.status !== "done") throw new Error(rebuilt.code);
      const main = [1, 2, 3, 4, 5, 6, 7, 8, 9].map(
        (at) =>
          rebuilt.result.findings[`dasha.main.${at}`]!.value as unknown as {
            planet: string;
            end: { date: string; latest: string };
          },
      );
      return { main, lists: sender.requests.filter((path) => path.startsWith("sub_vdasha")) };
    };
    const { main } = await mainsAt();
    const over = main.find(({ end }) => end.date > "2026-12-24")!;
    // Ten days after its middle date, and before its latest one.
    const now = new Date(Date.parse(over.end.date) + 10 * 864e5).toISOString();
    expect(over.end.latest > now.slice(0, 10)).toBe(true);
    const { lists } = await mainsAt(now);
    expect(lists).toHaveLength(2);
    expect(lists[0]!.toLowerCase()).toContain(over.planet);
  });

  it("uses saved answers in a second run of the same order, and pays nothing", async () => {
    const w = world();
    const c = await w.claimed();
    const sender = createSimulatedSender();
    const deps = {
      store: w.store,
      sender,
      keys: w.keys,
      leaseSeconds: LEASE,
      clock: w.clock,
    };
    const first = await runCalculation(deps, c);
    if (first.status !== "done") throw new Error(first.status);
    const asked = sender.requests.length;
    const second = await runCalculation(deps, { ...c, job: first.job });
    if (second.status !== "done") throw new Error(second.status);
    expect(sender.requests).toHaveLength(asked);
    expect(second.estimate).toEqual({ calls: 0, micros: 0 });
    // The same values, whether they came from the call or from the database.
    expect([...second.answers].sort()).toEqual([...first.answers].sort());
    expect(second.result).toEqual(first.result);
    expect(second.summary).toEqual(first.summary);
  });

  it("makes nothing without its keys, and a person sees it", async () => {
    const w = world();
    const { jobId } = await w.order();
    const response = await handleReportRequest(
      { method: "POST", body: "" },
      { store: w.store, clock: w.clock, logger: createLogger(() => undefined) },
    );
    expect(response.body.counts).toMatchObject({ succeeded: 0, held: 1 });
    expect(await w.job(jobId)).toMatchObject({ lastErrorCode: "engine_without_keys" });
    expect(w.rows("provider_usage")).toEqual([]);
    expect(w.rows("reports")).toEqual([]);
  });

  it("never lets a live sender work in the product", async () => {
    const w = world();
    await w.order();
    let asked = 0;
    const send = async () => {
      asked += 1;
      return { status: 200, isJson: true, body: "{}" };
    };
    expect(await w.run({ mode: "live", send })).toMatchObject({ succeeded: 0 });
    // The word alone is no proof.
    w.clock.advanceSeconds(LEASE + 1);
    expect(await w.run({ mode: "simulated", send })).toMatchObject({ succeeded: 0 });
    expect(asked).toBe(0);
    expect(w.rows("provider_usage")).toEqual([]);
  });
});

describe("answers that go wrong", () => {
  const HELD: [string, SimulatedFault, string, string][] = [
    ["lost", { kind: "lost" }, "result_unknown", "uncertain"],
    ["slow", { kind: "slow" }, "result_unknown", "uncertain"],
    ["500", { kind: "status", status: 500 }, "result_unknown", "uncertain"],
    ["cut", { kind: "cut" }, "answer_invalid", "confirmed"],
    ["incomplete", { kind: "incomplete" }, "answer_invalid", "confirmed"],
    ["not JSON", { kind: "not_json" }, "answer_invalid", "confirmed"],
    ["too large", { kind: "too_large" }, "answer_invalid", "confirmed"],
    ["400", { kind: "status", status: 400 }, "request_refused", "confirmed"],
    ["402", { kind: "status", status: 402 }, "provider_refused", "confirmed"],
  ];
  it.each(HELD)("%s: holds, never asks again, and continues after a release", async (...args) => {
    const [, fault, code, status] = args;
    const w = world();
    const { order, jobId } = await w.order();
    const sender = createSimulatedSender({ fault: faultOn("planets", fault) });
    expect(await w.run(sender)).toMatchObject({ held: 1, succeeded: 0 });
    expect(sender.requests).toEqual(["birth_details", "astro_details", "planets"]);
    expect(await w.job(jobId)).toMatchObject({ status: "review_hold", lastErrorCode: code });
    expect((await w.orders.getById(order.$id))!.status).toBe("review_hold");
    expect(w.rows("provider_usage").find((u) => u.errorCode === code)).toMatchObject({ status });
    // Time alone changes nothing.
    for (let day = 0; day < 5; day += 1) {
      w.clock.advanceSeconds(24 * 60 * 60);
      expect(await w.run(sender)).toMatchObject({ claimed: 0 });
    }
    expect(sender.requests).toHaveLength(3);
    await w.release(jobId);
    expect(await w.run(sender)).toMatchObject({ succeeded: 1 });
    expect(sender.requests.filter((p) => p === "planets")).toHaveLength(2);
    expect(sender.requests.filter((p) => p === "birth_details")).toHaveLength(1);
  });

  it("stops all work when the key or the balance is refused", async () => {
    const w = world();
    await w.order();
    await w.order();
    const sender = createSimulatedSender({ fault: () => ({ kind: "status", status: 401 }) });
    expect(await w.run(sender)).toMatchObject({ claimed: 1, held: 1 });
    expect(sender.requests).toHaveLength(1);
  });

  it.each([
    [{ kind: "not_sent" }, "not_sent", 0],
    [{ kind: "status", status: 429 }, "provider_busy", 300_000],
  ] as const)("%o: two repeats at most, then a person", async (fault, code, money) => {
    const w = world();
    const { jobId } = await w.order();
    const sender = createSimulatedSender({ fault: () => fault });
    const woken: string[] = [];
    const more = { scheduleRetry: async (at: string) => void woken.push(at) };
    expect(await w.run(sender, {}, more)).toMatchObject({ retried: 1 });
    expect(await w.run(sender, {}, more)).toMatchObject({ claimed: 0 });
    for (let n = 0; n < 6; n += 1) {
      w.clock.advanceSeconds(3_000);
      await w.run(sender, {}, more);
    }
    expect(sender.requests).toHaveLength(3);
    expect(woken).toHaveLength(2);
    expect(await w.job(jobId)).toMatchObject({ status: "review_hold", lastErrorCode: code });
    expect(total(w)).toBe(money);
  });

  it("succeeds when a busy service answers the second time", async () => {
    const w = world();
    await w.order();
    const busy = faultOn("shadbala", { kind: "status", status: 429 });
    const sender = createSimulatedSender({ fault: busy });
    expect(await w.run(sender)).toMatchObject({ retried: 1 });
    w.clock.advanceSeconds(3_000);
    expect(await w.run(sender)).toMatchObject({ succeeded: 1 });
    expect(sender.requests.filter((p) => p === "shadbala")).toHaveLength(2);
    expect(sender.requests.filter((p) => p === "planets")).toHaveLength(1);
    expectSound(w, sender);
  });
});

describe("many settings", () => {
  const versions = (count: number, columns: RowData): RowData[] =>
    Array.from({ length: count }, (_, n) => ({
      defKey: "sarvashtak",
      version: n + 1,
      status: n + 1 === count ? "published" : "retired",
      providerKey: "astrologyapi",
      pathTemplate: "sarvashtak",
      verification: "mocked",
      needsBirthTime: true,
      timeSensitivity: "static",
      definitionJson: "{}",
      checksum: "0".repeat(64),
      currency: "INR",
      isEnabled: true,
      costMicros: 100_000,
      rev: 0,
      ...columns,
    }));
  const save = async (w: World, rows: RowData[]) => {
    const ops = rows.map((data, n) => ({
      kind: "create" as const,
      table: "astrology_endpoints" as const,
      rowId: `aep_${String(n).padStart(5, "0")}`,
      data,
    }));
    for (let at = 0; at < ops.length; at += 100) await w.store.commit(ops.slice(at, at + 100));
  };

  it("old versions of a price never stop a report, and the newest one counts", async () => {
    const w = world();
    const { order } = await w.order();
    const rows = versions(150, {});
    rows[149] = { ...rows[149]!, costMicros: 200_000 };
    await save(w, rows);
    const sender = createSimulatedSender();
    expect(await w.run(sender)).toMatchObject({ succeeded: 1 });
    expect(total(w)).toBe((sender.requests.length + 1) * 100_000);
    expect((await w.orders.getById(order.$id))!.currentReportId).toBeDefined();
  });

  it("more than anyone could make go to a person, and the order does not fail", async () => {
    const w = world();
    const { order, jobId } = await w.order();
    await save(w, versions(2_000, {}));
    const sender = createSimulatedSender();
    expect(await w.run(sender)).toMatchObject({ held: 1 });
    expect(sender.requests).toEqual([]);
    expect(await w.job(jobId)).toMatchObject({ lastErrorCode: "too_many_rows" });
    expect((await w.orders.getById(order.$id))!.status).toBe("review_hold");
  });

  it("a plan row without a limit means no spending", async () => {
    const w = world();
    const { jobId } = await w.order();
    const store = {
      get: w.store.get.bind(w.store),
      commit: w.store.commit.bind(w.store),
      list: async (...args: Parameters<typeof w.store.list>) =>
        args[0] === "calculation_plans"
          ? [{ $id: "cpl_x", defKey: "test_report", version: 1, status: "published" } as never]
          : w.store.list(...args),
    };
    const sender = createSimulatedSender();
    await w.run(sender, {}, { store });
    expect(sender.requests).toEqual([]);
    expect(await w.job(jobId)).toMatchObject({ lastErrorCode: "budget_exhausted" });
  });
});

describe("answers that belong to somebody else", () => {
  /** Good answers about another birth, from one path on. */
  const swapped = (
    paths: (path: string) => boolean,
    birth: Record<string, number> = { day: 24, hour: 14 },
  ) => {
    const other = createSimulatedSender();
    return aroundSimulated(createSimulatedSender(), async (request, answer) => {
      const mine = await answer();
      if (!paths(request.path)) return mine;
      const body = { ...request.body, ...birth };
      return other.send({ ...request, body }, new AbortController().signal);
    });
  };
  it.each(["astro_details", "planets", "horo_chart/D9", "major_vdasha"])(
    "%s: is refused, and the report does not finish",
    async (path) => {
      const w = world();
      const { jobId } = await w.order();
      expect(await w.run(swapped((p) => p === path))).toMatchObject({ held: 1, succeeded: 0 });
      expect(await w.job(jobId)).toMatchObject({ lastErrorCode: "answer_invalid" });
    },
  );

  it.each([
    ["the next day", { day: 24, hour: 5 }],
    ["the same day, hours later", { hour: 14 }],
    ["a few hours before", { day: 22, hour: 21 }],
    ["ten minutes later", { min: 57 }],
    ["the same moment, far to the east", { lat: 13.08, lon: 80.27 }],
    ["the same day in another year", { year: 1970 }],
  ])("is refused when everything else is another person's: %s", async (_, birth) => {
    const w = world();
    await w.order();
    const sender = swapped((p) => p !== "birth_details", birth);
    expect(await w.run(sender)).toMatchObject({ held: 1, succeeded: 0 });
    // The Sun or the ascendant gives it away, before most of the money is spent.
    expect(sender.requests).toEqual(["birth_details", "astro_details", "planets"]);
  });
});

describe("saved answers that cannot be found or read", () => {
  it("hold the order after a wrong lookup key and pay for nothing again", async () => {
    const w = world();
    const { jobId } = await w.order();
    const busy = faultOn("sarvashtak", { kind: "status", status: 429 });
    const sender = createSimulatedSender({ fault: busy });
    expect(await w.run(sender)).toMatchObject({ retried: 1 });
    const [asked, paid] = [sender.requests.length, total(w)];
    w.clock.advanceSeconds(3_000);
    const lookupKey = Buffer.alloc(32, 7);
    await w.run(sender, { keys: { ...w.keys, lookupKey } });
    expect(await w.job(jobId)).toMatchObject({
      status: "review_hold",
      lastErrorCode: "answer_damaged",
    });
    expect([sender.requests.length, total(w)]).toEqual([asked, paid]);
    // With the right key again, it goes on where it stopped.
    await w.release(jobId);
    expect(await w.run(sender)).toMatchObject({ succeeded: 1 });
    expect(sender.requests.filter((p) => p === "planets")).toHaveLength(1);
  });
});

describe("nothing is sent", () => {
  const expectNothing = async (
    w: World,
    over: Partial<Calculation>,
    code: string,
    birth?: MadeUpBirth,
  ) => {
    const { jobId } = await w.order(birth);
    const sender = createSimulatedSender();
    await w.run(sender, over);
    expect(sender.requests).toEqual([]);
    expect(w.rows("provider_usage")).toEqual([]);
    expect(total(w)).toBe(0);
    expect((await w.job(jobId)).lastErrorCode).toBe(code);
    return w.job(jobId);
  };
  const setting = (w: World, table: "astrology_endpoints" | "calculation_plans", data: RowData) =>
    w.store.commit([
      {
        kind: "create",
        table,
        rowId: `set_${w.rows(table).length}`,
        data: {
          version: 1,
          status: "published",
          definitionJson: "{}",
          checksum: "0".repeat(64),
          currency: "INR",
          rev: 0,
          ...data,
        },
      },
    ]);
  const endpoint = {
    defKey: "sarvashtak",
    providerKey: "astrologyapi",
    pathTemplate: "sarvashtak",
    verification: "mocked",
    isEnabled: true,
    costMicros: 100_000,
    needsBirthTime: true,
    timeSensitivity: "static",
  };

  it.each<[string, Partial<MadeUpBirth>]>([
    ["birth_time_needed", { birthTime: null }],
    // Rough, and nobody said how rough: an order from before Phase 08.
    ["birth_time_needed", { precision: "approximate" }],
    // Two signs may have been rising.
    ["birth_time_needed", { precision: "approximate", marginMinutes: 60 }],
    // An exact time, and one minute decides which sign was rising.
    ["rising_sign_on_border", { birthTime: "06:28" }],
    // Mumbai kept its own time until 1955.
    ["offset_unsure", { birthDate: "1950-03-04", town: { ...TOWN, latitude: 18.98 } }],
    ["offset_differs", { place: { offsetSeconds: 23_400 } }],
    ["offset_differs", { place: { zone: "Asia/Kathmandu" }, birthDate: "1987-11-23" }],
    ["input_invalid", { birthDate: "1899-05-06", place: { offsetStatus: "confirmed" } }],
  ])("%s: %o", async (code, over) => {
    const job = await expectNothing(world(), {}, code, { ...BIRTH, ...over });
    expect(job.status).toBe("review_hold");
  });

  it("for details that are missing, damaged, somebody else's or typed as free text", async () => {
    const change = async (data: (w: World) => RowData, code: string) => {
      const w = world();
      const { jobId } = await w.order();
      await w.order();
      const [row] = w.rows("birth_profiles");
      await w.store.commit([
        { kind: "update", table: "birth_profiles", rowId: row!.$id, data: data(w) },
      ]);
      const sender = createSimulatedSender();
      await w.run(sender);
      expect(await w.job(jobId)).toMatchObject({ status: "review_hold", lastErrorCode: code });
      // The other order is not affected.
      expect(sender.requests.filter((r) => r === "birth_details")).toHaveLength(1);
      expect(w.rows("provider_usage").every((u) => u.jobId !== jobId)).toBe(true);
    };
    const [other] = await (async () => {
      const w = world();
      await w.order();
      return w.rows("birth_profiles");
    })();
    const sealed = (w: World, column: string, text: string) =>
      w.keys.cipher.seal(
        { table: "birth_profiles", rowId: w.rows("birth_profiles")[0]!.$id, column },
        text,
      );
    await change(() => ({ erasedAt: "2026-12-24T12:00:00.000Z" }), "details_missing");
    await change(() => ({ subjectSealed: null }), "details_missing");
    await change(() => ({ customerId: "cus_other" }), "details_unreadable");
    // Copied from another row, also with the right key.
    await change(() => ({ subjectSealed: other!.subjectSealed! }), "details_unreadable");
    await change((w) => ({ placeSealed: sealed(w, "placeSealed", "{}") }), "details_unreadable");
    await change((w) => ({ placeSealed: sealed(w, "placeSealed", "Nashik") }), "place_missing");
  });

  it("with another encryption key", async () => {
    const cipher = createFieldCipher(new Map([[1, Buffer.alloc(32, 9)]]));
    const w = world();
    const job = await expectNothing(w, { keys: { ...w.keys, cipher } }, "details_unreadable");
    expect(job.status).toBe("review_hold");
  });

  it("for an order without any details", async () => {
    const w = world();
    const plain = buildSyntheticOrderInput();
    const { pin: content, definitions } = PUBLISHED;
    const snapshot = { ...plain.snapshot, content, definitions: definitions.pins };
    const { jobId } = await w.orders.createWithJob({ ...plain, snapshot });
    await w.run(createSimulatedSender());
    expect((await w.job(jobId)).lastErrorCode).toBe("details_missing");
  });

  it("when one operation or the plan is switched off", async () => {
    for (const change of [{ isEnabled: false }, { status: "draft" }, { costMicros: -1 }]) {
      const w = world();
      // The last calls of the plan. Nothing before it is paid either.
      const strict = "costMicros" in change ? { isEnabled: false } : change;
      await setting(w, "astrology_endpoints", { ...endpoint, ...strict });
      expect((await expectNothing(w, {}, "operation_disabled")).status).toBe("review_hold");
    }
    const w = world();
    // The owner retires the plan that this order names.
    const [plan] = w.rows("calculation_plans");
    await w.store.commit([
      {
        kind: "update",
        table: "calculation_plans",
        rowId: plan!.$id,
        data: { status: "retired" },
      },
    ]);
    await expectNothing(w, {}, "operation_disabled");
  });

  it("when a raised price or a lowered plan no longer fits the report", async () => {
    const dear = world();
    await setting(dear, "astrology_endpoints", { ...endpoint, costMicros: 2_500_000 });
    expect((await expectNothing(dear, {}, "budget_exhausted")).status).toBe("review_hold");
    const small = world();
    await setting(small, "calculation_plans", {
      defKey: "test_report",
      version: 2,
      maxCostMicros: 700_000,
    });
    expect((await expectNothing(small, {}, "budget_exhausted")).status).toBe("review_hold");
  });

  it("when no day could ever carry the report: a person, not an endless wait", async () => {
    const limits = { dayMicros: 0 };
    expect((await expectNothing(world(), { limits }, "budget_exhausted")).status).toBe(
      "review_hold",
    );
  });

  it("when the rest of the day is too small for a whole report, until the next Indian day", async () => {
    const w = world();
    const limits = { dayMicros: 1_300_000 };
    await w.order();
    await w.order();
    const sender = createSimulatedSender();
    expect(await w.run(sender, { limits })).toMatchObject({ succeeded: 1, retried: 1 });
    const paid = sender.requests.length;
    expect(paid).toBeLessThanOrEqual(9);
    expect(w.rows("jobs").find((j) => j.status === "retry_wait")).toMatchObject({
      lastErrorCode: "budget_exhausted",
      nextActionAt: "2026-12-24T18:30:00.000Z",
      attempt: 0,
    });
    w.clock.advanceSeconds(6.5 * 60 * 60);
    expect(await w.run(sender, { limits })).toMatchObject({ succeeded: 1 });
    expect(sender.requests.length).toBeGreaterThanOrEqual(paid + 8);
  });

  it("for an order whose details are due to be deleted", async () => {
    const w = world();
    const { jobId } = await w.order();
    w.clock.advanceSeconds(211 * 24 * 60 * 60);
    const sender = createSimulatedSender();
    await w.run(sender);
    expect(sender.requests).toEqual([]);
    expect((await w.job(jobId)).lastErrorCode).toBe("order_ended");
  });
});

describe("damaged saved answers", () => {
  it("go to a person and are not paid again until they are discarded", async () => {
    const w = world();
    const { jobId } = await w.order();
    const sender = createSimulatedSender({ fault: faultOn("shadbala", { kind: "lost" }) });
    await w.run(sender);
    const row = w.rows("calculation_cache")[0]!;
    await w.store.commit([
      {
        kind: "update",
        table: "calculation_cache",
        rowId: row.$id,
        data: { resultChecksum: "0".repeat(64) },
      },
    ]);
    const asked = sender.requests.length;
    await w.release(jobId);
    expect(await w.run(sender)).toMatchObject({ held: 1 });
    expect(await w.job(jobId)).toMatchObject({ lastErrorCode: "answer_damaged" });
    expect(sender.requests).toHaveLength(asked);
    await w.release(jobId, true);
    expect(await w.run(sender)).toMatchObject({ succeeded: 1 });
  });
});

describe("two workers and interrupted runs", () => {
  it("one job, two runs at the same moment: one request for each call", async () => {
    const w = world();
    await w.order();
    const sender = createSimulatedSender({ delayMs: 1 });
    const both = await Promise.all([w.run(sender), w.run(sender)]);
    expect(both[0]!.succeeded + both[1]!.succeeded).toBe(1);
    expect(most(sender)).toBe(1);
    expectSound(w, sender);
  });

  it("continues with the missing calls when the time of a run ends", async () => {
    const w = world();
    await w.order();
    const inner = createSimulatedSender();
    // Each answer takes 150 seconds of the run's 15 minutes.
    const slowly = aroundSimulated(inner, async (_, answer) => {
      w.clock.advanceSeconds(150);
      return answer();
    });
    expect(await w.run(slowly)).toMatchObject({ succeeded: 0 });
    expect(inner.requests.length).toBeLessThan(8);
    w.clock.advanceSeconds(1);
    expect(await w.run(slowly)).toMatchObject({ succeeded: 1 });
    expect(most(inner)).toBe(1);
    expectSound(w, inner);
  });

  it("two workers want the last money of the day: one gets it, the other waits", async () => {
    const w = world();
    await w.order();
    await w.order();
    const sender = createSimulatedSender({ delayMs: 1 });
    const limits = { dayMicros: 900_000 };
    await Promise.all([w.run(sender, { limits }), w.run(sender, { limits })]);
    expect(total(w)).toBeLessThanOrEqual(900_000);
    expect(sender.requests.length).toBeLessThanOrEqual(9);
    expectSound(w, sender);
  });

  /**
   * The database fails once, at every one of its steps, in each possible way. Whatever happens,
   * a request is never sent twice without a person, and the money is always counted.
   */
  it("a database fault at any step never causes a second request", async () => {
    const steps = await (async () => {
      const w = world();
      await w.order();
      let commits = 1;
      const store = {
        get: w.store.get.bind(w.store),
        list: w.store.list.bind(w.store),
        commit: (ops: Parameters<typeof w.store.commit>[0]) => {
          commits += 1;
          return w.store.commit(ops);
        },
      };
      await w.run(createSimulatedSender(), {}, { store });
      return commits;
    })();
    expect(steps).toBeGreaterThan(20);
    let finished = 0;
    let held = 0;
    for (const phase of ["before", "during_unapplied", "after_applied"] as const) {
      for (let commitNumber = 2; commitNumber <= steps; commitNumber += 1) {
        // Twice in a row, so the first repeat fails as well.
        const faults = [commitNumber, commitNumber + 1].map((n) => ({ commitNumber: n, phase }));
        const w = world({ faults });
        const { jobId } = await w.order();
        const sender = createSimulatedSender();
        for (let n = 0; n < 5; n += 1) {
          await w.run(sender);
          w.clock.advanceSeconds(LEASE + 1);
        }
        const where = `${phase} at ${commitNumber}`;
        expect(most(sender), where).toBeLessThanOrEqual(1);
        expectSound(w, sender);
        const job = await w.job(jobId);
        if (job.status === "succeeded") finished += 1;
        else {
          expect(job, where).toMatchObject({ status: "review_hold" });
          held += 1;
        }
      }
    }
    expect(finished).toBeGreaterThan(held);
    // Every step makes a whole report.
  }, 30_000);

  it("a failed read at any step never causes a second request or a call that was not sent", async () => {
    const reading = async (failAt: number, times: number) => {
      const w = world();
      const { jobId } = await w.order();
      let reads = 0;
      const store = {
        list: w.store.list.bind(w.store),
        commit: w.store.commit.bind(w.store),
        get: async (...args: Parameters<typeof w.store.get>) => {
          reads += 1;
          if (reads >= failAt && reads < failAt + times)
            throw new StoreError("unavailable", "madeup");
          return w.store.get(...args);
        },
      };
      const sender = createSimulatedSender();
      await w.run(sender, {}, { store }).catch(() => undefined);
      for (let n = 0; n < 4; n += 1) {
        w.clock.advanceSeconds(LEASE + 1);
        await w.run(sender);
      }
      return { w, sender, reads, job: await w.job(jobId) };
    };
    const { reads } = await reading(1e9, 0);
    expect(reads).toBeGreaterThan(60);
    // Three in a row outlast our own repeats of a read.
    for (const times of [1, 3]) {
      for (let at = 1; at <= reads; at += 1) {
        const { w, sender, job } = await reading(at, times);
        const where = `${times} from read ${at}`;
        expect(most(sender), where).toBe(1);
        expect(job.status, where).toBe("succeeded");
        expect(w.rows("provider_usage"), where).toHaveLength(sender.requests.length);
        expectSound(w, sender);
      }
    }
  }, 60_000);

  it("a worker that disappears at any request leaves the job to a person", async () => {
    for (let number = 1; number <= 8; number += 1) {
      const w = world();
      const { jobId } = await w.order();
      let gone = false;
      const inner = createSimulatedSender();
      // From this request on, the first worker's writes never arrive.
      const store = {
        get: w.store.get.bind(w.store),
        list: w.store.list.bind(w.store),
        commit: (ops: Parameters<typeof w.store.commit>[0]) =>
          gone ? new Promise<never>(() => undefined) : w.store.commit(ops),
      };
      const sender = aroundSimulated(inner, async (_, answer) => {
        const reply = await answer();
        if (inner.requests.length === number) gone = true;
        return reply;
      });
      void w.run(sender, {}, { store });
      await new Promise((resolve) => setTimeout(resolve, 60));
      expect(inner.requests).toHaveLength(number);
      w.clock.advanceSeconds(LEASE + 1);
      const second = createSimulatedSender();
      expect(await w.run(second)).toMatchObject({ claimed: 1, held: 1 });
      expect(second.requests).toEqual([]);
      expect(await w.job(jobId)).toMatchObject({
        status: "review_hold",
        lastErrorCode: "uncertain_operation",
      });
      // Counted, although nobody knows the answer.
      expect(total(w)).toBe(number * 100_000);
    }
  });
});

describe("nothing private outside the encryption", () => {
  it("in logs, usage, jobs, orders and responses after every kind of failure", async () => {
    const faults: SimulatedFault[] = [
      { kind: "lost" },
      { kind: "slow" },
      { kind: "cut" },
      { kind: "incomplete" },
      { kind: "other_birth" },
      { kind: "not_json" },
      { kind: "too_large" },
      { kind: "not_sent" },
      ...[301, 400, 401, 402, 408, 429, 500, 503].map((status) => ({
        kind: "status" as const,
        status,
      })),
    ];
    for (const slot of new Set(DHAN_YOG_PLAN.slots.map((s) => s.operation))) {
      const path = slot.startsWith("horo_chart") ? "horo_chart" : slot;
      const fault = faults[path.length % faults.length]!;
      const w = world();
      await w.order();
      const sender = createSimulatedSender({ fault: faultOn(path, fault) });
      await w.run(sender);
      expectSound(w, sender);
    }
    for (const fault of faults) {
      const w = world();
      await w.order();
      const sender = createSimulatedSender({ fault: faultOn("birth_details", fault) });
      const counts = await w.run(sender);
      expect(JSON.stringify(counts)).not.toContain("1987");
      expectSound(w, sender);
      expect(w.logs.some((line) => line.includes("calculation.call"))).toBe(true);
    }
  });
});
