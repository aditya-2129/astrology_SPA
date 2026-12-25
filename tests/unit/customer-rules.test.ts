import { describe, expect, it } from "vitest";
import {
  AppError,
  checkBirthDate,
  cleanEmail,
  cleanName,
  cleanPlace,
  createFieldCipher,
  isBirthTime,
  keyedDigest,
  latestEndDate,
  normalizePhone,
  personalEndDate,
  redact,
} from "@arthaveda/core";

/** Made-up numbers. Never contacted. */
const E164 = "+919000000001";

describe("mobile numbers (B-01)", () => {
  it("gives one form for every accepted way of writing a number", () => {
    for (const text of [
      "9000000001",
      "09000000001",
      "919000000001",
      "+919000000001",
      "00919000000001",
      "+91 90000 00001",
      "+91-90000-00001",
      "(+91) 9000.000.001",
      " 90000\u201100001 ",
      "\u202a+91 90000 00001\u202c",
      "९००००००००१",
      "９００００００００１",
    ]) {
      expect(normalizePhone(text), JSON.stringify(text)).toEqual({ ok: true, e164: E164 });
    }
  });

  it("does not take a national number that starts with 91 for a country code", () => {
    expect(normalizePhone("9190000001")).toEqual({ ok: true, e164: "+919190000001" });
    expect(normalizePhone("919190000001")).toEqual({ ok: true, e164: "+919190000001" });
  });

  it("refuses other shapes and other countries", () => {
    for (const text of [
      "",
      "+",
      "900000000",
      "90000000011",
      "5000000001",
      "+915000000001",
      "+9109000000001",
      "02212345678",
      "9000000001 ext 2",
      "90000+00001",
      "9".repeat(41),
      "<b>9000000001</b>",
    ]) {
      expect(normalizePhone(text), text).toEqual({ ok: false, reason: "phone_invalid" });
    }
    for (const text of ["+14155550100", "00447700900000"]) {
      expect(normalizePhone(text)).toEqual({ ok: false, reason: "phone_country" });
    }
  });
});

describe("names, places and email (B-04)", () => {
  it("keeps any script and removes only extra spaces", () => {
    expect(cleanName("  Made   Up ")).toBe("Made Up");
    expect(cleanName("काल्पनिक नाम")).toBe("काल्पनिक नाम");
    expect(cleanName("க்\u200cஷ")).toBe("க்\u200cஷ");
    // Kept as typed. Screens show it as text.
    expect(cleanName("<b>Name</b>")).toBe("<b>Name</b>");
    expect(cleanPlace("Pune, Maharashtra")).toBe("Pune, Maharashtra");
  });

  it("refuses control and direction characters, empty, long and non-text values", () => {
    for (const bad of ["", "   ", "123", "a\u0000b", "a\u202eb", "x".repeat(81), 5, null, {}]) {
      expect(cleanName(bad)).toBeNull();
    }
    expect(cleanPlace("P")).toBeNull();
  });

  it("accepts ordinary addresses only", () => {
    expect(cleanEmail(" Person@Example.TEST ")).toBe("Person@example.test");
    for (const bad of ["a", "a@b", "a b@c.test", "a@b..test", "a@-b.test", "a@b.test\nx", null]) {
      expect(cleanEmail(bad)).toBeNull();
    }
  });
});

describe("birth details (B-03)", () => {
  // 23:59:59 and 00:00:00 in India.
  const before = Date.parse("2026-12-24T18:29:59.000Z");
  const after = Date.parse("2026-12-24T18:30:00.000Z");

  it("uses the date in India for the 18th birthday", () => {
    expect(checkBirthDate("2008-12-25", before)).toBe("under_age");
    expect(checkBirthDate("2008-12-25", after)).toBe("ok");
  });

  it("counts a 29 February birthday from 1 March", () => {
    expect(checkBirthDate("2008-02-29", Date.parse("2026-02-28T12:00:00Z"))).toBe("under_age");
    expect(checkBirthDate("2008-02-29", Date.parse("2026-03-01T12:00:00Z"))).toBe("ok");
  });

  it("refuses impossible, future and very old dates", () => {
    for (const bad of ["1990-02-31", "1990-13-01", "2026-12-26", "1899-12-31", "1-1-1990", 5]) {
      expect(checkBirthDate(bad, after)).toBe("date_invalid");
    }
  });

  it("knows a time of day", () => {
    expect(["00:00", "23:59"].every(isBirthTime)).toBe(true);
    expect(["24:00", "7:05", "", null].some(isBirthTime)).toBe(false);
  });
});

describe("sealed fields (C-06)", () => {
  const key = (fill: number) => Buffer.alloc(32, fill);
  const place = { table: "customers", rowId: "row-1", column: "phoneSealed" };

  it("opens only the same value in the same place", () => {
    const cipher = createFieldCipher(new Map([[1, key(1)]]));
    const sealed = cipher.seal(place, E164);
    expect(sealed).toMatch(/^s1\.1\./);
    expect(sealed).not.toBe(cipher.seal(place, E164));
    expect(cipher.open(place, sealed)).toBe(E164);
    const broken = [
      () => cipher.open({ ...place, rowId: "row-2" }, sealed),
      () => cipher.open({ ...place, column: "emailSealed" }, sealed),
      () => cipher.open(place, sealed.slice(0, -4)),
      () => cipher.open(place, sealed.replace("s1.1.", "s1.2.")),
      () => cipher.open(place, ""),
      () => createFieldCipher(new Map([[1, key(9)]])).open(place, sealed),
    ];
    for (const open of broken) {
      expect(open).toThrow(AppError);
      expect(open).toThrow("could not be opened");
    }
  });

  it("writes with the newest key and still reads older ones", () => {
    const old = createFieldCipher(new Map([[1, key(1)]])).seal(place, "text");
    const both = createFieldCipher(
      new Map([
        [1, key(1)],
        [2, key(2)],
      ]),
    );
    expect(both.open(place, old)).toBe("text");
    expect(both.seal(place, "text")).toMatch(/^s1\.2\./);
    expect(() => createFieldCipher(new Map())).toThrow(TypeError);
    expect(() => createFieldCipher(new Map([[1, Buffer.alloc(16)]]))).toThrow(TypeError);
  });

  it("makes digests that depend on key and purpose", () => {
    const base = keyedDigest(key(1), "phone", E164);
    expect(base).toMatch(/^[0-9a-f]{64}$/);
    expect(keyedDigest(key(2), "phone", E164)).not.toBe(base);
    expect(keyedDigest(key(1), "other", E164)).not.toBe(base);
    expect(() => keyedDigest(Buffer.alloc(8), "phone", E164)).toThrow(TypeError);
  });
});

describe("end dates and logs", () => {
  it("counts whole days", () => {
    const first = "2026-01-01T00:00:00.000Z";
    expect(personalEndDate(first, first)).toBe("2026-06-30T00:00:00.000Z");
    // Held for months and ended late: the latest date still counts.
    expect(personalEndDate("2026-07-20T00:00:00.000Z", first)).toBe("2026-07-30T00:00:00.000Z");
    expect(latestEndDate("2026-01-01T00:00:00.000Z")).toBe("2026-07-30T00:00:00.000Z");
  });

  it("masks bare Indian mobile numbers and birth fields", () => {
    for (const text of ["9000000001", "90000 00001", "call 9000-000-001 now", "+91 90000 00001"]) {
      expect(redact(text)).not.toMatch(/0001|00-001/);
    }
    expect(
      redact({ whatsapp: "x", timeOfBirth: "10:10", dateOfBirth: "x", placeOfBirth: "x" }),
    ).toEqual({
      whatsapp: "[REDACTED]",
      timeOfBirth: "[REDACTED]",
      dateOfBirth: "[REDACTED]",
      placeOfBirth: "[REDACTED]",
    });
  });

  it("leaves ordinary codes, dates and IDs alone", () => {
    for (const text of [
      "2026-12-24T12:00:00.000Z",
      "req_9000000001abcdef",
      "a9000000001b",
      "1798113600",
      "job_0123456789abcdef",
      "ordering_paused",
    ]) {
      expect(redact(text)).toBe(text);
    }
  });
});
