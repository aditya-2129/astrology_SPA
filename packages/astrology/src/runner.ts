/**
 * Runs the call plan for one held job: saved answers first, then one call after another. Money is
 * reserved before each request, and a request whose result is unknown is never sent again.
 * See docs/phase-07/implementation-plan.md sections 5 to 8.
 */
import {
  AppError,
  addSecondsIso,
  canonicalJson,
  computeBackoffSeconds,
  defaultClock,
  isAppError,
  jitterUnitFrom,
  defaultIdSource,
  latestEndDate,
  type Clock,
  type FailureClass,
  type FieldCipher,
  type IdSource,
} from "@arthaveda/core";
import {
  MAX_QUERY_LIMIT,
  createJobsRepository,
  createOrdersRepository,
  createProviderCallsRepository,
  scopedStore,
  type BudgetFull,
  type JobRecord,
  type Row,
  type RowStore,
} from "@arthaveda/database";
import { CURRENCY, PROVIDER_KEY, sourceVersion, type AnswerOf } from "./catalogue.ts";
import { prepareCall, sendCall, type Sender } from "./connection.ts";
import { AstrologyError, isAstrologyError, type CallErrorCode } from "./errors.ts";
import { mustFit } from "./fit.ts";
import { parseBirthInput, type DashaPeriod, type OperationInput } from "./input.ts";
import {
  DHAN_YOG_PLAN,
  estimatePlan,
  outlookPeriods,
  type Estimate,
  type PlanSlot,
} from "./plan.ts";
import { isSimulatedSender } from "./senders/simulated.ts";
import {
  DEFAULT_TIMEOUT_MS,
  HIGHEST_LIMITS,
  assertCallable,
  costOf,
  lowerLimits,
  planLimitMicros,
  readOperationSetting,
  type OperationSettings,
  type SpendLimits,
} from "./settings.ts";

/** Repeats of one call after "too many requests" or no connection. */
export const MAX_REPEATS = 2;

export interface CalculationDeps {
  readonly store: RowStore;
  readonly sender: Sender;
  readonly keys: { readonly cipher: FieldCipher; readonly lookupKey: Buffer };
  readonly leaseSeconds: number;
  readonly clock?: Clock;
  readonly idSource?: IdSource;
  /** Can only lower the limits in the code. */
  readonly limits?: Partial<SpendLimits>;
  readonly timeoutMs?: number;
  readonly sleep?: (ms: number) => Promise<unknown>;
}

export interface CalculationInput {
  readonly job: JobRecord;
  readonly leaseOwner: string;
  readonly birth: unknown;
  /** False when the run must end. Asked before every call. */
  readonly hasTime?: () => boolean;
  /** The newest state of the job, so a caller can still end it after an error. */
  readonly onJob?: (job: JobRecord) => void;
  /** One line for the log for each call: a position in the plan, a code and a time. */
  readonly onCall?: (call: {
    readonly slot: string;
    readonly code: string;
    readonly durationMs: number;
  }) => void;
}

export type Answers = ReadonlyMap<string, unknown>;

export type CalculationOutcome =
  | {
      readonly status: "done";
      readonly job: JobRecord;
      readonly answers: Answers;
      /** What was still to be paid when this run began. */
      readonly estimate: Estimate;
    }
  | {
      readonly status: "held";
      readonly job: JobRecord;
      readonly code: string;
      /** The key or the balance was refused. Another job would only fail the same way. */
      readonly stopRun: boolean;
    }
  | {
      readonly status: "waiting";
      readonly job: JobRecord;
      readonly code: string;
      readonly nextActionAt: string;
    }
  /** The job is still held by the caller, and continues in the next run. */
  | { readonly status: "out_of_time"; readonly job: JobRecord };

const CLOSED: ReadonlySet<string> = new Set(["completed", "cancelled", "failed"]);

/** What each error does to the money and the job. Section 6 of the plan. */
const AFTER_ERROR: Record<
  CallErrorCode,
  {
    readonly money: "confirmed" | "released" | "uncertain";
    readonly repeat: boolean;
    readonly failureClass: FailureClass;
  }
> = {
  not_sent: { money: "released", repeat: true, failureClass: "transient" },
  provider_busy: { money: "confirmed", repeat: true, failureClass: "transient" },
  provider_refused: { money: "confirmed", repeat: false, failureClass: "validation" },
  request_refused: { money: "confirmed", repeat: false, failureClass: "validation" },
  answer_invalid: { money: "confirmed", repeat: false, failureClass: "validation" },
  result_unknown: { money: "uncertain", repeat: false, failureClass: "uncertain" },
  // These stop before a request. If one ever came from a sender, nothing is known for certain.
  operation_disabled: { money: "uncertain", repeat: false, failureClass: "uncertain" },
  input_invalid: { money: "uncertain", repeat: false, failureClass: "uncertain" },
  budget_exhausted: { money: "uncertain", repeat: false, failureClass: "uncertain" },
};

/** The newest published version of each definition. Only unpublished ones count as switched off. */
function current(rows: readonly Row[]): Map<string, Row> {
  const found = new Map<string, Row>();
  for (const row of rows) {
    const key = String(row.defKey);
    const before = found.get(key);
    const better =
      !before ||
      (row.status === "published" && before.status !== "published") ||
      (row.status === before.status && Number(row.version) > Number(before.version));
    if (better) found.set(key, row);
  }
  return found;
}

/** All versions, old ones too. Many price changes must not stop reports. */
async function allRows(
  store: RowStore,
  table: "astrology_endpoints" | "calculation_plans",
): Promise<readonly Row[]> {
  const rows: Row[] = [];
  for (;;) {
    const last = rows.at(-1);
    const page = await store.list(table, {
      limit: MAX_QUERY_LIMIT,
      ...(last ? { cursorAfter: last.$id } : {}),
    });
    rows.push(...page);
    if (page.length < MAX_QUERY_LIMIT) return rows;
    if (rows.length >= 2_000) throw new AppError("invalid", "Too many settings", "too_many_rows");
  }
}

export async function runCalculation(
  deps: CalculationDeps,
  input: CalculationInput,
): Promise<CalculationOutcome> {
  let { job } = input;
  try {
    return await calculate(deps, {
      ...input,
      onJob(next) {
        job = next;
        input.onJob?.(next);
      },
    });
  } catch (error) {
    const isTooMany = isAppError(error) && error.detailCode === "too_many_rows";
    if (!isTooMany || job.status !== "leased" || job.pendingOperation !== undefined) throw error;
    // More rows than anything we do could make. A person looks, and the order does not fail.
    const jobs = createJobsRepository({
      store: scopedStore(deps.store, "calculation"),
      clock: deps.clock ?? defaultClock,
    });
    const { leaseOwner } = input;
    const failure = { errorCode: "too_many_rows", failureClass: "validation" as const };
    job = await jobs.hold({ job, leaseOwner, ...failure });
    input.onJob?.(job);
    return { status: "held", job, code: failure.errorCode, stopRun: false };
  }
}

async function calculate(
  deps: CalculationDeps,
  input: CalculationInput,
): Promise<CalculationOutcome> {
  const { sender, keys, leaseSeconds } = deps;
  const { leaseOwner } = input;
  const clock = deps.clock ?? defaultClock;
  const idSource = deps.idSource ?? defaultIdSource;
  const store = scopedStore(deps.store, "calculation");
  const jobs = createJobsRepository({ store, clock });
  const plan = DHAN_YOG_PLAN;
  let job = input.job;
  const move = (next: JobRecord) => {
    job = next;
    input.onJob?.(next);
  };
  const hold = async (code: string, failureClass: FailureClass): Promise<CalculationOutcome> => {
    move(await jobs.hold({ job, leaseOwner, errorCode: code, failureClass }));
    return { status: "held", job, code, stopRun: false };
  };

  // Live use has no product code in this phase, whatever a setting or a catalogue entry says.
  if (sender.mode !== "simulated" || !isSimulatedSender(sender))
    throw new AstrologyError("operation_disabled", "not_checked");
  const mode = sender.mode;

  const order = await createOrdersRepository({ store, clock }).getById(job.orderId);
  if (!order) throw new AppError("not_found", "Order missing");
  const nowMs = clock.nowMs();
  if (CLOSED.has(order.status) || nowMs >= Date.parse(latestEndDate(order.placedAt))) {
    return hold("order_ended", "validation");
  }

  // Everything that can be refused without money.
  const settings: { -readonly [K in keyof OperationSettings]: OperationSettings[K] } = {};
  const endpoints = current(await allRows(store, "astrology_endpoints"));
  for (const { operation } of plan.slots) {
    const row = endpoints.get(operation);
    if (row) settings[operation] = readOperationSetting(row);
  }
  const planRow = current(await allRows(store, "calculation_plans")).get(plan.key);
  const limits = lowerLimits(deps.limits);
  const reportMicros = planRow
    ? Math.min(limits.reportMicros, planLimitMicros(planRow))
    : limits.reportMicros;
  const calls = createProviderCallsRepository({
    store,
    clock,
    ...keys,
    mode,
    limits: { ...limits, reportMicros },
    highest: HIGHEST_LIMITS,
    ...(deps.sleep ? { sleep: deps.sleep } : {}),
  });

  const answers = new Map<string, unknown>();
  const answerOf = <T>(slot: string) => answers.get(slot) as T;
  let birth;
  let saved: Awaited<ReturnType<typeof calls.savedAnswers>>;
  try {
    if (planRow && planRow.status !== "published") {
      throw new AstrologyError("operation_disabled", "switched_off");
    }
    for (const { operation } of plan.slots) assertCallable(operation, mode, settings);
    birth = parseBirthInput(input.birth, nowMs);
    saved = await calls.savedAnswers(order.$id);
  } catch (error) {
    if (!isAstrologyError(error)) throw error;
    return hold(error.code, "validation");
  }

  /** Null: the plan needs no call here, because the years touch one main period only. */
  const questionFor = (slot: PlanSlot): OperationInput | null => {
    if (slot.periodIndex === undefined) return { kind: "birth", birth };
    const periods = answerOf<readonly DashaPeriod[]>("major_vdasha");
    const period = outlookPeriods(periods, order.placedAt)[slot.periodIndex];
    return period ? { kind: "period", birth, period } : null;
  };
  const matchOf = (slot: PlanSlot, question: OperationInput) =>
    canonicalJson({
      orderId: order.$id,
      birthProfileId: order.birthProfileId ?? null,
      operation: slot.operation,
      sourceVersion: sourceVersion(slot.operation),
      question,
      language: "en",
      mode,
    });

  // Saved answers, up to a first look at what is still to be paid.
  try {
    for (const slot of plan.slots) {
      if (slot.periodIndex !== undefined && !answers.has("major_vdasha")) continue;
      const question = questionFor(slot);
      const found = question && saved.find(matchOf(slot, question));
      if (found) answers.set(slot.slot, found.value);
    }
  } catch (error) {
    if (!isAppError(error) || error.detailCode !== "answer_damaged") throw error;
    // Never paid again by itself: a wrong key looks the same for every order.
    return hold("answer_damaged", "validation");
  }
  const major = answerOf<readonly DashaPeriod[] | undefined>("major_vdasha");
  const estimate = estimatePlan(plan, new Set(answers.keys()), {
    settings,
    ...(major ? { subPeriods: outlookPeriods(major, order.placedAt).length } : {}),
  });

  /** Waits for a new day or month. What could never fit goes to a person. */
  const outOfBudget = async (
    { full, until }: BudgetFull,
    micros: number,
  ): Promise<CalculationOutcome> => {
    const code = "budget_exhausted";
    const never = full === "report" || micros > Math.min(limits.dayMicros, limits.monthMicros);
    if (never || until === undefined) return hold(code, "validation");
    const nextActionAt = until;
    move(
      await jobs.yieldForBudget({
        job,
        leaseOwner,
        stage: job.stage,
        checkpointJson: job.checkpointJson ?? "{}",
        nextActionAt,
        errorCode: code,
      }),
    );
    return { status: "waiting", job, code, nextActionAt };
  };
  if (estimate.micros > 0) {
    const full = await calls.blockedBy(order.$id, estimate.micros);
    if (full) return outOfBudget(full, estimate.micros);
  }

  for (const slot of plan.slots) {
    if (answers.has(slot.slot)) continue;
    const question = questionFor(slot);
    if (!question) continue;
    if (input.hasTime && !input.hasTime()) return { status: "out_of_time", job };

    const call = prepareCall(slot.operation, question, { mode, nowMs: clock.nowMs(), settings });
    const costMicros = costOf(slot.operation, settings);
    const reserved = await calls.reserve({
      job,
      leaseOwner,
      leaseSeconds,
      call: {
        slot: slot.slot,
        providerKey: PROVIDER_KEY,
        endpointId: endpoints.get(slot.operation)?.$id ?? `code_${slot.operation}`,
        costMicros,
        currency: CURRENCY,
      },
    });
    if (!reserved.ok) return outOfBudget(reserved, costMicros);
    const { reservation } = reserved;
    move(reserved.job);

    const startedMs = clock.nowMs();
    const report = (code: string) =>
      input.onCall?.({ slot: slot.slot, code, durationMs: clock.nowMs() - startedMs });
    let value: unknown;
    try {
      const answer = await sendCall(call, sender, deps.timeoutMs ?? DEFAULT_TIMEOUT_MS);
      value = answer.value;
      mustFit(slot.operation, value, {
        birth,
        astro: answerOf<AnswerOf<"astro_details"> | undefined>("astro_details"),
        planets: answerOf<AnswerOf<"planets"> | undefined>("planets"),
      });
      report(answer.extraFields ? "ok_extra_fields" : "ok");
    } catch (error) {
      const code = isAstrologyError(error) ? error.code : "result_unknown";
      const after = AFTER_ERROR[code];
      report(code);
      const repeats = after.repeat
        ? (await calls.usageOf(order.$id)).filter((u) =>
            u.operationKey.startsWith(`${job.$id}:${slot.slot}:`),
          ).length
        : 0;
      const nextActionAt = addSecondsIso(
        clock.nowIso(),
        computeBackoffSeconds(Math.max(1, repeats), jitterUnitFrom(idSource)),
      );
      const again = after.repeat && repeats <= MAX_REPEATS;
      move(
        await calls.endWithoutAnswer({
          job,
          leaseOwner,
          reservation,
          errorCode: code,
          status: after.money,
          next: again
            ? { kind: "retry", nextActionAt }
            : { kind: "hold", failureClass: after.failureClass },
        }),
      );
      return again
        ? { status: "waiting", job, code, nextActionAt }
        : { status: "held", job, code, stopRun: code === "provider_refused" };
    }
    move(
      await calls.saveAnswer({
        job,
        leaseOwner,
        leaseSeconds,
        order,
        reservation,
        answer: {
          match: matchOf(slot, question),
          sourceVersion: sourceVersion(slot.operation),
          value,
        },
      }),
    );
    answers.set(slot.slot, value);
  }
  return { status: "done", job, answers, estimate };
}
