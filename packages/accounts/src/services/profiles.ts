/**
 * Self profile reuse from eligible linked completed orders (Phase 15 section 3).
 *
 * Listing inspects unencrypted metadata only and never decrypts birth details. Selecting verifies
 * session, opaque handle binding, active link, completed/retained order, non-erased guest record,
 * unambiguous reuse consent under an approved notice, and active self profile revision both before
 * opening the encrypted fields and again immediately before returning the editable prefill copy.
 * Contact details, agreements, coordinates, offsets and internal IDs are never returned.
 */
import { orderFormPage } from "@arthaveda/checkout";
import type { TimeMarginName, TimePrecisionName, TownMatch } from "@arthaveda/checkout/contract";
import {
  TIME_MARGINS,
  TIME_PRECISIONS,
  checkBirthDate,
  cleanName,
  isBirthTime,
  isPlainObject,
  isPrintable,
  isTimeMargin,
  isValidRowId,
  noticeOf,
  openText,
  parseBirthPlace,
  parseBirthSubject,
  personalEndDate,
  sealText,
  type AttemptLimit,
  type BirthPlace,
  type BirthSubject,
  type TimePrecision,
} from "@arthaveda/core";
import {
  MAX_QUERY_LIMIT,
  accountOrderId,
  attemptCounter,
  linkedOrders,
  rowToOrder,
  scopedStore,
  takeAttempts,
  type OrderRecord,
  type Row,
  type RowStore,
} from "@arthaveda/database";
import type {
  ProfileCorrection,
  ProfileSelectBody,
  ReusableProfileOption,
  ReusableProfilePrefill,
  ReusableProfilesList,
} from "../contract.ts";
import { AccountError } from "../errors.ts";
import {
  accountKey,
  accountStore,
  limitTag,
  nowMs,
  signinStore,
  type AccountRuntime,
  type OrderConsentPurpose,
  type OrderConsentReader,
  type OrderConsentRow,
} from "../runtime.ts";
import { requireSession, sessionOf } from "./access.ts";

/** Short-lived selection handle lifetime (10 minutes). */
export const PROFILE_SELECTION_SECONDS = 10 * 60;

/** Bounded explicit profile list/select reads per signed-in account. */
export const PROFILE_READ_LIMIT: AttemptLimit = Object.freeze({
  max: 60,
  windowSeconds: 60 * 60,
});

const SELECTION_KEY_LABEL = "profile-selection";
const CONSENT_PURPOSES: readonly OrderConsentPurpose[] = ["profile_saving", "data_processing"];

/** Read consent evidence only through the order-scoped reader. */
export function createOrderConsentReader(store: RowStore): OrderConsentReader {
  return async (
    orderId: string,
    purpose: OrderConsentPurpose,
  ): Promise<readonly OrderConsentRow[]> => {
    if (!isValidRowId(orderId) || !CONSENT_PURPOSES.includes(purpose)) {
      throw new AccountError("profile_unavailable");
    }
    const rows = await store.list("consents", {
      filters: [
        { field: "subjectType", op: "eq", value: "order" },
        { field: "subjectId", op: "eq", value: orderId },
        { field: "purpose", op: "eq", value: purpose },
      ],
      limit: MAX_QUERY_LIMIT,
    });
    return rows.map((row) => ({
      subjectType: String(row.subjectType),
      subjectId: String(row.subjectId),
      purpose: String(row.purpose),
      decision: String(row.decision),
      noticeVersion: String(row.noticeVersion),
      languageCode: String(row.languageCode),
      decidedAt: String(row.decidedAt),
    }));
  };
}

/**
 * Older "future account" notices (`order-notice.v1`, `order-notice.hi.v1`, or `v0`) never grant
 * self-profile reuse. A notice counts only when it is an `order-notice` v2+, matches the row's
 * language, and is explicitly listed as covering reuse.
 */
export function isNoticeCoveringReuse(
  noticeVersion: string,
  languageCode: string,
  allowedVersions: ReadonlySet<string>,
): boolean {
  if (!allowedVersions.has(noticeVersion)) return false;
  const parsed = noticeOf(noticeVersion);
  if (!parsed || parsed.key !== "order-notice" || parsed.version < 2) return false;
  return parsed.language === languageCode;
}

interface SelectionPayload {
  readonly v: 1;
  readonly a: string;
  readonly s: string;
  readonly o: string;
  readonly p: string;
  readonly r: number;
  readonly exp: number;
}

function sealSelection(
  runtime: AccountRuntime,
  sessionId: string,
  payload: Omit<SelectionPayload, "v">,
): string {
  const full: SelectionPayload = { v: 1, ...payload };
  return sealText(accountKey(runtime, SELECTION_KEY_LABEL), sessionId, JSON.stringify(full));
}

function openSelection(
  runtime: AccountRuntime,
  sessionId: string,
  accountId: string,
  token: string,
  currentMs: number,
): SelectionPayload | null {
  const text = openText(accountKey(runtime, SELECTION_KEY_LABEL), sessionId, token);
  if (text === null) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isPlainObject(raw)) return null;
  const { v, a, s, o, p, r, exp } = raw;
  const valid =
    v === 1 &&
    a === accountId &&
    s === sessionId &&
    typeof o === "string" &&
    isValidRowId(o) &&
    typeof p === "string" &&
    isValidRowId(p) &&
    typeof r === "number" &&
    Number.isSafeInteger(r) &&
    r >= 1 &&
    typeof exp === "number" &&
    Number.isFinite(exp) &&
    exp > currentMs;
  return valid ? (raw as unknown as SelectionPayload) : null;
}

function isRetainedAt(iso: unknown, currentMs: number): boolean {
  if (typeof iso !== "string") return true;
  const at = Date.parse(iso);
  return Number.isFinite(at) && at > currentMs;
}

function isDecidedInPast(iso: string, currentMs: number): boolean {
  const at = Date.parse(iso);
  return Number.isFinite(at) && at <= currentMs;
}

async function hasUnambiguousReuseConsent(
  readConsents: OrderConsentReader,
  orderId: string,
  allowedVersions: ReadonlySet<string>,
  currentMs: number,
): Promise<boolean> {
  if (allowedVersions.size === 0) return false;
  const [saving, processing] = await Promise.all([
    readConsents(orderId, "profile_saving"),
    readConsents(orderId, "data_processing"),
  ]);
  const scoped = (rows: readonly OrderConsentRow[], purpose: OrderConsentPurpose) =>
    rows.every(
      (r) => r.subjectType === "order" && r.subjectId === orderId && r.purpose === purpose,
    );
  if (!scoped(saving, "profile_saving") || !scoped(processing, "data_processing")) return false;
  // Require an unambiguous grant and zero denials or withdrawals for both purposes.
  if (saving.length === 0 || processing.length === 0) return false;
  if (saving.some((r) => r.decision !== "granted")) return false;
  if (processing.some((r) => r.decision !== "granted")) return false;
  if (processing.some((r) => !isDecidedInPast(r.decidedAt, currentMs))) return false;
  return saving.every(
    (r) =>
      isDecidedInPast(r.decidedAt, currentMs) &&
      isNoticeCoveringReuse(r.noticeVersion, r.languageCode, allowedVersions),
  );
}

interface VerifiedSource {
  readonly order: OrderRecord;
  readonly profile: Row;
  readonly revision: number;
}

async function verifyEligibleOrder(
  runtime: AccountRuntime,
  accountId: string,
  orderId: string,
  readConsents: OrderConsentReader,
  allowedVersions: ReadonlySet<string>,
  expected?: { readonly profileId: string; readonly revision: number },
): Promise<VerifiedSource | null> {
  if (!isValidRowId(orderId)) return null;
  const store = accountStore(runtime);
  const birthStore = scopedStore(runtime.checkout.store, "birth_reader");
  const currentMs = nowMs(runtime);

  const link = await store.get("account_orders", accountOrderId(orderId));
  if (
    !link ||
    link.status !== "linked" ||
    link.accountId !== accountId ||
    link.orderId !== orderId
  ) {
    return null;
  }
  const orderRow = await store.get("orders", orderId);
  if (!orderRow) return null;
  const order = rowToOrder(orderRow);
  if (
    order.status !== "completed" ||
    !order.closedAt ||
    !order.customerId ||
    !order.birthProfileId
  ) {
    return null;
  }
  if (expected && order.birthProfileId !== expected.profileId) return null;
  if (currentMs >= Date.parse(personalEndDate(order.closedAt, order.placedAt))) return null;

  const [guest, profile, consented] = await Promise.all([
    store.get("customers", order.customerId),
    birthStore.get("birth_profiles", order.birthProfileId),
    hasUnambiguousReuseConsent(readConsents, order.$id, allowedVersions, currentMs),
  ]);
  if (!consented) return null;
  if (!guest || guest.status !== "provisional" || !isRetainedAt(guest.retainUntil, currentMs)) {
    return null;
  }
  if (
    !profile ||
    typeof profile.erasedAt === "string" ||
    profile.isActive !== true ||
    profile.customerId !== order.customerId ||
    profile.relation !== "self" ||
    !isRetainedAt(profile.retainUntil, currentMs)
  ) {
    return null;
  }
  const revision = Number(profile.revision);
  if (!Number.isSafeInteger(revision) || revision < 1) return null;
  if (expected && revision !== expected.revision) return null;
  if (typeof profile.subjectSealed !== "string" || typeof profile.placeSealed !== "string") {
    return null;
  }
  return { order, profile, revision };
}

function openSealedBirth(
  runtime: AccountRuntime,
  profile: Row,
): {
  readonly subject: BirthSubject;
  readonly place: BirthPlace | null;
  readonly precision: TimePrecision;
} | null {
  const { subjectSealed, placeSealed } = profile;
  if (typeof subjectSealed !== "string" || typeof placeSealed !== "string") return null;
  const precision = profile.timePrecision as TimePrecision;
  if (!TIME_PRECISIONS.includes(precision)) return null;
  const open = (column: string, value: string) =>
    runtime.checkout.keys.cipher.open(
      { table: "birth_profiles", rowId: profile.$id, column },
      value,
    );
  try {
    return {
      precision,
      subject: parseBirthSubject(open("subjectSealed", subjectSealed), precision),
      place: parseBirthPlace(open("placeSealed", placeSealed)),
    };
  } catch {
    return null;
  }
}

async function takeProfileLimit(runtime: AccountRuntime, accountId: string): Promise<void> {
  const counter = attemptCounter({
    prefix: "prf",
    metric: "profile_reads",
    name: "accountHour",
    subject: limitTag(runtime, `profile:${accountId}`),
    limit: PROFILE_READ_LIMIT,
    nowMs: nowMs(runtime),
  });
  const taken = await takeAttempts(signinStore(runtime), [counter], () => nowMs(runtime));
  if (!taken.ok) throw new AccountError("busy", taken.retryAfter);
}

async function allowedTimeOptions(
  runtime: AccountRuntime,
  headers: Headers,
  productSlug: string | undefined,
): Promise<{
  readonly precisions: readonly TimePrecisionName[];
  readonly margins: readonly TimeMarginName[];
}> {
  if (productSlug) {
    const page = await orderFormPage(headers, productSlug, runtime.checkout);
    if (page.ok) return page.data.time;
  }
  return { precisions: ["exact", "approximate"], margins: TIME_MARGINS };
}

function requireConsentReader(runtime: AccountRuntime): OrderConsentReader {
  if (!runtime.readOrderConsents) throw new AccountError("unavailable");
  return runtime.readOrderConsents;
}

export async function listReusableProfiles(
  runtime: AccountRuntime,
  headers: Headers,
): Promise<ReusableProfilesList> {
  const { access: session, account } = await requireSession(runtime, headers);
  const readConsents = requireConsentReader(runtime);
  await takeProfileLimit(runtime, account.$id);

  const allowedVersions = new Set(runtime.reuseNoticeVersions ?? []);
  if (allowedVersions.size === 0) return { profiles: [] };

  const links = await linkedOrders(accountStore(runtime), account.$id);
  const currentMs = nowMs(runtime);
  const exp = currentMs + PROFILE_SELECTION_SECONDS * 1000;
  const eligible: {
    readonly placedAt: string;
    readonly orderNumber: string;
    readonly selection: string;
  }[] = [];

  for (const link of links) {
    if (typeof link.orderId !== "string") continue;
    const verified = await verifyEligibleOrder(
      runtime,
      account.$id,
      link.orderId,
      readConsents,
      allowedVersions,
    );
    if (!verified) continue;
    eligible.push({
      placedAt: new Date(verified.order.placedAt).toISOString(),
      orderNumber: verified.order.orderNumber,
      selection: sealSelection(runtime, session.$id, {
        a: account.$id,
        s: session.$id,
        o: verified.order.$id,
        p: verified.profile.$id,
        r: verified.revision,
        exp,
      }),
    });
  }

  // Recheck session before returning any handles.
  const still = await sessionOf(runtime, headers);
  if (still?.access.$id !== session.$id || still.account.$id !== account.$id) {
    throw new AccountError("signed_out");
  }

  eligible.sort(
    (a, b) => b.placedAt.localeCompare(a.placedAt) || b.orderNumber.localeCompare(a.orderNumber),
  );
  const profiles: ReusableProfileOption[] = eligible.map(
    ({ selection, orderNumber, placedAt }) => ({
      selection,
      orderNumber,
      placedAt,
    }),
  );
  return { profiles };
}

export async function selectReusableProfile(
  runtime: AccountRuntime,
  headers: Headers,
  body: ProfileSelectBody,
): Promise<ReusableProfilePrefill> {
  const { access: session, account } = await requireSession(runtime, headers);
  const readConsents = requireConsentReader(runtime);
  await takeProfileLimit(runtime, account.$id);

  const payload = openSelection(runtime, session.$id, account.$id, body.selection, nowMs(runtime));
  if (!payload) throw new AccountError("profile_unavailable");

  const allowedVersions = new Set(runtime.reuseNoticeVersions ?? []);
  const expected = { profileId: payload.p, revision: payload.r };
  const verified = await verifyEligibleOrder(
    runtime,
    account.$id,
    payload.o,
    readConsents,
    allowedVersions,
    expected,
  );
  if (!verified) throw new AccountError("profile_unavailable");

  const opened = openSealedBirth(runtime, verified.profile);
  if (!opened) throw new AccountError("profile_unavailable");

  const timeOptions = await allowedTimeOptions(runtime, headers, body.product);
  const town: TownMatch | null =
    opened.place?.townId && runtime.resolveTown ? runtime.resolveTown(opened.place.townId) : null;

  const needsCorrection: ProfileCorrection[] = [];
  if (cleanName(opened.subject.name) === null || !isPrintable(opened.subject.name)) {
    needsCorrection.push("buyerName");
  }
  const currentMs = nowMs(runtime);
  if (checkBirthDate(opened.subject.birthDate, currentMs) !== "ok") {
    needsCorrection.push("birthDate");
  }
  const supportedPrecision =
    opened.precision !== "unknown" && timeOptions.precisions.includes(opened.precision);
  if (!supportedPrecision) {
    needsCorrection.push("timePrecision");
  }
  const validTime = opened.precision !== "unknown" && isBirthTime(opened.subject.birthTime);
  if (opened.precision !== "unknown" && !validTime) {
    needsCorrection.push("birthTime");
  }
  const supportedMargin =
    opened.precision === "approximate" &&
    isTimeMargin(opened.subject.marginMinutes) &&
    timeOptions.margins.includes(opened.subject.marginMinutes);
  if (supportedPrecision && opened.precision === "approximate" && !supportedMargin) {
    needsCorrection.push("timeMargin");
  }
  if (!town) {
    needsCorrection.push("place");
  }

  // Recheck session, expiry, link, order, guest status, retention, consent and revision.
  if (payload.exp <= nowMs(runtime)) throw new AccountError("profile_unavailable");
  const stillSession = await sessionOf(runtime, headers);
  if (stillSession?.access.$id !== session.$id || stillSession.account.$id !== account.$id) {
    throw new AccountError("signed_out");
  }
  const stillEligible = await verifyEligibleOrder(
    runtime,
    account.$id,
    payload.o,
    readConsents,
    allowedVersions,
    expected,
  );
  if (!stillEligible) throw new AccountError("profile_unavailable");

  return {
    relation: "self",
    name: opened.subject.name,
    birthDate: opened.subject.birthDate,
    timePrecision: opened.precision,
    ...(validTime && opened.subject.birthTime ? { birthTime: opened.subject.birthTime } : {}),
    ...(supportedMargin && opened.subject.marginMinutes !== null
      ? { marginMinutes: opened.subject.marginMinutes }
      : {}),
    town,
    needsCorrection,
  };
}
