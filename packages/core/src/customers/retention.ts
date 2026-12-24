/**
 * How long guest details are kept. Decided by the owner on 24 December 2026, not configurable.
 * See docs/phase-05/implementation-plan.md section 11.
 */
const DAY_SECONDS = 24 * 60 * 60;

export const RETENTION_DAYS = Object.freeze({
  /** An order that never finishes is closed. */
  unfinishedOrder: 30,
  /** Contact and birth details after the order closes. */
  personalDetails: 180,
  /** The order's link to its emptied records, after it closes. */
  orderRecord: 365,
  /** Choices, after the order closes. A working value until there is legal advice. */
  consentEvidence: 3 * 365,
});

export const daysAfter = (iso: string, days: number) =>
  new Date(Date.parse(iso) + days * DAY_SECONDS * 1000).toISOString();

/** Set when the record is made, so no personal row is without an end date. */
export const latestEndDate = (placedAt: string) =>
  daysAfter(placedAt, RETENTION_DAYS.unfinishedOrder + RETENTION_DAYS.personalDetails);

/** Never after the latest date, also when an order was held for months and ended late. */
export function personalEndDate(closedAt: string, placedAt: string): string {
  const ends = [daysAfter(closedAt, RETENTION_DAYS.personalDetails), latestEndDate(placedAt)];
  return ends.sort((a, b) => Date.parse(a) - Date.parse(b))[0]!;
}
