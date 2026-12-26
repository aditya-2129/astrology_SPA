/**
 * Chooses the right words for what the server answered. The words stand in src/text. No screen
 * shows a code name. Dates are put together here, so the server and every browser write the same.
 */
import type { DetailField, DetailProblem } from "@arthaveda/checkout/contract";
import type { Texts } from "../text/en";
import type { AccountProblem } from "./account-client";
import type { OrderProblem } from "./checkout-client";
import { fill } from "./fill";

export type TitleAndText = readonly [title: string, text: string];

const two = (value: number) => String(value).padStart(2, "0");

/** "1987-11-23" becomes "23 November 1987". */
export function longDate(t: Texts, date: string): string {
  const [year, month, day] = date.split("-").map(Number) as [number, number, number];
  return `${day} ${t.months[`m${month}` as "m1"]} ${year}`;
}

/** The clock in India, which has been 5 hours 30 minutes ahead of UTC since 1945. */
const inIndia = (iso: string) => new Date(Date.parse(iso) + 330 * 60_000);

export const clockTime = (iso: string) => {
  const time = inIndia(iso);
  return `${two(time.getUTCHours())}:${two(time.getUTCMinutes())}`;
};
export const dateTime = (t: Texts, iso: string) =>
  `${longDate(t, inIndia(iso).toISOString().slice(0, 10))}, ${clockTime(iso)}`;

type Unit = "hour" | "minute" | "second";
const counted = (t: Texts, n: number, unit: Unit) =>
  n === 1 ? t.units[unit] : fill(t.units[`${unit}s`], { n });

/** 19800 becomes "5 hours 30 minutes ahead of UTC". */
export function clockText(t: Texts, offsetSeconds: number): string {
  const abs = Math.abs(offsetSeconds);
  const parts: readonly (readonly [number, Unit])[] = [
    [Math.floor(abs / 3600), "hour"],
    [Math.floor(abs / 60) % 60, "minute"],
    [abs % 60, "second"],
  ];
  const time = parts
    .filter(([n]) => n > 0)
    .map(([n, unit]) => counted(t, n, unit))
    .join(" ");
  if (!time) return t.review.sameAsUtc;
  return fill(offsetSeconds < 0 ? t.review.behindUtc : t.review.aheadOfUtc, { time });
}

export function waitText(t: Texts, seconds: number | undefined): string {
  const minutes = Math.max(1, Math.ceil((seconds ?? 60) / 60));
  return minutes >= 90
    ? counted(t, Math.ceil(minutes / 60), "hour")
    : counted(t, minutes, "minute");
}

const entry = <T extends object>(texts: T, code: string): T[keyof T] | undefined =>
  Object.hasOwn(texts, code) ? texts[code as keyof T] : undefined;

export const fieldText = (t: Texts, field: DetailField, problem: DetailProblem): string =>
  entry(t.fieldProblems, problem) ?? t.missing[field];

/** Problems after which a form still holds what was typed, and says so. */
const KEEPS: readonly OrderProblem["code"][] = [
  "checkout_expired",
  "busy",
  "unavailable",
  "offline",
];
export function orderProblem(
  t: Texts,
  { code, retryAfter }: OrderProblem,
  form: "open" | "none",
): TitleAndText {
  const { kept, ...texts } = t.orderProblems;
  const [title, text] = entry(texts, code) ?? texts.other;
  const full = fill(text, { wait: waitText(t, retryAfter) });
  return [title, form === "open" && KEEPS.includes(code) ? `${kept} ${full}` : full];
}

/** None says that a number is known. */
export function accountProblem(t: Texts, { code, retryAfter }: AccountProblem): TitleAndText {
  const [title, text] = entry(t.accountProblems, code) ?? t.accountProblems.other;
  return [title, fill(text, { wait: waitText(t, retryAfter) })];
}
