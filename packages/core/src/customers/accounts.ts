/**
 * Codes, times and limits of customer accounts, deliberately not configurable.
 * See docs/phase-06/implementation-plan.md sections 4, 6, 7 and 11.
 */
import type { AttemptLimit } from "../admin/limits.ts";

const MINUTE = 60;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const limit = (max: number, windowSeconds: number): AttemptLimit =>
  Object.freeze({ max, windowSeconds });

/** Starts of a sign-in or number change. There is none per number: a stranger could block it. */
export const SIGNIN_LIMITS = Object.freeze({
  addressHour: limit(20, HOUR),
  addressDay: limit(60, DAY),
  everyoneHour: limit(40, HOUR),
  everyoneDay: limit(200, DAY),
});
/**
 * Extra starts for one remembered browser, or for one account when only signed in. They come before
 * the limits above, so nobody can flood sign-in to keep an owner from stopping a change, and a
 * stolen session cannot use up what belongs to a remembered browser.
 */
export const OWN_SIGNIN_LIMITS = Object.freeze({
  ownHour: limit(5, HOUR),
  ownDay: limit(10, DAY),
});
/** New recovery codes and remembered browsers. No limit for everyone: it could be used up. */
export const PROTECT_LIMITS = Object.freeze({ protectDay: limit(20, DAY) });
/** Adding orders. All accounts share the database's quota. */
export const LINK_LIMITS = Object.freeze({
  linksDay: limit(40, DAY),
  everyoneLinksDay: limit(200, DAY),
});
export const RECOVERY_LIMITS = Object.freeze({ recoveryDay: limit(20, DAY) });
/** Wrong or right, for one sign-in. */
export const MAX_RECOVERY_TRIES = 5;

/** To send the message, and then again to press Continue. */
export const CHALLENGE_SECONDS = 10 * MINUTE;
/** How far Meta's clock may be behind ours. */
export const MESSAGE_SKEW_SECONDS = MINUTE;
export const SESSION_SECONDS = 30 * DAY;
export const BROWSER_SECONDS = 180 * DAY;
export const RECENT_SIGNIN_SECONDS = 10 * MINUTE;
/** A recovery code with another number waits this long, and can then be used for 14 days. */
export const NUMBER_CHANGE_WAIT_SECONDS = 48 * HOUR;
export const NUMBER_CHANGE_OPEN_SECONDS = 14 * DAY;
export const MAX_SESSIONS = 5;
export const MAX_BROWSERS = 5;
export const MAX_ACCOUNT_ORDERS = 50;
export const MAX_ACCOUNT_BODY_BYTES = 4 * 1024;
/** The largest call Meta says it sends. */
export const MAX_WEBHOOK_BODY_BYTES = 3 * 1024 * 1024;

export const ACCOUNT_RETENTION_DAYS = Object.freeze({
  /** Sign-ins, after their end. */
  challenge: 1,
  /** Ended sessions, remembered browsers and recovery codes. */
  endedAccess: 30,
  /** 24 months after the last sign-in. */
  unusedAccount: 730,
});

/** 32 characters without 0, O, 1 and I, so each one holds exactly five bits. */
const LETTERS = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
const GROUP = `[${LETTERS}]{4}`;
export const SIGNIN_CODE_CHARS = 12;
export const RECOVERY_CODE_CHARS = 20;

/** `bytes` must be random, one for each character. */
export function codeFrom(bytes: Uint8Array): string {
  return [...bytes]
    .map((byte, i) => (i > 0 && i % 4 === 0 ? "-" : "") + LETTERS[byte & 31])
    .join("");
}

const HYPHENS = /[\u2010-\u2015\u2212\ufe58\ufe63\uff0d]/g;
const CODE_IN_TEXT = new RegExp(`(?<![A-Z0-9-])${GROUP}-${GROUP}-${GROUP}(?![A-Z0-9-])`, "g");

/** The one sign-in code in a message. Null when there is none, or more than one. */
export function findSigninCode(text: string): string | null {
  const found = new Set(text.replace(HYPHENS, "-").toUpperCase().match(CODE_IN_TEXT) ?? []);
  return found.size === 1 ? [...found][0]! : null;
}

/** Typed by hand, so spaces, small letters and missing hyphens are fine. */
export function cleanRecoveryCode(input: unknown): string | null {
  if (typeof input !== "string" || input.length > 60) return null;
  const plain = input.replace(HYPHENS, "-").replace(/[\s-]/g, "").toUpperCase();
  if (plain.length !== RECOVERY_CODE_CHARS) return null;
  if ([...plain].some((letter) => !LETTERS.includes(letter))) return null;
  return plain.match(/.{4}/g)!.join("-");
}

export const numberEnding = (e164: string) => e164.slice(-2);

/** Coarse on purpose: enough to recognise a browser, not enough to follow one. */
export function browserLabel(userAgent: string | null): string {
  const ua = userAgent ?? "";
  const pick = (list: readonly (readonly [RegExp, string])[], other: string) =>
    list.find(([pattern]) => pattern.test(ua))?.[1] ?? other;
  const browser = pick(
    [
      [/Instagram|FBAN|FBAV/, "App browser"],
      [/SamsungBrowser\//, "Samsung Internet"],
      [/EdgA?\/|EdgiOS\//, "Edge"],
      [/OPR\/|Opera/, "Opera"],
      [/Firefox\/|FxiOS\//, "Firefox"],
      [/Chrome\/|CriOS\//, "Chrome"],
      [/Safari\//, "Safari"],
    ],
    "Browser",
  );
  const system = pick(
    [
      [/Android/, "Android"],
      [/iPhone|iPad|iPod/, "iPhone or iPad"],
      [/Windows/, "Windows"],
      [/Macintosh/, "Mac"],
      [/Linux|CrOS/, "Linux"],
    ],
    "",
  );
  return system ? `${browser} on ${system}` : browser;
}
