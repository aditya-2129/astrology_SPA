/**
 * One made-up database for the whole local server, so the simulated admin area and the simulated
 * checkout see the same settings and orders. It is read once and never written back.
 */
import { readFileSync } from "node:fs";
import { MemoryRowStore, type MemoryRowStoreSnapshot } from "./rows.ts";

export interface SimulatedState {
  readonly seed: string;
  readonly stateFile: string;
  readonly store: MemoryRowStore;
  /** The rest of the file, for whoever knows its shape. */
  readonly extra: Readonly<Record<string, unknown>>;
}

const KEY = Symbol.for("arthaveda-simulated-state");

export function loadSimulatedState(seed: string, stateFile: string): SimulatedState {
  const holder = globalThis as unknown as Record<symbol, SimulatedState | undefined>;
  const held = holder[KEY];
  if (held && held.seed === seed && held.stateFile === stateFile) return held;
  const { rows, ...extra } = JSON.parse(readFileSync(stateFile, "utf8")) as {
    rows: MemoryRowStoreSnapshot;
  } & Record<string, unknown>;
  const store = new MemoryRowStore();
  store.loadSnapshot(rows);
  return (holder[KEY] = { seed, stateFile, store, extra });
}
