/** The rules of the local hosted sign-in tool. tests/e2e/admin-hosted-local.spec.ts runs it. */
import { readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  INNER_ORIGIN,
  appEnvironment,
  checkTypedKey,
  innerHeaders,
  readTarget,
} from "../../scripts/admin-hosted-local-server.ts";

const env = {
  ARTHAVEDA_INFRA_ENDPOINT: "https://sgp.cloud.appwrite.io/v1",
  ARTHAVEDA_INFRA_PROJECT_ID: "made-up-project",
};
const asked = ["--hosted", "--project", "made-up-project"];
const KEY = "made-up-key-for-this-test-only";
const OUTER = "http://127.0.0.1:4000";

describe("starting the local hosted sign-in test", () => {
  it("takes the address and project from settings, only when asked in full", () => {
    expect(readTarget(asked, env)).toEqual({
      endpoint: env.ARTHAVEDA_INFRA_ENDPOINT,
      projectId: "made-up-project",
    });
    for (const argv of [
      [],
      ["--hosted"],
      ["--project", "made-up-project"],
      ["--hosted", "--project", "another"],
      [...asked, "--key"],
      [...asked, "--host=0.0.0.0"],
      ["--hosted", "--project", "made-up-project", "canary-value"],
    ]) {
      expect(() => readTarget(argv, env), argv.join(" ")).toThrow(/^(?!.*canary-value)/);
    }
  });

  it.each([
    "http://sgp.cloud.appwrite.io/v1",
    "https://appwrite.io.evil.example/v1",
    "https://sgp.cloud.appwrite.io:8443/v1",
    "https://sgp.cloud.appwrite.io/v1?x=1",
    "https://user@cloud.appwrite.io/v1",
    "https://127.0.0.1/v1",
    "",
  ])("refuses the address %j", (endpoint) => {
    expect(() => readTarget(asked, { ...env, ARTHAVEDA_INFRA_ENDPOINT: endpoint })).toThrow();
  });

  it("refuses the operator key and never repeats what was typed", () => {
    expect(checkTypedKey(KEY, "another-key")).toBe(KEY);
    expect(() => checkTypedKey(KEY, KEY)).toThrow("operator key");
    for (const typed of ["", "short", "canary value with spaces in it"]) {
      expect(() => checkTypedKey(typed, undefined)).toThrow(/^That is not an API key\.$/);
    }
  });

  it("gives the app a short list of settings, with no key and none of the operator's", () => {
    const from = {
      PATH: "p",
      ARTHAVEDA_INFRA_API_KEY: "canary-value",
      ARTHAVEDA_GEMINI_API_KEY: "canary-value",
      NODE_OPTIONS: "canary-value",
    };
    const target = readTarget(asked, env);
    const given = appEnvironment(target, from);
    expect(JSON.stringify(given)).not.toContain("canary-value");
    expect(Object.keys(given).filter((name) => /KEY/.test(name))).toEqual([]);
    expect(given.ARTHAVEDA_ADMIN_SECRET).not.toBe(
      appEnvironment(target, from).ARTHAVEDA_ADMIN_SECRET,
    );
  });
});

describe("what each request carries inside", () => {
  it("drops every header only a platform may set, then adds its own for admin", () => {
    const forged = {
      host: "127.0.0.1:4000",
      cookie: "a=b",
      "x-appwrite-key": "forged",
      "x-appwrite-client-ip": "203.0.113.9",
      "x-appwrite-user-id": "forged",
      "x-forwarded-for": "203.0.113.9",
      "x-forwarded-host": "evil.example",
      forwarded: "for=203.0.113.9",
      "x-real-ip": "203.0.113.9",
      connection: "keep-alive",
    };
    expect(innerHeaders(forged, "/api/admin/me", OUTER, KEY)).toEqual({
      host: "127.0.0.1:4000",
      cookie: "a=b",
      "x-appwrite-key": KEY,
      "x-appwrite-client-ip": "127.0.0.1",
    });
    for (const url of ["/", "/administrator", "/_next/static/x.js", "/api/other"]) {
      expect(innerHeaders(forged, url, OUTER, KEY), url).toEqual({
        host: "127.0.0.1:4000",
        cookie: "a=b",
      });
    }
  });

  it("translates only its own address, so the app still refuses any other origin", () => {
    const origin = (value: string) =>
      innerHeaders({ origin: value }, "/api/admin/session", OUTER, KEY).origin;
    expect(origin(OUTER)).toBe(INNER_ORIGIN);
    for (const other of ["http://127.0.0.1:4001", "http://localhost:4000", "null", INNER_ORIGIN]) {
      expect(origin(other)).toBe(other === INNER_ORIGIN ? undefined : other);
    }
  });
});

it("is not part of the product", () => {
  const root = resolve(import.meta.dirname, "../..");
  for (const folder of ["apps/web/src", "packages", "functions", "infrastructure"]) {
    const files = readdirSync(join(root, folder), { recursive: true, withFileTypes: true });
    for (const file of files) {
      if (!file.isFile() || !/\.(ts|tsx|json)$/.test(file.name)) continue;
      if (/node_modules|[\\/]dist/.test(file.parentPath)) continue;
      const text = readFileSync(join(file.parentPath, file.name), "utf8");
      expect(text.includes("admin-hosted-local"), file.name).toBe(false);
    }
  }
});
