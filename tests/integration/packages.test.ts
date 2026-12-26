import { execFileSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import { packageAllFunctions } from "../../scripts/package-functions.ts";
import { ownNative } from "../../scripts/package-pdf.ts";

const ROOT = resolve(import.meta.dirname, "../..");
const LOOPBACK_URL = pathToFileURL(join(ROOT, "tests/loopback.mjs")).href;

describe("function packaging (T-F8 to T-F10, C6)", () => {
  it("builds reproducibly within 5 MB with no forbidden modules or secrets (T-F8, T-F9)", async () => {
    const dirA = mkdtempSync(join(tmpdir(), "av-pkg-a-"));
    const dirB = mkdtempSync(join(tmpdir(), "av-pkg-b-"));
    try {
      const mA = await packageAllFunctions(dirA, ownNative());
      const mB = await packageAllFunctions(dirB, ownNative());
      expect(mA).toHaveLength(2);
      expect(mA).toEqual(mB);

      for (const m of mA) {
        const isPdf = (path: string) => path.startsWith("pdf/");
        const code = m.files.filter(({ path }) => !isPdf(path));
        expect(code.map(({ path }) => path)).toEqual(["index.mjs", "package.json"]);
        expect(code.reduce((sum, { bytes }) => sum + bytes, 0)).toBeLessThan(5 * 1024 * 1024);
        // Fonts, template and the two libraries are in one Function only.
        expect(m.files.some(({ path }) => isPdf(path))).toBe(m.name === "report-engine");
        const pkg = JSON.parse(readFileSync(join(dirA, m.name, "package.json"), "utf8")) as {
          dependencies?: Record<string, string>;
        };
        expect(pkg.dependencies).toBeUndefined();
        for (const src of m.sourceInputs) {
          expect(src).not.toMatch(/^apps\/web\//);
          expect(src).not.toMatch(/^infrastructure\//);
          expect(src).not.toMatch(/typst/i);
          expect(src).not.toMatch(/\.(node|ttf|otf|woff2?)$/i);
        }
      }

      // Copy report-engine outside the repo and run under the loopback network guard (T-F10)
      const isolated = mkdtempSync(join(tmpdir(), "av-pkg-iso-"));
      try {
        cpSync(join(dirA, "report-engine"), isolated, { recursive: true });
        const entryUrl = pathToFileURL(join(isolated, "index.mjs")).href;
        const script = `
          const mod = await import(${JSON.stringify(entryUrl)});
          let out;
          await mod.default({
            req: { method: "POST", bodyText: JSON.stringify({ version: 1, action: "drain", limit: 1 }) },
            res: { json(body, status) { out = { status, body }; return out; } },
            log() {},
          });
          console.log(JSON.stringify(out));
        `;
        const stdout = execFileSync(
          process.execPath,
          [`--import=${LOOPBACK_URL}`, "--input-type=module", "-e", script],
          {
            cwd: isolated,
            encoding: "utf8",
            env: { ...process.env, ARTHAVEDA_MODE: "synthetic", ARTHAVEDA_DATA_TARGET: "none" },
          },
        );
        const parsed = JSON.parse(stdout.trim()) as {
          status: number;
          body: { ok: boolean; counts: { claimed: number } };
        };
        expect(parsed.status).toBe(200);
        expect(parsed.body.ok).toBe(true);
        expect(parsed.body.counts.claimed).toBe(0);
      } finally {
        rmSync(isolated, { recursive: true, force: true });
      }

      // Real SDK test: run BOTH packaged Functions with ARTHAVEDA_DATA_TARGET=appwrite
      // against an in-process 127.0.0.1 HTTP stub and verify staged {column,value,max} ops.
      for (const fnSpec of [
        {
          name: "report-engine",
          queue: "report",
          kind: "synthetic_report",
          initialOrderStatus: "queued",
          expectedOrderStatus: "review_hold",
        },
        {
          name: "delivery-engine",
          queue: "delivery",
          kind: "synthetic_delivery",
          initialOrderStatus: "delivery_pending",
          expectedOrderStatus: "review_hold",
        },
      ] as const) {
        const isoFn = mkdtempSync(join(tmpdir(), `av-sdk-${fnSpec.name}-`));
        try {
          cpSync(join(dirA, fnSpec.name), isoFn, { recursive: true });
          const entryUrl = pathToFileURL(join(isoFn, "index.mjs")).href;
          const driver = `
            import http from "node:http";
            const stagedOps = [];
            const executions = [];
            const now = "2026-12-23T12:00:00.000Z";
            const order = {
              $id: "ord_sdk_test",
              orderNumber: "AV-S-TEST01",
              idempotencyHash: "h1",
              requestHash: "r1",
              status: ${JSON.stringify(fnSpec.initialOrderStatus)},
              productId: "syn-product-dhan-yog",
              productVersionId: "syn-version-dhan-yog-v1",
              languageCode: "en",
              priceMinor: 0,
              currency: "INR",
              snapshotJson: "{}",
              snapshotChecksum: "c1",
              isSynthetic: true,
              placedAt: now,
              rev: 0,
            };
            const job = {
              $id: "job_sdk_test",
              jobKey: "ord_sdk_test:${fnSpec.kind}:1",
              orderId: "ord_sdk_test",
              queue: ${JSON.stringify(fnSpec.queue)},
              kind: ${JSON.stringify(fnSpec.kind)},
              status: "queued",
              stage: "start",
              attempt: 0,
              maxAttempts: 5,
              nextActionAt: "2020-01-01T00:00:00.000Z",
              isSynthetic: true,
              rev: 0,
            };
            const pendingTx = new Map();
            const hits = [];
            let txId = 0;

            const server = http.createServer((req, res) => {
              let raw = "";
              req.on("data", (c) => { raw += c; });
              req.on("end", () => {
                const url = new URL(req.url, "http://127.0.0.1");
                const path = url.pathname;
                hits.push(req.method + " " + path);
                res.setHeader("content-type", "application/json");
                const body = raw ? JSON.parse(raw) : {};
                if (req.method === "GET" && path.endsWith("/tables/jobs/rows")) {
                  const rows = job.status === "succeeded" ? [] : [job];
                  res.end(JSON.stringify({ total: rows.length, rows }));
                  return;
                }
                if (req.method === "GET" && path.endsWith("/tables/jobs/rows/job_sdk_test")) {
                  res.end(JSON.stringify(job));
                  return;
                }
                if (req.method === "GET" && path.endsWith("/tables/orders/rows/ord_sdk_test")) {
                  res.end(JSON.stringify(order));
                  return;
                }
                if (req.method === "POST" && path.endsWith("/tablesdb/transactions")) {
                  txId += 1;
                  const id = "tx_" + txId;
                  pendingTx.set(id, []);
                  res.statusCode = 201;
                  res.end(JSON.stringify({ $id: id }));
                  return;
                }
                if (req.method === "POST" && /\\/transactions\\/[^/]+\\/operations$/.test(path)) {
                  const id = path.split("/").at(-2);
                  const ops = body.operations ?? [];
                  stagedOps.push(...ops);
                  pendingTx.get(id)?.push(...ops);
                  res.statusCode = 201;
                  res.end(JSON.stringify({ $id: id }));
                  return;
                }
                if (req.method === "PATCH" && /\\/transactions\\/[^/]+$/.test(path)) {
                  const id = path.split("/").at(-1);
                  const ops = pendingTx.get(id) ?? [];
                  pendingTx.delete(id);
                  if (body.commit) {
                    for (const op of ops) {
                      const target = op.tableId === "jobs" ? job : op.tableId === "orders" ? order : null;
                      if (!target) continue;
                      if (op.action === "increment") {
                        target[op.data.column] = Number(target[op.data.column]) + Number(op.data.value);
                      } else if (op.action === "update") {
                        for (const [k, v] of Object.entries(op.data)) {
                          if (v === null) delete target[k];
                          else target[k] = v;
                        }
                      }
                    }
                  }
                  res.end(JSON.stringify({ $id: id }));
                  return;
                }
                if (req.method === "POST" && /\\/functions\\/[^/]+\\/executions$/.test(path)) {
                  executions.push({ path, body });
                  res.statusCode = 201;
                  res.end(JSON.stringify({ $id: "exec_1" }));
                  return;
                }
                res.statusCode = 404;
                res.end(JSON.stringify({ type: "general_route_not_found", code: 404, message: path }));
              });
            });
            await new Promise((r) => server.listen(0, "127.0.0.1", r));
            const addr = server.address();
            process.env.ARTHAVEDA_MODE = "synthetic";
            process.env.ARTHAVEDA_DATA_TARGET = "appwrite";
            process.env.APPWRITE_FUNCTION_API_ENDPOINT = "http://127.0.0.1:" + addr.port + "/v1";
            process.env.APPWRITE_FUNCTION_PROJECT_ID = "proj-loopback";
            const mod = await import(${JSON.stringify(entryUrl)});
            let out;
            await mod.default({
              req: {
                method: "POST",
                body: { version: 1, action: "drain", limit: 1 },
                bodyText: JSON.stringify({ version: 1, action: "drain", limit: 1 }),
                headers: { "x-appwrite-key": "loopback-key" },
              },
              res: { json(body, status) { out = { status, body }; return out; } },
              log() {},
            });
            server.close();
            console.log(JSON.stringify({ out, stagedOps, executions, hits, finalOrderStatus: order.status }));
          `;
          const stdout = execFileSync(
            process.execPath,
            [`--import=${LOOPBACK_URL}`, "--input-type=module", "-e", driver],
            { cwd: isoFn, encoding: "utf8" },
          );
          const result = JSON.parse(stdout.trim()) as {
            out: { status: number; body: { ok: boolean; counts: { held: number } } };
            stagedOps: Array<{ action: string; data: Record<string, unknown> }>;
            executions: Array<{ path: string }>;
            finalOrderStatus: string;
          };
          expect(result.out.status, JSON.stringify(result)).toBe(200);
          // Without their keys both do the only right thing: a person has to look.
          expect(result.out.body.counts.held).toBe(1);
          expect(result.finalOrderStatus).toBe(fnSpec.expectedOrderStatus);
          const increments = result.stagedOps.filter((o) => o.action === "increment");
          expect(increments.length).toBeGreaterThan(0);
          for (const inc of increments) {
            expect(inc.data).toHaveProperty("column");
            expect(inc.data).toHaveProperty("value");
            expect(inc.data).toHaveProperty("max");
          }
          expect(result.executions).toEqual([]);
        } finally {
          rmSync(isoFn, { recursive: true, force: true });
        }
      }
    } finally {
      rmSync(dirA, { recursive: true, force: true });
      rmSync(dirB, { recursive: true, force: true });
    }
    // Packs everything twice and starts a program of its own.
  }, 30_000);
});
