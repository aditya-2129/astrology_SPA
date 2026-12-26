/**
 * One made-up database for the whole local server, so the simulated admin area and the simulated
 * checkout see the same settings and orders. It is read once and never written back.
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createFieldCipher } from "@arthaveda/core";
import type { PersonalKeys } from "../repositories/birth-details.ts";
import { MemoryFileStore, type MemoryFileSnapshot } from "./files.ts";
import { MemoryRowStore, type MemoryRowStoreSnapshot } from "./rows.ts";

export interface SimulatedState {
  readonly seed: string;
  readonly stateFile: string;
  readonly store: MemoryRowStore;
  readonly files: MemoryFileStore;
  /** The rest of the file, for whoever knows its shape. */
  readonly extra: Readonly<Record<string, unknown>>;
}

const KEY = Symbol.for("arthaveda-simulated-state");

/** Made up from the seed of a run, so no real key is ever needed. The same in every part of it. */
export function simulatedPersonalKeys(seed: string): PersonalKeys {
  const key = (label: string) =>
    createHash("sha256").update(`arthaveda-simulated-keys:${label}:${seed}`).digest();
  return { cipher: createFieldCipher(new Map([[1, key("data")]])), lookupKey: key("lookup") };
}

export function loadSimulatedState(seed: string, stateFile: string): SimulatedState {
  const holder = globalThis as unknown as Record<symbol, SimulatedState | undefined>;
  const held = holder[KEY];
  if (held && held.seed === seed && held.stateFile === stateFile) return held;
  const {
    rows,
    files: savedFiles,
    ...extra
  } = JSON.parse(readFileSync(stateFile, "utf8")) as {
    rows: MemoryRowStoreSnapshot;
    files?: MemoryFileSnapshot;
  } & Record<string, unknown>;
  const store = new MemoryRowStore();
  store.loadSnapshot(rows);
  const files = new MemoryFileStore();
  files.loadSnapshot(savedFiles ?? {});
  return (holder[KEY] = { seed, stateFile, store, files, extra });
}
