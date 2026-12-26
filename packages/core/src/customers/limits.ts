/** Fixed limits for guest orders, deliberately not configurable. Plan sections 8 and 9. */
import type { AttemptLimit } from "../admin/limits.ts";

const MINUTE = 60;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const limit = (max: number, windowSeconds: number): AttemptLimit =>
  Object.freeze({ max, windowSeconds });

/** Indian mobile networks share one address between many people, so these are generous. */
export const ORDER_LIMITS = Object.freeze({
  addressHour: limit(10, HOUR),
  addressDay: limit(30, DAY),
  everyoneHour: limit(60, HOUR),
  everyoneDay: limit(300, DAY),
});

/** For one order, whichever way it is opened. More would only use up traffic. */
export const PDF_DOWNLOAD_LIMIT = limit(10, HOUR);

export const CHECKOUT_SECONDS = 2 * HOUR;
export const GUEST_ACCESS_SECONDS = 30 * DAY;
export const RECENT_ORDER_SECONDS = DAY;
export const MAX_ORDERS_PER_BROWSER = 10;
export const MAX_CHECKOUT_BODY_BYTES = 16 * 1024;
