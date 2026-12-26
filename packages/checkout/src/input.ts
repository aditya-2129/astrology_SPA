/** Strict request bodies. Unknown fields are refused, and nothing typed is ever repeated back. */
import {
  RELATIONS,
  cleanEmail,
  cleanName,
  isPrintable,
  isPlainObject,
  normalizePhone,
  type Relation,
} from "@arthaveda/core";
import type { GuestDetails } from "@arthaveda/database";
import { findTowns, townLabel } from "@arthaveda/places";
import { BIRTH_KEYS, OPTIONAL_BIRTH_KEYS, checkBirth, describeBirth } from "./birth.ts";
import { TRAP_FIELD, type DetailField, type DetailProblem, type PlacesResult } from "./contract.ts";
import { CheckoutError } from "./errors.ts";

export const REF = /^[0-9a-f]{32}$/;
const SLUG = /^[a-z0-9][a-z0-9-]{0,99}$/;
const LANGUAGE = /^[A-Za-z0-9-]{2,12}$/;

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

export const parseSlug = (value: unknown) => match(value, SLUG);
export const parseStart = (body: unknown) => parseSlug(fields(body, ["product"]).product);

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

export interface Submission {
  readonly ref: string;
  readonly language: string;
  readonly noticeVersion: string;
  readonly priceMinor: number | null;
  readonly details: GuestDetails;
}

export function parseSubmission(body: unknown, nowMs: number): Submission {
  const top = fields(
    body,
    ["ref", "language", "noticeVersion", "priceMinor", "buyer", "subject", "choices"],
    [TRAP_FIELD],
  );
  if (top[TRAP_FIELD] !== undefined && top[TRAP_FIELD] !== "") throw refuse();
  const ref = match(top.ref, REF);
  const language = match(top.language, LANGUAGE);
  const noticeVersion = match(top.noticeVersion, /^[a-z0-9.-]{1,64}$/);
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

  const problems: Partial<Record<DetailField, DetailProblem>> = {};
  const need = <T>(value: T | null, field: DetailField, problem: DetailProblem = "missing"): T => {
    if (value === null) problems[field] = problem;
    return value as T;
  };

  const relation = need(
    RELATIONS.includes(subject.relation as Relation) ? (subject.relation as Relation) : null,
    "relation",
  );
  const buyerName = need(cleanName(buyer.name), "buyerName");
  // One name is typed for yourself. It is stored in both places.
  if (relation === "self" && subject.name !== undefined) throw refuse();
  const subjectName =
    relation === "self" ? buyerName : need(cleanName(subject.name), "subjectName");
  if (subjectName && !isPrintable(subjectName)) {
    problems[relation === "self" ? "buyerName" : "subjectName"] = "letters_unknown";
  }

  const phone = normalizePhone(typeof buyer.phone === "string" ? buyer.phone : "");
  if (!phone.ok) problems.phone = phone.reason;

  const answer = checkBirth(subject, nowMs);
  if (!answer) throw refuse();
  if (!answer.ok) Object.assign(problems, answer.problems);

  // An email that was typed and then not chosen is dropped here.
  const wantsEmail = choices.delivery_email === true;
  const email = wantsEmail ? need(cleanEmail(buyer.email), "email") : undefined;
  if (choices.data_processing !== true) problems.agreement = "missing";

  if (!answer.ok || Object.keys(problems).length > 0) {
    throw new CheckoutError("invalid_details", { fields: problems });
  }
  const { birthDate, birthTime, precision, marginMinutes, place } = answer.birth;
  return {
    ref,
    language,
    noticeVersion,
    priceMinor: priceMinor as number | null,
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
        timePrecision: precision,
        birthTime,
        ...(marginMinutes === null ? {} : { marginMinutes }),
        place,
      },
      choices: choices as GuestDetails["choices"],
    },
  };
}
