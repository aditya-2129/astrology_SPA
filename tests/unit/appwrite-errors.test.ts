import { describe, expect, it } from "vitest";
import { mapAppwriteError } from "../../packages/database/src/appwrite/errors.ts";

describe("Appwrite error mapping (T-G7)", () => {
  it("maps conflict, limit, not_found, invalid, unavailable, and unknown_outcome and drops messages", () => {
    const secretMsg = "secret-provider-detail-never-keep";

    const conflict1 = mapAppwriteError(
      { type: "transaction_conflict", code: 409, message: secretMsg },
      "during_commit",
    );
    expect(conflict1.code).toBe("conflict");
    expect(conflict1.providerType).toBe("transaction_conflict");
    expect(conflict1.message).not.toContain(secretMsg);

    expect(
      mapAppwriteError(
        { type: "row_already_exists", code: 409, message: secretMsg },
        "before_commit",
      ).code,
    ).toBe("conflict");
    expect(
      mapAppwriteError(
        { type: "row_unique_constraint_violation", code: 409, message: secretMsg },
        "during_commit",
      ).code,
    ).toBe("conflict");
    expect(
      mapAppwriteError(
        { type: "column_limit_exceeded", code: 400, message: secretMsg },
        "during_commit",
      ).code,
    ).toBe("limit");
    expect(
      mapAppwriteError({ type: "row_not_found", code: 404, message: secretMsg }, "read").code,
    ).toBe("not_found");
    expect(
      mapAppwriteError({ type: "general_argument_invalid", code: 400, message: secretMsg }, "read")
        .code,
    ).toBe("invalid");
    expect(mapAppwriteError({ code: 429, message: secretMsg }, "before_commit").code).toBe(
      "unavailable",
    );
    expect(
      mapAppwriteError(
        Object.assign(new Error(secretMsg), { code: "ECONNREFUSED" }),
        "before_commit",
      ).code,
    ).toBe("unavailable");

    // During commit: 5xx, timeout, and connection loss map to unknown_outcome.
    expect(mapAppwriteError({ code: 503, message: secretMsg }, "during_commit").code).toBe(
      "unknown_outcome",
    );
    expect(
      mapAppwriteError(Object.assign(new Error(secretMsg), { code: "ETIMEDOUT" }), "during_commit")
        .code,
    ).toBe("unknown_outcome");
    expect(
      mapAppwriteError(Object.assign(new Error(secretMsg), { code: "ECONNRESET" }), "during_commit")
        .code,
    ).toBe("unknown_outcome");
    expect(mapAppwriteError({ code: 408, message: secretMsg }, "during_commit").code).toBe(
      "unknown_outcome",
    );
    expect(mapAppwriteError({ code: 408, message: secretMsg }, "before_commit").code).toBe(
      "invalid",
    );
  });
});
