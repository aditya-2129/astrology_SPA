/** Words for the order screens. See docs/phase-05/design.md. No screen shows a code name. */
import type {
  DetailField,
  DetailProblem,
  OrderStage,
  RelationName,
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

const MISSING: Record<DetailField, string> = {
  relation: "Choose who the report is for.",
  buyerName: "Enter your name, using letters.",
  subjectName: "Enter their name, using letters.",
  phone: "Enter a 10-digit Indian mobile number.",
  email: "Enter an email address, such as name@example.com.",
  birthDate: "Enter the full date of birth.",
  timePrecision: "Choose whether you know the birth time.",
  birthTime: "Enter the time of birth.",
  place: "Enter a town or city.",
  language: "Choose a language that is available.",
  agreement: "Tick the box to agree. We can't take the order without it.",
};

const PROBLEMS: Partial<Record<DetailProblem, string>> = {
  phone_invalid: "Enter a 10-digit Indian mobile number.",
  phone_country: "Indian mobile numbers only for now.",
  date_invalid: "Enter a real date, such as 5 11 1990.",
  under_age: "The person must be 18 or older. We can't prepare reports about children.",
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
