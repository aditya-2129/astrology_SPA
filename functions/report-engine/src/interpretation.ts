/**
 * Rules, texts and definitions for one order: looked at before anything is paid, and again when
 * they are used. It only reads. See docs/phase-09/implementation-plan.md sections 8, 13 and 14,
 * and docs/phase-11/implementation-plan.md sections 5 to 7.
 */
import {
  AppError,
  canonicalJson,
  contentProblem,
  isAppError,
  isPlainObject,
  keyedDigest,
  parseDefinitionPins,
  textsNeededBy,
  todayInIndia,
  type ContentRelease,
  type DefinitionPins,
  type Interpretation,
} from "@arthaveda/core";
import { callPlan, outlookDays, type CalculationResult } from "@arthaveda/astrology";
import {
  contentPinOf,
  createOrdersRepository,
  definitionPinsOf,
  definitionsFor,
  loadContentRelease,
  readWithdrawnContent,
  revisionOf,
  scopedStore,
  type ContentPin,
  type JobRecord,
  type LoadedDefinitions,
  type NewVersions,
  type OrderRecord,
  type RowStore,
} from "@arthaveda/database";
import {
  INTERPRETATION_VERSION,
  interpret,
  type InterpretOutcome,
} from "@arthaveda/interpretation";

/** For the notes of the job: counts and a digest nobody can guess at, never which rule was true. */
export interface InterpretationSummary {
  readonly version: number;
  readonly release: number;
  readonly statements: number;
  readonly chapters: number;
  readonly digest: string;
}

export interface ReadyContent {
  readonly status: "ready";
  readonly order: OrderRecord;
  readonly revision: number;
  readonly pins: DefinitionPins;
  readonly definitions: LoadedDefinitions;
  readonly pin: ContentPin;
  readonly content: ContentRelease;
  readonly withdrawn: ReadonlySet<string>;
}
export type OrderContent = ReadyContent | { readonly status: "hold"; readonly code: string };

const HOLDS: Readonly<Record<string, string>> = {
  content_missing: "content_missing",
  content_corrupt: "content_changed",
  snapshot_corrupt: "content_changed",
  definition_missing: "definition_missing",
  definition_corrupt: "definition_changed",
};
/** Rules and texts never make an order fail for good: a person looks at it. */
export function holdFor(error: unknown): { readonly status: "hold"; readonly code: string } {
  if (!isAppError(error) || (error.code !== "invalid" && error.code !== "not_found")) throw error;
  return { status: "hold", code: HOLDS[error.detailCode ?? ""] ?? "content_refused" };
}

/** Of a new version with today's texts, chosen by the owner. Null: those of the order apply. */
function newVersionsOf(job: Pick<JobRecord, "checkpointJson">, own: DefinitionPins) {
  if (!job.checkpointJson) return null;
  const { versions } = JSON.parse(job.checkpointJson) as { versions?: Partial<NewVersions> };
  if (versions === undefined) return null;
  const { content } = versions;
  const isPin =
    isPlainObject(content) &&
    typeof content.set === "string" &&
    Number.isSafeInteger(content.release) &&
    typeof content.checksum === "string";
  if (!isPin) throw new AppError("invalid", "Not a release", "content_corrupt");
  const { set, release, checksum } = content as unknown as ContentPin;
  return {
    pin: { set, release, checksum },
    pins: parseDefinitionPins({ ...own, report: versions.report }),
  };
}

/** The versions the order was placed with, checked against what was withdrawn until now. */
export async function contentFor(
  store: RowStore,
  job: Pick<JobRecord, "orderId" | "jobKey" | "checkpointJson">,
): Promise<OrderContent> {
  const orders = createOrdersRepository({ store: scopedStore(store, "report_engine") });
  const order = await orders.getById(job.orderId);
  if (!order) return { status: "hold", code: "order_ended" };
  // The only mark a release can have is "test". For anybody else there is no content yet.
  if (order.isSynthetic !== true) return { status: "hold", code: "content_missing" };
  const reader = scopedStore(store, "content_reader");
  try {
    const ownPins = definitionPinsOf(order);
    if (!ownPins) return { status: "hold", code: "definition_missing" };
    const changed = newVersionsOf(job, ownPins);
    const pin = changed?.pin ?? contentPinOf(order);
    if (!pin) return { status: "hold", code: "content_missing" };
    const pins = changed?.pins ?? ownPins;
    const [definitions, content, withdrawn] = await Promise.all([
      definitionsFor(scopedStore(store, "definition_reader"), pins),
      loadContentRelease(reader, pin),
      readWithdrawnContent(reader, pin.set),
    ]);
    const report = definitions.report.definition;
    if (report.contentSet !== pin.set) return { status: "hold", code: "definition_changed" };
    const { plan, planVersion } = definitions.plan.definition;
    const bought = callPlan(plan, planVersion);
    if (!bought) return { status: "hold", code: "plan_unknown" };
    // Chapters that rest on an answer this order never bought.
    const operations = new Set<string>(bought.slots.map((slot) => slot.operation));
    if (report.chapters.some((c) => c.evidence.some((key) => !operations.has(key)))) {
      return { status: "hold", code: "answer_missing" };
    }
    const needed = textsNeededBy(report);
    const code = contentProblem(content, withdrawn, order.languageCode, needed);
    if (code) return { status: "hold", code };
    const revision = revisionOf(job);
    return { status: "ready", order, revision, pins, definitions, pin, content, withdrawn };
  } catch (error) {
    return holdFor(error);
  }
}

export type OrderInterpretation =
  | {
      readonly status: "done";
      readonly interpretation: Interpretation;
      readonly summary: InterpretationSummary;
    }
  | { readonly status: "hold"; readonly code: string };

export function interpretOrder(
  ready: ReadyContent,
  result: CalculationResult,
  lookupKey: Buffer,
  nowMs: number,
): OrderInterpretation {
  const { order, pin, content, withdrawn, definitions, revision } = ready;
  const { release, checksum } = pin;
  let outcome: InterpretOutcome;
  try {
    outcome = interpret({
      result,
      content,
      pin: { release, checksum },
      report: definitions.report.definition,
      withdrawn,
      language: order.languageCode,
      outlook: outlookDays(order.placedAt),
      today: todayInIndia(Date.parse(order.placedAt)),
      revision,
      madeOn: todayInIndia(nowMs),
    });
  } catch (error) {
    return holdFor(error);
  }
  if (outcome.status === "hold") return outcome;
  const { interpretation } = outcome;
  const shown = interpretation.chapters.filter((chapter) => chapter.state !== "left_out");
  return {
    status: "done",
    interpretation,
    summary: {
      version: INTERPRETATION_VERSION,
      release,
      statements: shown.reduce((sum, chapter) => sum + chapter.statements.length, 0),
      chapters: shown.length,
      digest: keyedDigest(lookupKey, "interpretation", canonicalJson(interpretation)),
    },
  };
}
