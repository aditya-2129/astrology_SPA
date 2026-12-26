/** Step B3 and B4 of pdf-hosted.ts: one temporary Function or Site, measured and deleted again. */
import { execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { rolldown } from "rolldown";
import type { Functions, Proxy, Sites } from "node-appwrite";
import { createPdfMaker } from "@arthaveda/pdf";
import { births } from "./made-up-report.ts";
import { savedReports, subjectOf, template } from "./made-up-pdf.ts";
import { APPWRITE_NATIVE, packagePdf } from "./package-pdf.ts";
import type { RenderTestData } from "./pdf-render-test.ts";

export const TEST_FUNCTION_ID = "phase12-render-test";
const DIST = resolve(import.meta.dirname, "../dist");
/** The first run is cold. Two PDFs in each, because an answer has to come within 30 seconds. */
const RUNS = [["R3.en", "R3.hi"], ["R7.en", "R7.hi"], ["R12.en", "R12.hi"], ["R7.hi"]];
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
    code: InputFile.fromBuffer(readFileSync(archive), `${TEST_FUNCTION_ID}.tar.gz`),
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
  for (const names of RUNS) {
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

const isDone = async (list: () => Promise<{ $id: string }[]>, remove: () => Promise<unknown>) => {
  for (let attempt = 1; attempt <= 4; attempt += 1) {
    await remove().catch(() => undefined);
    const left = await list().catch(() => null);
    if (left && !left.some(({ $id }) => $id === TEST_FUNCTION_ID)) return true;
    await pause(attempt * 1_000);
  }
  return false;
};
/** With its addresses. */
export const removeTestSite = async (sites: Sites, proxy: Proxy) => {
  const ours = async () =>
    (await proxy.listRules()).rules.filter((r) => r.deploymentResourceId === TEST_FUNCTION_ID);
  for (const rule of await ours().catch(() => [])) {
    if (rule.trigger === "manual")
      await proxy.deleteRule({ ruleId: rule.$id }).catch(() => undefined);
  }
  const isGone = await isDone(
    async () => (await sites.list()).sites,
    () => sites.delete({ siteId: TEST_FUNCTION_ID }),
  );
  // The addresses go a moment after the Site.
  for (let attempt = 1; attempt <= 10; attempt += 1) {
    if ((await ours().catch(() => [null])).length === 0) return isGone;
    await pause(2_000);
  }
  return false;
};

/** The same program and data behind a small server of our own. */
async function buildSite(secret: string) {
  const root = join(DIST, `${TEST_FUNCTION_ID}-site`);
  const { expected } = await buildRenderTest(join(root, "out"));
  const digest = createHash("sha256").update(secret).digest("hex");
  writeFileSync(
    join(root, "out/start.mjs"),
    `import { serve } from "./index.mjs";\nserve("${digest}");\n`,
  );
  // Appwrite looks for this file to see that a server is meant. It is never started.
  mkdirSync(join(root, "out/server"), { recursive: true });
  writeFileSync(join(root, "out/server/index.mjs"), "export const listener = () => undefined;\n");
  writeFileSync(join(root, "package.json"), '{ "private": true, "type": "module" }\n');
  mkdirSync(join(root, "node_modules/empty"), { recursive: true });
  writeFileSync(join(root, "node_modules/empty/package.json"), '{ "name": "empty" }\n');
  const archive = `${root}.tar.gz`;
  execFileSync("tar", ["-czf", `../${TEST_FUNCTION_ID}-site.tar.gz`, "."], { cwd: root });
  return { archive, expected };
}

export async function measureOnSite(sites: Sites, proxy: Proxy) {
  const { InputFile } = await import("node-appwrite/file");
  const secret = randomBytes(32).toString("hex");
  const { archive, expected } = await buildSite(secret);
  const packageBytes = readFileSync(archive).length;
  await sites.create({
    siteId: TEST_FUNCTION_ID,
    name: TEST_FUNCTION_ID,
    framework: "nuxt" as never,
    buildRuntime: "node-24" as never,
    adapter: "ssr" as never,
    enabled: true,
    logging: true,
    timeout: 30,
    installCommand: "",
    buildCommand: "",
    startCommand: "node ./start.mjs",
    outputDirectory: "./out",
    scopes: [],
  });
  const startedMs = Date.now();
  const { $id: deploymentId } = await sites.createDeployment({
    siteId: TEST_FUNCTION_ID,
    code: InputFile.fromBuffer(readFileSync(archive), `${TEST_FUNCTION_ID}.tar.gz`),
    activate: true,
  });
  const uploadMs = Date.now() - startedMs;
  let status: string;
  for (;;) {
    const now = await sites.getDeployment({ siteId: TEST_FUNCTION_ID, deploymentId });
    status = now.status;
    if (status === "ready") break;
    if (status === "failed" || Date.now() - startedMs > 240_000) {
      // Only our made-up package and Appwrite's own steps are in it.
      const said = String(now.buildLogs ?? "").slice(-1_500);
      return { packageBytes, uploadMs, problem: `deployment_${status}`, said, runs: [] };
    }
    await pause(3_000);
  }
  const readyMs = Date.now() - startedMs;
  // Its own ordinary address, hard to guess. The preview address is only for signed-in people.
  const domain = `phase12-${randomBytes(8).toString("hex")}.appwrite.network`;
  await proxy.createSiteRule({ domain, siteId: TEST_FUNCTION_ID });
  const ask = async (names: readonly string[], key: string) => {
    const askedMs = Date.now();
    try {
      const response = await fetch(`https://${domain}/?names=${names.join()}`, {
        headers: { "x-test-secret": key },
        redirect: "manual",
        signal: AbortSignal.timeout(45_000),
      });
      const text = await response.text();
      let answer: Record<string, unknown> | null = null;
      try {
        answer = JSON.parse(text) as Record<string, unknown>;
      } catch {
        // Its status says enough.
      }
      return { http: response.status, waitedMs: Date.now() - askedMs, answer };
    } catch (error) {
      const { name, cause } = error as { name?: string; cause?: { code?: string } };
      return { http: cause?.code ?? name ?? "?", waitedMs: Date.now() - askedMs, answer: null };
    }
  };
  // A stranger first: it wakes the server, and may get nothing.
  const wake = [];
  for (let attempt = 1; attempt <= 6; attempt += 1) {
    const { http, waitedMs } = await ask([], "wrong");
    wake.push({ http, waitedMs });
    if (http === 404) break;
    await pause(5_000);
  }
  const runs = [];
  if (wake.at(-1)?.http === 404) {
    for (const names of RUNS) {
      const { http, waitedMs, answer } = await ask(names, secret);
      const pdfs = (answer?.pdfs ?? []) as { name: string; sha256?: string }[];
      const same = pdfs.length === names.length && pdfs.every((p) => p.sha256 === expected[p.name]);
      runs.push({ names, http, waitedMs, same, answer });
    }
  }
  const { executions } = await sites.listLogs({ siteId: TEST_FUNCTION_ID });
  const logs = executions.map((e) => [
    e.responseStatusCode,
    e.duration,
    e.errors.slice(0, 400),
    e.logs.slice(0, 300),
  ]);
  return { packageBytes, uploadMs, readyMs, wake, runs, logs };
}
