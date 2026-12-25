/**
 * Which calls one report needs, in order, and the most they can cost. A position in the plan is
 * called a slot. Its name says nothing about the person, so it may appear in usage rows and logs.
 */
import type { DashaPeriod } from "./input.ts";
import { momentMs } from "./answers.ts";
import type { OperationKey } from "./catalogue.ts";
import type { BirthWindow } from "./window.ts";
import { costOf, type OperationSettings } from "./settings.ts";

export interface PlanSlot {
  readonly slot: string;
  readonly operation: OperationKey;
  /** For sub-periods: the first or second main period in the coming years. */
  readonly periodIndex?: number;
}

const one = (operation: OperationKey): PlanSlot => ({ slot: operation, operation });

export const OUTLOOK_YEARS = 5;

export const DHAN_YOG_PLAN = Object.freeze({
  key: "dhan_yog",
  // 2: a rough birth time leaves calls out, and the towns and time offsets are our own.
  version: 2,
  slots: Object.freeze([
    // First, because it shows for one call whether our input and the Ayanamsha are understood.
    one("birth_details"),
    one("astro_details"),
    one("planets"),
    one("horo_chart_d2"),
    one("horo_chart_d4"),
    one("horo_chart_d9"),
    one("horo_chart_d10"),
    one("shadbala"),
    one("bhavabala"),
    one("sarvashtak"),
    one("major_vdasha"),
    { slot: "sub_vdasha.1", operation: "sub_vdasha", periodIndex: 0 },
    { slot: "sub_vdasha.2", operation: "sub_vdasha", periodIndex: 1 },
  ] satisfies PlanSlot[]) as readonly PlanSlot[],
});
export interface CallPlan {
  readonly key: string;
  readonly version: number;
  readonly slots: readonly PlanSlot[];
}

/** Nothing is bought that would have to be left out. An exact time gets the whole plan. */
export function planFor(window: BirthWindow, isExact: boolean): CallPlan {
  if (isExact) return DHAN_YOG_PLAN;
  const isUseful = ({ operation }: PlanSlot) => {
    switch (operation) {
      case "shadbala":
      case "bhavabala":
        return false;
      case "sarvashtak":
        return window.points;
      case "major_vdasha":
        return window.periodShift !== null;
      case "sub_vdasha":
        return window.subPeriods;
      default:
        return true;
    }
  };
  return { ...DHAN_YOG_PLAN, slots: DHAN_YOG_PLAN.slots.filter(isUseful) };
}

function outlookEnd(fromIso: string): number {
  const until = new Date(fromIso);
  return until.setUTCFullYear(until.getUTCFullYear() + OUTLOOK_YEARS);
}

/** The years a report looks at, as days. */
export const outlookDays = (fromIso: string) => ({
  from: new Date(fromIso).toISOString().slice(0, 10),
  until: new Date(outlookEnd(fromIso)).toISOString().slice(0, 10),
});

/**
 * The main periods that the years after `from` touch. The shortest main period is six years, so
 * five years never touch more than two. `from` is the order date, so a later retry asks the same.
 */
export function outlookPeriods(
  periods: readonly DashaPeriod[],
  fromIso: string,
): readonly DashaPeriod[] {
  const from = Date.parse(fromIso);
  const until = outlookEnd(fromIso);
  return periods.filter((p) => momentMs(p.end) > from && momentMs(p.start) < until).slice(0, 2);
}

/** The nine periods last 120 years at most, so for a very old person they may end too early. */
export const outlookIsCovered = (periods: readonly DashaPeriod[], fromIso: string) =>
  momentMs(periods.at(-1)!.end) >= outlookEnd(fromIso);

export interface Estimate {
  readonly calls: number;
  readonly micros: number;
}

/** The most that is still to be paid. Unknown sub-periods count as two. */
export function estimatePlan(
  plan: CallPlan,
  saved: ReadonlySet<string>,
  options: { readonly settings?: OperationSettings; readonly subPeriods?: number } = {},
): Estimate {
  const open = plan.slots.filter(
    (s) => !saved.has(s.slot) && (s.periodIndex ?? 0) < (options.subPeriods ?? 2),
  );
  return {
    calls: open.length,
    micros: open.reduce((all, s) => all + costOf(s.operation, options.settings), 0),
  };
}
