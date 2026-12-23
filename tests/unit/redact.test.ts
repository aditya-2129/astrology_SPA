import { describe, expect, it } from "vitest";
import { ALLOWED_LOG_KEYS, redact, sanitizeLogEntry } from "@arthaveda/core";

describe("redaction and log allowlist (T-E20)", () => {
  it("removes seeded secrets, tokens, phones, emails, birth data, and nested error causes", () => {
    const inner = new Error("secret sk-1234567890abcdef phone +919876543210");
    const outer = new Error("email person@example.com dob 1990-01-01", { cause: inner });
    const payload = {
      apiKey: "av_sec_1234567890",
      token: "raw-token-value",
      phone: "+919876543210",
      email: "person@example.com",
      birthDate: "1990-01-01",
      birthTime: "06:15",
      birthPlace: "Jaipur",
      subjectSealed: "ciphertext",
      headers: { "x-appwrite-key": "super-secret" },
      note: "Contact person@example.com or +919876543210 with Bearer abcdef1234567890",
      error: outer,
    };

    const redacted = redact(payload);
    const json = JSON.stringify(redacted);
    expect(json).not.toContain("av_sec_1234567890");
    expect(json).not.toContain("sk-1234567890abcdef");
    expect(json).not.toContain("raw-token-value");
    expect(json).not.toContain("9876543210");
    expect(json).not.toContain("person@example.com");
    expect(json).not.toContain("1990-01-01");
    expect(json).not.toContain("06:15");
    expect(json).not.toContain("Jaipur");
    expect(json).not.toContain("ciphertext");
    expect(json).not.toContain("super-secret");
    expect(json).not.toContain("abcdef1234567890");
  });

  it("strips every log key outside the strict allowlist", () => {
    const clean = sanitizeLogEntry({
      time: "2026-12-23T12:00:00.000Z",
      level: "info",
      event: "job.claimed",
      requestId: "req-1",
      functionId: "report-engine",
      jobId: "job_123",
      stage: "prepare",
      attempt: 1,
      durationMs: 12,
      code: "ok",
      message: "must drop",
      headers: { "x-appwrite-key": "secret" },
      orderId: "ord_123",
      error: new Error("boom"),
    });
    expect(
      Object.keys(clean).every((k) => (ALLOWED_LOG_KEYS as readonly string[]).includes(k)),
    ).toBe(true);
    expect(clean).not.toHaveProperty("message");
    expect(clean).not.toHaveProperty("headers");
    expect(clean).not.toHaveProperty("orderId");
    expect(clean).not.toHaveProperty("error");
  });
});
