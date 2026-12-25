/**
 * Which calls one report needs, in order, and the most they can cost. A position in the plan is
 * called a slot. Its name says nothing about the person, so it may appear in usage rows and logs.
 */
import type { DashaPeriod } from "./input.ts";
import { dayOf } from "./answers.ts";
import type { OperationKey } from "./catalogue.ts";
import type { BirthWindow } from "./window.ts";
import { DAY_MS } from "./rules.ts";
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
  // 3: a period that may touch the coming years counts, not only one whose middle date does.
  // 4: D2, D4, D10 and the strength of houses are not bought, because no rule or table uses them.
  version: 4,
  slots: Object.freeze([
    // First, because it shows for one call whether our input and the Ayanamsha are understood.
    one("birth_details"),
    one("astro_details"),
    one("planets"),
    one("horo_chart_d9"),
    one("shadbala"),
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

/** Every plan that an order can be bound to. One that was published is never changed. */
const CALL_PLANS: readonly CallPlan[] = [DHAN_YOG_PLAN];

/** Null: this code does not know the plan, so nothing may be bought for it. */
export const callPlan = (key: string, version: number): CallPlan | null =>
  CALL_PLANS.find((plan) => plan.key === key && plan.version === version) ?? null;

/** Nothing is bought that would have to be left out. An exact time gets the whole plan. */
export function planFor(
  window: BirthWindow,
  isExact: boolean,
  plan: CallPlan = DHAN_YOG_PLAN,
): CallPlan {
  if (isExact) return plan;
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
  return { ...plan, slots: plan.slots.filter(isUseful) };
}

function outlookEnd(fromIso: string): number {
  const until = new Date(fromIso);
  return until.setUTCFullYear(until.getUTCFullYear() + OUTLOOK_YEARS);
}

export interface Outlook {
  readonly from: string;
  readonly until: string;
}

const utcDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/**
 * The first and the last day a report looks at. One day more on each side, because the dates of
 * periods follow the clock of the birthplace, which can be up to 14 hours away from ours.
 */
export const outlookDays = (fromIso: string): Outlook => ({
  from: utcDay(Date.parse(fromIso) - DAY_MS),
  until: utcDay(outlookEnd(fromIso) + DAY_MS),
});

/** Whether a period can touch the years, at its latest end and its earliest start. */
export const mayTouch = (outlook: Outlook, earliestStart: string, latestEnd: string) =>
  latestEnd >= outlook.from && earliestStart <= outlook.until;

/**
 * The main periods that the years after `from` may touch, when each date can be that many days
 * earlier or later. The shortest main period is six years. Shorter periods are only asked for when
 * the dates move by a month at most, so five years then never touch more than two. `from` is the order date, so a later retry asks the same.
 */
export function outlookPeriods(
  periods: readonly DashaPeriod[],
  fromIso: string,
  reach: BirthWindow["reachOfPeriods"],
): readonly DashaPeriod[] {
  const outlook = outlookDays(fromIso);
  return periods
    .filter(({ start, end }) =>
      mayTouch(outlook, dayOf(start, -reach.earlier), dayOf(end, reach.later)),
    )
    .slice(0, 2);
}

/** The nine periods last 120 years at most, so for a very old person they may end too early. */
export const outlookIsCovered = (periods: readonly DashaPeriod[], fromIso: string) =>
  dayOf(periods.at(-1)!.end) >= outlookDays(fromIso).until;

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
    (s) =>
      !saved.has(s.slot) &&
      (s.periodIndex === undefined || s.periodIndex < (options.subPeriods ?? 2)),
  );
  return {
    calls: open.length,
    micros: open.reduce((all, s) => all + costOf(s.operation, options.settings), 0),
  };
}
