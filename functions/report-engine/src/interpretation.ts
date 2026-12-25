/**
 * Rules and texts for one order: looked at before anything is paid, and again when they are used.
 * It only reads. The statements are not saved, because the same answers and the same release give
 * them again. See docs/phase-09/implementation-plan.md sections 8, 13 and 14.
 */
import { canonicalJson, contentProblem, isAppError, keyedDigest } from "@arthaveda/core";
import { outlookDays, type CalculationResult } from "@arthaveda/astrology";
import {
  contentPinOf,
  createOrdersRepository,
  loadContentRelease,
  readWithdrawnContent,
  scopedStore,
  type JobRecord,
  type OrderRecord,
  type RowStore,
} from "@arthaveda/database";
import {
  INTERPRETATION_VERSION,
  interpret,
  type InterpretOutcome,
  type Interpretation,
} from "@arthaveda/interpretation";

type Content = Awaited<ReturnType<typeof loadContentRelease>>;
type Pin = NonNullable<ReturnType<typeof contentPinOf>>;

/** For the notes of the job: counts and a digest nobody can guess at, never which rule was true. */
export interface InterpretationSummary {
  readonly version: number;
  readonly release: number;
  readonly statements: number;
  readonly chapters: number;
  readonly digest: string;
}

export type OrderContent =
  | {
      readonly status: "ready";
      readonly order: OrderRecord;
      readonly pin: Pin;
      readonly content: Content;
      readonly withdrawn: ReadonlySet<string>;
    }
  /** A made-up order from before the first release. It has nothing to say, and nobody reads it. */
  | { readonly status: "none"; readonly order: OrderRecord }
  | { readonly status: "hold"; readonly code: string };

const HOLDS: Readonly<Record<string, string>> = {
  content_missing: "content_missing",
  content_corrupt: "content_changed",
  snapshot_corrupt: "content_changed",
};
/** Rules and texts never make an order fail for good: a person looks at it. */
function holdFor(error: unknown): { readonly status: "hold"; readonly code: string } {
  if (!isAppError(error) || (error.code !== "invalid" && error.code !== "not_found")) throw error;
  return { status: "hold", code: HOLDS[error.detailCode ?? ""] ?? "content_refused" };
}

/** The release that the order was placed with, checked against what was withdrawn until now. */
export async function contentFor(
  store: RowStore,
  job: Pick<JobRecord, "orderId">,
): Promise<OrderContent> {
  const orders = createOrdersRepository({ store: scopedStore(store, "report_engine") });
  const order = await orders.getById(job.orderId);
  if (!order) return { status: "hold", code: "order_ended" };
  // The only mark a release can have is "test". For anybody else there is no content yet.
  if (order.isSynthetic !== true) return { status: "hold", code: "content_missing" };
  const reader = scopedStore(store, "content_reader");
  try {
    const pin = contentPinOf(order);
    if (!pin) return { status: "none", order };
    const [content, withdrawn] = await Promise.all([
      loadContentRelease(reader, pin),
      readWithdrawnContent(reader, pin.set),
    ]);
    const code = contentProblem(content, withdrawn, order.languageCode);
    if (code) return { status: "hold", code };
    return { status: "ready", order, pin, content, withdrawn };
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
  ready: Extract<OrderContent, { status: "ready" }>,
  result: CalculationResult,
  lookupKey: Buffer,
): OrderInterpretation {
  const { order, pin, content, withdrawn } = ready;
  const { release, checksum } = pin;
  let outcome: InterpretOutcome;
  try {
    outcome = interpret({
      result,
      content,
      pin: { release, checksum },
      withdrawn,
      language: order.languageCode,
      outlook: outlookDays(order.placedAt),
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
