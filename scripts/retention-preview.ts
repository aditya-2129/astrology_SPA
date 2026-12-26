/**
 * Shows what the clean-up of guest details and accounts would do to a made-up local state file. It changes the
 * file only with --apply. There is deliberately no way to point it at Appwrite.
 *
 * node scripts/retention-preview.ts [--state dist/file.json] [--at 2027-06-30T00:00:00Z] [--apply]
 */
import { randomBytes } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve, sep } from "node:path";
import { parseArgs } from "node:util";
import { createFixedClock } from "@arthaveda/core";
import {
  MemoryFileStore,
  MemoryRowStore,
  runAccountRetention,
  runRetention,
  scopedStore,
} from "@arthaveda/database";

const { values } = parseArgs({
  options: {
    state: { type: "string", default: "dist/admin-sim-state.json" },
    at: { type: "string", default: new Date().toISOString() },
    apply: { type: "boolean", default: false },
  },
});
const file = resolve(values.state);
if (!file.startsWith(resolve(import.meta.dirname, "../dist") + sep)) {
  throw new Error("The state file must be under dist/");
}
if (Number.isNaN(Date.parse(values.at))) throw new Error("--at must be a date and time");

const state = JSON.parse(readFileSync(file, "utf8"));
const rows = new MemoryRowStore();
rows.loadSnapshot(state.rows);
const files = new MemoryFileStore();
files.loadSnapshot(state.files ?? {});
const deps = {
  store: scopedStore(rows, "retention"),
  files,
  clock: createFixedClock(new Date(values.at).toISOString()),
};
const options = { apply: values.apply, requestId: `cli_${randomBytes(8).toString("hex")}` };
const counts = await runRetention(deps, options);
const accounts = await runAccountRetention(deps, options);
if (values.apply)
  writeFileSync(
    file,
    `${JSON.stringify({ ...state, rows: rows.snapshot(), files: files.snapshot() })}\n`,
  );
console.log(JSON.stringify({ mode: values.apply ? "applied" : "preview", ...counts, accounts }));
