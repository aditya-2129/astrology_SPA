import { describe, expect, it } from "vitest";
import { createFixedClock, createSeededIdSource } from "@arthaveda/core";
import { MemoryRowStore, createTokensRepository } from "@arthaveda/database";

const NOW = "2026-12-23T12:00:00.000Z";
const PEPPER = "test-pepper-fixture";

describe("access_tokens repository (T-E18)", () => {
  it("never stores raw token and enforces purpose, expiry, revocation, and use limit", async () => {
    const clock = createFixedClock(NOW);
    const store = new MemoryRowStore({ now: () => clock.nowIso() });
    const tokens = createTokensRepository({
      store,
      clock,
      idSource: createSeededIdSource("tok-18"),
    });

    await expect(
      tokens.issue({
        purpose: "guest_order",
        maxUses: 1,
        ttlSeconds: 60,
        pepper: PEPPER,
        pepperVersion: 1,
      }),
    ).rejects.toMatchObject({ code: "invalid" });

    const issued = await tokens.issue({
      purpose: "report_download",
      orderId: "ord_syn_1",
      maxUses: 2,
      ttlSeconds: 120,
      pepper: PEPPER,
      pepperVersion: 1,
    });
    expect(issued.rawToken.length).toBe(64);
    expect(issued.token.tokenHash).not.toBe(issued.rawToken);
    expect(JSON.stringify(await store.get("access_tokens", issued.token.$id))).not.toContain(
      issued.rawToken,
    );

    // Wrong purpose
    await expect(
      tokens.consume({
        rawToken: issued.rawToken,
        expectedPurpose: "guest_order",
        orderId: "ord_syn_1",
        pepper: PEPPER,
      }),
    ).rejects.toMatchObject({ code: "token_invalid" });

    // Wrong order
    await expect(
      tokens.consume({
        rawToken: issued.rawToken,
        expectedPurpose: "report_download",
        orderId: "ord_other",
        pepper: PEPPER,
      }),
    ).rejects.toMatchObject({ code: "token_invalid" });

    // Consume twice ok, third exhausted
    await tokens.consume({
      rawToken: issued.rawToken,
      expectedPurpose: "report_download",
      orderId: "ord_syn_1",
      pepper: PEPPER,
    });
    await tokens.consume({
      rawToken: issued.rawToken,
      expectedPurpose: "report_download",
      orderId: "ord_syn_1",
      pepper: PEPPER,
    });
    await expect(
      tokens.consume({
        rawToken: issued.rawToken,
        expectedPurpose: "report_download",
        orderId: "ord_syn_1",
        pepper: PEPPER,
      }),
    ).rejects.toMatchObject({ code: "token_exhausted" });

    // Expired token refused
    const expiring = await tokens.issue({
      purpose: "delivery_request",
      orderId: "ord_syn_2",
      maxUses: 1,
      ttlSeconds: 10,
      pepper: PEPPER,
      pepperVersion: 1,
    });
    clock.advanceSeconds(20);
    await expect(
      tokens.consume({
        rawToken: expiring.rawToken,
        expectedPurpose: "delivery_request",
        orderId: "ord_syn_2",
        pepper: PEPPER,
      }),
    ).rejects.toMatchObject({ code: "token_expired" });

    // Revoked token refused
    const revocable = await tokens.issue({
      purpose: "guest_order",
      orderId: "ord_syn_3",
      maxUses: 3,
      ttlSeconds: 300,
      pepper: PEPPER,
      pepperVersion: 1,
    });
    await tokens.revoke({ tokenId: revocable.token.$id, revokedCode: "manual_revoke" });
    await expect(
      tokens.consume({
        rawToken: revocable.rawToken,
        expectedPurpose: "guest_order",
        orderId: "ord_syn_3",
        pepper: PEPPER,
      }),
    ).rejects.toMatchObject({ code: "token_revoked" });
  });
});
