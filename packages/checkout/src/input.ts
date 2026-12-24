/** Strict request bodies. Unknown fields are refused, and nothing typed is ever repeated back. */
import {
  RELATIONS,
  TIME_PRECISIONS,
  checkBirthDate,
  cleanEmail,
  cleanName,
  cleanPlace,
  isBirthTime,
  isPlainObject,
  normalizePhone,
  type Relation,
  type TimePrecision,
} from "@arthaveda/core";
import type { GuestDetails } from "@arthaveda/database";
import { TRAP_FIELD, type DetailField, type DetailProblem } from "./contract.ts";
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

export interface Submission {
  readonly ref: string;
  readonly language: string;
  readonly noticeVersion: string;
  readonly details: GuestDetails;
}

export function parseSubmission(body: unknown, nowMs: number): Submission {
  const top = fields(
    body,
    ["ref", "language", "noticeVersion", "buyer", "subject", "choices"],
    [TRAP_FIELD],
  );
  if (top[TRAP_FIELD] !== undefined && top[TRAP_FIELD] !== "") throw refuse();
  const ref = match(top.ref, REF);
  const language = match(top.language, LANGUAGE);
  const noticeVersion = match(top.noticeVersion, /^[a-z0-9.-]{1,64}$/);
  const buyer = fields(top.buyer, ["name", "phone"], ["email"]);
  const subject = fields(
    top.subject,
    ["relation", "birthDate", "timePrecision", "place"],
    ["name", "birthTime"],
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

  const phone = normalizePhone(typeof buyer.phone === "string" ? buyer.phone : "");
  if (!phone.ok) problems.phone = phone.reason;

  const date = checkBirthDate(subject.birthDate, nowMs);
  if (date !== "ok") problems.birthDate = date;

  const precision = need(
    TIME_PRECISIONS.includes(subject.timePrecision as TimePrecision)
      ? (subject.timePrecision as TimePrecision)
      : null,
    "timePrecision",
  );
  const hasTime = subject.birthTime !== undefined;
  // A time together with "I don't know it" contradicts itself. The form never sends it.
  if (precision === "unknown" && hasTime) throw refuse();
  if (precision !== "unknown" && !isBirthTime(subject.birthTime)) problems.birthTime = "missing";

  const place = need(cleanPlace(subject.place), "place");
  // An email that was typed and then not chosen is dropped here.
  const wantsEmail = choices.delivery_email === true;
  const email = wantsEmail ? need(cleanEmail(buyer.email), "email") : undefined;
  if (choices.data_processing !== true) problems.agreement = "missing";

  if (Object.keys(problems).length > 0) {
    throw new CheckoutError("invalid_details", { fields: problems });
  }
  return {
    ref,
    language,
    noticeVersion,
    details: {
      buyer: {
        name: buyerName,
        phone: (phone as { e164: string }).e164,
        ...(email === undefined ? {} : { email }),
      },
      subject: {
        relation,
        name: subjectName,
        birthDate: subject.birthDate as string,
        timePrecision: precision,
        ...(hasTime ? { birthTime: subject.birthTime as string } : {}),
        place,
      },
      choices: choices as GuestDetails["choices"],
    },
  };
}
