/** Codes, QR codes, browser names and settings of customer accounts. */
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  ACCOUNT_NOTICES,
  qrGrid,
  readAccountSettings,
  resolveAccountRuntime,
} from "@arthaveda/accounts";
import { messageText } from "../../packages/accounts/src/services/challenge.ts";
import {
  browserLabel,
  cleanRecoveryCode,
  codeFrom,
  digestCanonical,
  findSigninCode,
} from "@arthaveda/core";

describe("codes", () => {
  it("uses 32 letters without look-alikes, five random bits each", () => {
    const all = codeFrom(Uint8Array.from({ length: 256 }, (_, i) => i)).replaceAll("-", "");
    const counts = new Map<string, number>();
    for (const letter of all) counts.set(letter, (counts.get(letter) ?? 0) + 1);
    expect(counts.size).toBe(32);
    expect([...counts.values()].every((n) => n === 8)).toBe(true);
    expect(all).not.toMatch(/[01IO]/);
    expect(codeFrom(new Uint8Array(12))).toBe("2222-2222-2222");
  });

  it("finds exactly one code in a message, also typed by hand", () => {
    expect(findSigninCode("My code: AV7K-2M9P-XQ4T\nOnly send")).toBe("AV7K-2M9P-XQ4T");
    expect(findSigninCode("av7k\u20112m9p\u2013xq4t.")).toBe("AV7K-2M9P-XQ4T");
    expect(findSigninCode("AV7K-2M9P-XQ4T and again AV7K-2M9P-XQ4T")).toBe("AV7K-2M9P-XQ4T");
    for (const text of [
      "",
      "Only send this if you",
      "AV7K-2M9P",
      "AV7K 2M9P XQ4T",
      "AV7K-2M9P-XQ4T-AAAA",
      "XAV7K-2M9P-XQ4T",
      "AV7K-2M9P-XQ4O",
      "AV7K-2M9P-XQ4T AV7K-2M9P-XQ4U",
    ]) {
      expect(findSigninCode(text), text).toBeNull();
    }
  });

  it("reads a recovery code however it is typed", () => {
    const code = "ABCD-EFGH-JKLM-NPQR-STUV";
    for (const typed of [
      code,
      code.toLowerCase(),
      code.replaceAll("-", " "),
      " ABCDEFGHJKLMNPQRSTUV ",
    ]) {
      expect(cleanRecoveryCode(typed)).toBe(code);
    }
    for (const typed of ["", "ABCD", `${code}A`, code.replace("A", "0"), 5, null, "A".repeat(99)]) {
      expect(cleanRecoveryCode(typed)).toBeNull();
    }
  });

  it("names a browser only roughly", () => {
    const chrome =
      "Mozilla/5.0 (Linux; Android 15; SM-S921B) Chrome/140.0.7339.51 Mobile Safari/537.36";
    expect(browserLabel(chrome)).toBe("Chrome on Android");
    expect(browserLabel(`${chrome} Instagram 300.0`)).toBe("App browser on Android");
    expect(browserLabel("Mozilla/5.0 (iPhone; CPU) Version/19.0 Safari/604.1")).toBe(
      "Safari on iPhone or iPad",
    );
    expect(browserLabel(null)).toBe("Browser");
    expect(browserLabel("<script>")).toBe("Browser");
  });
});

describe("QR code", () => {
  // Made with the Python library qrcode 8.2 (byte mode, level L, mask 3) and read back with
  // zxing-cpp on 24 December 2026.
  it.each([
    ["a", 1, 21, "2a29499fa66525ef"],
    ["x", 100, 37, "8b651798f136df12"],
    ["y", 150, 45, "661f52d70430d2e3"],
    ["z", 230, 53, "76f0da65dae1f034"],
    ["Q", 500, 77, "2ab048e8a4e2253e"],
    ["W", 700, 89, "eae3c73ce243664a"],
    ["k", 850, 97, "a470f9883c3c934c"],
  ])("equals an independent one for %s x %i", (letter, count, size, expected) => {
    const grid = qrGrid(letter.repeat(count), 3);
    expect(grid).toHaveLength(size);
    const bits = grid.map((row) => row.map((d) => (d ? "1" : "0")).join("")).join("");
    expect(createHash("sha256").update(bits).digest("hex").slice(0, 16)).toBe(expected);
  });
  it.each(["en", "hi"] as const)("a camera can read the one for the message (%s)", (language) => {
    const code = "ABCD-EFGH-JKLM-NPQR";
    for (const purpose of ["sign_in", "change_number"] as const) {
      const message = messageText(purpose, code, language);
      expect(message).toContain(code);
      const link = `https://wa.me/919999999999?text=${encodeURIComponent(message)}`;
      // More squares than this get too small on a screen.
      expect(qrGrid(link).length).toBeLessThanOrEqual(85);
    }
  });
  it("refuses a text that is too long", () => {
    expect(() => qrGrid("x".repeat(900))).toThrow(RangeError);
  });
});

it("never changes a released notice", () => {
  expect(ACCOUNT_NOTICES.en.version).toBe("account-notice.v1");
  expect(digestCanonical(ACCOUNT_NOTICES.en)).toMatchInlineSnapshot(
    `"ca2cd41b0f16c94ffea0091a39ecfefa112cdb4184104fc4fe145e32bd9e58ec"`,
  );
  expect(ACCOUNT_NOTICES.hi.version).toBe("account-notice.hi.v1");
  expect(digestCanonical(ACCOUNT_NOTICES.hi)).toMatchInlineSnapshot(
    `"98fd3c0351b4f393b440b8a49cc9e532df8503aa2559d092a88537fb930ca24b"`,
  );
});

describe("settings", () => {
  const local = new Headers({ host: "127.0.0.1:3187" });
  const key = (fill: number, size = 32) => Buffer.alloc(size, fill).toString("base64");
  const simulated = {
    ARTHAVEDA_ACCOUNTS: "simulated",
    ARTHAVEDA_ADMIN_SIM_SEED: "made-up-seed-000001",
    ARTHAVEDA_ADMIN_SIM_STATE: "dist/made-up-state.json",
  };
  const hosted = {
    ARTHAVEDA_ACCOUNTS: "appwrite",
    ARTHAVEDA_DATA_KEY_V1: key(1),
    ARTHAVEDA_LOOKUP_KEY: key(2),
    ARTHAVEDA_GUEST_SECRET: key(3),
    ARTHAVEDA_ACCOUNT_SECRET: key(4),
    ARTHAVEDA_CHECKOUT_ORIGIN: "https://www.example.test",
    APPWRITE_SITE_API_ENDPOINT: "https://appwrite.example.test/v1",
    APPWRITE_SITE_PROJECT_ID: "made-up-project",
    ARTHAVEDA_WHATSAPP_APP_SECRET: "a".repeat(32),
    ARTHAVEDA_WHATSAPP_VERIFY_TOKEN: "b".repeat(32),
    ARTHAVEDA_WHATSAPP_PHONE_NUMBER_ID: "100000000000001",
    ARTHAVEDA_WHATSAPP_ACCOUNT_ID: "100000000000002",
    ARTHAVEDA_WHATSAPP_NUMBER: "910000000000",
  };
  const site = new Headers({
    "x-appwrite-key": "made-up-key",
    "x-appwrite-client-ip": "203.0.113.9",
  });
  const mode = (env: Record<string, string>, headers = local) =>
    readAccountSettings(env, headers).mode;

  it("is off by default, for unknown values and next to real settings", async () => {
    expect(mode({})).toBe("off");
    expect(mode({ ...simulated, ARTHAVEDA_ACCOUNTS: "on" })).toBe("off");
    expect(await resolveAccountRuntime({}, local)).toBeNull();
    expect(mode(simulated)).toBe("simulated");
    expect(mode({ ...simulated, APPWRITE_SITE_PROJECT_ID: "x" })).toBe("off");
    expect(mode(simulated, new Headers({ host: "example.com" }))).toBe("off");
  });

  it("needs every hosted setting, each valid and different", async () => {
    expect(mode(hosted, site)).toBe("appwrite");
    for (const name of Object.keys(hosted)) {
      expect(mode({ ...hosted, [name]: "" }, site), name).toBe("off");
    }
    for (const [name, value] of [
      ["ARTHAVEDA_ACCOUNT_SECRET", key(3)],
      ["ARTHAVEDA_ACCOUNT_SECRET", key(1)],
      ["ARTHAVEDA_ACCOUNT_SECRET", key(4, 16)],
      ["ARTHAVEDA_WHATSAPP_APP_SECRET", "short"],
      ["ARTHAVEDA_WHATSAPP_VERIFY_TOKEN", "a".repeat(32)],
      ["ARTHAVEDA_WHATSAPP_NUMBER", "+910000000000"],
    ] as const) {
      expect(mode({ ...hosted, [name]: value }, site), `${name}=${value}`).toBe("off");
    }
    expect(mode(hosted, local)).toBe("off");
    const runtime = await resolveAccountRuntime(hosted, site);
    expect(runtime?.checkout).toMatchObject({ mode: "appwrite", clientAddress: "203.0.113.9" });
  });
});
