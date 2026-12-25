/** Loaded only in simulated mode. State comes from a made-up file and is never written back. */
import { createHash } from "node:crypto";
import type { AdminMembership, Logger } from "@arthaveda/core";
import {
  loadSimulatedState,
  simulatedPersonalKeys,
  type MemoryRowStore,
} from "@arthaveda/database";
import { createRuntime, type AdminRuntime } from "../runtime.ts";
import { SIMULATED_MARKER, SimulatedIdentity } from "./identity.ts";

interface Held {
  readonly seed: string;
  readonly stateFile: string;
  readonly identity: SimulatedIdentity;
  readonly store: MemoryRowStore;
}

const KEY = Symbol.for(SIMULATED_MARKER);

function load(seed: string, stateFile: string): Held {
  const holder = globalThis as unknown as Record<symbol, Held | undefined>;
  const held = holder[KEY];
  if (held && held.seed === seed && held.stateFile === stateFile) return held;
  const { store, extra } = loadSimulatedState(seed, stateFile);
  const members = (extra.members as AdminMembership[] | undefined) ?? [];
  const identity = new SimulatedIdentity({ seed, members });
  return (holder[KEY] = { seed, stateFile, identity, store });
}

export function createSimulatedRuntime(
  settings: { seed: string; stateFile: string; origin: string },
  logger: Logger,
): AdminRuntime {
  const { identity, store } = load(settings.seed, settings.stateFile);
  return createRuntime({
    mode: "simulated",
    identity,
    store,
    keys: simulatedPersonalKeys(settings.seed),
    secret: createHash("sha256").update(`arthaveda-sim-cookie:${settings.seed}`).digest(),
    origin: settings.origin,
    clientAddress: "loopback",
    logger,
  });
}
