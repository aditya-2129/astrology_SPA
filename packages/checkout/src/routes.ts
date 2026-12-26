import {
  parseConfirm,
  parseEmpty,
  parseStart,
  parseSubmission,
  previewBirth,
  searchPlaces,
} from "./input.ts";
import type { CheckoutRuntime } from "./runtime.ts";
import { cancelOrder } from "./services/cancel-order.ts";
import { placeOrder } from "./services/place-order.ts";
import { downloadReport } from "./services/read-report.ts";
import { startCheckout } from "./services/start-checkout.ts";
import {
  clearDevice,
  issueTransfer,
  parseTransferRedeem,
  redeemTransfer,
} from "./services/transfer.ts";
import { forgetOrder, viewOrder } from "./services/view-order.ts";

export interface RouteContext {
  readonly runtime: CheckoutRuntime;
  readonly headers: Headers;
  readonly body: unknown;
  /** The `[ref]` in the address, already checked for shape. */
  readonly ref: string;
  readonly requestId: string;
  readonly setCookie: (header: string) => void;
}

/** Every guest endpoint. A test compares this with the route files on disk. */
export const CHECKOUT_ROUTES = {
  "POST checkout/start": (c: RouteContext) =>
    startCheckout(c.runtime, c.headers, parseStart(c.body), c.setCookie),
  "POST checkout/places": async (c: RouteContext) => searchPlaces(c.body),
  "POST checkout/birth": async (c: RouteContext) => previewBirth(c.body, c.runtime.clock.nowMs()),
  "POST checkout/submit": (c: RouteContext) =>
    placeOrder(c.runtime, c.headers, parseSubmission(c.body, c.runtime.clock.nowMs())),
  "POST checkout/transfer/redeem": (c: RouteContext) =>
    redeemTransfer(c.runtime, parseTransferRedeem(c.body), c.setCookie),
  "GET orders/[ref]": (c: RouteContext) => viewOrder(c.runtime, c.headers, c.ref),
  "GET orders/[ref]/pdf": (c: RouteContext) =>
    downloadReport(c.runtime, c.headers, c.ref, c.requestId),
  "POST orders/[ref]/forget": (c: RouteContext) => {
    parseEmpty(c.body);
    return forgetOrder(c.runtime, c.headers, c.ref, c.setCookie);
  },
  "POST orders/[ref]/cancel": (c: RouteContext) => {
    parseConfirm(c.body);
    return cancelOrder(c.runtime, c.headers, c.ref, c.requestId, c.setCookie);
  },
  "POST orders/[ref]/transfer": (c: RouteContext) => {
    parseConfirm(c.body);
    return issueTransfer(c.runtime, c.headers, c.ref);
  },
  "POST orders/[ref]/clear": (c: RouteContext) => {
    parseEmpty(c.body);
    return clearDevice(c.runtime, c.headers, c.ref, c.setCookie);
  },
} satisfies Record<string, (context: RouteContext) => Promise<unknown>>;

export type CheckoutRouteName = keyof typeof CHECKOUT_ROUTES;
