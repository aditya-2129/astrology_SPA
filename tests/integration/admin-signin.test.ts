import { describe, expect, it } from "vitest";
import { ADMIN_ROUTES, type AdminRouteName } from "@arthaveda/admin";
import { simulatedCode, simulatedRecoveryCodes } from "@arthaveda/admin/simulated-accounts";
import { open, seal } from "../../packages/admin/src/cookies.ts";
import { totpCode } from "../../packages/admin/src/simulated/totp.ts";
import { Browser, SEED, account, adminFixture, signedIn } from "./admin-fixture.ts";

const SESSION = "av_admin_sim";
const adminRoutes = Object.entries(ADMIN_ROUTES)
  .filter(([, route]) => route.access === "admin")
  .map(([name]) => name as AdminRouteName);

describe("sign-in (A-01, A-02)", () => {
  it("takes the owner through both steps to every owner page and route", async () => {
    const f = await adminFixture();
    const browser = new Browser(f);
    const first = await browser.password("owner");
    expect(first.data).toEqual({ next: "verify" });
    expect((await browser.call("GET me")).code).toBe("mfa_required");
    expect((await browser.verify(f.nextCode("owner"))).data).toEqual({ next: "home" });
    for (const route of adminRoutes.filter((r) => r.startsWith("GET ") && !r.includes("[id]"))) {
      expect((await browser.call(route)).status, route).toBe(200);
    }
    const me = (await browser.call("GET me")).data;
    expect(me).toMatchObject({ roles: ["owner"], via: "totp", simulated: true });
    const actions = f.auditRows().map((r) => r.actionCode);
    expect(actions).toEqual(expect.arrayContaining(["signin.password", "signin.mfa"]));
  });

  it("answers every wrong sign-in the same way, after the same minimum time", async () => {
    const f = await adminFixture();
    const answers = [];
    const attempts: [string, string | undefined][] = [
      ["owner", "not-the-password"],
      ["nobody", "not-the-password"],
      ["outsider", undefined],
      ["unconfirmed", undefined],
    ];
    for (const [name, password] of attempts) {
      const browser = new Browser(f);
      const slept = f.slept.length;
      const answer = await browser.password(name, password);
      const body = { ...answer.body };
      delete body.requestId;
      answers.push({
        status: answer.status,
        body,
        cookies: answer.headers.getSetCookie(),
        waited: f.slept.slice(slept),
      });
    }
    expect(answers[0]).toEqual({
      status: 401,
      body: { ok: false, code: "signin_failed" },
      cookies: [],
      waited: [1000],
    });
    for (const answer of answers) expect(answer).toEqual(answers[0]);
    // The sessions made for the outsider and the unconfirmed member were deleted.
    expect(f.identity.sessions.size).toBe(0);
    const failed = f.auditRows().filter((r) => r.actionCode === "signin.password");
    expect(failed).toHaveLength(4);
    expect(failed.every((r) => r.actorId === "anonymous" && r.outcome === "failed")).toBe(true);
  });

  it("refuses a body that is not exactly an email and a password", async () => {
    const f = await adminFixture();
    const browser = new Browser(f);
    for (const body of [{}, { email: "a@b.c" }, { email: "a@b.c", password: "x", role: "owner" }]) {
      expect((await browser.call("POST session", { body })).code).toBe("invalid_request");
    }
    expect((await browser.call("POST session", { raw: "not json" })).code).toBe("invalid_request");
  });
});

describe("a password alone gives nothing (A-03)", () => {
  it("is refused by every protected route and page check", async () => {
    const f = await adminFixture();
    const browser = new Browser(f);
    await browser.password("owner");
    for (const route of adminRoutes) {
      const path = route.split(" ")[1]!.replace("[id]", "mem-owner");
      expect((await browser.call(route, { path })).code, route).toBe("mfa_required");
    }
  });

  it("is still refused during first enrolment, up to the challenge", async () => {
    const f = await adminFixture();
    const browser = new Browser(f);
    expect((await browser.password("new-owner")).data).toEqual({ next: "enrol" });
    const started = (await browser.call("POST enrolment/start")).data;
    expect(started.uri).toContain("otpauth://totp/");
    const code = totpCode(started.setupKey, f.clock.nowMs());
    const confirmed = await browser.call("POST enrolment/confirm", { body: { code } });
    expect(confirmed.data).toEqual({ next: "verify_next_code" });
    for (const route of adminRoutes) {
      const path = route.split(" ")[1]!.replace("[id]", "mem-owner");
      expect((await browser.call(route, { path })).code, route).toBe("mfa_required");
    }
    // The first code is used up.
    expect((await browser.verify(code)).code).toBe("code_invalid");
    f.clock.advanceSeconds(30);
    expect((await browser.verify(totpCode(started.setupKey, f.clock.nowMs()))).ok).toBe(true);
    const codes = await browser.call("POST recovery-codes");
    expect(codes.data.codes.length).toBeGreaterThan(0);
    expect((await browser.call("GET me")).data.recoveryCodesMissing).toBe(false);
  });
});

describe("enrolment grants and interruptions (A-04)", () => {
  it("needs an open grant", async () => {
    const f = await adminFixture();
    const late = new Browser(f);
    expect((await late.password("late-owner")).data).toEqual({ next: "enrol" });
    expect((await late.call("POST enrolment/start")).code).toBe("enrolment_closed");
    expect((await late.call("POST enrolment/confirm", { body: { code: "123456" } })).code).toBe(
      "enrolment_closed",
    );
    const enrolled = new Browser(f);
    await enrolled.password("owner");
    expect((await enrolled.call("POST enrolment/start")).code).toBe("enrolment_closed");
  });

  it("closes a grant after an hour", async () => {
    const f = await adminFixture();
    f.clock.advanceSeconds(61 * 60);
    const browser = new Browser(f);
    await browser.password("new-owner");
    expect((await browser.call("POST enrolment/start")).code).toBe("enrolment_closed");
  });

  it("can be started again after stopping before the first code", async () => {
    const f = await adminFixture();
    const one = new Browser(f);
    await one.password("new-owner");
    const first = (await one.call("POST enrolment/start")).data;
    const two = new Browser(f);
    expect((await two.password("new-owner")).data).toEqual({ next: "enrol" });
    const second = (await two.call("POST enrolment/start")).data;
    expect(second.setupKey).not.toBe(first.setupKey);
  });

  it("finishes turning MFA on if it stopped between the code and the switch", async () => {
    const f = await adminFixture();
    const one = new Browser(f);
    await one.password("new-owner");
    const { setupKey } = (await one.call("POST enrolment/start")).data;
    // Confirmed and recorded, but the run stopped before MFA was turned on.
    const original = f.identity.forSession.bind(f.identity);
    f.identity.forSession = (secret) => ({
      ...original(secret),
      enableMfa: () => Promise.reject(new Error("stopped")),
    });
    const stopped = await one.call("POST enrolment/confirm", {
      body: { code: totpCode(setupKey, f.clock.nowMs()) },
    });
    expect(stopped.ok).toBe(false);
    f.identity.forSession = original;
    const two = new Browser(f);
    expect((await two.password("new-owner")).data).toEqual({ next: "verify" });
    expect((await two.call("GET me")).code).toBe("mfa_required");
    f.clock.advanceSeconds(30);
    expect((await two.verify(totpCode(setupKey, f.clock.nowMs()))).ok).toBe(true);
    expect((await two.call("GET me")).ok).toBe(true);
  });

  it("is not offered to someone already signed in", async () => {
    const f = await adminFixture();
    const owner = await signedIn(f, "owner");
    expect((await owner.call("POST enrolment/start")).code).toBe("invalid_transition");
  });
});

describe("codes (A-05)", () => {
  it("refuses wrong, expired and malformed codes, and deletes the session after five", async () => {
    const f = await adminFixture();
    const browser = new Browser(f);
    await browser.password("owner");
    expect((await browser.verify("12345")).code).toBe("invalid_request");
    expect((await browser.verify("abcdef")).code).toBe("invalid_request");
    const old = simulatedCode(SEED, "owner", f.clock.nowMs() - 90_000);
    expect((await browser.verify(old)).code).toBe("code_invalid");
    for (let i = 0; i < 4; i += 1) {
      expect((await browser.verify(`00000${i}`)).code).toBe("code_invalid");
    }
    expect(browser.cookies.has(SESSION)).toBe(false);
    expect(f.identity.sessions.size).toBe(0);
  });

  it("accepts a code once, also in another session and at the same moment", async () => {
    const f = await adminFixture();
    const one = new Browser(f);
    const two = new Browser(f);
    await one.password("owner");
    await two.password("owner");
    const code = f.nextCode("owner");
    const both = await Promise.all([one.verify(code), two.verify(code)]);
    expect(both.map((a) => a.status).sort()).toEqual([200, 401]);
    const three = new Browser(f);
    await three.password("owner");
    expect((await three.verify(code)).code).toBe("code_invalid");
    // Also just after a claim window boundary.
    f.clock.advanceSeconds(300 - ((f.clock.nowMs() / 1000) % 300) - 1);
    const edge = simulatedCode(SEED, "owner", f.clock.nowMs());
    const four = new Browser(f);
    await four.password("owner");
    expect((await four.verify(edge)).ok).toBe(true);
    f.clock.advanceSeconds(2);
    const five = new Browser(f);
    await five.password("owner");
    expect((await five.verify(edge)).code).toBe("code_invalid");
  });
});

describe("recovery codes (A-06)", () => {
  it("works once and allows no member change or publication", async () => {
    const f = await adminFixture();
    const [code] = simulatedRecoveryCodes(SEED, "sim-owner");
    const browser = new Browser(f);
    await browser.password("owner");
    expect((await browser.verify(code!, "recovery")).ok).toBe(true);
    expect((await browser.call("GET me")).data.via).toBe("recovery");
    const publish = await browser.call("POST releases/publish", { body: {} });
    expect(publish.code).toBe("fresh_auth_required");
    const change = await browser.call("PATCH members/[id]", {
      path: "members/mem-content",
      body: {},
    });
    expect(change.code).toBe("fresh_auth_required");

    const again = new Browser(f);
    await again.password("owner");
    expect((await again.verify(code!, "recovery")).code).toBe("code_invalid");

    // An authenticator challenge lifts the restriction.
    expect((await browser.confirm("owner")).ok).toBe(true);
    expect((await browser.call("POST releases/publish", { body: {} })).code).toBe(
      "invalid_request",
    );
  });

  it("lets the person replace the authenticator, keeping them out until it is proven", async () => {
    const f = await adminFixture();
    const [code, second, third] = simulatedRecoveryCodes(SEED, "sim-owner");
    const browser = new Browser(f);
    const other = await signedIn(f, "owner");
    await browser.password("owner");
    await browser.verify(code!, "recovery");
    const copied = browser.cookies.get(SESSION)!;
    const removed = await browser.call("POST authenticator/remove");
    expect(removed.data).toEqual({ next: "signin", recorded: true });
    expect(browser.cookies.has(SESSION)).toBe(false);
    expect((await other.call("GET me")).code).toBe("session_required");
    // A copy of the cookie from before the removal is useless too (security review D3).
    const thief = new Browser(f);
    thief.cookies.set(SESSION, copied);
    expect((await thief.call("GET me")).code).toBe("session_required");
    expect((await browser.password("owner")).data).toEqual({ next: "enrol" });
    expect((await browser.call("GET me")).code).toBe("mfa_required");
    const { setupKey } = (await browser.call("POST enrolment/start")).data;
    f.clock.advanceSeconds(30);
    await browser.call("POST enrolment/confirm", {
      body: { code: totpCode(setupKey, f.clock.nowMs()) },
    });
    f.clock.advanceSeconds(30);
    expect((await browser.verify(totpCode(setupKey, f.clock.nowMs()))).ok).toBe(true);
    expect((await browser.call("GET me")).ok).toBe(true);
    // The page now replaces the codes. Until that worked, the old ones open the door, and we say so.
    const isOld = async () => (await browser.call("GET overview")).data.recoveryCodesOld;
    const withOld = async (old: string) => {
      const someone = new Browser(f);
      await someone.password("owner");
      return (await someone.verify(old, "recovery")).ok;
    };
    expect(await isOld()).toBe(true);
    expect(await withOld(second!)).toBe(true);
    f.clock.advanceSeconds(1);
    expect((await browser.call("POST recovery-codes")).ok).toBe(true);
    expect(await isOld()).toBe(false);
    expect(await withOld(third!)).toBe(false);
  });
});

describe("time limits (A-07)", () => {
  it("ends an idle session at exactly 30 minutes", async () => {
    const f = await adminFixture();
    const browser = await signedIn(f, "owner");
    f.clock.advanceSeconds(30 * 60 - 1);
    expect((await browser.call("GET me")).ok).toBe(true);
    // Reading does not extend it.
    f.clock.advanceSeconds(1);
    expect((await browser.call("GET me")).code).toBe("session_required");
    expect(browser.cookies.has(SESSION)).toBe(false);
  });

  it("extends on touch but never past 8 hours", async () => {
    const f = await adminFixture();
    const browser = await signedIn(f, "owner");
    // Signed in 30 seconds ago at the latest.
    for (let i = 0; i < 19; i += 1) {
      f.clock.advanceSeconds(25 * 60);
      expect((await browser.call("POST session/touch")).ok, `touch ${i}`).toBe(true);
    }
    f.clock.advanceSeconds(5 * 60 - 31);
    const last = await browser.call("POST session/touch");
    expect(last.data.idleExpiresAt).toBe(last.data.absoluteExpiresAt);
    f.clock.advanceSeconds(1);
    expect((await browser.call("POST session/touch")).code).toBe("session_required");
  });

  it("gives 10 minutes to finish the second step", async () => {
    const f = await adminFixture();
    const browser = new Browser(f);
    await browser.password("owner");
    f.clock.advanceSeconds(10 * 60 - 1);
    expect((await browser.verify("000000")).code).toBe("code_invalid");
    f.clock.advanceSeconds(1);
    expect((await browser.verify("000000")).code).toBe("session_required");
    expect(f.identity.sessions.size).toBe(0);
  });
});

describe("ending sessions (A-08)", () => {
  it("sign-out makes the old cookie useless", async () => {
    const f = await adminFixture();
    const browser = await signedIn(f, "owner");
    const stolen = browser.cookies.get(SESSION)!;
    expect((await browser.call("DELETE session")).ok).toBe(true);
    expect(browser.cookies.has(SESSION)).toBe(false);
    browser.cookies.set(SESSION, stolen);
    expect((await browser.call("GET me")).code).toBe("session_required");
  });

  it("signs out the other sessions and keeps this one", async () => {
    const f = await adminFixture();
    const one = await signedIn(f, "owner");
    const two = await signedIn(f, "owner");
    expect((await one.call("POST session/others/sign-out")).data).toEqual({ recorded: true });
    expect((await two.call("GET me")).code).toBe("session_required");
    expect((await one.call("GET me")).ok).toBe(true);
    await f.identity.deleteUserSessions("sim-owner");
    expect((await one.call("GET me")).code).toBe("session_required");
  });

  it("clears the cookie even when the identity service and audit log are down", async () => {
    let broken = false;
    const f = await adminFixture({
      wrapStore: (store) => ({
        get: (t, id) => store.get(t, id),
        list: (t, q) => store.list(t, q),
        commit: (ops) => (broken ? Promise.reject(new Error("down")) : store.commit(ops)),
      }),
    });
    const browser = await signedIn(f, "owner");
    broken = true;
    f.identity.fault = "unreachable";
    expect((await browser.call("DELETE session")).ok).toBe(true);
    expect(browser.cookies.size).toBe(1);
    expect(browser.cookies.has(SESSION)).toBe(false);
    expect(f.logs.join()).toContain("audit_write_failed");
  });
});

describe("cookies (A-09)", () => {
  it("refuses a changed, shortened, swapped or old-key cookie", async () => {
    const f = await adminFixture();
    const browser = await signedIn(f, "owner");
    const good = browser.cookies.get(SESSION)!;
    const device = browser.cookies.get("av_admin_device_sim")!;
    const payload = open(f.runtime.secret, SESSION, good)!;
    const bad = [
      `${good.slice(0, -2)}${good.endsWith("AA") ? "BB" : "AA"}`,
      good.slice(0, -8),
      device,
      seal(Buffer.alloc(32, 9), SESSION, payload),
      seal(f.runtime.secret, "av_admin_device_sim", payload),
      seal(f.runtime.secret, SESSION, { ...payload, v: 2 }),
      "",
    ];
    for (const value of bad) {
      browser.cookies.set(SESSION, value);
      expect((await browser.call("GET me")).code, value.slice(0, 12)).toBe("session_required");
    }
    // Claiming another person's ID does not help, even with the right key.
    browser.cookies.set(
      SESSION,
      seal(f.runtime.secret, SESSION, { ...payload, userId: "sim-owner-two" }),
    );
    expect((await browser.call("GET me")).code).toBe("session_required");
  });

  it("sets the attributes from the plan", async () => {
    const f = await adminFixture();
    const answer = await new Browser(f).password("owner");
    const [cookie] = answer.headers.getSetCookie();
    expect(cookie).toContain("HttpOnly; Secure; SameSite=Strict");
    expect(cookie).toContain("Path=/");
    expect(cookie).not.toContain("Domain");
    expect(answer.headers.get("cache-control")).toBe("private, no-store");
    expect(account("owner").userId).toBe("sim-owner");
  });
});

describe("audit failures at sign-in (E-02)", () => {
  async function failing(action: string) {
    let on = false;
    const f = await adminFixture({
      wrapStore: (store) => ({
        get: (t, id) => store.get(t, id),
        list: (t, q) => store.list(t, q),
        commit: (ops) =>
          on && ops.some((o) => o.kind === "create" && o.data.actionCode === action)
            ? Promise.reject(new Error("down"))
            : store.commit(ops),
      }),
    });
    on = true;
    return f;
  }

  it("refuses a successful sign-in that cannot be recorded", async () => {
    const f = await failing("signin.password");
    const answer = await new Browser(f).password("owner");
    expect(answer.code).toBe("unavailable");
    expect(answer.headers.getSetCookie()).toEqual([]);
    expect(f.identity.sessions.size).toBe(0);
    const wrong = await new Browser(f).password("owner", "not-the-password");
    expect(wrong.code).toBe("signin_failed");
  });

  it("refuses a second step that cannot be recorded and deletes the session", async () => {
    const f = await failing("signin.mfa");
    const browser = new Browser(f);
    await browser.password("owner");
    expect((await browser.verify(f.nextCode("owner"))).code).toBe("unavailable");
    expect(browser.cookies.has(SESSION)).toBe(false);
    expect(f.identity.sessions.size).toBe(0);
  });
});
