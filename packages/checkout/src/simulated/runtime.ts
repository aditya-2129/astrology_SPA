/** Loaded only in simulated mode. It shares the made-up state of the simulated admin area. */
import { createHash } from "node:crypto";
import type { Logger } from "@arthaveda/core";
import { loadSimulatedState, simulatedPersonalKeys, type RowStore } from "@arthaveda/database";
import { createCheckoutRuntime, type CheckoutRuntime } from "../runtime.ts";

/** Never in browser files: tests/build.mjs looks for it. */
export const SIMULATED_CHECKOUT_MARKER = "arthaveda-simulated-checkout";

export const createSimulatedCheckout = (
  settings: { seed: string; stateFile: string; origin: string },
  logger: Logger,
): CheckoutRuntime => {
  const { store, files } = loadSimulatedState(settings.seed, settings.stateFile);
  return { ...simulatedCheckoutOn(store, settings, logger), files };
};

/** The public pages see what is published in the simulated admin area. */
export const simulatedSiteStore = (seed: string, stateFile: string): RowStore =>
  loadSimulatedState(seed, stateFile).store;

/** Also for the script that puts made-up orders into the state file. */
export function simulatedCheckoutOn(
  store: RowStore,
  settings: { seed: string; origin: string },
  logger: Logger,
): CheckoutRuntime {
  return createCheckoutRuntime({
    mode: "simulated",
    store,
    keys: simulatedPersonalKeys(settings.seed),
    guestSecret: createHash("sha256")
      .update(`${SIMULATED_CHECKOUT_MARKER}:guest:${settings.seed}`)
      .digest(),
    origin: settings.origin,
    clientAddress: "loopback",
    logger,
  });
}
