/** Places one guest order. The number typed is saved and never searched. */
import {
  CHECKOUT_SECONDS,
  GUEST_ACCESS_SECONDS,
  ORDER_LIMITS,
  addSecondsIso,
  canonicalJson,
  keyedDigest,
  networkOf,
  rowIdFrom,
  type FormDisplayModel,
  type Relation,
  type TimeMargin,
} from "@arthaveda/core";
import {
  notifyReports,
  attemptCounter,
  buildGuestRows,
  createConfiguredOrders,
  guestRowIds,
  guestTokenRow,
  takeAttempts,
  type OrderRecord,
} from "@arthaveda/database";
import type { SubmitResult } from "../contract.ts";
import { readCheckoutCookie, type CheckoutCookie } from "../cookies.ts";
import { CheckoutError } from "../errors.ts";
import type { Submission } from "../input.ts";
import {
  checkoutSecrets,
  checkoutStore,
  limitTag,
  tokenPepper,
  type CheckoutRuntime,
} from "../runtime.ts";
import { stateOf } from "./access.ts";
import { resolveConsistentOffer, shownPrice } from "./offer.ts";
import { stageOf } from "./view-order.ts";

/** Actions on the order page. Viewing is not counted. */
const MAX_ACTIONS = 100;

function counters(runtime: CheckoutRuntime) {
  const address = limitTag(runtime, networkOf(runtime.clientAddress));
  const counter = (name: keyof typeof ORDER_LIMITS, subject: string) =>
    attemptCounter({
      prefix: "ord",
      metric: "guest_orders",
      name,
      subject,
      limit: ORDER_LIMITS[name],
      nowMs: runtime.clock.nowMs(),
    });
  return [
    counter("addressHour", address),
    counter("addressDay", address),
    counter("everyoneHour", "all"),
    counter("everyoneDay", "all"),
  ];
}

/** Without what we made of the choice, which can change with a new version of our data. */
export function whatWasChosen({ subject, ...details }: Submission["replay"]) {
  const { relation, name, birthDate, timePrecision, birthTime, marginMinutes, place } = subject;
  return {
    buyer: details.buyer,
    subject: {
      relation,
      name,
      birthDate,
      timePrecision,
      ...(birthTime === undefined ? {} : { birthTime }),
      ...(marginMinutes === undefined ? {} : { marginMinutes }),
      place: { townId: place.townId, clock: place.clock },
    },
    choices: details.choices,
  };
}

/** Keyed digest for legacy v1 orders, preserved for replay of existing orders only. */
function legacyRequestDigest(requestKey: Buffer, productId: string, submission: Submission) {
  return keyedDigest(
    requestKey,
    "request",
    canonicalJson({
      productId,
      language: submission.language,
      ...whatWasChosen(submission.replay),
    }),
  );
}

/** Versioned keyed digest covering the reviewed fingerprint, price, notice, choices and answers. */
function submissionRequestDigest(
  requestKey: Buffer,
  productId: string,
  noticeLanguage: string,
  submission: Submission,
) {
  return keyedDigest(
    requestKey,
    "request-v2",
    canonicalJson({
      v: 2,
      productId,
      language: submission.language,
      offer: submission.offer ?? "",
      priceMinor: submission.priceMinor,
      noticeVersion: submission.noticeVersion,
      noticeLanguage,
      ...whatWasChosen(submission.replay),
    }),
  );
}

function assertMatchesForm(
  model: FormDisplayModel,
  emailOffered: boolean,
  submission: Submission,
): void {
  const { subject, choices, hasSubjectName } = submission.replay;
  if (
    ["order-notice.v2", "order-notice.hi.v2"].includes(submission.noticeVersion) &&
    subject.relation !== "self" &&
    choices.profile_saving
  )
    throw new CheckoutError("invalid_request");
  const fieldKeys = new Set(model.fields.map((field) => field.key));

  if (!model.relations.includes(subject.relation as Relation)) {
    throw new CheckoutError("invalid_request");
  }
  if ((subject.relation === "self" || !fieldKeys.has("subject_name")) && hasSubjectName) {
    throw new CheckoutError("invalid_request");
  }
  if (!model.precisions.some((offered) => offered === subject.timePrecision)) {
    throw new CheckoutError("invalid_request");
  }
  if (subject.timePrecision === "approximate") {
    if (
      subject.marginMinutes === undefined ||
      !model.margins.some((offered) => offered === (subject.marginMinutes as TimeMargin))
    ) {
      throw new CheckoutError("invalid_request");
    }
  } else if (subject.marginMinutes !== undefined) {
    throw new CheckoutError("invalid_request");
  }
  // A choice that was not offered gets no record, and no email is kept without the offer.
  if (emailOffered !== (choices.delivery_email !== undefined)) {
    throw new CheckoutError("invalid_request");
  }
}

export async function placeOrder(
  runtime: CheckoutRuntime,
  headers: Headers,
  submission: Submission,
): Promise<SubmitResult> {
  const { ref, language } = submission;
  const cookie: CheckoutCookie | null = readCheckoutCookie(runtime, headers, ref);
  if (!cookie) throw new CheckoutError("checkout_expired");

  if (cookie.basic && cookie.offer && !submission.offer)
    submission = { ...submission, offer: cookie.offer };
  const store = checkoutStore(runtime);
  const secrets = checkoutSecrets(cookie.secret);
  const { orderId, customerId, birthProfileId } = guestRowIds(secrets.orderKey);
  const isLegacyReplay = cookie.version !== 2 && submission.offer === undefined;
  const requestDigest = isLegacyReplay
    ? legacyRequestDigest(secrets.requestKey, cookie.productId, submission)
    : submissionRequestDigest(
        secrets.requestKey,
        cookie.productId,
        cookie.noticeLanguage ?? "",
        submission,
      );
  const request = {
    idempotencyKey: secrets.orderKey,
    productId: cookie.productId,
    languageCode: language,
    // Its key exists only in this browser's cookie, so the stored digest cannot be guessed at.
    requestDigest,
  };
  const lookup = createConfiguredOrders({
    store,
    clock: runtime.clock,
    idSource: runtime.ids,
  });
  const answer = (order: OrderRecord): SubmitResult => ({
    ref,
    orderNumber: order.orderNumber,
    status: stageOf(order.status),
  });

  // A repeat of a saved order comes first: it needs no limit, time, town data or current settings.
  // Once access has ended, the cookie proves nothing more here than on the order page.
  if ((await stateOf(runtime, cookie)) === "closed") throw new CheckoutError("order_unavailable");
  const saved = await lookup.existing(request);
  if (saved) return answer(saved.order);

  if (runtime.clock.nowMs() - cookie.startedAt >= CHECKOUT_SECONDS * 1000) {
    throw new CheckoutError("checkout_expired");
  }
  // An old unsent form without a bound offer must reload for fresh review.
  if (cookie.version !== 2 || !submission.offer || !cookie.noticeLanguage) {
    throw new CheckoutError("offer_changed");
  }
  if (cookie.basic && cookie.noticeVersion !== submission.noticeVersion)
    throw new CheckoutError("notice_changed");
  if (
    cookie.offer !== submission.offer ||
    cookie.language !== language ||
    cookie.noticeVersion !== submission.noticeVersion
  ) {
    throw new CheckoutError("offer_changed");
  }

  // Resolve offer and notice against one verified activation, reusing the exact resolved pins.
  const resolved = await resolveConsistentOffer(runtime, {
    productId: cookie.productId,
    languageCode: language,
    noticeLanguage: cookie.noticeLanguage,
    noticeVersion: submission.noticeVersion,
  });
  // The same reading that the order is made from, so no other price or version can come between.
  if (shownPrice(resolved.version) !== submission.priceMinor) {
    throw new CheckoutError("price_changed");
  }
  if (resolved.fingerprint !== submission.offer) {
    throw new CheckoutError("offer_changed");
  }

  // Before an attempt is counted: validate full birth details and form rules.
  if (!submission.validation.ok) throw submission.validation.error;
  assertMatchesForm(resolved.model, resolved.emailOffered, submission);
  const { details } = submission.validation;

  const orders = createConfiguredOrders({
    store,
    content: resolved.texts,
    reader: resolved.reader,
    clock: runtime.clock,
    idSource: runtime.ids,
  });
  const taken = await takeAttempts(store, counters(runtime), () => runtime.clock.nowMs());
  if (!taken.ok) {
    // The same order may have been saved by a second tap meanwhile.
    const winner = await orders.existing(request);
    if (winner) return answer(winner.order);
    throw new CheckoutError("busy", { retryAfter: taken.retryAfter });
  }

  const { order, replayed } = await orders.create({
    ...request,
    related: {
      customerId,
      birthProfileId,
      rows: (placedAt) => [
        ...buildGuestRows({
          orderKey: secrets.orderKey,
          details,
          languageCode: language,
          noticeVersion: resolved.notice.version,
          noticeLanguage: resolved.notice.language,
          placedAt,
          keys: runtime.keys,
        }),
        guestTokenRow({
          rowId: rowIdFrom("tok_", `${secrets.orderKey}:token`),
          rawToken: secrets.token,
          pepper: tokenPepper(runtime),
          orderId,
          maxUses: MAX_ACTIONS,
          expiresAt: addSecondsIso(placedAt, GUEST_ACCESS_SECONDS),
        }),
      ],
    },
  });
  if (!replayed) await notifyReports(runtime);
  return answer(order);
}
