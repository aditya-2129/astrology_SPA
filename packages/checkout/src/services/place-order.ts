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
} from "@arthaveda/core";
import {
  attemptCounter,
  buildGuestRows,
  createConfigurationReader,
  createConfiguredOrders,
  guestRowIds,
  guestTokenRow,
  reportForNewOrder,
  takeAttempts,
  type ConfigurationReader,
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
import { shownNoticeStillPublished } from "./notices.ts";
import { contentOnce, offersEmail, shownPrice } from "./offer.ts";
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

/** One reading of the settings serves both the checks here and the order itself. */
function readOnce(reader: ConfigurationReader): ConfigurationReader {
  let answer: ReturnType<ConfigurationReader["forNewOrder"]> | undefined;
  return { ...reader, forNewOrder: (input) => (answer ??= reader.forNewOrder(input)) };
}

/** Without what we made of the choice, which can change with a new version of our data. */
export function whatWasChosen({ subject, ...details }: Submission["details"]) {
  const { townId, clock } = subject.place;
  return { ...details, subject: { ...subject, place: { townId, clock } } };
}

export async function placeOrder(
  runtime: CheckoutRuntime,
  headers: Headers,
  submission: Submission,
): Promise<SubmitResult> {
  const { ref, details, language } = submission;
  const cookie: CheckoutCookie | null = readCheckoutCookie(runtime, headers, ref);
  if (!cookie) throw new CheckoutError("checkout_expired");

  const store = checkoutStore(runtime);
  const reader = readOnce(createConfigurationReader({ store }));
  const content = contentOnce(runtime);
  const orders = createConfiguredOrders({
    store,
    content,
    reader,
    clock: runtime.clock,
    idSource: runtime.ids,
  });
  const secrets = checkoutSecrets(cookie.secret);
  const { orderId, customerId, birthProfileId } = guestRowIds(secrets.orderKey);
  const request = {
    idempotencyKey: secrets.orderKey,
    productId: cookie.productId,
    languageCode: language,
    // Its key exists only in this browser's cookie, so the stored digest cannot be guessed at.
    requestDigest: keyedDigest(
      secrets.requestKey,
      "request",
      canonicalJson({
        productId: cookie.productId,
        language,
        ...whatWasChosen(details),
      }),
    ),
  };
  const answer = (order: OrderRecord): SubmitResult => ({
    ref,
    orderNumber: order.orderNumber,
    status: stageOf(order.status),
  });

  // A repeat of a saved order comes first: it needs no limit, time or current settings.
  // Once access has ended, the cookie proves nothing more here than on the order page.
  if ((await stateOf(runtime, cookie)) === "closed") throw new CheckoutError("order_unavailable");
  const saved = await orders.existing(request);
  if (saved) return answer(saved.order);

  if (runtime.clock.nowMs() - cookie.startedAt >= CHECKOUT_SECONDS * 1000) {
    throw new CheckoutError("checkout_expired");
  }
  // The one the page showed, also when another language was chosen in another tab meanwhile.
  const notice = await shownNoticeStillPublished(
    runtime.store,
    "order-notice",
    submission.noticeVersion,
  );
  if (!notice) throw new CheckoutError("notice_changed");
  const { version, values } = await reader.forNewOrder(request);
  // The same reading that the order is made from, so no other price can come in between.
  if (shownPrice(version) !== submission.priceMinor) throw new CheckoutError("price_changed");
  // A choice that was not offered gets no record, and no email is kept without the offer.
  if (offersEmail(values) !== (details.choices.delivery_email !== undefined)) {
    throw new CheckoutError("invalid_request");
  }

  // Before an attempt is counted: this refusal is not the customer's doing.
  const { form } = await reportForNewOrder(content, version, language);
  // The form never offers another precision or margin than its definition.
  const { timePrecision, marginMinutes } = details.subject;
  const isAsked =
    form.precisions.some((offered) => offered === timePrecision) &&
    (marginMinutes === undefined || form.margins.some((offered) => offered === marginMinutes));
  if (!isAsked) throw new CheckoutError("invalid_request");

  const taken = await takeAttempts(store, counters(runtime), () => runtime.clock.nowMs());
  if (!taken.ok) {
    // The same order may have been saved by a second tap meanwhile.
    const winner = await orders.existing(request);
    if (winner) return answer(winner.order);
    throw new CheckoutError("busy", { retryAfter: taken.retryAfter });
  }

  const { order } = await orders.create({
    ...request,
    related: {
      customerId,
      birthProfileId,
      rows: (placedAt) => [
        ...buildGuestRows({
          orderKey: secrets.orderKey,
          details,
          languageCode: language,
          noticeVersion: notice.version,
          noticeLanguage: notice.language,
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
  return answer(order);
}
