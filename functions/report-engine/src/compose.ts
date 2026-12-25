/**
 * From the chapters to one complete, checked and sealed report. It saves nothing itself: the
 * handler gives the finished row to the transaction that also ends the job.
 * See docs/phase-11/implementation-plan.md sections 6, 11 and 12.
 */
import {
  SAVED_REPORT_VERSION,
  checkReport,
  differsFromResult,
  isAppError,
  statementsOf,
  type Clock,
  type Interpretation,
  type ReportCost,
  type ReportProblem,
  type SavedReport,
} from "@arthaveda/core";
import type { CalculationResult } from "@arthaveda/astrology";
import {
  MAX_QUERY_LIMIT,
  readBirthOf,
  reportRowData,
  rowToUsage,
  scopedStore,
  sealReport,
  type JobRecord,
  type PersonalKeys,
  type RowData,
  type RowStore,
} from "@arthaveda/database";
import type { ReadyContent } from "./interpretation.ts";

export type Composed =
  | {
      readonly status: "done";
      readonly row: { readonly rowId: string; readonly data: RowData };
      /** Why a person has to look first. */
      readonly reviewCode?: string;
    }
  | { readonly status: "hold"; readonly code: string };

/** Every counted call of the order, by its place in the plan. */
async function costsOf(store: RowStore, job: JobRecord) {
  const rows = await scopedStore(store, "calculation").list("provider_usage", {
    filters: [{ field: "orderId", op: "eq", value: job.orderId }],
    limit: MAX_QUERY_LIMIT,
  });
  const usage = rows.map(rowToUsage);
  if (usage.length >= MAX_QUERY_LIMIT || usage.some((u) => u.status === "reserved")) return null;
  const calls = new Map<string, ReportCost>();
  let ownMicros = 0;
  for (const { operationKey, status, estimatedMicros, jobId } of usage) {
    if (status === "released") continue;
    const slot = operationKey.split(":")[1] ?? operationKey;
    const before = calls.get(slot) ?? { slot, calls: 0, micros: 0 };
    calls.set(slot, { slot, calls: before.calls + 1, micros: before.micros + estimatedMicros });
    if (jobId === job.$id) ownMicros += estimatedMicros;
  }
  const all = [...calls.values()].sort((a, b) => a.slot.localeCompare(b.slot));
  const totalMicros = all.reduce((sum, call) => sum + call.micros, 0);
  return { ownMicros, costs: { calls: all, totalMicros } };
}

export async function composeReport(
  deps: { readonly store: RowStore; readonly keys: PersonalKeys; readonly clock: Clock },
  ready: ReadyContent,
  job: JobRecord,
  result: CalculationResult,
  interpretation: Interpretation,
): Promise<Composed> {
  const { store, keys, clock } = deps;
  const { order, revision, pins, pin, content, withdrawn, definitions } = ready;
  if (!order.birthProfileId) return { status: "hold", code: "details_missing" };
  const { precision, marginMinutes, offsetConfirmed } = result.time;
  if (precision === "unknown") return { status: "hold", code: "birth_time_needed" };
  const money = await costsOf(store, job);
  if (!money) return { status: "hold", code: "uncertain_operation" };
  const { interpretationVersion, summaryVersion, language, mode } = interpretation;
  const { title, opening, labels, chapters, leftOut } = interpretation;
  const report: SavedReport = {
    schemaVersion: SAVED_REPORT_VERSION,
    orderId: order.$id,
    revision,
    language,
    createdAt: clock.nowIso(),
    mode,
    versions: {
      interpretation: interpretationVersion,
      summary: summaryVersion,
      ...pins,
      content: { set: pin.set, release: pin.release, checksum: pin.checksum },
    },
    time: { precision, marginMinutes, offsetConfirmed },
    title,
    opening,
    labels,
    chapters,
    leftOut,
    costs: money.costs,
  };
  const reader = { store: scopedStore(store, "birth_reader"), cipher: keys.cipher };
  const { birth, place } = await readBirthOf(reader, order);
  const checks = checkReport(report, {
    definition: definitions.report.definition,
    content,
    withdrawn,
    mode: order.isSynthetic ? "simulated" : "live",
    // Whole numbers would also be found in a list of points.
    details: [birth.birthDate, ...[place?.latitude, place?.longitude].map(String)].filter((text) =>
      /^\d{4}-|\.\d{3}/.test(text),
    ),
  });
  const blocked: ReportProblem[] = [...checks.blocked];
  if (differsFromResult(report, result.findings)) blocked.push("evidence_wrong");
  let sealed: ReturnType<typeof sealReport>;
  try {
    sealed = sealReport(keys, report);
  } catch (error) {
    if (!isAppError(error) || !error.detailCode) throw error;
    return { status: "hold", code: error.detailCode };
  }
  const data = reportRowData(sealed, {
    report,
    birthProfileId: order.birthProfileId,
    placedAt: order.placedAt,
    costMicros: money.ownMicros,
    quality: {
      schema: 1,
      blocked,
      review: checks.review,
      statements: statementsOf(report).length,
      characters: sealed.contentSealed.length,
    },
  });
  const reviewCode = blocked[0] ?? checks.review[0];
  return {
    status: "done",
    row: { rowId: sealed.rowId, data },
    ...(reviewCode ? { reviewCode } : {}),
  };
}
