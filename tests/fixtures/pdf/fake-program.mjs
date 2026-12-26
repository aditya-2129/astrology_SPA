// Stands in for the PDF program. The message says how it should go wrong.
import { readFileSync, writeSync } from "node:fs";
const { how, bytes = 0 } = JSON.parse(readFileSync(0, "utf8"));
if (how === "hang") setInterval(() => undefined, 1_000);
if (how === "many") for (let i = 0; i < bytes; i += 1024) writeSync(3, Buffer.alloc(1024, "P"));
if (how === "silent") process.exit(0);
if (how === "crash") process.exit(3);
if (how === "half") {
  writeSync(3, "P%PDF-half");
  process.kill(process.pid, "SIGKILL");
}
if (how === "says") writeSync(3, "Ewords of a report");
if (how === "environment") {
  writeSync(3, `T${JSON.stringify({ env: Object.keys(process.env), args: process.execArgv })}`);
}
