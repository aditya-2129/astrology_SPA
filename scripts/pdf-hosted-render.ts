/** Step B3 and B4 of pdf-hosted.ts: one temporary Function, measured and deleted again. */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { rolldown } from "rolldown";
import type { Functions } from "node-appwrite";
import { createPdfMaker } from "@arthaveda/pdf";
import { births } from "./made-up-report.ts";
import { savedReports, subjectOf, template } from "./made-up-pdf.ts";
import { APPWRITE_NATIVE, packagePdf } from "./package-pdf.ts";
import type { RenderTestData } from "./pdf-render-test.ts";

export const TEST_FUNCTION_ID = "phase12-render-test";
const DIST = resolve(import.meta.dirname, "../dist");
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** The package: our program, its parts and three made-up reports in both languages. */
export async function buildRenderTest(
  folder = join(DIST, TEST_FUNCTION_ID),
  native = APPWRITE_NATIVE,
) {
  rmSync(folder, { recursive: true, force: true });
  mkdirSync(folder, { recursive: true });
  const build = await rolldown({
    input: join(import.meta.dirname, "pdf-render-test.ts"),
    platform: "node",
  });
  const { output } = await build.generate({ format: "esm", codeSplitting: false });
  await build.close();
  const [chunk] = output;
  writeFileSync(join(folder, "index.mjs"), chunk.type === "chunk" ? chunk.code : "");
  writeFileSync(join(folder, "package.json"), '{ "private": true, "type": "module" }\n');
  await packagePdf(folder, native);
  const reports = [];
  const expected: Record<string, string> = {};
  const maker = createPdfMaker();
  for (const birth of births.filter(({ id }) => ["R3", "R7", "R12"].includes(id))) {
    for (const report of await savedReports(birth)) {
      const name = `${birth.id}.${report.language}`;
      const subject = subjectOf(birth, report.language);
      reports.push({ name, report, subject });
      const { bytes } = await maker.make(report, subject, template);
      expected[name] = createHash("sha256").update(bytes).digest("hex");
    }
  }
  const data: RenderTestData = { template, reports };
  writeFileSync(join(folder, "data.json"), JSON.stringify(data));
  return { folder, expected };
}

/** Everything that could be left is removed here, whatever happened before. */
export async function removeTestFunction(functions: Functions): Promise<boolean> {
  for (let attempt = 1; attempt <= 4; attempt += 1) {
    try {
      await functions.delete({ functionId: TEST_FUNCTION_ID });
    } catch {
      // Looked at below: only that it is gone counts.
    }
    try {
      const { functions: left } = await functions.list();
      if (!left.some(({ $id }) => $id === TEST_FUNCTION_ID)) return true;
    } catch {
      // Asked again below.
    }
    await pause(attempt * 1_000);
  }
  return false;
}

export async function measureOnAppwrite(functions: Functions) {
  const { InputFile } = await import("node-appwrite/file");
  const { folder, expected } = await buildRenderTest();
  const archive = `${folder}.tar.gz`;
  execFileSync("tar", ["-czf", `../${TEST_FUNCTION_ID}.tar.gz`, "."], { cwd: folder });
  const packageBytes = readFileSync(archive).length;
  await functions.create({
    functionId: TEST_FUNCTION_ID,
    name: TEST_FUNCTION_ID,
    runtime: "node-24" as never,
    execute: [],
    events: [],
    schedule: "",
    scopes: [],
    timeout: 60,
    enabled: true,
    logging: false,
    entrypoint: "index.mjs",
    commands: "",
  });
  const startedMs = Date.now();
  const { $id: deploymentId } = await functions.createDeployment({
    functionId: TEST_FUNCTION_ID,
    code: InputFile.fromPath(archive, `${TEST_FUNCTION_ID}.tar.gz`),
    activate: true,
  });
  const uploadMs = Date.now() - startedMs;
  for (;;) {
    const now = await functions.getDeployment({ functionId: TEST_FUNCTION_ID, deploymentId });
    if (now.status === "ready") break;
    if (now.status === "failed" || Date.now() - startedMs > 300_000) {
      return { packageBytes, uploadMs, problem: `deployment_${now.status}`, runs: [] };
    }
    await pause(3_000);
  }
  const readyMs = Date.now() - startedMs;
  const runs = [];
  // The first is cold. Two PDFs in each, because a direct answer has to come within 30 seconds.
  for (const names of [["R3.en", "R3.hi"], ["R7.en", "R7.hi"], ["R12.en", "R12.hi"], ["R7.hi"]]) {
    const askedMs = Date.now();
    const done = await functions.createExecution({
      functionId: TEST_FUNCTION_ID,
      body: JSON.stringify({ names }),
      async: false,
      method: "POST" as never,
    });
    let answer: Record<string, unknown> | null = null;
    try {
      answer = JSON.parse(done.responseBody) as Record<string, unknown>;
    } catch {
      // Its status says enough.
    }
    const pdfs = (answer?.pdfs ?? []) as { name: string; sha256?: string }[];
    runs.push({
      names,
      status: done.status,
      http: done.responseStatusCode,
      seconds: done.duration,
      waitedMs: Date.now() - askedMs,
      same: pdfs.length === names.length && pdfs.every((p) => p.sha256 === expected[p.name]),
      answer,
    });
  }
  return { packageBytes, uploadMs, readyMs, runs };
}
