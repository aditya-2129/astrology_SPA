/** Words for the order screens. See docs/phase-05/design.md. No screen shows a code name. */
import type {
  BirthCheck,
  ClockChoiceName,
  DetailField,
  DetailProblem,
  OrderStage,
  RelationName,
  TimeMarginName,
  TimePrecisionName,
} from "@arthaveda/checkout/contract";
import type { OrderProblem } from "./checkout-client";

export const RELATIONS: Record<RelationName, string> = {
  self: "Myself",
  spouse: "Husband or wife",
  child: "Son or daughter",
  parent: "Mother or father",
  sibling: "Brother or sister",
  other: "Someone else",
};

export const PRECISIONS: Record<TimePrecisionName, string> = {
  exact: "I know the exact time",
  approximate: "I know it roughly",
  unknown: "I don't know it",
};

export const MARGINS: Record<`${TimeMarginName}` | "more", string> = {
  5: "Within 5 minutes",
  15: "Within 15 minutes",
  30: "Within half an hour",
  60: "Within an hour",
  more: "Less sure",
};

export const CLOCKS: Record<ClockChoiceName, string> = {
  first: "The first",
  second: "The second",
  unknown: "I don't know",
};

export const TIME_NEEDED = {
  title: "This report needs a birth time",
  text: "Without it we can't work out the houses and periods it is about, and we never guess. A birth certificate, hospital record or older relative may help.",
};

/** What a report for a rough time cannot hold. */
export const LEFT_OUT: Record<BirthCheck["leftOut"][number], string> = {
  strengths: "strengths of planets and houses",
  day_parts: "details of the day itself, such as Tithi and Yoga",
  changing: "anything else that would change within that time",
};

/** 19800 becomes "5 hours 30 minutes ahead of UTC". */
export function clockText(offsetSeconds: number): string {
  const abs = Math.abs(offsetSeconds);
  const parts = [
    [Math.floor(abs / 3600), "hour"],
    [Math.floor(abs / 60) % 60, "minute"],
    [abs % 60, "second"],
  ] as const;
  const text = parts
    .filter(([count]) => count > 0)
    .map(([count, unit]) => `${count} ${unit}${count === 1 ? "" : "s"}`)
    .join(" ");
  if (!text) return "The same as UTC";
  return `${text} ${offsetSeconds < 0 ? "behind" : "ahead of"} UTC`;
}

const MISSING: Record<DetailField, string> = {
  relation: "Choose who the report is for.",
  buyerName: "Enter your name, using letters.",
  subjectName: "Enter their name, using letters.",
  phone: "Enter a 10-digit Indian mobile number.",
  email: "Enter an email address, such as name@example.com.",
  birthDate: "Enter the full date of birth.",
  timePrecision: "Choose whether you know the birth time.",
  birthTime: "Enter the time of birth.",
  timeMargin: "Choose how close the time is.",
  clock: "Choose which of the two times it was.",
  place: "Find the town and choose it from the list.",
  language: "Choose a language that is available.",
  agreement: "Tick the box to agree. We can't take the order without it.",
};

const PROBLEMS: Partial<Record<DetailProblem, string>> = {
  letters_unknown: "Write the name in English or Hindi letters, so that the report can show it.",
  phone_invalid: "Enter a 10-digit Indian mobile number.",
  phone_country: "Indian mobile numbers only for now.",
  date_invalid: "Enter a real date, such as 5 11 1990.",
  under_age: "The person must be 18 or older. We can't prepare reports about children.",
  time_needed: `${TIME_NEEDED.title}. ${TIME_NEEDED.text}`,
  margin_too_wide:
    "With this margin we can't tell which sign was rising, and this report depends on it. If you can find a closer time, we can prepare it.",
  rising_on_border:
    "At this minute the rising sign is just changing, so we can't make a reliable report. Please check the time on the birth record.",
  clock_twice:
    "The clocks were set back that night, so this time came twice. Choose which one it was.",
  clock_never:
    "The clocks were set forward that night, so this time did not exist. Please check it.",
};

export const fieldText = (field: DetailField, problem: DetailProblem) =>
  PROBLEMS[problem] ?? MISSING[field];

const wait = (seconds: number | undefined) => {
  const minutes = Math.max(1, Math.ceil((seconds ?? 60) / 60));
  return minutes === 1 ? "1 minute" : `${minutes} minutes`;
};

/** Title and text. The details typed are still in the page for every one of these. */
export function problemText({ code, retryAfter }: OrderProblem): readonly [string, string] {
  switch (code) {
    case "invalid_details":
      return ["Please check these details", ""];
    case "order_unavailable":
      return [
        "This order can't be opened here",
        "It opens only in the browser that placed it. It also closes after 30 days, or when access was removed or the order was cancelled.",
      ];
    case "no_report":
      return ["There is no report to read yet", "It appears on your order page when it is ready."];
    case "ended":
      return [
        "This order was already sent, and access to it has ended",
        "It was cancelled or removed in another tab. Pressing the button again places a new order.",
      ];
    case "product_unavailable":
      return ["This report is not available", ""];
    case "checkout_expired":
      return [
        "This order form had to be renewed",
        "Your details are still here. Check them and place the order again.",
      ];
    case "already_ordered":
      return [
        "You already placed this order, with other details",
        "The saved order has not changed.",
      ];
    case "notice_changed":
      return [
        "The privacy notice was updated",
        "Reload the page and read it again. You will have to enter the details again.",
      ];
    case "too_late":
      return ["Work on this order has started", "It can't be cancelled here any more."];
    case "too_many_orders_here":
      return [
        "This browser already holds 10 orders",
        "Remove access to one you no longer need, then try again.",
      ];
    case "busy":
      return [
        "Many orders are being placed right now",
        `Your details are still here. Try again in ${wait(retryAfter)}.`,
      ];
    case "ordering_paused":
      return ["Orders are paused", "Please come back later. Your details are not saved."];
    case "unavailable":
      return [
        "This is not working right now",
        "Your details are still here. Try again in a few minutes.",
      ];
    case "unknown_outcome":
      return ["We could not confirm this", "Press the button again. You will not get two orders."];
    case "offline":
      return ["You are offline", "Your details are still here. Connect to the internet first."];
    default:
      return ["Something went wrong with this form", "Reload the page and try again."];
  }
}

export const STAGES: Record<OrderStage, readonly [string, string]> = {
  received: ["Order received", "We have your order. Work on it has not started yet."],
  preparing: ["Being prepared", "Work on your order has started."],
  checking: [
    "Being checked",
    "We are checking your order. It takes longer than usual. You don't need to do anything now.",
  ],
  almost_done: ["Almost done", "The last steps are running."],
  finished: ["Finished", "This order is complete."],
  problem: ["There was a problem", "This order could not be completed."],
  cancelled: ["Cancelled", "This order was cancelled."],
};

const DATE = { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" } as const;
export const longDate = (date: string) =>
  new Intl.DateTimeFormat("en-GB", DATE).format(new Date(`${date}T00:00:00Z`));

/** In India's time, so the server and the browser write the same. */
export const orderTime = (iso: string) =>
  new Intl.DateTimeFormat("en-GB", {
    ...DATE,
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(iso));
