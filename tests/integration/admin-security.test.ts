/** Regressions from the Phase 04 security review. See docs/phase-04/security-review.md. */
import { describe, expect, it } from "vitest";
import { totpCode } from "../../packages/admin/src/simulated/totp.ts";
import { Browser, adminFixture, key, signedIn, type AdminFixture } from "./admin-fixture.ts";

async function team() {
  const fixture = await adminFixture();
  const owner = await signedIn(fixture, "owner");
  const list = await owner.call("GET members");
  const member = (name: string) =>
    (list.data.members as { id: string; userId: string; roles: string[] }[]).find(
      (m) => m.userId === `sim-${name}`,
    )!;
  return { fixture, owner, member };
}

describe("a reused idempotency key never reports another member's change as done", () => {
  it("refuses it for a removal, and the second member stays", async () => {
    const { fixture, owner, member } = await team();
    const idempotencyKey = key();
    const remove = (name: string) =>
      owner.call("DELETE members/[id]", {
        path: `members/${member(name).id}`,
        body: { expectedRoles: member(name).roles, idempotencyKey },
      });
    expect((await remove("content")).data).toMatchObject({ replayed: false });
    expect((await remove("content")).data).toMatchObject({ replayed: true });
    expect((await remove("support")).code).toBe("idempotency_mismatch");
    expect(fixture.identity.members.some((m) => m.userId === "sim-support")).toBe(true);
  });

  it("refuses it for an acknowledgement", async () => {
    const { owner, member } = await team();
    const idempotencyKey = key();
    const reconcile = (name: string) =>
      owner.call("POST members/[id]/reconcile", {
        path: `members/${member(name).id}/reconcile`,
        body: { expectedRoles: member(name).roles, idempotencyKey },
      });
    expect((await reconcile("content")).data).toMatchObject({ replayed: false });
    expect((await reconcile("content")).data).toMatchObject({ replayed: true });
    expect((await reconcile("support")).code).toBe("idempotency_mismatch");
  });
});

describe("one session cannot fill the audit log", () => {
  const rows = (fixture: Awaited<ReturnType<typeof adminFixture>>, action: string, out: string) =>
    fixture.auditRows().filter((r) => r.actionCode === action && r.outcome === out);

  it("records refused code attempts once, however many are sent", async () => {
    const fixture = await adminFixture();
    const browser = new Browser(fixture);
    await browser.password("owner");
    const cookies = new Map(browser.cookies);
    for (let i = 0; i < 12; i += 1) {
      // A caller that keeps the cookie the server cleared.
      for (const [name, value] of cookies) browser.cookies.set(name, value);
      await browser.verify("000000");
    }
    expect(rows(fixture, "signin.mfa", "denied")).toHaveLength(1);
  });

  it("records a replayed sign-out once", async () => {
    const fixture = await adminFixture();
    const browser = await signedIn(fixture, "owner");
    const cookies = new Map(browser.cookies);
    for (let i = 0; i < 5; i += 1) {
      for (const [name, value] of cookies) browser.cookies.set(name, value);
      expect((await browser.call("DELETE session")).ok).toBe(true);
    }
    expect(rows(fixture, "session.signed_out", "success")).toHaveLength(1);
  });
});

describe("an authenticator added outside this app does not count (D1)", () => {
  /** What someone with only the password can do by calling the identity service directly. */
  async function addDirectly(f: AdminFixture, name: string): Promise<string> {
    const { email, password } = f.identity.users.get(`sim-${name}`)!;
    const { secret } = await f.identity.createPasswordSession({
      email,
      password,
      durationSeconds: 3600,
    });
    const own = f.identity.forSession(secret);
    const { setupKey } = await own.startAuthenticator();
    await own.confirmAuthenticator(totpCode(setupKey, f.clock.nowMs()));
    await own.enableMfa();
    f.clock.advanceSeconds(30);
    return setupKey;
  }

  it.each(["new-owner", "late-owner"])("refuses the second step for %s", async (name) => {
    const f = await adminFixture();
    const setupKey = await addDirectly(f, name);
    const browser = new Browser(f);
    expect((await browser.password(name)).data).toEqual({ next: "verify" });
    const answer = await browser.verify(totpCode(setupKey, f.clock.nowMs()));
    expect(answer.code).toBe("enrolment_closed");
    expect((await browser.call("GET me")).code).toBe("mfa_required");
  });

  it("refuses it also after the person removed their own authenticator", async () => {
    const f = await adminFixture();
    const owner = await signedIn(f, "owner");
    expect((await owner.call("POST authenticator/remove")).ok).toBe(true);
    const setupKey = await addDirectly(f, "owner");
    const thief = new Browser(f);
    await thief.password("owner");
    expect((await thief.verify(totpCode(setupKey, f.clock.nowMs()))).code).toBe("enrolment_closed");
  });

  it("does not finish setup when the record cannot be saved", async () => {
    const f = await adminFixture({
      wrapStore: (store) => ({
        get: (t, id) => store.get(t, id),
        list: (t, q) => store.list(t, q),
        commit: (ops) =>
          ops.some((o) => o.kind === "create" && o.data.actionCode === "mfa.enrolled")
            ? Promise.reject(new Error("down"))
            : store.commit(ops),
      }),
    });
    const browser = new Browser(f);
    await browser.password("new-owner");
    const { setupKey } = (await browser.call("POST enrolment/start")).data;
    const answer = await browser.call("POST enrolment/confirm", {
      body: { code: totpCode(setupKey, f.clock.nowMs()) },
    });
    expect(answer.code).toBe("unavailable");
    f.clock.advanceSeconds(30);
    expect((await browser.verify(totpCode(setupKey, f.clock.nowMs()))).code).toBe(
      "enrolment_closed",
    );
  });
});

describe("repeated refusals (D6)", () => {
  it("are recorded once per person, capability and hour, and always refused", async () => {
    const f = await adminFixture();
    const browser = await signedIn(f, "support");
    const denied = () => f.auditRows().filter((r) => r.actionCode === "access.denied");
    for (let i = 0; i < 5; i += 1) {
      expect((await browser.call("GET audit")).code).toBe("forbidden");
    }
    expect(denied()).toHaveLength(1);
    expect((await browser.call("GET members")).code).toBe("forbidden");
    expect(denied()).toHaveLength(2);
    f.clock.advanceSeconds(3600);
    await browser.password("support");
    await browser.verify(f.nextCode("support"));
    expect((await browser.call("GET audit")).code).toBe("forbidden");
    expect(denied()).toHaveLength(3);
  });
});
