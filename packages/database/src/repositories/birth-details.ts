/**
 * Birth details of one order: sealing, reading and correcting them. Only the engine and the head of
 * the customer's own report read them, through an identity that opens a profile by its ID and can do
 * nothing else.
 * See docs/phase-08/implementation-plan.md sections 9 and 10.
 */
import {
  AppError,
  EXACT_MARGIN_MINUTES,
  isRisingCertain,
  placedMoment,
  MAX_OFFSET_SECONDS,
  TERMINAL_JOB_STATUSES,
  TIME_PRECISIONS,
  canonicalJson,
  checkBirthDate,
  cleanName,
  isPrintable,
  defaultClock,
  isAuditCode,
  isBirthTime,
  isStoreError,
  isTimeMargin,
  keyedDigest,
  latestEndDate,
  parseBirthPlace,
  parseBirthSubject,
  placeAt,
  rowIdFrom,
  type BirthPlace,
  type BirthSubject,
  type BirthTown,
  type Clock,
  type ClockChoice,
  type FieldCipher,
  type TimePrecision,
} from "@arthaveda/core";
import { scopedStore } from "../access.ts";
import type { Row, RowData, RowOperation, RowStore } from "../store/port.ts";
import { auditRowId, createAuditRepository } from "./audit.ts";
import { revisionOf, rowToJob } from "./jobs.ts";
import { rowToOrder, type OrderRecord } from "./orders.ts";
import { emptyAnswerOps, savedAnswerRows } from "./provider-calls.ts";
import { latestReportJob, nextReportJobOp, replaceReportOps } from "./reports.ts";
import { lostRace, unchanged, update } from "./row-ops.ts";

const TABLE = "birth_profiles";
/** No clock was ever this far from the usual time of its place and from the Sun. */
const FAR_OFFSET_SECONDS = 2 * 3600;

/** For digests of numbers and birth details, never the encryption key. */
export interface PersonalKeys {
  readonly cipher: FieldCipher;
  readonly lookupKey: Buffer;
}

/** The columns that hold birth details, sealed for this row only. */
export function sealedBirth(
  keys: PersonalKeys,
  rowId: string,
  customerId: string,
  details: {
    readonly subject: BirthSubject;
    readonly place: BirthPlace;
    readonly precision: TimePrecision;
  },
): RowData {
  const subject = canonicalJson(details.subject);
  const place = canonicalJson(details.place);
  const seal = (column: string, text: string) =>
    keys.cipher.seal({ table: TABLE, rowId, column }, text);
  return {
    subjectSealed: seal("subjectSealed", subject),
    placeSealed: seal("placeSealed", place),
    timePrecision: details.precision,
    // With the customer ID, equal birth details in two orders do not look equal.
    inputHash: keyedDigest(
      keys.lookupKey,
      "birth",
      canonicalJson([customerId, subject, place, details.precision]),
    ),
  };
}

/** Every value about a person, and every digest made from one. */
export const emptiedBirth = (nowIso: string): RowData => ({
  // Required columns, so they get a value that says nothing.
  relation: "other",
  timePrecision: "unknown",
  subjectSealed: null,
  placeSealed: null,
  inputHash: null,
  timezoneId: null,
  utcOffsetMinutes: null,
  isActive: false,
  retainUntil: null,
  erasedAt: nowIso,
});

export interface BirthDetails {
  readonly subject: BirthSubject;
  /** Null: an older order with a typed place. */
  readonly place: BirthPlace | null;
  readonly precision: TimePrecision;
}

const missing = () => new AppError("not_found", "No birth details", "details_missing");
const unreadable = () => new AppError("invalid", "Unreadable details", "details_unreadable");

function openBirth(cipher: FieldCipher, row: Row): BirthDetails {
  const { subjectSealed, placeSealed } = row;
  if (typeof subjectSealed !== "string" || typeof placeSealed !== "string") throw missing();
  const open = (column: string, value: string) => {
    try {
      return cipher.open({ table: TABLE, rowId: row.$id, column }, value);
    } catch {
      throw unreadable();
    }
  };
  const precision = row.timePrecision as TimePrecision;
  if (!TIME_PRECISIONS.includes(precision)) throw unreadable();
  return {
    precision,
    subject: parseBirthSubject(open("subjectSealed", subjectSealed), precision),
    place: parseBirthPlace(open("placeSealed", placeSealed)),
  };
}

async function profileOf(store: RowStore, order: OrderRecord): Promise<Row> {
  if (!order.birthProfileId || !order.customerId) throw missing();
  const row = await store.get(TABLE, order.birthProfileId);
  if (!row || typeof row.erasedAt === "string" || row.isActive === false) throw missing();
  // An order that points to somebody else's details is damaged. Nothing of them is opened.
  if (row.customerId !== order.customerId) throw unreadable();
  return row;
}

/** What a calculation needs. The name is dropped here and goes no further. */
export async function readBirthOf(
  deps: { readonly store: RowStore; readonly cipher: FieldCipher },
  order: OrderRecord,
): Promise<{
  readonly birth: Omit<BirthSubject, "name">;
  readonly place: BirthPlace | null;
  readonly precision: TimePrecision;
}> {
  const { subject, place, precision } = openBirth(deps.cipher, await profileOf(deps.store, order));
  const { birthDate, birthTime, marginMinutes } = subject;
  return { birth: { birthDate, birthTime, marginMinutes }, place, precision };
}

/** Only what changes. A town comes from our list, never from a browser. */
export interface BirthChange {
  readonly name?: string;
  readonly birthDate?: string;
  readonly precision?: "exact" | "approximate";
  readonly birthTime?: string;
  readonly marginMinutes?: number;
  readonly town?: BirthTown;
  readonly clock?: ClockChoice;
  /** Chosen by a person who looked it up. */
  readonly offsetSeconds?: number;
}

/** Saving it with another rising sign one minute away would only hold the order again. */
function mustHaveOneRisingSign(subject: BirthSubject, place: BirthPlace): void {
  const { birthDate, birthTime, marginMinutes } = subject;
  const { latitude, longitude, offsetSeconds } = place;
  if (birthTime === null || offsetSeconds === null) return;
  const moment = placedMoment({ birthDate, birthTime }, { latitude, longitude, offsetSeconds });
  if (isRisingCertain(moment, marginMinutes ?? EXACT_MARGIN_MINUTES)) return;
  const detail = marginMinutes === null ? "rising_sign_on_border" : "birth_time_needed";
  throw new AppError("invalid", "The correction is refused", detail);
}

function changed(old: BirthDetails, change: BirthChange, nowMs: number) {
  const refuse = (detail: string) => new AppError("invalid", "The correction is refused", detail);
  const precision = change.precision ?? old.precision;
  if (precision === "unknown") throw refuse("birth_time_needed");
  const subject = {
    name: change.name ?? old.subject.name,
    birthDate: change.birthDate ?? old.subject.birthDate,
    birthTime: change.birthTime ?? old.subject.birthTime,
    marginMinutes:
      precision === "exact" ? null : (change.marginMinutes ?? old.subject.marginMinutes),
  };
  if (cleanName(subject.name) !== subject.name) throw refuse("name");
  // Otherwise the new report would only stop at its PDF.
  if (!isPrintable(subject.name)) throw refuse("letters_unknown");
  if (checkBirthDate(subject.birthDate, nowMs) !== "ok") throw refuse("birth_date");
  if (!isBirthTime(subject.birthTime)) throw refuse("birth_time_needed");
  if (precision === "approximate" && !isTimeMargin(subject.marginMinutes)) throw refuse("margin");
  const town = change.town ?? old.place;
  if (!town) throw refuse("place_missing");
  const { townId, name, district, state, country, near } = town;
  const { latitude, longitude, zone, townsVersion } = town;
  const found = placeAt(
    { townId, name, district, state, country, near, latitude, longitude, zone, townsVersion },
    { ...subject, clock: change.clock ?? null },
  );
  const { offsetSeconds } = change;
  if (offsetSeconds !== undefined) {
    if (!Number.isInteger(offsetSeconds) || Math.abs(offsetSeconds) > MAX_OFFSET_SECONDS) {
      throw refuse("offset");
    }
    // A person may know better than the records, also about a time they say never existed.
    const base = found.kind === "found" ? found : placeAt(town, { ...subject, birthTime: null });
    if (base.kind !== "found") throw refuse("offset");
    // Minutes typed instead of seconds, or a wrong sign, would move the whole chart by hours.
    const sunTime = town.longitude * 240;
    const isNear = [base.place.offsetSeconds ?? sunTime, sunTime].some(
      (usual) => Math.abs(offsetSeconds - usual) <= FAR_OFFSET_SECONDS,
    );
    if (!isNear) throw refuse("offset_far");
    const place = { ...base.place, offsetSeconds, offsetStatus: "confirmed" as const };
    mustHaveOneRisingSign(subject as BirthSubject, place);
    return { subject: subject as BirthSubject, place, precision };
  }
  if (found.kind !== "found") throw refuse(found.kind === "twice" ? "clock_twice" : "clock_never");
  // Saving it like this would only hold the order again.
  if (found.place.offsetStatus !== "sure") throw refuse("offset_unsure");
  mustHaveOneRisingSign(subject as BirthSubject, found.place);
  return { subject: subject as BirthSubject, place: found.place, precision };
}

/**
 * A person corrects the details of an order that is not finished. The new details are a new
 * revision, so no saved answer fits them. The old ones are emptied in the same transaction. A
 * report that was already made is replaced by a new one, with its own job.
 */
export async function correctBirthDetails(
  deps: { readonly store: RowStore; readonly keys: PersonalKeys; readonly clock?: Clock },
  input: {
    readonly orderId: string;
    readonly actorId: string;
    /** A short code, such as `customer_corrected_time`. Never free text. */
    readonly reason: string;
    readonly requestId: string;
    readonly change: BirthChange;
  },
): Promise<{ readonly birthProfileId: string; readonly revision: number }> {
  const { store, keys } = deps;
  const clock = deps.clock ?? defaultClock;
  if (!isAuditCode(input.reason) || input.reason.length < 3) {
    throw new AppError("invalid", "A correction needs a reason code");
  }
  const orderRow = await store.get("orders", input.orderId);
  if (!orderRow) throw new AppError("not_found", "Order missing");
  const order = rowToOrder(orderRow);
  const jobRow = await latestReportJob(store, order.$id);
  if (!jobRow) throw new AppError("not_found", "Job missing");
  const job = rowToJob(jobRow);
  const nowIso = clock.nowIso();
  const isOver = Date.parse(nowIso) >= Date.parse(latestEndDate(order.placedAt));
  const pairs: Record<string, readonly string[]> = {
    queued: ["queued"],
    review_hold: ["review_hold"],
    // Between two attempts, or until there is money again.
    retry_wait: ["processing"],
    // Its report waits for a person, for its PDF or for its delivery.
    succeeded: ["review_hold", "report_ready", "delivery_pending"],
  };
  const isMade = job.status === "succeeded" && pairs.succeeded!.includes(order.status);
  if (isOver || (TERMINAL_JOB_STATUSES.has(job.status) && !isMade)) {
    throw new AppError("invalid_transition", "This order can no longer be corrected", "too_late");
  }
  if (!pairs[job.status]?.includes(order.status)) {
    throw new AppError("invalid_transition", "The order is being worked on", "in_progress");
  }
  if (job.pendingOperation !== undefined) {
    throw new AppError("invalid_transition", "Settle the unknown call first", "call_open");
  }
  const old = await profileOf(store, order);
  const details = changed(openBirth(keys.cipher, old), input.change, clock.nowMs());
  const groupId = String(old.profileGroupId);
  const revision = Number(old.revision) + 1;
  // Fixed by the revision, so two corrections at the same moment cannot both be saved.
  const birthProfileId = rowIdFrom("bpr_", `${groupId}:${revision}`);
  const sealed = sealedBirth(keys, birthProfileId, String(old.customerId), details);
  const answers = await savedAnswerRows(store, order.$id);
  const isWaiting = ["review_hold", "report_ready", "delivery_pending"].includes(order.status);
  const audit = createAuditRepository({ store, clock });
  const ops: RowOperation[] = [
    unchanged("orders", orderRow),
    update("orders", order.$id, {
      birthProfileId,
      ...(isWaiting ? { status: "queued", failureCode: null } : {}),
      ...(isMade ? { currentReportId: null } : {}),
    }),
    ...(isMade
      ? [
          ...(await replaceReportOps(store, order, revisionOf(job), nowIso)),
          nextReportJobOp(order.$id, revisionOf(job) + 1, nowIso),
        ]
      : [
          unchanged("jobs", jobRow),
          update("jobs", job.$id, {
            ...(job.status === "review_hold" ? { status: "queued" } : {}),
            attempt: 0,
            leaseOwner: null,
            nextActionAt: nowIso,
            // What was already done belongs to the old details.
            stage: "start",
            checkpointJson: null,
          }),
        ]),
    {
      kind: "create",
      table: TABLE,
      rowId: birthProfileId,
      data: {
        customerId: String(old.customerId),
        profileGroupId: groupId,
        revision,
        relation: String(old.relation),
        ...sealed,
        isSaved: old.isSaved === true,
        isActive: true,
        retainUntil: (old.retainUntil as string | null) ?? latestEndDate(order.placedAt),
      },
    },
    update(TABLE, old.$id, emptiedBirth(nowIso)),
    ...emptyAnswerOps(answers),
    audit.appendOp(
      {
        actorType: "admin",
        actorId: input.actorId,
        actionCode: "order.birth_corrected",
        resourceType: "order",
        resourceId: order.$id,
        outcome: "success",
        requestId: input.requestId,
        detail: { reason: input.reason, revision, answers: answers.length },
      },
      auditRowId(input.actorId, "order.birth_corrected", `${order.$id}:${revision}`),
    ),
  ];
  try {
    await store.commit(ops);
  } catch (error) {
    if (lostRace(error)) throw new AppError("stale", "The order changed. Look at it again");
    if (!isStoreError(error) || error.code !== "unknown_outcome") throw error;
    const now = await store.get("orders", order.$id);
    // Somebody else's correction would have the same ID, but not the same details.
    const saved = await store.get(TABLE, birthProfileId);
    if (now?.birthProfileId !== birthProfileId || saved?.inputHash !== sealed.inputHash) {
      throw new AppError("unknown_outcome", "The correction could not be confirmed");
    }
  }
  return { birthProfileId, revision };
}

/** For the head of a report, on the customer's own page: whose chart it is. */
export async function readBirthForReport(
  deps: { readonly store: RowStore; readonly keys: PersonalKeys },
  order: OrderRecord,
): Promise<{
  readonly name: string;
  readonly birthDate: string;
  readonly birthTime: string | null;
  readonly marginMinutes: number | null;
  readonly place: string | null;
}> {
  const row = await profileOf(scopedStore(deps.store, "birth_reader"), order);
  const { subject, place } = openBirth(deps.keys.cipher, row);
  return { ...subject, place: place && `${place.name}, ${place.state}` };
}
