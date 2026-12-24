/** Loaded only in simulated mode. State comes from a made-up file and is never written back. */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import type { AdminMembership, Logger } from "@arthaveda/core";
import { MemoryRowStore, type MemoryRowStoreSnapshot } from "@arthaveda/database";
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
  const state = JSON.parse(readFileSync(stateFile, "utf8")) as {
    rows: MemoryRowStoreSnapshot;
    members?: AdminMembership[];
  };
  const store = new MemoryRowStore();
  store.loadSnapshot(state.rows);
  const identity = new SimulatedIdentity({ seed, members: state.members ?? [] });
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
    secret: createHash("sha256").update(`arthaveda-sim-cookie:${settings.seed}`).digest(),
    origin: settings.origin,
    clientAddress: "loopback",
    logger,
  });
}
