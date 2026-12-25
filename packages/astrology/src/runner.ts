/**
 * Runs the call plan for one held job: saved answers first, then one call after another. Money is
 * reserved before each request, and a request whose result is unknown is never sent again.
 * See docs/phase-07/implementation-plan.md sections 5 to 8.
 */
import {
  AppError,
  addSecondsIso,
  birthMs,
  canonicalJson,
  computeBackoffSeconds,
  defaultClock,
  isAppError,
  keyedDigest,
  jitterUnitFrom,
  defaultIdSource,
  latestEndDate,
  type Clock,
  type FailureClass,
  type FieldCipher,
  type IdSource,
} from "@arthaveda/core";
import {
  MAPPING_VERSION,
  buildResult,
  type CalculationResult,
  type SavedAnswer,
} from "./findings.ts";
import { settleBirth, type SettledBirth } from "./birth.ts";
import {
  MAX_QUERY_LIMIT,
  createJobsRepository,
  createOrdersRepository,
  createProviderCallsRepository,
  definitionPinsOf,
  definitionsFor,
  readBirthOf,
  scopedStore,
  type BudgetFull,
  type JobRecord,
  type OrderRecord,
  type Row,
  type RowStore,
} from "@arthaveda/database";
import {
  CURRENCY,
  PROVIDER_KEY,
  sourceVersion,
  type AnswerOf,
  type CallMode,
} from "./catalogue.ts";
import { prepareCall, sendCall, type Sender } from "./connection.ts";
import { AstrologyError, isAstrologyError, type CallErrorCode } from "./errors.ts";
import { mustFit } from "./fit.ts";
import { type DashaPeriod, type OperationInput } from "./input.ts";
import {
  DHAN_YOG_PLAN,
  callPlan,
  estimatePlan,
  outlookIsCovered,
  outlookPeriods,
  planFor,
  type CallPlan,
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

export type Answers = ReadonlyMap<string, SavedAnswer>;

/** For the notes of the job. Nothing about the person, and a digest nobody can guess at. */
export interface CalculationSummary {
  readonly plan: string;
  readonly mapping: number;
  readonly findings: number;
  readonly omitted: number;
  readonly digest: string;
}

export type CalculationOutcome =
  | {
      readonly status: "done";
      readonly job: JobRecord;
      readonly answers: Answers;
      /** Everything a report may use. It is not saved, because the answers give it again. */
      readonly result: CalculationResult;
      readonly summary: CalculationSummary;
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

/**
 * The call plan an order was placed with. An order from before the definitions takes the present
 * one. A plan that is changed, missing or unknown to this code holds the order before any call.
 */
async function planOfOrder(
  store: RowStore,
  order: OrderRecord,
): Promise<{ readonly plan: CallPlan; readonly key: string } | { readonly code: string }> {
  try {
    const pins = definitionPinsOf(order);
    if (!pins) return { plan: DHAN_YOG_PLAN, key: DHAN_YOG_PLAN.key };
    const loaded = await definitionsFor(scopedStore(store, "definition_reader"), pins);
    const { plan, planVersion } = loaded.plan.definition;
    const known = callPlan(plan, planVersion);
    return known ? { plan: known, key: loaded.plan.key } : { code: "plan_unknown" };
  } catch (error) {
    if (!isAppError(error) || (error.code !== "invalid" && error.code !== "not_found")) throw error;
    return { code: error.detailCode ?? "definition_corrupt" };
  }
}

/** The birth details of an order, ready to calculate with, or the code of what is wrong. */
async function openOrder(
  deps: Pick<CalculationDeps, "store" | "keys">,
  order: OrderRecord,
  nowMs: number,
): Promise<SettledBirth | { readonly kind: "hold"; readonly code: string }> {
  if (CLOSED.has(order.status) || nowMs >= Date.parse(latestEndDate(order.placedAt))) {
    return { kind: "hold", code: "order_ended" };
  }
  try {
    const reader = { store: scopedStore(deps.store, "birth_reader"), cipher: deps.keys.cipher };
    return settleBirth(await readBirthOf(reader, order), nowMs);
  } catch (error) {
    if (isAstrologyError(error)) return { kind: "hold", code: error.code };
    const code = isAppError(error) ? error.detailCode : undefined;
    if (code !== "details_missing" && code !== "details_unreadable") throw error;
    return { kind: "hold", code };
  }
}

type ReadyBirth = Extract<SettledBirth, { kind: "ready" }>;

/** What is asked for an order, how a saved answer is recognised, and what all of them give. */
function workOf(
  order: OrderRecord,
  { birth, window, isExact, offsetConfirmed }: ReadyBirth,
  mode: CallMode,
  whole: CallPlan,
) {
  const answers = new Map<string, SavedAnswer>();
  const answerOf = <T>(slot: string) => answers.get(slot)?.value as T;
  const comingPeriods = (periods: readonly DashaPeriod[]) =>
    outlookPeriods(periods, order.placedAt, window.reachOfPeriods);
  /** Null: the plan needs no call here, because the years touch one main period only. */
  const questionFor = (slot: PlanSlot): OperationInput | null => {
    if (slot.periodIndex === undefined) return { kind: "birth", birth };
    const periods = answerOf<readonly DashaPeriod[]>("major_vdasha");
    const period = comingPeriods(periods)[slot.periodIndex];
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
  const plan = planFor(window, isExact, whole);
  /** Takes over what was saved. The slots that still have no answer are returned. */
  const takeSaved = (find: (match: string) => SavedAnswer | null): readonly PlanSlot[] => {
    for (const slot of plan.slots) {
      if (slot.periodIndex !== undefined && !answers.has("major_vdasha")) continue;
      const question = questionFor(slot);
      const found = question && find(matchOf(slot, question));
      if (found) answers.set(slot.slot, found);
    }
    return plan.slots.filter(
      (slot) =>
        !answers.has(slot.slot) &&
        (slot.periodIndex === undefined ||
          !answers.has("major_vdasha") ||
          questionFor(slot) !== null),
    );
  };
  const finish = (): CalculationResult => {
    const at = birthMs(birth);
    const main = answerOf<readonly DashaPeriod[] | undefined>("major_vdasha");
    const coversOutlook = !main || outlookIsCovered(main, order.placedAt);
    const about = { plan: whole, window, isExact, offsetConfirmed, coversOutlook };
    return buildResult({ answers, ...about, mode, birthMs: at });
  };
  return { plan, answers, answerOf, comingPeriods, questionFor, matchOf, takeSaved, finish };
}

export type RebuiltResult =
  | { readonly status: "done"; readonly result: CalculationResult }
  | { readonly status: "hold"; readonly code: string };

/**
 * The result of an order again, from its saved answers. It has no sender, so it can never pay: an
 * answer that is missing holds the order.
 */
export async function rebuildResult(
  deps: Pick<CalculationDeps, "store" | "keys" | "clock">,
  order: OrderRecord,
): Promise<RebuiltResult> {
  const clock = deps.clock ?? defaultClock;
  const ready = await openOrder(deps, order, clock.nowMs());
  if (ready.kind === "hold") return { status: "hold", code: ready.code };
  const planned = await planOfOrder(deps.store, order);
  if ("code" in planned) return { status: "hold", code: planned.code };
  // No other kind of answer exists in this phase.
  const mode = "simulated";
  const work = workOf(order, ready, mode, planned.plan);
  const calls = createProviderCallsRepository({
    store: scopedStore(deps.store, "calculation"),
    clock,
    ...deps.keys,
    mode,
    limits: HIGHEST_LIMITS,
    highest: HIGHEST_LIMITS,
  });
  try {
    const missing = work.takeSaved((await calls.savedAnswers(order.$id)).find);
    if (missing.length > 0) return { status: "hold", code: "answer_missing" };
    return { status: "done", result: work.finish() };
  } catch (error) {
    if (isAstrologyError(error)) return { status: "hold", code: error.code };
    const code = isAppError(error) ? error.detailCode : undefined;
    if (code !== "answer_damaged" && code !== "too_many_rows") throw error;
    return { status: "hold", code };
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
  // The birth details of this order, and only what a calculation needs of them.
  const ready = await openOrder(deps, order, clock.nowMs());
  if (ready.kind === "hold") return hold(ready.code, "validation");
  const { birth } = ready;
  const planned = await planOfOrder(deps.store, order);
  if ("code" in planned) return hold(planned.code, "validation");
  const work = workOf(order, ready, mode, planned.plan);
  const { plan, answers, answerOf, questionFor, matchOf } = work;

  // Everything that can be refused without money.
  const settings: { -readonly [K in keyof OperationSettings]: OperationSettings[K] } = {};
  const endpoints = current(await allRows(store, "astrology_endpoints"));
  for (const { operation } of plan.slots) {
    const row = endpoints.get(operation);
    if (row) settings[operation] = readOperationSetting(row);
  }
  // Whoever retires the last published version of a plan switches it off, also for open orders.
  const planRow = current(await allRows(store, "calculation_plans")).get(planned.key);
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

  let saved: Awaited<ReturnType<typeof calls.savedAnswers>>;
  try {
    if (planRow && planRow.status !== "published") {
      throw new AstrologyError("operation_disabled", "switched_off");
    }
    for (const { operation } of plan.slots) assertCallable(operation, mode, settings);
    saved = await calls.savedAnswers(order.$id);
  } catch (error) {
    if (!isAstrologyError(error)) throw error;
    return hold(error.code, "validation");
  }

  // Saved answers, up to a first look at what is still to be paid.
  try {
    work.takeSaved(saved.find);
  } catch (error) {
    if (!isAppError(error) || error.detailCode !== "answer_damaged") throw error;
    // Never paid again by itself: a wrong key looks the same for every order.
    return hold("answer_damaged", "validation");
  }
  const major = answerOf<readonly DashaPeriod[] | undefined>("major_vdasha");
  const estimate = estimatePlan(plan, new Set(answers.keys()), {
    settings,
    ...(major ? { subPeriods: work.comingPeriods(major).length } : {}),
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
    const answer: SavedAnswer = {
      value,
      calculatedAt: clock.nowIso(),
      sourceVersion: sourceVersion(slot.operation),
    };
    move(
      await calls.saveAnswer({
        job,
        leaseOwner,
        leaseSeconds,
        order,
        reservation,
        answer: { match: matchOf(slot, question), ...answer },
      }),
    );
    answers.set(slot.slot, answer);
  }
  let result: CalculationResult;
  try {
    result = work.finish();
  } catch (error) {
    if (!isAstrologyError(error)) throw error;
    // Each answer was good alone. Together they are not, so nothing is made of them.
    return hold(error.code, "validation");
  }
  const summary: CalculationSummary = {
    plan: `${result.plan.key}.v${result.plan.version}`,
    mapping: MAPPING_VERSION,
    findings: Object.keys(result.findings).length,
    omitted: Object.keys(result.omitted).length,
    digest: keyedDigest(keys.lookupKey, "calculation-result", canonicalJson(result)),
  };
  return { status: "done", job, answers, result, summary, estimate };
}
