/**
 * The same behaviour against the simulated service and against the Appwrite adapter. The stub SDK
 * answers in Appwrite's shapes and error types, so the two cannot drift apart unnoticed. It is
 * not evidence of how hosted Appwrite behaves.
 */
import { describe, expect, it } from "vitest";
import { IdentityError, type IdentityPort } from "@arthaveda/core";
import { toAdminError } from "../../packages/admin/src/errors.ts";
import { codeText } from "../../apps/web/src/lib/admin-text.ts";
import { simulatedRecoveryCodes } from "@arthaveda/admin/simulated-accounts";
import { createAppwriteIdentity, type AppwriteIdentitySdk } from "@arthaveda/database/appwrite";
import { totpCode } from "../../packages/admin/src/simulated/totp.ts";
import type { SimulatedIdentity } from "../../packages/admin/src/simulated/identity.ts";
import { Browser, SEED, adminFixture } from "./admin-fixture.ts";

const APPWRITE_ERRORS: Record<string, [string, number]> = {
  invalid_credentials: ["user_invalid_credentials", 401],
  more_factors_required: ["user_more_factors_required", 401],
  invalid_code: ["user_invalid_token", 401],
  challenge_required: ["user_challenge_required", 401],
  session_invalid: ["general_unauthorized_scope", 401],
  not_permitted: ["user_unauthorized", 403],
  refused: ["user_authenticator_already_verified", 409],
  not_found: ["membership_not_found", 404],
  unavailable: ["general_server_error", 503],
  unknown_outcome: ["general_server_error", 500],
};

const providerError = (type: string, code: number) =>
  Object.assign(new Error("provider message with person@example.test"), { type, code });

async function thrown<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (!(error instanceof IdentityError)) throw error;
    const [type, code] = APPWRITE_ERRORS[error.code]!;
    throw providerError(type, code);
  }
}

function stubSdk(sim: SimulatedIdentity): AppwriteIdentitySdk {
  const sessionDoc = (s: {
    id: string;
    userId: string;
    createdAt: string;
    expiresAt: string;
    factors: readonly string[];
    mfaUpdatedAt: string | null;
  }) => ({
    $id: s.id,
    userId: s.userId,
    $createdAt: s.createdAt,
    expire: s.expiresAt,
    factors: [...s.factors],
    mfaUpdatedAt: s.mfaUpdatedAt ?? "",
  });
  const member = (m: Awaited<ReturnType<SimulatedIdentity["listMemberships"]>>[number]) => ({
    $id: m.id,
    userId: m.userId,
    teamId: m.teamId,
    confirm: m.confirmed,
    mfa: m.mfa,
    roles: [...m.roles],
    userName: m.displayName,
  });
  return {
    server: {
      createEmailPasswordSession: (p) =>
        thrown(async () => {
          const made = await sim.createPasswordSession({
            email: p.email,
            password: p.password,
            durationSeconds: p.duration,
          });
          return { ...sessionDoc(made.session), secret: made.secret };
        }),
      listMemberships: ({ queries }) =>
        thrown(async () => {
          const userId = queries
            .map((q) => JSON.parse(q) as { attribute?: string; values: string[] })
            .find((q) => q.attribute === "userId")?.values[0];
          const found = await sim.listMemberships(userId ? { userId } : undefined);
          return { memberships: found.map(member) };
        }),
      deleteUserSessions: ({ userId }) => thrown(() => sim.deleteUserSessions(userId)),
    },
    session(secret) {
      const own = sim.forSession(secret);
      let otpFactor: "totp" | "recovery" = "totp";
      return {
        get: () =>
          thrown(async () => {
            const { user } = await own.current();
            return { $id: user.id, status: user.enabled, mfa: user.mfa };
          }),
        getSession: () => thrown(async () => sessionDoc((await own.current()).session)),
        listSessions: async () => {
          const mine = sim.sessions.get(secret)!.userId;
          return {
            sessions: [...sim.sessions]
              .filter(([, s]) => s.userId === mine)
              // Hosted Appwrite did not mark the caller's own session (check C11).
              .map(([, s]) => ({ $id: s.id, current: false })),
          };
        },
        deleteSession: ({ sessionId }) =>
          thrown(async () => {
            if (sessionId === "current") await own.signOut("current");
            else {
              for (const [other, s] of sim.sessions) {
                if (s.id === sessionId) sim.sessions.delete(other);
              }
            }
          }),
        listMFAFactors: () => thrown(async () => ({ ...(await own.factors()) })),
        createMFAAuthenticator: () =>
          thrown(async () => {
            const made = await own.startAuthenticator();
            return { secret: made.setupKey, uri: made.uri };
          }),
        updateMFAAuthenticator: ({ otp }) => thrown(() => own.confirmAuthenticator(otp)),
        deleteMFAAuthenticator: () =>
          thrown(async () => {
            // Appwrite keeps the last verified factor for as long as MFA is on.
            const { user } = await own.current();
            const held = sim.users.get(user.id)!;
            if (held.mfa && held.totp?.verified) {
              throw providerError("user_authenticator_last_factor", 400);
            }
            await own.removeAuthenticator();
          }),
        updateMFA: ({ mfa }) =>
          thrown(async () => {
            if (mfa) return own.enableMfa();
            const { user, session } = await own.current();
            if (session.mfaUpdatedAt === null) throw new IdentityError("challenge_required");
            sim.users.get(user.id)!.mfa = false;
          }),
        createMFAChallenge: async ({ factor }) => {
          otpFactor = factor === "totp" ? "totp" : "recovery";
          return { $id: "challenge-1" };
        },
        updateMFAChallenge: ({ otp }) => thrown(() => own.completeChallenge(otpFactor, otp)),
        createMFARecoveryCodes: () =>
          thrown(async () => ({ recoveryCodes: await own.createRecoveryCodes() })),
        updateMFARecoveryCodes: () =>
          thrown(async () => ({ recoveryCodes: await own.replaceRecoveryCodes() })),
        updateMembership: (p) => thrown(() => own.setMemberRoles(p.membershipId, p.roles)),
        deleteMembership: (p) => thrown(() => own.removeMember(p.membershipId)),
      };
    },
  };
}

const PORTS: [string, ((sim: SimulatedIdentity) => IdentityPort) | undefined][] = [
  ["the simulated service", undefined],
  ["the Appwrite adapter", (sim) => createAppwriteIdentity(stubSdk(sim))],
];

describe.each(PORTS)("admin behaviour on %s", (_, wrapIdentity) => {
  const build = () => adminFixture(wrapIdentity ? { wrapIdentity } : {});

  it("signs in, refuses wrong input and signs out", async () => {
    const f = await build();
    expect((await new Browser(f).password("owner", "nope")).code).toBe("signin_failed");
    expect((await new Browser(f).password("outsider")).code).toBe("signin_failed");
    const owner = new Browser(f);
    expect((await owner.password("owner")).data).toEqual({ next: "verify" });
    expect((await owner.call("GET me")).code).toBe("mfa_required");
    expect((await owner.verify("000000")).code).toBe("code_invalid");
    expect((await owner.verify(f.nextCode("owner"))).ok).toBe(true);
    const other = await new Browser(f).signIn("owner");
    expect((await owner.call("POST session/others/sign-out")).ok).toBe(true);
    expect((await other.call("GET me")).code).toBe("session_required");
    // This device stays signed in, in the app and at the identity service.
    expect((await owner.call("GET me")).ok).toBe(true);
    expect(f.identity.sessions.size).toBe(1);
    expect((await owner.call("GET members")).data.members.length).toBeGreaterThan(3);
    const change = await owner.call("PATCH members/[id]", {
      path: "members/mem-content",
      body: { role: "analyst", expectedRoles: ["content"], idempotencyKey: "adapter-change-0001" },
    });
    expect(change.ok).toBe(true);
    expect((await owner.call("DELETE session")).ok).toBe(true);
    expect(f.identity.sessions.size).toBe(0);
  });

  it("enrols, uses a recovery code and replaces the codes", async () => {
    const f = await build();
    const person = new Browser(f);
    expect((await person.password("new-owner")).data).toEqual({ next: "enrol" });
    const { setupKey } = (await person.call("POST enrolment/start")).data;
    await person.call("POST enrolment/confirm", {
      body: { code: totpCode(setupKey, f.clock.nowMs()) },
    });
    expect((await person.call("GET me")).code).toBe("mfa_required");
    f.clock.advanceSeconds(30);
    expect((await person.verify(totpCode(setupKey, f.clock.nowMs()))).ok).toBe(true);
    const created = (await person.call("POST recovery-codes")).data.codes;
    expect(created.length).toBeGreaterThan(0);

    const owner = new Browser(f);
    await owner.password("owner");
    const [code] = simulatedRecoveryCodes(SEED, "sim-owner");
    expect((await owner.verify(code!, "recovery")).ok).toBe(true);
    expect((await owner.call("POST recovery-codes")).data.codes).not.toContain(code);
  });

  // Hosted check C20: this answered "forbidden" on Appwrite, as if the role were at fault.
  it.each(["totp", "recovery"] as const)(
    "replaces the authenticator after a %s sign-in and needs the new one afterwards",
    async (factor) => {
      const f = await build();
      const other = await new Browser(f).signIn("content");
      const person = new Browser(f);
      await person.password("content");
      const [recovery] = simulatedRecoveryCodes(SEED, "sim-content");
      const code = factor === "totp" ? f.nextCode("content") : recovery!;
      expect((await person.verify(code, factor)).ok).toBe(true);

      const removed = await person.call("POST authenticator/remove");
      expect(removed.body).toMatchObject({ ok: true, data: { next: "signin", recorded: true } });
      expect((await other.call("GET me")).code).toBe("session_required");

      // A password alone opens setup and nothing else.
      expect((await person.password("content")).data).toEqual({ next: "enrol" });
      expect((await person.call("GET me")).code).toBe("mfa_required");
      expect((await person.call("GET settings")).code).toBe("mfa_required");
      const { setupKey } = (await person.call("POST enrolment/start")).data;
      f.clock.advanceSeconds(30);
      await person.call("POST enrolment/confirm", {
        body: { code: totpCode(setupKey, f.clock.nowMs()) },
      });
      expect((await person.call("GET me")).code).toBe("mfa_required");
      f.clock.advanceSeconds(30);
      expect((await person.verify(f.nextCode("content"))).code).toBe("code_invalid");
      expect((await person.verify(totpCode(setupKey, f.clock.nowMs()))).ok).toBe(true);
      expect((await person.call("GET me")).ok).toBe(true);
      expect(f.identity.users.get("sim-content")!.mfa).toBe(true);
    },
  );
});

describe("signing out other devices on Appwrite", () => {
  it("ends nothing when it cannot tell which session is its own", async () => {
    const ended: string[] = [];
    const port = createAppwriteIdentity({
      server: {} as never,
      session: () =>
        ({
          getSession: async () => ({ $id: "mine" }),
          listSessions: async () => ({ sessions: [{ $id: "one" }, { $id: "two" }] }),
          deleteSession: async ({ sessionId }: { sessionId: string }) => ended.push(sessionId),
        }) as never,
    });
    await expect(port.forSession("s").signOut("others")).rejects.toMatchObject({
      code: "unavailable",
    });
    expect(ended).toEqual([]);
  });
});

describe("removing the last authenticator on Appwrite", () => {
  function recorder(deletes: (unknown | null)[], updates: (unknown | null)[] = []) {
    const calls: string[] = [];
    const notes: string[] = [];
    const step = (queue: (unknown | null)[]) => {
      const error = queue.shift() ?? null;
      return error ? Promise.reject(error) : Promise.resolve();
    };
    const port = createAppwriteIdentity(
      {
        server: {} as never,
        session: () =>
          ({
            deleteMFAAuthenticator: () => (calls.push("delete"), step(deletes)),
            updateMFA: ({ mfa }: { mfa: boolean }) => (calls.push(`mfa ${mfa}`), step(updates)),
          }) as never,
      },
      { onRefused: (type) => void notes.push(type) },
    );
    return { calls, notes, run: () => port.forSession("s").removeAuthenticator() };
  }
  const last = () => providerError("user_authenticator_last_factor", 400);

  it("leaves MFA alone when Appwrite removes it straight away", async () => {
    const r = recorder([null]);
    await r.run();
    expect(r.calls).toEqual(["delete"]);
  });

  it("turns MFA off only when Appwrite asks for it, and says so in the log", async () => {
    const r = recorder([last(), null]);
    await r.run();
    expect(r.calls).toEqual(["delete", "mfa false", "delete"]);
    expect(r.notes).toEqual(["user_authenticator_last_factor"]);
  });

  it("does not touch MFA for any other refusal", async () => {
    const r = recorder([providerError("user_challenge_required", 401)]);
    await expect(r.run()).rejects.toMatchObject({ code: "challenge_required" });
    expect(r.calls).toEqual(["delete"]);
  });

  it("removes nothing when Appwrite will not turn MFA off", async () => {
    const r = recorder([last()], [providerError("user_challenge_required", 401)]);
    await expect(r.run()).rejects.toMatchObject({ code: "challenge_required" });
    expect(r.calls).toEqual(["delete", "mfa false"]);
  });

  it("turns MFA on again when the switch-off got no answer", async () => {
    const r = recorder([last()], [new Error("socket")]);
    await expect(r.run()).rejects.toMatchObject({ code: "unknown_outcome" });
    expect(r.calls).toEqual(["delete", "mfa false", "mfa true"]);
  });

  it.each([
    ["refused", providerError("general_unknown_rule", 400), "refused"],
    ["lost", new Error("socket"), "unknown_outcome"],
  ])("turns MFA on again when the removal is then %s", async (_, error, code) => {
    const r = recorder([last(), error]);
    await expect(r.run()).rejects.toMatchObject({ code });
    expect(r.calls).toEqual(["delete", "mfa false", "delete", "mfa true"]);
  });
});

describe("Appwrite error mapping", () => {
  const failing = (error: unknown) => {
    const reject = () => Promise.reject(error);
    return createAppwriteIdentity({
      server: {
        createEmailPasswordSession: reject,
        listMemberships: reject,
        deleteUserSessions: reject,
      },
      session: () => new Proxy({}, { get: () => reject }) as never,
    });
  };
  const signIn = (port: IdentityPort) =>
    port.createPasswordSession({ email: "a@b.c", password: "x", durationSeconds: 60 });

  it("keeps a code and drops the provider's message", async () => {
    const port = failing(
      Object.assign(new Error("secret detail"), { type: "user_invalid_token", code: 401 }),
    );
    const error = await port
      .forSession("s")
      .completeChallenge("totp", "000000")
      .catch((e: IdentityError) => e);
    expect(error).toBeInstanceOf(IdentityError);
    expect(String((error as Error).message)).toBe("invalid_code");
  });

  it("reads a lost write as unknown and a lost read as unavailable", async () => {
    const port = failing(new Error("socket"));
    await expect(port.forSession("s").enableMfa()).rejects.toMatchObject({
      code: "unknown_outcome",
    });
    await expect(port.listMemberships()).rejects.toMatchObject({ code: "unavailable" });
  });

  it("does not blame the person for a key without the scope or a rate limit", async () => {
    for (const [type, code] of [
      ["general_unauthorized_scope", 401],
      ["general_rate_limit_exceeded", 429],
    ] as const) {
      await expect(signIn(failing({ type, code }))).rejects.toMatchObject({
        code: "unavailable",
      });
    }
  });

  it("blames the role only when Appwrite says the person is not allowed", async () => {
    const remove = (type: string, code: number) =>
      failing({ type, code }).forSession("s").startAuthenticator();
    await expect(remove("user_unauthorized", 403)).rejects.toMatchObject({ code: "not_permitted" });
    for (const [type, code] of [
      ["user_authenticator_already_verified", 409],
      ["general_argument_invalid", 400],
    ] as const) {
      await expect(remove(type, code)).rejects.toMatchObject({ code: "refused" });
    }
    expect(toAdminError(new IdentityError("refused")).code).toBe("service_refused");
    expect(codeText("service_refused").title).not.toMatch(/role/i);
  });

  it("notes the kind of refusal, never the message or an odd value", async () => {
    const notes: string[] = [];
    const reject = (type: unknown) => () => Promise.reject({ type, code: 400, message: "a@b.c" });
    for (const type of ["user_authenticator_already_verified", "a@b.c", undefined]) {
      const port = createAppwriteIdentity(
        { server: {} as never, session: () => new Proxy({}, { get: () => reject(type) }) as never },
        { onRefused: (value) => void notes.push(value) },
      );
      await port
        .forSession("s")
        .startAuthenticator()
        .catch(() => undefined);
    }
    expect(notes).toEqual(["user_authenticator_already_verified", "unknown", "unknown"]);
  });

  it("does not end the person's session when the server key lacks a scope", async () => {
    const port = failing({ type: "general_unauthorized_scope", code: 401 });
    await expect(port.listMemberships()).rejects.toMatchObject({ code: "unavailable" });
    await expect(port.deleteUserSessions("u")).rejects.toMatchObject({ code: "unavailable" });
  });

  it("refuses an answer in an unexpected shape", async () => {
    const port = createAppwriteIdentity({
      server: {
        createEmailPasswordSession: async () => ({ $id: "s" }),
        listMemberships: async () => ({ memberships: undefined as never }),
        deleteUserSessions: async () => undefined,
      },
      session: () => ({}) as never,
    });
    await expect(signIn(port)).rejects.toMatchObject({ code: "unavailable" });
    await expect(port.listMemberships()).rejects.toMatchObject({ code: "unavailable" });
  });
});
