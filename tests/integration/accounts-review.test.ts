/** What the security review of Phase 06 found, so that it stays fixed. */
import { describe, expect, it } from "vitest";
import { messageCall } from "@arthaveda/accounts/simulated-whatsapp";
import type { RowStore } from "@arthaveda/database";
import {
  BROWSER_COOKIE,
  Customer,
  KNOWN_NUMBER,
  OTHER_NUMBER,
  accountsFixture,
  type AccountsFixture,
} from "./accounts-fixture.ts";

const HOUR = 3600;
const from = (f: AccountsFixture, n: number) =>
  new Customer(f, f.accountsFor({ address: `198.51.100.${n}` }));
const seed = async () => {
  const f = await accountsFixture();
  const c = new Customer(f);
  const code = await c.join();
  return { f, c, code };
};

/**
 * Plays one request again and again, each time with something else happening at the next moment:
 * after the 1st, 2nd, 3rd... read of an access, or before a save of an account. Ends when the
 * request has no such moment left. Each time, `late` is the browser whose request is interrupted.
 */
async function atEveryMoment(
  when: "read" | "save",
  prepare: () => Promise<{
    late: Customer;
    between: () => Promise<{ status: number }>;
    request: (late: Customer) => Promise<{ status: number; code?: string | undefined }>;
    after: (answer: { status: number; code?: string | undefined }) => Promise<void>;
  }>,
): Promise<void> {
  for (let moment = 1; ; moment += 1) {
    const { late, between, request, after } = await prepare();
    let seen = 0;
    let interruption: { status: number } | null = null;
    const step = async () => {
      seen += 1;
      if (seen === moment) interruption = await between();
    };
    const store = new Proxy(late.f.store as RowStore, {
      get(target, name) {
        const own = Reflect.get(target, name) as unknown;
        if (typeof own !== "function") return own;
        return async (...args: unknown[]) => {
          const saves =
            name === "commit" &&
            (args[0] as { table: string }[]).some((op) => op.table === "customers");
          if (saves && when === "save") await step();
          const result = (await Reflect.apply(own, target, args)) as unknown;
          if (name === "get" && args[0] === "customer_access" && when === "read") await step();
          return result;
        };
      },
    });
    late.accounts = late.f.accountsFor({ address: "198.51.100.77", store });
    const answer = await request(late);
    if (!interruption) {
      expect(moment).toBeGreaterThan(1);
      return;
    }
    expect(interruption).toMatchObject({ status: 200 });
    late.accounts = late.f.accounts;
    await after(answer);
  }
}

describe("access that ends during a request (M1, L1)", () => {
  it("lets one recovery code work in one browser only", async () => {
    for (const when of ["read", "save"] as const) {
      await atEveryMoment(when, async () => {
        const { f, code } = await seed();
        const late = await from(f, 1).verified();
        const winner = await from(f, 2).verified();
        return {
          late,
          between: () => winner.recover(code),
          request: (browser) => browser.recover(code),
          after: async (answer) => {
            expect(answer.code).toBe("code_wrong");
            expect((await winner.account()).status).toBe(200);
          },
        };
      });
    }
  });

  it("does not remember a browser while everything is signed out", async () => {
    for (const when of ["read", "save"] as const) {
      await atEveryMoment(when, async () => {
        const { f, c } = await seed();
        const late = new Customer(f);
        for (const [name, value] of c.cookies) late.cookies.set(name, value);
        return {
          late,
          between: () => c.on("POST account/sign-out", { scope: "everywhere", forget: true }),
          request: (browser) => browser.remember(),
          after: async (answer) => {
            expect(answer.code).toBe("signed_out");
            const live = f
              .rows("customer_access")
              .filter((row) => row.kind === "browser" && !row.revokedAt);
            expect(live).toHaveLength(0);
          },
        };
      });
    }
  });

  it("stops a change of number for good, also at the last moment", async () => {
    for (const when of ["read", "save"] as const) {
      await atEveryMoment(when, async () => {
        const { f, c, code } = await seed();
        await (await from(f, 1).verified(OTHER_NUMBER)).recover(code);
        f.clock.advanceSeconds(48 * HOUR);
        return {
          late: await from(f, 2).verified(OTHER_NUMBER),
          between: () => c.on("POST account/cancel-change", { withoutCode: true }),
          request: (browser) => browser.recover(code),
          after: async (answer) => {
            expect(answer.status).toBeGreaterThanOrEqual(400);
            expect((await c.account()).data.ending).toBe("01");
          },
        };
      });
    }
  });

  it("makes a browser wait that was forgotten at the last moment", async () => {
    for (const when of ["read", "save"] as const) {
      await atEveryMoment(when, async () => {
        const { f, c, code } = await seed();
        await c.remember();
        const late = await from(f, 1).verified(OTHER_NUMBER);
        late.cookies.set(BROWSER_COOKIE, c.cookies.get(BROWSER_COOKIE)!);
        return {
          late,
          between: () => c.on("POST account/forget-browser", { scope: "this" }),
          request: (browser) => browser.recover(code),
          after: async () => {
            // Refused, or told to wait. The number did not change.
            expect((await c.account()).data.ending).toBe("01");
          },
        };
      });
    }
  });
});

describe("limits that cannot be turned against an owner (M2, M3)", () => {
  it("lets a remembered browser sign in while strangers fill the limit for everyone", async () => {
    const { f, c } = await seed();
    await c.remember();
    await c.on("POST account/sign-out", { scope: "here", forget: false });
    let last: string | undefined;
    for (let n = 1; n <= 3; n += 1) {
      for (let i = 0; i < 20; i += 1) last = (await from(f, n).begin("9000000003")).code;
    }
    expect(last).toBe("busy");
    expect((await from(f, 9).begin()).code).toBe("busy");
    await c.verified();
    expect((await c.finish()).data).toEqual({ next: "account" });
    // It has a limit of its own. A made-up cookie does not get it.
    const fake = from(f, 9);
    fake.cookies.set(BROWSER_COOKIE, "made-up");
    expect((await fake.begin()).code).toBe("busy");
    const codes = [];
    for (let i = 0; i < 12; i += 1) codes.push((await c.begin()).code);
    expect(codes).toContain("busy");
  });

  it("limits changes in an account, but never what protects it", async () => {
    const { f, c } = await seed();
    const ref = await c.order();
    const codes: (string | undefined)[] = [];
    for (let i = 0; i < 21; i += 1) {
      codes.push((await c.on("POST account/orders/[ref]/link", {}, ref)).code);
      codes.push(
        (await c.on("POST account/orders/unlink", { order: f.rows("orders")[0]!.$id })).code,
      );
    }
    expect(codes.slice(0, 40).every((code) => code === undefined)).toBe(true);
    expect(codes.slice(40)).toEqual(["busy", "busy"]);
    const before = f.rows("audit_logs").length;
    await c.on("POST account/orders/[ref]/link", {}, ref);
    expect(f.rows("audit_logs")).toHaveLength(before);
    // A new recovery code has its own limit, and the way out has none.
    expect((await c.on("POST account/recovery-code")).status).toBe(200);
    for (let i = 0; i < 20; i += 1) await c.on("POST account/recovery-code");
    expect((await c.on("POST account/recovery-code")).code).toBe("busy");
    expect((await c.on("POST account/cancel-change", { withoutCode: false })).status).toBe(200);
    const out = await c.on("POST account/sign-out", { scope: "everywhere", forget: true });
    expect(out.status).toBe(200);
  });
});

describe("stopping a change without losing the account (M4)", () => {
  it("asks for a fresh sign-in first, which stops the change and gives a new code", async () => {
    const { f, c, code } = await seed();
    await (await from(f, 1).verified(OTHER_NUMBER)).recover(code);
    f.clock.advanceSeconds(HOUR);
    const refused = await c.on("POST account/cancel-change", { withoutCode: false });
    expect(refused.code).toBe("recent_needed");
    expect((await c.account()).data).toMatchObject({ hasRecoveryCode: true });
    expect((await c.account()).data.numberChangesAt).not.toBeNull();
    await c.verified();
    expect((await c.recover(code)).data.next).toBe("recovery_code");
    expect((await c.account()).data).toMatchObject({
      hasRecoveryCode: true,
      numberChangesAt: null,
    });
  });

  it("still stops it for someone who has lost the code, or whose browser is remembered", async () => {
    for (const remembered of [false, true]) {
      const { f, c, code } = await seed();
      if (remembered) await c.remember();
      await (await from(f, 1).verified(OTHER_NUMBER)).recover(code);
      f.clock.advanceSeconds(HOUR);
      const answer = await c.on("POST account/cancel-change", { withoutCode: !remembered });
      expect(answer.status).toBe(200);
      expect((await c.account()).data.numberChangesAt).toBeNull();
    }
    const { c } = await seed();
    expect((await c.on("POST account/cancel-change", {})).code).toBe("invalid_request");
  });
});

it("handles a good message beside a malformed one in the same call (N1)", async () => {
  const f = await accountsFixture();
  const c = new Customer(f);
  await c.begin();
  const message = { text: c.text, from: `91${KNOWN_NUMBER}`, at: f.clock.nowMs() };
  const call = messageCall(f.own.whatsapp, [message, message]) as {
    entry: { changes: { value: { messages: Record<string, unknown>[] } }[] }[];
  };
  call.entry[0]!.changes[0]!.value.messages[0]!.timestamp = { toString: 1, valueOf: 1 };
  expect((await f.deliver(JSON.stringify(call))).status).toBe(200);
  expect((await c.on("GET signin/status")).data).toEqual({ state: "verified" });
});
