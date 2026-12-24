/**
 * The local hosted sign-in tool, running the built app against a stand-in for Appwrite. It proves
 * the tool and the app's own rules. It proves nothing about Appwrite.
 */
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { networkInterfaces } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { expect, test, type Page } from "@playwright/test";
import {
  simulatedCode,
  simulatedEmail,
  simulatedPassword,
} from "../../packages/admin/src/simulated/accounts.ts";
import {
  checkKeyScope,
  startLocalAdmin,
  type LocalAdmin,
} from "../../scripts/admin-hosted-local-server.ts";
import { startAppwriteStub } from "./appwrite-stub.ts";

const seed = randomBytes(24).toString("hex");
const narrowKey = `narrow-${randomBytes(24).toString("hex")}`;
const wideKey = `wide-${randomBytes(24).toString("hex")}`;
const target = (endpoint: string) => ({ endpoint, projectId: "made-up-project" });

test.describe.configure({ mode: "serial" });

let stub: Awaited<ReturnType<typeof startAppwriteStub>>;
let admin: LocalAdmin;
const certificate = resolve("dist", `stub-certificate-${process.pid}.pem`);
const stateFile = resolve("dist", `hosted-local-state-${process.pid}.json`);

test.beforeAll(async () => {
  const made = spawnSync(process.execPath, ["scripts/admin-sim-state.ts", stateFile]);
  expect(made.status).toBe(0);
  const { rows, members } = JSON.parse(readFileSync(stateFile, "utf8"));
  stub = await startAppwriteStub({
    seed,
    projectId: "made-up-project",
    narrowKey,
    wideKey,
    rows,
    members,
  });
  writeFileSync(certificate, stub.cert);
  admin = await startLocalAdmin({
    root: resolve("."),
    target: target(stub.endpoint),
    key: narrowKey,
    test: {
      ca: stub.cert,
      env: {
        NODE_EXTRA_CA_CERTS: certificate,
        // Any address but this computer fails.
        NODE_OPTIONS: `--import=${pathToFileURL("tests/loopback.mjs").href}`,
      },
    },
  });
});

test.afterAll(async () => {
  await admin?.stop();
  await stub?.close();
  rmSync(certificate, { force: true });
  rmSync(stateFile, { force: true });
});

/** A request with any headers at all, as a program on this computer could send. */
const raw = (
  origin: string,
  path: string,
  options: { method?: string; headers?: Record<string, string>; body?: string } = {},
) =>
  new Promise<{ status: number; body: string }>((done, fail) => {
    const { hostname, port } = new URL(origin);
    const call = request(
      { hostname, port, path, method: options.method ?? "GET", headers: options.headers },
      (answer) => {
        const chunks: Buffer[] = [];
        answer.on("data", (chunk: Buffer) => chunks.push(chunk));
        answer.on("end", () =>
          done({ status: answer.statusCode!, body: Buffer.concat(chunks).toString("utf8") }),
        );
      },
    );
    call.on("error", fail);
    call.end(options.body);
  });

async function signIn(page: Page, name: string) {
  await page.goto(`${admin.origin}/admin/sign-in`);
  await page.getByLabel("Email").fill(simulatedEmail(name));
  await page.getByLabel("Password", { exact: true }).fill(simulatedPassword(seed, name));
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByLabel("6-digit code").fill(simulatedCode(seed, name));
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Overview" })).toBeVisible();
}

test("refuses a key that can do more than it should, or one that does not work", async () => {
  const at = target(stub.endpoint);
  await expect(checkKeyScope(at, wideKey, stub.cert)).rejects.toThrow("can do more");
  await expect(checkKeyScope(at, "unknown-key", stub.cert)).rejects.toThrow("not accepted");
  await checkKeyScope(at, narrowKey, stub.cert);
});

test("signs in through the real adapter with secure cookies, and ends access without extra permission", async ({
  page,
  browser,
}) => {
  await signIn(page, "owner");
  await expect(page.getByText("Simulated sign-in", { exact: false })).toHaveCount(0);
  const cookies = await page.context().cookies(admin.origin);
  expect(cookies.map((c) => c.name).sort()).toEqual(["__Host-av_admin", "__Host-av_admin_device"]);
  for (const cookie of cookies) {
    expect(cookie).toMatchObject({ httpOnly: true, secure: true, sameSite: "Strict", path: "/" });
  }

  const other = await browser.newContext();
  const support = await other.newPage();
  await signIn(support, "support");

  // The narrow key may not end another person's Appwrite sessions. Access here ends all the same.
  await page.goto(`${admin.origin}/admin/members`);
  await page
    .getByRole("button", { name: "Sign out everywhere, Made-up support" })
    .locator("visible=true")
    .click();
  await page.getByRole("dialog").getByRole("button", { name: "Sign out everywhere" }).click();
  await expect(
    page.getByText("Admin access has ended, but the sign-in service did not confirm it"),
  ).toBeVisible();
  await support.goto(`${admin.origin}/admin`);
  await expect(support).toHaveURL(/\/admin\/sign-in/);
  await other.close();
  await page.goto(`${admin.origin}/admin/activity`);
  await expect(
    page.getByText("the sign-in service did not confirm ending its own sign-ins", { exact: false }),
  ).toBeVisible();
  await expect(page.getByText("Member signed out everywhere").first()).toBeVisible();
});

test("opens for this exact address only, and drops headers a caller sets", async () => {
  const { origin, innerPort } = admin;
  const host = new URL(origin).host;
  for (const other of ["evil.example", `localhost:${new URL(origin).port}`, "127.0.0.1"]) {
    const answer = await raw(origin, "/admin/sign-in", { headers: { host: other } });
    expect(answer.status, other).toBe(421);
  }
  // Without the tool in front there is no key, so the app itself stays closed.
  const inside = await raw(`http://127.0.0.1:${innerPort}`, "/api/admin/me");
  expect([inside.status, JSON.parse(inside.body).code]).toEqual([503, "admin_unavailable"]);

  const before = stub.seen.length;
  const post = (headers: Record<string, string>) =>
    raw(origin, "/api/admin/session", {
      method: "POST",
      headers: {
        host,
        origin,
        "content-type": "application/json",
        "sec-fetch-site": "same-origin",
        "x-arthaveda-admin": "1",
        ...headers,
      },
      body: JSON.stringify({ email: "nobody@example.test", password: "not-a-real-password" }),
    });
  const refused = await post({ "x-appwrite-key": wideKey, "x-forwarded-for": "203.0.113.9" });
  expect(JSON.parse(refused.body).code).toBe("signin_failed");
  const calls = stub.seen.slice(before);
  expect(calls.length).toBeGreaterThan(0);
  for (const call of calls) expect(call.headers["x-appwrite-key"]).toBe(narrowKey);
  for (const foreign of ["https://evil.example", "https://admin.arthaveda.invalid", "null"]) {
    expect(JSON.parse((await post({ origin: foreign })).body).code, foreign).toBe("bad_origin");
  }

  // Not reachable by any other address of this computer.
  const addresses = Object.values(networkInterfaces())
    .flat()
    .filter((a) => a && a.family === "IPv4" && !a.internal);
  for (const address of addresses) {
    for (const port of [new URL(origin).port, innerPort]) {
      const reached = raw(`http://${address!.address}:${port}`, "/", { headers: { host } });
      await expect(reached).rejects.toMatchObject({ code: "ECONNREFUSED" });
    }
  }
});

test("shows the key to nobody", async ({ page }) => {
  await page.goto(`${admin.origin}/admin/sign-in`);
  const html = await page.content();
  const answer = await raw(admin.origin, "/api/admin/me", {
    headers: { host: new URL(admin.origin).host },
  });
  for (const text of [html, answer.body, JSON.stringify(process.env), process.argv.join(" ")]) {
    expect(text.includes(narrowKey)).toBe(false);
  }
});

test("does nothing without being asked, or without a person at a terminal", () => {
  const run = (args: string[]) =>
    spawnSync(process.execPath, [join("scripts", "admin-hosted-local.ts"), ...args], {
      encoding: "utf8",
      input: `${narrowKey}\n`,
      env: {
        SystemRoot: process.env.SystemRoot ?? "",
        ARTHAVEDA_INFRA_ENDPOINT: "https://sgp.cloud.appwrite.io/v1",
        ARTHAVEDA_INFRA_PROJECT_ID: "made-up-project",
      },
    });
  const bare = run([]);
  expect([bare.status, bare.stdout]).toEqual([1, ""]);
  expect(bare.stderr).toContain("Use exactly");
  const piped = run(["--hosted", "--project", "made-up-project"]);
  expect(piped.status).toBe(1);
  expect(piped.stderr).toContain("typed in a terminal window");
  expect(piped.stdout + piped.stderr).not.toContain(narrowKey);
});

test("closes both doors when it stops", async () => {
  const { origin, innerPort } = admin;
  await admin.stop();
  await admin.stopped;
  for (const address of [origin, `http://127.0.0.1:${innerPort}`]) {
    await expect(raw(address, "/")).rejects.toMatchObject({ code: "ECONNREFUSED" });
  }
});
