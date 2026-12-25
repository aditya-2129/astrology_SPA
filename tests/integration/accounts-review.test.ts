/** What the security review of Phase 06 found, so that it stays fixed. */
import { describe, expect, it } from "vitest";
import { messageCall } from "@arthaveda/accounts/simulated-whatsapp";
import { StoreError, type RowStore } from "@arthaveda/database";
import {
  ACCOUNT_COOKIE,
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

describe("signing out while others save (audit 1)", () => {
  it("ends the session even when this browser cannot be forgotten", async () => {
    for (const [conflicts, status] of [
      [4, 200],
      [6, 503],
    ] as const) {
      const { f, c } = await seed();
      await c.remember();
      let left = 0;
      const store = new Proxy(f.store as RowStore, {
        get(target, name) {
          const own = Reflect.get(target, name) as unknown;
          if (typeof own !== "function") return own;
          return async (...args: unknown[]) => {
            const forgets =
              name === "commit" &&
              (args[0] as { table: string; rowId: string }[]).some(
                (op) => op.table === "customer_access" && op.rowId.startsWith(BROWSER_ROW),
              );
            if (forgets && left > 0) {
              left -= 1;
              throw new StoreError("conflict", "made up");
            }
            return (await Reflect.apply(own, target, args)) as unknown;
          };
        },
      });
      const BROWSER_ROW = f.rows("customer_access").find((r) => r.kind === "browser")!
        .$id as string;
      left = conflicts;
      const copy = new Map(c.cookies);
      c.accounts = f.accountsFor({ store });
      const answer = await c.on("POST account/sign-out", { scope: "here", forget: true });
      expect(answer.status).toBe(status);
      expect(c.cookies.has(ACCOUNT_COOKIE)).toBe(false);
      c.accounts = f.accounts;
      for (const [name, value] of copy) c.cookies.set(name, value);
      expect((await c.account()).code).toBe("signed_out");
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
    // A made-up cookie does not help.
    const fake = from(f, 9);
    fake.cookies.set(BROWSER_COOKIE, "made-up");
    expect((await fake.begin()).code).toBe("busy");
    // The extra starts are few, and then the normal limits count again.
    const codes = [];
    for (let i = 0; i < 5; i += 1) codes.push((await c.begin()).code);
    expect(codes.at(-1)).toBe("busy");
  });

  it("keeps the starts of a remembered browser apart from those of a stolen session (R2)", async () => {
    const { f, c } = await seed();
    await c.remember();
    const thief = from(f, 9);
    thief.cookies.set(ACCOUNT_COOKIE, c.cookies.get(ACCOUNT_COOKIE)!);
    for (let i = 0; i < 25; i += 1) await thief.begin();
    expect((await thief.begin()).code).toBe("busy");
    for (let n = 1; n <= 3; n += 1) {
      for (let i = 0; i < 20; i += 1) await from(f, n).begin("9000000003");
    }
    c.cookies.delete(ACCOUNT_COOKIE);
    await c.verified();
    expect((await c.finish()).data).toEqual({ next: "account" });
  });

  it("limits what an account can add, never what removes or protects (M3, R1, R3)", async () => {
    const { f, c } = await seed();
    const ref = await c.order();
    const order = f.rows("orders").at(-1)!.$id;
    const link = () => c.on("POST account/orders/[ref]/link", {}, ref);
    const unlink = () => c.on("POST account/orders/unlink", { order });
    for (let i = 0; i < 40; i += 1) {
      expect((await link()).status).toBe(200);
      expect((await unlink()).status).toBe(200);
    }
    expect((await link()).code).toBe("busy");
    // Nothing to do: nothing is saved, counted or refused.
    const before = f.store.snapshot();
    for (let i = 0; i < 50; i += 1) {
      expect((await unlink()).status).toBe(200);
      const forget = await c.on("POST account/forget-browser", { scope: "others" });
      expect(forget.status).toBe(200);
    }
    expect(f.store.snapshot()).toEqual(before);
    // Others are not affected.
    const other = from(f, 5);
    await other.join(KNOWN_NUMBER);
    const theirs = await other.order();
    expect((await other.on("POST account/orders/[ref]/link", {}, theirs)).status).toBe(200);
    // A new recovery code has a limit of its own, and the way out has none.
    const codes = [];
    for (let i = 0; i < 21; i += 1) codes.push((await c.on("POST account/recovery-code")).code);
    expect(codes.indexOf("busy")).toBe(20);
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

  it("still stops it for someone who cannot sign in again", async () => {
    const { f, c, code } = await seed();
    await c.remember();
    await (await from(f, 1).verified(OTHER_NUMBER)).recover(code);
    f.clock.advanceSeconds(HOUR);
    const stop = (body: object) => c.on("POST account/cancel-change", body);
    // Also a remembered browser: WhatsApp may ask it for the code at the next sign-in.
    expect((await stop({ withoutCode: false })).code).toBe("recent_needed");
    expect((await stop({})).code).toBe("invalid_request");
    expect((await stop({ withoutCode: true })).status).toBe(200);
    expect((await c.account()).data.numberChangesAt).toBeNull();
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
