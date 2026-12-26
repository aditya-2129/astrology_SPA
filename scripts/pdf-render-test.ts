/**
 * The temporary test `phase12-render-test` of Phase 12, step B3, as a Function or, if Appwrite
 * refuses a third one, as a Site behind a random secret. It has no key and no rights, makes PDFs of made-up reports that lie beside it, and answers with numbers and checksums only.
 * Never part of the product.
 */
import { createHash, timingSafeEqual } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { join } from "node:path";
import type { PdfTemplateDefinition, ReportSubject, SavedReport } from "@arthaveda/core";
import { createPdfMaker } from "@arthaveda/pdf";

const START = Date.now();
let runs = 0;

export interface RenderTestData {
  readonly template: PdfTemplateDefinition;
  readonly reports: readonly {
    readonly name: string;
    readonly report: SavedReport;
    readonly subject: ReportSubject;
  }[];
}

const textOf = (path: string) => {
  try {
    return readFileSync(path, "utf8").trim();
  } catch {
    return null;
  }
};
/** All programs of this container together, in MB. */
function usedMemory(): number {
  let kilobytes = 0;
  try {
    for (const pid of readdirSync("/proc").filter((name) => /^\d+$/.test(name))) {
      kilobytes += Number(
        /^VmRSS:\s+(\d+) kB$/m.exec(textOf(`/proc/${pid}/status`) ?? "")?.[1] ?? 0,
      );
    }
  } catch {
    return 0;
  }
  return Math.round(kilobytes / 1024);
}

interface Wanted {
  readonly names?: readonly string[];
}
interface Context {
  readonly req: { readonly bodyText: string };
  readonly res: { json(body: unknown, status?: number): unknown };
}
export default async function renderTest({ req, res }: Context) {
  return res.json(await measure(JSON.parse(req.bodyText || "{}") as Wanted));
}

const digestOf = (text: string) => createHash("sha256").update(text).digest();
/** As a Site: answers only who knows the secret, and holds only its digest. */
export function listenerFor(secretSha256: string) {
  return (req: IncomingMessage, res: ServerResponse) => {
    const said = digestOf(String(req.headers["x-test-secret"] ?? ""));
    res.setHeader("content-type", "application/json");
    res.setHeader("cache-control", "no-store");
    res.setHeader("x-robots-tag", "noindex");
    if (!timingSafeEqual(said, Buffer.from(secretSha256, "hex"))) {
      res.statusCode = 404;
      return res.end("{}");
    }
    const names = new URL(req.url ?? "/", "http://site").searchParams.get("names");
    return void measure({ names: names?.split(",") ?? [] }).then(
      (answer) => res.end(JSON.stringify(answer)),
      () => res.end("{}"),
    );
  };
}

async function measure(wanted: Wanted) {
  runs += 1;
  const data = JSON.parse(
    readFileSync(join(import.meta.dirname, "data.json"), "utf8"),
  ) as RenderTestData;
  const assets = join(import.meta.dirname, "pdf");
  const maker = createPdfMaker({ assets, program: join(assets, "program.mjs") });
  let peak = usedMemory();
  const before = peak;
  const watch = setInterval(() => (peak = Math.max(peak, usedMemory())), 25);
  const pdfs = [];
  for (const { name, report, subject } of data.reports) {
    if (!wanted.names?.includes(name)) continue;
    const startedMs = Date.now();
    try {
      const { bytes, pages, renderMs, readMs } = await maker.make(report, subject, data.template);
      const sha256 = createHash("sha256").update(bytes).digest("hex");
      const totalMs = Date.now() - startedMs;
      pdfs.push({ name, sha256, bytes: bytes.length, pages, renderMs, readMs, totalMs });
    } catch (error) {
      const { detailCode } = error as { detailCode?: string };
      pdfs.push({ name, problem: detailCode ?? "unknown", totalMs: Date.now() - startedMs });
    }
  }
  clearInterval(watch);
  return {
    run: runs,
    upMs: Date.now() - START,
    node: process.version,
    system: `${process.platform}-${process.arch}`,
    alpine: textOf("/etc/alpine-release"),
    memoryLimit: textOf("/sys/fs/cgroup/memory.max"),
    memoryPeak: textOf("/sys/fs/cgroup/memory.peak"),
    memoryBeforeMb: before,
    memoryHighestMb: peak,
    pdfs,
  };
}
