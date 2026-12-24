import { describe, expect, it } from "vitest";
import { readCheckoutSettings, resolveCheckoutRuntime } from "@arthaveda/checkout";

const local = new Headers({ host: "127.0.0.1:3187" });
const simulated = {
  ARTHAVEDA_CHECKOUT: "simulated",
  ARTHAVEDA_ADMIN_SIM_SEED: "made-up-seed-000001",
  ARTHAVEDA_ADMIN_SIM_STATE: "dist/made-up-state.json",
};
const key = (fill: number, size = 32) => Buffer.alloc(size, fill).toString("base64");
const appwrite = {
  ARTHAVEDA_CHECKOUT: "appwrite",
  ARTHAVEDA_DATA_KEY_V1: key(1),
  ARTHAVEDA_LOOKUP_KEY: key(2),
  ARTHAVEDA_GUEST_SECRET: key(3),
  ARTHAVEDA_CHECKOUT_ORIGIN: "https://www.example.test",
  APPWRITE_SITE_API_ENDPOINT: "https://appwrite.example.test/v1",
  APPWRITE_SITE_PROJECT_ID: "made-up-project",
};
const site = new Headers({
  "x-appwrite-key": "made-up-key",
  "x-appwrite-client-ip": "203.0.113.9",
  "x-forwarded-for": "198.51.100.1",
});
const mode = (env: Record<string, string>, headers = local) =>
  readCheckoutSettings(env, headers).mode;

describe("checkout settings", () => {
  it("is off by default and for unknown values", async () => {
    expect(mode({})).toBe("off");
    expect(mode({ ARTHAVEDA_CHECKOUT: "on" })).toBe("off");
    expect(await resolveCheckoutRuntime({}, local)).toBeNull();
  });

  it.each([
    ["an Appwrite variable", { APPWRITE_SITE_PROJECT_ID: "x" }],
    ["an infrastructure variable", { ARTHAVEDA_INFRA_API_KEY: "x" }],
    ["a real data target", { ARTHAVEDA_DATA_TARGET: "hosted" }],
    ["a short seed", { ARTHAVEDA_ADMIN_SIM_SEED: "short" }],
    ["a state file elsewhere", { ARTHAVEDA_ADMIN_SIM_STATE: "tests/state.json" }],
  ])("refuses the simulation next to %s", (_, extra) => {
    expect(mode(simulated)).toBe("simulated");
    expect(mode({ ...simulated, ...extra })).toBe("off");
    expect(mode(simulated, new Headers({ host: "example.com" }))).toBe("off");
  });

  it("needs every hosted setting, and takes the address only from Appwrite's header", async () => {
    expect(readCheckoutSettings(appwrite, site)).toMatchObject({
      mode: "appwrite",
      clientAddress: "203.0.113.9",
    });
    for (const name of Object.keys(appwrite)) {
      expect(mode({ ...appwrite, [name]: "" }, site), name).toBe("off");
    }
    expect(mode(appwrite, local)).toBe("off");
    const logs: string[] = [];
    const logger = { write: (entry: object) => void logs.push(JSON.stringify(entry)) };
    const runtime = await resolveCheckoutRuntime(appwrite, site, logger);
    expect(runtime).toMatchObject({ mode: "appwrite", origin: "https://www.example.test" });
    expect(logs).toEqual([]);
  });

  it.each([
    ["ARTHAVEDA_DATA_KEY_V1", key(1, 16)],
    ["ARTHAVEDA_DATA_KEY_V2", "not a key"],
    ["ARTHAVEDA_LOOKUP_KEY", key(1)],
    ["ARTHAVEDA_GUEST_SECRET", key(2)],
    ["ARTHAVEDA_DATA_KEY_V2", key(1)],
    ["ARTHAVEDA_CHECKOUT_ORIGIN", "http://www.example.test"],
    ["ARTHAVEDA_CHECKOUT_ORIGIN", "https://www.example.test/"],
  ])("refuses a weak, repeated or wrong %s", (name, value) => {
    expect(mode({ ...appwrite, [name]: value }, site)).toBe("off");
  });
});
