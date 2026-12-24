import { describe, expect, it } from "vitest";
import { simulatedPassword } from "@arthaveda/admin/simulated-accounts";
import { networkOf } from "../../packages/admin/src/throttle.ts";
import { Browser, SEED, adminFixture, signedIn, type AdminFixture } from "./admin-fixture.ts";

const wrong = (f: AdminFixture, address: string, name = "owner") =>
  new Browser(f, f.runtimeFor(address)).password(name, "not-the-password");

const codes = async (run: () => Promise<{ code: string | undefined }>, times: number) => {
  const out = [];
  for (let i = 0; i < times; i += 1) out.push((await run()).code);
  return out;
};

const throttledRows = (f: AdminFixture) =>
  f.auditRows().filter((r) => r.actionCode === "signin.throttled");

describe("password limits (C-01)", () => {
  it("stops one account from one address after 5, also for the right password", async () => {
    const f = await adminFixture();
    expect(await codes(() => wrong(f, "203.0.113.1"), 5)).toEqual(Array(5).fill("signin_failed"));
    const sixth = await new Browser(f, f.runtimeFor("203.0.113.1")).password("owner");
    expect([sixth.status, sixth.code]).toEqual([429, "throttled"]);
    expect(Number(sixth.headers.get("retry-after"))).toBeGreaterThan(0);
    // One row for the lockout, not one per request.
    await wrong(f, "203.0.113.1");
    expect(throttledRows(f)).toHaveLength(1);
    f.clock.advanceSeconds(15 * 60);
    expect((await new Browser(f, f.runtimeFor("203.0.113.1")).password("owner")).ok).toBe(true);
  });

  it("stops one address after 10, whatever accounts it names", async () => {
    const f = await adminFixture();
    let i = 0;
    const seen = await codes(() => wrong(f, "203.0.113.2", `made-up-${(i += 1)}`), 11);
    expect(seen.slice(0, 10)).toEqual(Array(10).fill("signin_failed"));
    expect(seen[10]).toBe("throttled");
  });

  it("stops one account after 20 an hour across addresses, real or not", async () => {
    for (const name of ["owner", "nobody"]) {
      const f = await adminFixture();
      let i = 0;
      const seen = await codes(() => wrong(f, `198.51.100.${(i += 1)}`, name), 21);
      expect(seen.slice(0, 20), name).toEqual(Array(20).fill("signin_failed"));
      expect(seen[20], name).toBe("throttled");
    }
  });

  it("holds under parallel requests, restarts and a second instance", async () => {
    const f = await adminFixture();
    const together = await Promise.all(Array.from({ length: 12 }, () => wrong(f, "203.0.113.3")));
    expect(together.filter((a) => a.code === "signin_failed").length).toBeLessThanOrEqual(5);
    // A new runtime on the same store: what a restart or second instance sees.
    expect((await wrong(f, "203.0.113.3")).code).toBe("throttled");
    expect((await wrong(f, "203.0.113.3")).code).toBe("throttled");
  });

  it("counts an IPv6 /64 as one address", () => {
    expect(networkOf("2001:db8:1:2:3:4:5:6")).toBe("2001:db8:1:2");
    expect(networkOf("2001:0db8:0001:0002::9")).toBe("2001:db8:1:2");
    expect(networkOf("2001:db8::1")).toBe("2001:db8:0:0");
    expect(networkOf("::ffff:203.0.113.9")).toBe("203.0.113.9");
    expect(networkOf("203.0.113.9")).toBe("203.0.113.9");
  });
});

describe("a known device (C-02)", () => {
  it("still signs in when the account and global limits are used up", async () => {
    const f = await adminFixture();
    const owner = await signedIn(f, "owner");
    await owner.call("DELETE session");
    let i = 0;
    await codes(() => wrong(f, `192.0.2.${(i += 1)}`), 21);
    for (let n = 0; n < 300; n += 1) await wrong(f, `10.${n % 250}.1.1`, `made-up-${n}`);
    expect((await wrong(f, "10.9.9.9", "someone-else")).code).toBe("throttled");
    expect((await new Browser(f).password("owner")).code).toBe("throttled");
    expect((await owner.password("owner")).ok).toBe(true);
    // The known device has its own limit.
    const seen = await codes(() => owner.password("owner", "not-the-password"), 10);
    expect(seen.at(-1)).toBe("throttled");
  }, 60_000);
});

describe("counters that cannot be used (C-03)", () => {
  it("refuses sign-in", async () => {
    for (const broken of ["get", "commit"] as const) {
      const f = await adminFixture({
        wrapStore: (store) => ({
          get: (t, id) =>
            broken === "get" && t === "usage_counters"
              ? Promise.reject(new Error("down"))
              : store.get(t, id),
          list: (t, q) => store.list(t, q),
          commit: (ops) =>
            broken === "commit" && ops.some((o) => o.table === "usage_counters")
              ? Promise.reject(new Error("down"))
              : store.commit(ops),
        }),
      });
      const answer = await new Browser(f).password("owner");
      expect([answer.status, answer.code], broken).toEqual([503, "unavailable"]);
      expect(f.identity.sessions.size).toBe(0);
    }
  });
});

describe("code limits", () => {
  it("allows 15 wrong codes an hour for an account, across sessions", async () => {
    const f = await adminFixture();
    const seen: (string | undefined)[] = [];
    let n = 0;
    for (let session = 0; session < 4; session += 1) {
      const browser = new Browser(f, f.runtimeFor(`203.0.113.${20 + session}`));
      await browser.password("owner");
      for (let i = 0; i < 5; i += 1) {
        seen.push((await browser.verify(String((n += 1)).padStart(6, "0"))).code);
        if (seen.at(-1) === "throttled") break;
      }
    }
    expect(seen.filter((c) => c === "code_invalid")).toHaveLength(15);
    expect(seen.at(-1)).toBe("throttled");
  });

  it("does not use up attempts with correct codes", async () => {
    const f = await adminFixture();
    const owner = await signedIn(f, "owner");
    for (let i = 0; i < 20; i += 1) expect((await owner.confirm("owner")).ok).toBe(true);
  });
});

describe("what is stored (C-04)", () => {
  it("keeps no email or address in any row, log or error", async () => {
    const f = await adminFixture();
    const address = "203.0.113.200";
    for (let i = 0; i < 6; i += 1) await wrong(f, address);
    const browser = new Browser(f, f.runtimeFor("2001:db8:5:6::1"));
    await browser.password("owner");
    await browser.verify(f.nextCode("owner"));
    const stored = JSON.stringify(f.store.snapshot()) + f.logs.join();
    for (const secret of [
      "owner@example.test",
      "@example.test",
      address,
      "2001:db8",
      "not-the-password",
      simulatedPassword(SEED, "owner"),
    ]) {
      expect(stored, secret).not.toContain(secret);
    }
  });
});
