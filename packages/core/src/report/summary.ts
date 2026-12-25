/**
 * "In short": counts what the report says, and adds nothing. Our own simple method, no rule of the
 * old texts. See docs/phase-11/implementation-plan.md section 9.
 */
import type { ReportDefinition, SummaryArea, SummaryDefinition } from "./definitions.ts";
import type { Counted, Headline, Lean, Statement } from "./shape.ts";

/** Raised when the same statements would give another summary. */
export const SUMMARY_VERSION = 1;

/** The first area that takes it. Null: it has its own line, like the periods. */
export function areaOf(
  summary: SummaryDefinition,
  { chapter, about }: Pick<Statement, "chapter" | "about">,
): SummaryArea | null {
  if (chapter === "dasha_periods" || chapter === "outlook") return null;
  const area = summary.areas.find(
    (entry) => entry.chapters.includes(chapter) || entry.about.includes(about),
  );
  return area?.key ?? null;
}

type Counts = { -readonly [K in keyof Counted]: string[] };
const nothing = (): Counts => ({ helps: [], limits: [], neutral: [] });

/** Only what is certain. The same places of the chart in the same direction count once. */
export function countAreas(
  summary: SummaryDefinition,
  statements: readonly Statement[],
): ReadonlyMap<SummaryArea, Counted> {
  const counts = new Map(summary.areas.map((area) => [area.key, nothing()]));
  const seen = new Set<string>();
  for (const statement of statements) {
    const area = areaOf(summary, statement);
    if (area === null || statement.certainty !== "certain") continue;
    const places = statement.evidence.map((entry) => entry.finding).sort();
    const key = JSON.stringify([area, statement.stance, places]);
    if (seen.has(key)) continue;
    seen.add(key);
    counts.get(area)![statement.stance].push(statement.id);
  }
  return counts;
}

export function leanOf(
  { few, clearBy, clearTimes }: Pick<SummaryDefinition, "few" | "clearBy" | "clearTimes">,
  { helps, limits }: Pick<Counted, "helps" | "limits">,
): Lean {
  const [h, c] = [helps.length, limits.length];
  if (h + c < few) return "few";
  if (c > h) return "care";
  if (c === h) return "even";
  return h - c >= clearBy && h >= clearTimes * c ? "clear" : "slight";
}

export function headlineOf(earning: Lean, keeping: Lean): Headline {
  const isGood = (lean: Lean) => lean === "clear" || lean === "slight";
  if (earning === "few" && keeping === "few") return "open";
  if (isGood(earning) && isGood(keeping)) return "both";
  if (isGood(earning)) return keeping === "few" ? "earning_only" : "earning_over_keeping";
  if (isGood(keeping)) return earning === "few" ? "keeping_only" : "keeping_over_earning";
  return earning === "care" || keeping === "care" ? "care" : "even";
}

/** Out of ten made-up charts, when more than half lean to the helpful side too. Else null. */
export function commonShare(
  definition: ReportDefinition,
  area: SummaryArea,
  lean: Lean,
  isExact: boolean,
): number | null {
  if (lean !== "clear" && lean !== "slight") return null;
  const share = definition.summary?.areas.find((entry) => entry.key === area)?.helpfulShare;
  const percent = isExact ? share?.exact : share?.rough;
  return percent !== undefined && percent > 50 ? Math.round(percent / 10) : null;
}

/** All statements about one main period, whatever their certainty: the reader finds them all. */
export function countPeriod(statements: readonly Statement[], finding: string): Counted {
  const counts = nothing();
  for (const { id, stance, chapter, evidence } of statements) {
    if (chapter !== "dasha_periods") continue;
    if (evidence.some((entry) => entry.finding === finding)) counts[stance].push(id);
  }
  return counts;
}
