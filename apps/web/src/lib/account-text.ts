/** Words for sign-in and the account. See docs/phase-06/design.md. No screen shows a code name. */
import type { SignInStop } from "@arthaveda/accounts/contract";
import type { AccountProblem } from "./account-client";

const wait = (seconds: number | undefined) => {
  const minutes = Math.max(1, Math.ceil((seconds ?? 60) / 60));
  if (minutes >= 90) return `${Math.ceil(minutes / 60)} hours`;
  return minutes === 1 ? "1 minute" : `${minutes} minutes`;
};

/** Title and text. None says that a number is known. */
export function accountProblem({ code, retryAfter }: AccountProblem): readonly [string, string] {
  switch (code) {
    case "phone_invalid":
      return ["Enter a 10-digit Indian mobile number.", ""];
    case "phone_country":
      return ["Indian mobile numbers only for now.", ""];
    case "signin_ended":
      return ["This sign-in has ended", "Start again in this browser."];
    case "code_wrong":
      return ["This code did not work", "Check it and try again."];
    case "agreement_missing":
      return ["Tick the box to create an account.", ""];
    case "notice_changed":
      return ["The notice was updated", "Reload the page and read it again."];
    case "signed_out":
      return ["You are signed out", "Sign in to open your account."];
    case "recent_needed":
      return ["Please sign in again first", "This needs a sign-in within the last 10 minutes."];
    case "order_refused":
      return ["This order can't be added", "You can still open it here."];
    case "too_many_orders":
      return ["Your account is full", "It holds 50 orders. Remove one first."];
    case "order_unavailable":
      return ["This order can't be opened here", "It is not in your account."];
    case "no_report":
      return ["There is no report to read yet", "It appears in your account when it is ready."];
    case "busy":
      return ["Please try again later", `Too many tries. Try again in ${wait(retryAfter)}.`];
    case "unavailable":
      return ["Sign-in is not available right now", "You can still order without an account."];
    case "unknown_outcome":
      return ["We could not confirm this", "Press the button again. Repeating it is safe."];
    case "offline":
      return ["You are offline", "Connect to the internet and try again."];
    default:
      return ["Something went wrong", "Reload the page and try again."];
  }
}

export const STOPPED: Record<SignInStop, readonly [string, string]> = {
  expired: ["This code has ended", "Get a new code and send it within 10 minutes."],
  other_number: [
    "The message came from a different number",
    "Start again with the number you use in WhatsApp.",
  ],
  forwarded: [
    "The message was forwarded",
    "For your safety, send the text yourself. Never send a code someone gave you.",
  ],
  no_number: [
    "WhatsApp did not share your number with us",
    "This can happen with a WhatsApp username. You can still order without an account.",
  ],
  too_many_tries: ["Too many wrong codes", "Start again."],
};

/** Hours and minutes in India's time, so the server and the browser write the same. */
export const clockTime = (iso: string) =>
  new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Kolkata",
  }).format(new Date(iso));
