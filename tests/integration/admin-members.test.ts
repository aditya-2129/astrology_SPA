import { describe, expect, it } from "vitest";
import { recordSimulatedMember } from "../../scripts/admin-sim-members.ts";
import {
  Browser,
  account,
  adminFixture,
  key,
  signedIn,
  type AdminFixture,
} from "./admin-fixture.ts";

const patch = (browser: Browser, id: string, role: string, expectedRoles: string[], k = key()) =>
  browser.call("PATCH members/[id]", {
    path: `members/${id}`,
    body: { role, expectedRoles, idempotencyKey: k },
  });

const remove = (browser: Browser, id: string, expectedRoles: string[], k = key()) =>
  browser.call("DELETE members/[id]", {
    path: `members/${id}`,
    body: { expectedRoles, idempotencyKey: k },
  });

const reconcile = (browser: Browser, id: string, expectedRoles: string[]) =>
  browser.call("POST members/[id]/reconcile", {
    path: `members/${id}/reconcile`,
    body: { expectedRoles, idempotencyKey: key() },
  });

const list = async (browser: Browser) => (await browser.call("GET members")).data;
const actions = (f: AdminFixture) => f.auditRows().map((r) => `${r.actionCode}:${r.outcome}`);
const rolesOf = (f: AdminFixture, id: string) => f.identity.members.find((m) => m.id === id)?.roles;

describe("member changes", () => {
  it("changes a role once, with a request and a result in the log", async () => {
    const f = await adminFixture();
    const owner = await signedIn(f, "owner");
    const content = await signedIn(f, "content");
    const k = key();
    expect((await patch(owner, "mem-content", "analyst", ["content"], k)).data).toEqual({
      recorded: true,
      replayed: false,
    });
    expect((await patch(owner, "mem-content", "analyst", ["content"], k)).data.replayed).toBe(true);
    expect((await patch(owner, "mem-content", "support", ["analyst"], k)).code).toBe(
      "idempotency_mismatch",
    );
    expect(rolesOf(f, "mem-content")).toEqual(["analyst"]);
    // The old session ended with the role. A new sign-in has the new role only.
    expect((await content.call("GET settings")).code).toBe("session_required");
    expect((await (await signedIn(f, "content")).call("GET settings")).code).toBe("forbidden");
    expect(actions(f)).toEqual(
      expect.arrayContaining([
        "member.role_changed.requested:success",
        "member.role_changed:success",
      ]),
    );
    expect((await list(owner)).differences).toEqual([]);
  });

  it("removes a member, who is out on the next request", async () => {
    const f = await adminFixture();
    const owner = await signedIn(f, "owner");
    const content = await signedIn(f, "content");
    const k = key();
    expect((await remove(owner, "mem-content", ["content"], k)).ok).toBe(true);
    expect((await remove(owner, "mem-content", ["content"], k)).data.replayed).toBe(true);
    expect((await content.call("GET me")).code).toBe("session_required");
    expect((await list(owner)).differences).toEqual([]);
  });

  it("signs a member out everywhere", async () => {
    const f = await adminFixture();
    const owner = await signedIn(f, "owner");
    const content = await signedIn(f, "content");
    const answer = await owner.call("POST members/[id]/sign-out", {
      path: "members/mem-content/sign-out",
      body: { idempotencyKey: key() },
    });
    expect(answer.data).toEqual({ recorded: true, replayed: false });
    expect((await content.call("GET me")).code).toBe("session_required");
  });

  it("refuses a change made against an out-of-date list", async () => {
    const f = await adminFixture();
    const owner = await signedIn(f, "owner");
    expect((await patch(owner, "mem-content", "analyst", ["support"])).code).toBe("stale");
    expect((await patch(owner, "mem-nobody", "analyst", ["content"])).code).toBe("not_found");
  });
});

describe("privilege escalation (B-06)", () => {
  it("refuses every way of gaining a role", async () => {
    const f = await adminFixture();
    for (const name of ["administrator", "content", "support", "reviewer", "analyst"]) {
      const browser = await signedIn(f, name);
      expect((await patch(browser, `mem-${name}`, "owner", [name])).code, name).toBe("forbidden");
      expect((await patch(browser, "mem-support", "administrator", ["support"])).code).toBe(
        "forbidden",
      );
    }
    const owner = await signedIn(f, "owner");
    expect((await patch(owner, "mem-content", "owner", ["content"])).code).toBe("forbidden");
    expect((await patch(owner, "mem-content", "orders.manage", ["content"])).code).toBe(
      "invalid_request",
    );
    expect((await patch(owner, "mem-content", "root", ["content"])).code).toBe("invalid_request");
  });
});

describe("the last owner (B-09)", () => {
  it("cannot remove or demote themselves", async () => {
    const f = await adminFixture();
    const owner = await signedIn(f, "owner");
    expect((await remove(owner, "mem-owner", ["owner"])).code).toBe("forbidden");
    expect((await patch(owner, "mem-owner", "analyst", ["owner"])).code).toBe("forbidden");
  });

  it("keeps one owner when two remove each other at the same moment", async () => {
    const f = await adminFixture();
    const one = await signedIn(f, "owner");
    // Nothing in the app or the commands makes a second owner. The last line holds even so.
    const second = { ...account("owner"), name: "second", userId: "sim-second" };
    f.identity.addUser(second);
    f.identity.members.push(f.identity.membershipOf(second));
    await recordSimulatedMember(f.store, second, f.clock.nowIso());
    const two = await signedIn(f, "second");
    const answers = await Promise.all([
      remove(one, "mem-second", ["owner"]),
      remove(two, "mem-owner", ["owner"]),
    ]);
    expect(answers.filter((a) => a.ok)).toHaveLength(1);
    expect(f.identity.members.filter((m) => m.roles.includes("owner"))).toHaveLength(1);
  });

  it("holds the next change while one has no result, for two minutes", async () => {
    const f = await adminFixture();
    const owner = await signedIn(f, "owner");
    f.identity.fault = null;
    const original = f.identity.forSession.bind(f.identity);
    f.identity.forSession = (secret) => ({
      ...original(secret),
      setMemberRoles: async () => {
        const { IdentityError } = await import("@arthaveda/core");
        throw new IdentityError("unknown_outcome");
      },
    });
    const unknown = await patch(owner, "mem-content", "analyst", ["content"]);
    expect([unknown.status, unknown.code]).toEqual([503, "unknown_outcome"]);
    f.identity.forSession = original;
    expect((await list(owner)).unfinished).toEqual([
      expect.objectContaining({ userId: "sim-content", action: "member.role_changed" }),
    ]);
    expect((await patch(owner, "mem-support", "analyst", ["support"])).code).toBe(
      "change_in_progress",
    );
    f.clock.advanceSeconds(121);
    expect((await patch(owner, "mem-support", "analyst", ["support"])).ok).toBe(true);
  });
});

describe("audit failures around member changes (E-02)", () => {
  async function failing(action: string) {
    const state = { on: false };
    const f = await adminFixture({
      wrapStore: (store) => ({
        get: (t, id) => store.get(t, id),
        list: (t, q) => store.list(t, q),
        commit: (ops) =>
          state.on && ops.some((o) => o.kind === "create" && o.data.actionCode === action)
            ? Promise.reject(new Error("down"))
            : store.commit(ops),
      }),
    });
    const owner = await signedIn(f, "owner");
    state.on = true;
    return { f, owner };
  }

  it("refuses the change when the request cannot be recorded", async () => {
    const { f, owner } = await failing("member.role_changed.requested");
    expect((await patch(owner, "mem-content", "analyst", ["content"])).code).toBe("unavailable");
    expect(rolesOf(f, "mem-content")).toEqual(["content"]);
  });

  it("says so when the result cannot be recorded, and lists it as unfinished", async () => {
    const { f, owner } = await failing("member.role_changed");
    const answer = await patch(owner, "mem-content", "analyst", ["content"]);
    expect(answer.data).toEqual({ recorded: false, replayed: false });
    expect(rolesOf(f, "mem-content")).toEqual(["analyst"]);
    expect((await list(owner)).unfinished).toHaveLength(1);
  });
});

describe("changes made outside this app (E-04)", () => {
  it("are shown and can be acknowledged", async () => {
    const f = await adminFixture();
    const owner = await signedIn(f, "owner");
    const at = f.identity.members.findIndex((m) => m.id === "mem-content");
    f.identity.members[at] = { ...f.identity.members[at]!, roles: ["administrator"] };
    f.identity.members = f.identity.members.filter((m) => m.id !== "mem-support");
    const before = await list(owner);
    expect(before.differences).toEqual([
      {
        userId: "sim-content",
        code: "unexpected_role",
        auditedRoles: ["content"],
        liveRoles: ["administrator"],
      },
      { userId: "sim-support", code: "member_missing", auditedRoles: ["support"], liveRoles: [] },
    ]);
    expect((await owner.call("GET overview")).data.members.differences).toBe(2);
    expect((await reconcile(owner, "mem-content", ["content"])).code).toBe("stale");
    expect((await reconcile(owner, "mem-content", ["administrator"])).ok).toBe(true);
    expect((await reconcile(owner, "sim-support", [])).ok).toBe(true);
    expect((await list(owner)).differences).toEqual([]);
    expect(f.auditRows().filter((r) => r.actionCode === "member.reconciled")).toHaveLength(2);
  });
});
