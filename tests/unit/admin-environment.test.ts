import { describe, expect, it } from "vitest";
import { readAdminSettings, resolveAdminRuntime } from "@arthaveda/admin";

const local = new Headers({ host: "127.0.0.1:3187" });
const simulated = {
  ARTHAVEDA_ADMIN_IDENTITY: "simulated",
  ARTHAVEDA_ADMIN_SIM_SEED: "made-up-seed-000001",
  ARTHAVEDA_ADMIN_SIM_STATE: "dist/made-up-state.json",
};
const appwrite = {
  ARTHAVEDA_ADMIN_IDENTITY: "appwrite",
  ARTHAVEDA_ADMIN_SECRET: Buffer.alloc(32, 7).toString("base64"),
  ARTHAVEDA_ADMIN_ORIGIN: "https://admin.example.test",
  APPWRITE_SITE_API_ENDPOINT: "https://appwrite.example.test/v1",
  APPWRITE_SITE_PROJECT_ID: "made-up-project",
};
const siteHeaders = new Headers({
  "x-appwrite-key": "made-up-key",
  "x-appwrite-client-ip": "203.0.113.9",
  "x-forwarded-for": "198.51.100.1",
});
const mode = (env: Record<string, string>, headers = local) => readAdminSettings(env, headers).mode;

describe("simulated mode (F-01)", () => {
  it("starts only with a seed, a state file under dist and a loopback host", () => {
    expect(mode(simulated)).toBe("simulated");
    expect(mode(simulated, new Headers({ host: "localhost:3000" }))).toBe("simulated");
  });

  it.each([
    ["an Appwrite variable", { APPWRITE_SITE_PROJECT_ID: "x" }],
    ["an infrastructure variable", { ARTHAVEDA_INFRA_API_KEY: "x" }],
    ["a real data target", { ARTHAVEDA_DATA_TARGET: "hosted" }],
    ["no seed", { ARTHAVEDA_ADMIN_SIM_SEED: "" }],
    ["a short seed", { ARTHAVEDA_ADMIN_SIM_SEED: "short" }],
    ["a state file elsewhere", { ARTHAVEDA_ADMIN_SIM_STATE: "tests/state.json" }],
  ])("refuses %s", (_, extra) => {
    expect(mode({ ...simulated, ...extra })).toBe("off");
  });

  it.each(["example.com", "127.0.0.1.example.com", "10.0.0.5:3187", ""])(
    "refuses the host %s on every request",
    (host) => {
      expect(mode(simulated, new Headers({ host }))).toBe("off");
    },
  );
});

describe("missing or wrong settings (F-02)", () => {
  it("is off by default and for unknown values", async () => {
    expect(mode({})).toBe("off");
    expect(mode({ ARTHAVEDA_ADMIN_IDENTITY: "Appwrite" })).toBe("off");
    expect(await resolveAdminRuntime({}, local)).toBeNull();
  });

  it("needs every Appwrite setting, and takes the address only from Appwrite's header", () => {
    expect(readAdminSettings(appwrite, siteHeaders)).toMatchObject({
      mode: "appwrite",
      clientAddress: "203.0.113.9",
    });
    for (const name of Object.keys(appwrite)) {
      const without = { ...appwrite, [name]: "" };
      expect(mode(without, siteHeaders), name).toBe("off");
    }
    expect(mode(appwrite, local)).toBe("off");
  });

  it.each([
    ["ARTHAVEDA_ADMIN_SECRET", Buffer.alloc(16).toString("base64")],
    ["ARTHAVEDA_ADMIN_SECRET", "not base64 at all, but long enough to look like it!!"],
    ["ARTHAVEDA_ADMIN_ORIGIN", "http://admin.example.test"],
    ["ARTHAVEDA_ADMIN_ORIGIN", "https://admin.example.test/"],
    ["APPWRITE_SITE_API_ENDPOINT", "http://appwrite.example.test/v1"],
  ])("refuses a bad %s", (name, value) => {
    expect(mode({ ...appwrite, [name]: value }, siteHeaders)).toBe("off");
  });
});
