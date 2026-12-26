/**
 * The parts of astrology-hosted.ts, kept apart so tests can run them. Not product code.
 *
 * Made-up reports go through the real report engine with simulated answers. Each check has its own
 * month, far ahead, and sees its own rows only, so checks can run side by side and no deployed
 * Function picks up their jobs. Results hold codes and counts only.
 */
import { randomBytes } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { createFieldCipher, createFixedClock, createLogger, latestEndDate } from "@arthaveda/core";
import { HIGHEST_LIMITS, createSimulatedSender, type SimulatedSender } from "@arthaveda/astrology";
import {
  MAX_QUERY_LIMIT,
  MemoryFileStore,
  buildSyntheticBirthOrderInput,
  createJobsRepository,
  createOrdersRepository,
  createProviderCallsRepository,
  releaseHeldCalculation,
  runRetention,
  scopedStore,
  type ContentImport,
  type FileStore,
  type MadeUpBirth,
  type Row,
  type RowData,
  type RowStore,
  type TableId,
} from "@arthaveda/database";
import { SOURCE_PLACE, createPdfMaker, type PdfMaker } from "@arthaveda/pdf";
import { handleReportRequest, type ReportHandlerDeps } from "@arthaveda/report-engine";
import {
  expect,
  observed,
  onlyMine,
  outcomeOf,
  reasonOf,
  type CheckInput,
  type CheckResult,
} from "./checkout-hosted-checks.ts";
import { publishForChecks } from "./report-hosted-shared.ts";

export const CALCULATION_TABLES = [
  "astrology_endpoints",
  "calculation_plans",
  "calculation_cache",
  "provider_usage",
] as const;
/** Everything the plan may create. Anything else in it stops the run. */
export const isCalculationTable = (resourceKey: string) =>
  /^(table|column|index):(astrology_endpoints|calculation_plans|calculation_cache|provider_usage)(\.|$)/.test(
    resourceKey,
  );

/** Belongs to nobody. */
export const BIRTH: MadeUpBirth = {
  birthDate: "1990-05-10",
  birthTime: "19:55",
  town: {
    townId: "1275339",
    name: "Mumbai",
    district: "",
    state: "Maharashtra",
    country: "IN",
    near: "",
    latitude: 19.07,
    longitude: 72.88,
    zone: "Asia/Kolkata",
    townsVersion: "check",
  },
};
export const DAY = 86_400;
export const LEASE = 1_080;
const CALL = {
  slot: "planets",
  providerKey: "astrologyapi",
  endpointId: "code_planets",
  costMicros: 100_000,
  currency: "INR",
};
const definition = (defKey: string): RowData => ({
  defKey,
  version: 1,
  status: "published",
  definitionJson: "{}",
  checksum: "0".repeat(64),
  rev: 0,
  currency: "INR",
});
const endpoint = (key: string): RowData => ({
  ...definition(key),
  providerKey: "astrologyapi",
  pathTemplate: key,
  verification: "mocked",
  isEnabled: false,
  costMicros: 100_000,
  needsBirthTime: true,
  timeSensitivity: "static",
});

type Calculation = NonNullable<ReportHandlerDeps["calculation"]>;

/** One made-up world: its own month, keys, orders and view of the database. */
function worldFor(input: CalculationCheckInput, tag: string, month: number) {
  const seen = observed(input.rows, input.onRow);
  const store = onlyMine(
    seen.store,
    (table, id) => seen.isMine(table, id) || (input.isShared?.(table, id) ?? false),
  );
  const start = `2090-${String(month).padStart(2, "0")}-03T06:00:00.000Z`;
  const clock = createFixedClock(start);
  const keys = {
    cipher: createFieldCipher(new Map([[1, randomBytes(32)]])),
    lookupKey: randomBytes(32),
  };
  const logs: string[] = [];
  const files = onlyMyFiles(input);
  let count = 0;
  const orders = createOrdersRepository({ store, clock });
  const jobs = createJobsRepository({ store, clock });
  /** Looks of this tool, not of the product. A lost connection must not fail a check. */
  const lostReads: string[] = [];
  const look = async (table: TableId, id: string) => {
    for (let attempt = 1; ; attempt += 1) {
      try {
        return await input.rows.get(table, id);
      } catch (error) {
        lostReads.push(reasonOf(error));
        if (attempt === 4) throw error;
        await delay(attempt * 500);
      }
    }
  };
  const rowsOf = async (table: TableId) => {
    const found: Row[] = [];
    const ids = seen.idsOf(table);
    for (let at = 0; at < ids.length; at += 10) {
      const some = ids.slice(at, at + 10).map((id) => look(table, id));
      found.push(...(await Promise.all(some)).filter((row): row is Row => row !== null));
    }
    return found;
  };
  const runOn = async (
    through: RowStore,
    sender: SimulatedSender,
    over: Partial<Calculation> = {},
    fileStore: FileStore = files,
  ) => {
    const response = await handleReportRequest(
      { method: "POST", body: JSON.stringify({ version: 1, action: "drain", limit: 1 }) },
      {
        store: through,
        clock,
        logger: createLogger((line) => void logs.push(line)),
        calculation: { sender, keys, ...over },
        pdf: { maker: input.maker ?? maker, files: fileStore },
      },
    );
    expect(response.status === 200, `run:${response.body.code}`);
    return response.body.counts;
  };
  return {
    ...seen,
    lostReads,
    files,
    store,
    clock,
    keys,
    logs,
    jobs,
    rowsOf,
    async order(birth: MadeUpBirth = BIRTH, more: SyntheticExtras = {}) {
      count += 1;
      const key = `syn-hosted-${tag}-${month}-${count}`;
      return orders.createWithJob(
        buildSyntheticBirthOrderInput(keys, key, birth, { ...input.extras, ...more }),
      );
    },
    run: (sender: SimulatedSender, over: Partial<Calculation> = {}) => runOn(store, sender, over),
    runOn,
    calls: (dayMicros: number) =>
      createProviderCallsRepository({
        store: scopedStore(store, "calculation"),
        clock,
        ...keys,
        mode: "simulated",
        limits: { reportMicros: 3_000_000, dayMicros, monthMicros: 500_000_000 },
        highest: HIGHEST_LIMITS,
      }),
    release: (jobId: string) =>
      releaseHeldCalculation(
        { store: scopedStore(store, "calculation_review"), clock },
        { jobId, actorId: "hosted-check", reason: "hosted_check", requestId: `cli_${tag}` },
      ),
    /** What the counters say, and what the usage rows add up to. */
    async money() {
      const counters = await rowsOf("usage_counters");
      const days = counters.filter((c) => /:\d{4}-\d{2}-\d{2}$/.test(String(c.counterKey)));
      const usage = (await rowsOf("provider_usage")).filter((u) => u.status !== "released");
      return {
        counted: days.reduce((sum, c) => sum + Number(c.consumed), 0),
        used: usage.reduce((sum, u) => sum + Number(u.estimatedMicros), 0),
      };
    },
  };
}
export type World = ReturnType<typeof worldFor>;

export const askedTwice = (sender: SimulatedSender) =>
  new Set(sender.requests).size !== sender.requests.length;

export type SyntheticExtras = NonNullable<Parameters<typeof buildSyntheticBirthOrderInput>[3]>;
export type CalculationCheckInput = Omit<CheckInput, "site" | "headStartMs"> & {
  /** Rows of the same run that every check may see, such as one published set of texts. */
  readonly isShared?: (table: TableId, rowId: string) => boolean;
  /** The published texts and definitions that every made-up order names. */
  readonly extras?: SyntheticExtras;
  /** Where the PDFs go. Without it they stay in the memory of this run. */
  readonly files?: FileStore;
  /** The real one, except in tests that are not about the pages. */
  readonly maker?: PdfMaker;
  /** Told before a file is made, so that nothing is ever left without a note. */
  readonly onFile?: (fileId: string) => void;
};

/** Sees and changes only the files of one check. */
function onlyMyFiles(input: CalculationCheckInput): FileStore & { readonly ids: Set<string> } {
  const store = input.files ?? new MemoryFileStore();
  const ids = new Set<string>();
  const mine = (id: string) => expect(ids.has(id), "foreign_file");
  return {
    ids,
    create(id, content) {
      if (!ids.has(id)) input.onFile?.(id);
      ids.add(id);
      return store.create(id, content);
    },
    async read(id) {
      mine(id);
      return store.read(id);
    },
    // The clean-up also asks for files that were never made. Those are not touched here.
    async remove(id) {
      if (ids.has(id)) await store.remove(id);
    },
    async list({ limit, cursorAfter }) {
      if (cursorAfter !== undefined) return [];
      const found = [];
      for (let last: string | undefined; ;) {
        const page = await store.list({
          limit: MAX_QUERY_LIMIT,
          ...(last === undefined ? {} : { cursorAfter: last }),
        });
        found.push(...page.filter(({ id }) => ids.has(id)));
        last = page.at(-1)?.id;
        if (page.length < MAX_QUERY_LIMIT) return found.slice(0, limit);
      }
    },
  };
}
const maker = createPdfMaker(SOURCE_PLACE);

/** Gives each check a world of its own and runs them. */
export function checksOn(input: CalculationCheckInput) {
  const tag = randomBytes(4).toString("hex");
  const measured: Record<string, number> = {};
  let months = 0;

  async function check(
    id: string,
    what: string,
    run: (world: World) => Promise<void>,
  ): Promise<CheckResult> {
    months += 1;
    const world = worldFor(input, tag, months);
    try {
      await run(world);
      const { counted, used } = await world.money();
      expect(counted === used, `money:${counted}_of_${used}`);
      return { id, what, ok: true };
    } catch (error) {
      const codes = [...new Set(world.errors)].join(",");
      return { id, what, ok: false, reason: `${reasonOf(error)}${codes ? ` [${codes}]` : ""}` };
    } finally {
      measured.reads = (measured.reads ?? 0) + world.use.reads;
      measured.writes = (measured.writes ?? 0) + world.use.writes;
      measured.ownReadsRepeated = (measured.ownReadsRepeated ?? 0) + world.lostReads.length;
      measured.productErrors = (measured.productErrors ?? 0) + world.errors.length;
    }
  }

  /** Three at a time: quick, and without adding much load of its own. */
  async function runAll(checks: readonly (() => Promise<CheckResult>)[]) {
    const results: CheckResult[] = [];
    const waiting = [...checks];
    const worker = async () => {
      for (let next = waiting.shift(); next; next = waiting.shift()) results.push(await next());
    };
    await Promise.all([worker(), worker(), worker()]);
    results.sort((a, b) => a.id.localeCompare(b.id));
    return { results, measured };
  }
  return { tag, measured, check, runAll };
}

export async function runCalculationChecks(
  input: CalculationCheckInput & { readonly content: readonly ContentImport[] },
) {
  const { shared, extras } = await publishForChecks(input, input.content);
  const { tag, measured, check, runAll } = checksOn({
    ...input,
    isShared: shared.isMine,
    extras,
  });
  return runAll([
    () =>
      check("G1", "A whole report: every call once, saved, encrypted, counted", async (w) => {
        const { order } = await w.order();
        const before = { ...w.use };
        const startedMs = Date.now();
        const sender = createSimulatedSender();
        const counts = await w.run(sender);
        measured.secondsPerReport = Math.round((Date.now() - startedMs) / 1000);
        measured.readsPerReport = w.use.reads - before.reads;
        measured.writesPerReport = w.use.writes - before.writes;
        measured.callsPerReport = sender.requests.length;
        expect(counts.succeeded === 1, `counts:${JSON.stringify(counts)}`);
        expect(sender.requests.length >= 8 && !askedTwice(sender), "calls");
        const answers = await w.rowsOf("calculation_cache");
        const usage = await w.rowsOf("provider_usage");
        expect(answers.length === sender.requests.length, `answers:${answers.length}`);
        expect(
          usage.every((u) => u.status === "confirmed"),
          "usage",
        );
        // Random IDs and digests can hold any four digits, such as 1990, by chance.
        const text = JSON.stringify([
          answers,
          usage,
          await w.rowsOf("jobs"),
          await w.rowsOf("orders"),
          w.logs,
        ]).replace(/[0-9a-f]{16,}/gi, "#");
        for (const [n, value] of ["1990", "19.07", "72.88", "Ascendant"].entries()) {
          expect(!text.includes(value), `readable:${n}`);
        }

        // Strangers, with rows that exist.
        for (const table of CALCULATION_TABLES) {
          const row = (await w.rowsOf(table))[0];
          const data = row
            ? Object.fromEntries(Object.entries(row).filter(([name]) => !name.startsWith("$")))
            : table === "calculation_plans"
              ? { ...definition("chk"), maxCostMicros: 1 }
              : endpoint("chk");
          const read = await outcomeOf(() => input.outsider.getRow(table, row?.$id ?? "none"));
          expect(read === "refused" || read === "hidden", `read:${table}:${read}`);
          const list = await outcomeOf(() => input.outsider.listRows(table));
          expect(list === "refused", `list:${table}:${list}`);
          const id = `chk_${randomBytes(12).toString("hex")}`;
          // Noted first, so it would be removed if it were ever accepted.
          input.onRow({ table, rowId: id });
          const create = await outcomeOf(() => input.outsider.createRow(table, id, data));
          expect(create === "refused", `create:${table}:${create}`);
        }

        // The last date for the details: the answers are emptied.
        const lastDate = Date.parse(latestEndDate(order.placedAt));
        w.clock.advanceSeconds(Math.ceil((lastDate - w.clock.nowMs()) / 1000) + 1);
        const cleaned = await runRetention(
          { store: scopedStore(w.store, "retention"), clock: w.clock, files: w.files },
          { apply: true, requestId: `cli_${tag}` },
        );
        expect(cleaned.answers === answers.length, `emptied:${cleaned.answers}`);
        const after = await w.rowsOf("calculation_cache");
        expect(
          after.every((a) => a.status === "invalid" && (a.resultSealed ?? null) === null),
          "not_empty",
        );
      }),
    () =>
      check("G2", "A lost answer waits for a person, then only the rest is asked", async (w) => {
        const { jobId } = await w.order();
        let lose = true;
        const sender = createSimulatedSender({
          fault: (path) => {
            if (path !== "shadbala" || !lose) return undefined;
            lose = false;
            return { kind: "lost" };
          },
        });
        expect((await w.run(sender)).held === 1, "not_held");
        const asked = sender.requests.length;
        w.clock.advanceSeconds(DAY);
        expect((await w.run(sender)).claimed === 0, "claimed_while_held");
        expect(sender.requests.length === asked, "asked_while_held");
        await w.release(jobId);
        expect((await w.run(sender)).succeeded === 1, "not_continued");
        const repeated = sender.requests.filter((p, n) => sender.requests.indexOf(p) !== n);
        expect(repeated.join() === "shadbala", `repeated:${repeated.join("+")}`);
        const uncertain = (await w.rowsOf("provider_usage")).filter(
          (u) => u.status === "uncertain",
        );
        expect(uncertain.length === 1, `uncertain:${uncertain.length}`);
      }),
    () =>
      check("G3", "Two workers at the same moment: every call once", async (w) => {
        await w.order();
        const sender = createSimulatedSender();
        const both = await Promise.all([w.run(sender), w.run(sender)]);
        let done = both[0]!.succeeded + both[1]!.succeeded;
        // A worker that lost a race may have put the job back. It continues later.
        for (let round = 0; round < 3 && done === 0; round += 1) {
          w.clock.advanceSeconds(LEASE + 1);
          done += (await w.run(sender)).succeeded;
        }
        expect(!askedTwice(sender), "asked_twice");
        expect(done === 1, `done:${done}`);
      }),
    () =>
      check("G4", "Two jobs want the last ten paise: one gets it", async (w) => {
        for (let round = 1; round <= 5; round += 1) {
          w.clock.advanceSeconds(DAY);
          const claimed = [];
          for (const leaseOwner of [`a${round}`, `b${round}`]) {
            const { jobId } = await w.order();
            const job = await w.jobs.getById(jobId);
            const claim = await w.jobs.tryClaimJob(job!, {
              leaseOwner,
              leaseSeconds: LEASE,
              moveOrderToProcessing: true,
            });
            expect(claim, "not_claimed");
            claimed.push({ job: claim.job, leaseOwner, leaseSeconds: LEASE });
          }
          const calls = w.calls(100_000);
          const got = await Promise.all(claimed.map((c) => calls.reserve({ ...c, call: CALL })));
          const good = got.filter((g) => g.ok).length;
          expect(good === 1, `winners_${good}:round_${round}`);
        }
      }),
    () =>
      check("G5", "A used-up day: nothing is sent, and the next day continues", async (w) => {
        const limits = { dayMicros: 900_000 };
        const { jobId } = await w.order();
        const claim = await w.jobs.tryClaimJob((await w.jobs.getById(jobId))!, {
          leaseOwner: "a",
          leaseSeconds: LEASE,
          moveOrderToProcessing: true,
        });
        expect(claim, "not_claimed");
        const used = await w.calls(limits.dayMicros).reserve({
          job: claim.job,
          leaseOwner: "a",
          leaseSeconds: LEASE,
          call: CALL,
        });
        expect(used.ok, "first_refused");
        await w.order();
        const sender = createSimulatedSender();
        const counts = await w.run(sender, { limits });
        expect(counts.retried === 1 && sender.requests.length === 0, "sent_without_budget");
        w.clock.advanceSeconds(DAY);
        // The first job was left in the middle of a call. A worker finds it and asks a person.
        let done = 0;
        let held = 0;
        for (let round = 0; round < 3; round += 1) {
          const next = await w.run(sender, { limits });
          done += next.succeeded;
          held += next.held;
        }
        expect(done === 1 && held === 1, `done_${done}_held_${held}`);
        expect(!askedTwice(sender), "asked_twice");
      }),
    () =>
      check("G6", "An operation switched off in the database: nothing is sent", async (w) => {
        await w.store.commit([
          {
            kind: "create",
            table: "astrology_endpoints",
            rowId: `aep_${randomBytes(12).toString("hex")}`,
            data: endpoint("sarvashtak"),
          },
        ]);
        await w.order();
        const sender = createSimulatedSender();
        const counts = await w.run(sender);
        expect(counts.held === 1 && sender.requests.length === 0, "sent_although_off");
        expect((await w.rowsOf("provider_usage")).length === 0, "reserved");
      }),
  ]);
}
