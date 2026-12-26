/** Everything a request needs, passed in so tests control the clock, IDs and store. */
import {
  createLogger,
  defaultClock,
  defaultIdSource,
  deriveKey,
  keyedDigest,
  type Clock,
  type IdSource,
  type Logger,
} from "@arthaveda/core";
import {
  createSiteReader,
  createTokensRepository,
  scopedStore,
  type FileStore,
  type PersonalKeys,
  type RowStore,
  type SiteReader,
} from "@arthaveda/database";

export type CheckoutMode = "simulated" | "appwrite";

export interface CheckoutRuntime {
  readonly wakeReports?: (() => Promise<void>) | undefined;
  /** Product-only starts for legacy synthetic test builders only. */
  readonly fixtureStart?: boolean;
  readonly mode: CheckoutMode;
  readonly store: RowStore;
  readonly keys: PersonalKeys;
  /** The PDFs. Null: none can be downloaded, and everything else works. */
  readonly files: FileStore | null;
  /** The published pages, for the names of the reports. Nothing depends on them. */
  readonly site: SiteReader;
  /** Keys for cookies, access tokens and limits are derived from this, each with its own label. */
  readonly guestSecret: Buffer;
  /** The only origin that may send changes. */
  readonly origin: string;
  readonly clientAddress: string;
  readonly clock: Clock;
  readonly ids: IdSource;
  readonly logger: Logger;
}

export type RuntimeInput = Omit<
  CheckoutRuntime,
  "files" | "site" | "clientAddress" | "clock" | "ids" | "logger"
> &
  Partial<Pick<CheckoutRuntime, "files" | "site" | "clientAddress" | "clock" | "ids" | "logger">>;

export function createCheckoutRuntime(input: RuntimeInput): CheckoutRuntime {
  return {
    ...input,
    files: input.files ?? null,
    site: input.site ?? createSiteReader({ headMs: 0, liveMs: 0 }),
    clientAddress: input.clientAddress ?? "unknown",
    clock: input.clock ?? defaultClock,
    ids: input.ids ?? defaultIdSource,
    logger: input.logger ?? createLogger(),
  };
}

const SALT = "arthaveda-checkout";
export const guestKey = (runtime: CheckoutRuntime, label: string) =>
  deriveKey(runtime.guestSecret, SALT, label);

/** Addresses are stored only like this. */
export const limitTag = (runtime: CheckoutRuntime, value: string) =>
  keyedDigest(guestKey(runtime, "limits"), "address", value).slice(0, 32);

export const tokenPepper = (runtime: CheckoutRuntime) =>
  guestKey(runtime, "token-pepper").toString("hex");

/**
 * Separate values from one checkout secret. What is stored for one never helps with another, and
 * nothing stored on the server leads back to the secret.
 */
export function checkoutSecrets(secret: string) {
  const from = (label: string) => deriveKey(Buffer.from(secret, "hex"), SALT, label);
  return {
    orderKey: from("order").toString("hex"),
    token: from("token").toString("hex"),
    requestKey: from("request"),
  };
}

export const checkoutStore = (runtime: CheckoutRuntime) =>
  scopedStore(runtime.store, "guest_checkout");
export const privacyStore = (runtime: CheckoutRuntime) =>
  scopedStore(runtime.store, "guest_privacy");

export const tokensOf = (runtime: CheckoutRuntime, store: RowStore = checkoutStore(runtime)) =>
  createTokensRepository({ store, clock: runtime.clock, idSource: runtime.ids });

export function logCode(runtime: CheckoutRuntime, code: string, requestId: string): void {
  runtime.logger.write({
    time: runtime.clock.nowIso(),
    level: "error",
    event: "checkout",
    code,
    requestId,
  });
}
