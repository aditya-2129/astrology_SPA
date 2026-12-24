/** Loaded only in simulated mode. It shares the made-up state of the simulated admin area. */
import { createHash } from "node:crypto";
import { createFieldCipher, type Logger } from "@arthaveda/core";
import { loadSimulatedState } from "@arthaveda/database";
import { createCheckoutRuntime, type CheckoutRuntime } from "../runtime.ts";

/** Never in browser files: tests/build.mjs looks for it. */
export const SIMULATED_CHECKOUT_MARKER = "arthaveda-simulated-checkout";

export function createSimulatedCheckout(
  settings: { seed: string; stateFile: string; origin: string },
  logger: Logger,
): CheckoutRuntime {
  // Made up from the run's seed, so no real key is ever needed here.
  const key = (label: string) =>
    createHash("sha256").update(`${SIMULATED_CHECKOUT_MARKER}:${label}:${settings.seed}`).digest();
  return createCheckoutRuntime({
    mode: "simulated",
    store: loadSimulatedState(settings.seed, settings.stateFile).store,
    keys: { cipher: createFieldCipher(new Map([[1, key("data")]])), lookupKey: key("lookup") },
    guestSecret: key("guest"),
    origin: settings.origin,
    clientAddress: "loopback",
    logger,
  });
}
