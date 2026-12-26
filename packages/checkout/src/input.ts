/** Strict request bodies. Unknown fields are refused, and nothing typed is ever repeated back. */
import {
  RELATIONS,
  cleanEmail,
  cleanName,
  isPrintable,
  isPlainObject,
  normalizePhone,
  type ClockChoice,
  type PageLanguage,
  type Relation,
  type TimeMargin,
  type TimePrecision,
} from "@arthaveda/core";
import type { GuestDetails } from "@arthaveda/database";
import { findTowns, townLabel } from "@arthaveda/places";
import { BIRTH_KEYS, OPTIONAL_BIRTH_KEYS, checkBirth, describeBirth } from "./birth.ts";
import { TRAP_FIELD, type DetailField, type DetailProblem, type PlacesResult } from "./contract.ts";
import { CheckoutError } from "./errors.ts";

export const REF = /^[0-9a-f]{32}$/;
export const SHA256_HEX = /^[0-9a-f]{64}$/;
const SLUG = /^[a-z0-9][a-z0-9-]{0,99}$/;
const LANGUAGE = /^[A-Za-z0-9-]{2,12}$/;
const NOTICE_VERSION = /^[a-z0-9.-]{1,64}$/;
const CLOCK_CHOICES: readonly unknown[] = ["first", "second", "unknown"] satisfies ClockChoice[];

const refuse = () => new CheckoutError("invalid_request");

function fields(
  value: unknown,
  required: readonly string[],
  optional: readonly string[] = [],
): Record<string, unknown> {
  if (!isPlainObject(value)) throw refuse();
  const keys = Object.keys(value);
  if (keys.some((k) => !required.includes(k) && !optional.includes(k))) throw refuse();
  if (required.some((k) => !Object.hasOwn(value, k))) throw refuse();
  return value;
}

function match(value: unknown, pattern: RegExp): string {
  if (typeof value !== "string" || !pattern.test(value)) throw refuse();
  return value;
}

function parsePageLanguage(value: unknown): PageLanguage {
  if (value === "en" || value === "hi") return value;
  throw refuse();
}

export interface StartInput {
  readonly product: string;
  readonly language?: string;
  readonly noticeLanguage?: PageLanguage;
  readonly offer?: string;
  readonly replace?: string;
}

export const parseSlug = (value: unknown) => match(value, SLUG);

export function parseStart(body: unknown): StartInput {
  const input = fields(body, ["product"], ["language", "noticeLanguage", "offer", "replace"]);
  const product = parseSlug(input.product);
  const language = input.language === undefined ? undefined : match(input.language, LANGUAGE);
  const noticeLanguage =
    input.noticeLanguage === undefined ? undefined : parsePageLanguage(input.noticeLanguage);
  const offer = input.offer === undefined ? undefined : match(input.offer, SHA256_HEX);
  const replace = input.replace === undefined ? undefined : match(input.replace, REF);
  return {
    product,
    ...(language === undefined ? {} : { language }),
    ...(noticeLanguage === undefined ? {} : { noticeLanguage }),
    ...(offer === undefined ? {} : { offer }),
    ...(replace === undefined ? {} : { replace }),
  };
}

export function parseEmpty(body: unknown): void {
  fields(body, []);
}

export function parseConfirm(body: unknown): void {
  if (fields(body, ["confirm"]).confirm !== true) throw refuse();
}

const MAX_PLACE_TEXT = 80;

/** At most ten towns for what was typed. Neither the text nor the answer is kept or logged. */
export function searchPlaces(body: unknown): PlacesResult {
  const { query } = fields(body, ["query"]);
  if (typeof query !== "string" || query.length > MAX_PLACE_TEXT) throw refuse();
  return { towns: findTowns(query).map((town) => ({ id: town.id, label: townLabel(town) })) };
}

/** Is a report possible for this time and place? Asked before the review step. */
export function previewBirth(body: unknown, nowMs: number) {
  const answer = checkBirth(fields(body, BIRTH_KEYS, OPTIONAL_BIRTH_KEYS), nowMs);
  if (!answer) throw refuse();
  if (!answer.ok) throw new CheckoutError("invalid_details", { fields: answer.problems });
  return describeBirth(answer.birth);
}

/** Bounded, syntactically parsed customer choices used for replay before town/form checks. */
export interface SubmissionReplay {
  readonly buyer: { readonly name: string; readonly phone: string; readonly email?: string };
  readonly subject: {
    readonly relation: string;
    readonly name: string;
    readonly birthDate: string;
    readonly timePrecision: string;
    readonly birthTime?: string;
    readonly marginMinutes?: number;
    readonly place: { readonly townId: string; readonly clock: ClockChoice | null };
  };
  readonly choices: GuestDetails["choices"];
  readonly hasSubjectName: boolean;
}

export interface Submission {
  readonly ref: string;
  readonly language: string;
  readonly noticeVersion: string;
  readonly priceMinor: number | null;
  readonly offer?: string;
  readonly replay: SubmissionReplay;
  readonly validation:
    | { readonly ok: true; readonly details: GuestDetails }
    | { readonly ok: false; readonly error: CheckoutError };
}

function boundedString(value: unknown, max: number): string {
  if (typeof value !== "string" || value.length > max) throw refuse();
  return value;
}

/**
 * Parses the bounded request body without consulting town data, clock data or live form rules.
 * Replay checks can compare against a committed order's digest before today's rules run.
 */
export function parseSubmission(body: unknown, nowMs: number): Submission {
  const top = fields(
    body,
    ["ref", "language", "noticeVersion", "priceMinor", "buyer", "subject", "choices"],
    [TRAP_FIELD, "offer"],
  );
  if (top[TRAP_FIELD] !== undefined && top[TRAP_FIELD] !== "") throw refuse();
  const ref = match(top.ref, REF);
  const language = match(top.language, LANGUAGE);
  const noticeVersion = match(top.noticeVersion, NOTICE_VERSION);
  const offer = top.offer === undefined ? undefined : match(top.offer, SHA256_HEX);
  const { priceMinor } = top;
  if (priceMinor !== null && !(Number.isSafeInteger(priceMinor) && Number(priceMinor) > 0)) {
    throw refuse();
  }
  const buyer = fields(top.buyer, ["name", "phone"], ["email"]);
  const subject = fields(
    top.subject,
    ["relation", ...BIRTH_KEYS],
    ["name", ...OPTIONAL_BIRTH_KEYS],
  );
  const choices = fields(
    top.choices,
    ["data_processing", "delivery_whatsapp", "profile_saving"],
    ["delivery_email"],
  );
  if (Object.values(choices).some((v) => typeof v !== "boolean")) throw refuse();

  const rawRelation = boundedString(subject.relation, 32);
  const rawBuyerName = boundedString(buyer.name, 320);
  const rawPhone = boundedString(buyer.phone, 64);
  const hasSubjectName = subject.name !== undefined;
  const rawSubjectName = hasSubjectName ? boundedString(subject.name, 320) : "";
  const rawBirthDate = boundedString(subject.birthDate, 32);
  const rawTimePrecision = boundedString(subject.timePrecision, 32);
  const rawPlaceId = boundedString(subject.placeId, 64);
  const rawBirthTime =
    subject.birthTime === undefined ? undefined : boundedString(subject.birthTime, 16);
  const rawMarginMinutes = subject.marginMinutes;
  if (
    rawMarginMinutes !== undefined &&
    (typeof rawMarginMinutes !== "number" || !Number.isSafeInteger(rawMarginMinutes))
  ) {
    throw refuse();
  }
  const rawClock = subject.clock;
  if (rawClock !== undefined && !CLOCK_CHOICES.includes(rawClock)) throw refuse();

  // One name is typed for yourself. It is stored in both places.
  if (rawRelation === "self" && hasSubjectName) throw refuse();
  // Contradictory time shapes are never produced by the form.
  if (rawTimePrecision === "unknown" && rawBirthTime !== undefined) throw refuse();
  if (rawTimePrecision !== "approximate" && rawMarginMinutes !== undefined) throw refuse();

  const wantsEmail = choices.delivery_email === true;
  const cleanedBuyerName = cleanName(rawBuyerName);
  const cleanedSubjectName = rawRelation === "self" ? cleanedBuyerName : cleanName(rawSubjectName);
  const phone = normalizePhone(rawPhone);
  const cleanedEmail = wantsEmail ? cleanEmail(buyer.email) : undefined;

  const replay: SubmissionReplay = {
    buyer: {
      name: cleanedBuyerName ?? rawBuyerName,
      phone: phone.ok ? phone.e164 : rawPhone,
      ...(cleanedEmail ? { email: cleanedEmail } : {}),
    },
    subject: {
      relation: rawRelation,
      name: cleanedSubjectName ?? (rawRelation === "self" ? rawBuyerName : rawSubjectName),
      birthDate: rawBirthDate,
      timePrecision: rawTimePrecision,
      ...(rawBirthTime === undefined ? {} : { birthTime: rawBirthTime }),
      ...(rawMarginMinutes === undefined ? {} : { marginMinutes: rawMarginMinutes }),
      place: {
        townId: rawPlaceId,
        clock: (rawClock as ClockChoice | undefined) ?? null,
      },
    },
    choices: choices as GuestDetails["choices"],
    hasSubjectName,
  };

  const problems: Partial<Record<DetailField, DetailProblem>> = {};
  const need = <T>(value: T | null, field: DetailField, problem: DetailProblem = "missing"): T => {
    if (value === null) problems[field] = problem;
    return value as T;
  };

  const relation = need(
    RELATIONS.includes(rawRelation as Relation) ? (rawRelation as Relation) : null,
    "relation",
  );
  const buyerName = need(cleanedBuyerName, "buyerName");
  const subjectName = relation === "self" ? buyerName : need(cleanedSubjectName, "subjectName");
  if (subjectName && !isPrintable(subjectName)) {
    problems[relation === "self" ? "buyerName" : "subjectName"] = "letters_unknown";
  }
  if (!phone.ok) problems.phone = phone.reason;

  const answer = checkBirth(subject, nowMs);
  if (!answer) {
    return {
      ref,
      language,
      noticeVersion,
      priceMinor: priceMinor as number | null,
      ...(offer === undefined ? {} : { offer }),
      replay,
      validation: { ok: false, error: refuse() },
    };
  }
  if (!answer.ok) Object.assign(problems, answer.problems);

  // An email that was typed and then not chosen is dropped here.
  const email = wantsEmail ? need(cleanedEmail ?? null, "email") : undefined;
  if (choices.data_processing !== true) problems.agreement = "missing";

  if (!answer.ok || Object.keys(problems).length > 0) {
    return {
      ref,
      language,
      noticeVersion,
      priceMinor: priceMinor as number | null,
      ...(offer === undefined ? {} : { offer }),
      replay,
      validation: { ok: false, error: new CheckoutError("invalid_details", { fields: problems }) },
    };
  }

  const { birthDate, birthTime, precision, marginMinutes, place } = answer.birth;
  return {
    ref,
    language,
    noticeVersion,
    priceMinor: priceMinor as number | null,
    ...(offer === undefined ? {} : { offer }),
    replay,
    validation: {
      ok: true,
      details: {
        buyer: {
          name: buyerName,
          phone: (phone as { e164: string }).e164,
          ...(email === undefined ? {} : { email }),
        },
        subject: {
          relation,
          name: subjectName,
          birthDate,
          timePrecision: precision as TimePrecision,
          birthTime,
          ...(marginMinutes === null ? {} : { marginMinutes: marginMinutes as TimeMargin }),
          place,
        },
        choices: choices as GuestDetails["choices"],
      },
    },
  };
}
