/** Admin access does not rest on old audit rows, and ends here whatever the identity service says. */
import { describe, expect, it } from "vitest";
import { ADMIN_TEAM_ID, IdentityError, auditRetentionCutoff } from "@arthaveda/core";
import { requireAdmin } from "@arthaveda/admin";
import { removeAuthenticator, signOutOthers } from "../../packages/admin/src/services/sessions.ts";
import { simulatedRecoveryCodes } from "@arthaveda/admin/simulated-accounts";
import {
  MEMBER_STATE_KEY,
  MemoryMemberPort,
  MemoryRowStore,
  createAdminMemberRepository,
  memberStateRowId,
  scopedStore,
  type AuditEntry,
  type RowOperation,
} from "@arthaveda/database";
import { checkMembers, openEnrolment } from "@arthaveda/infrastructure";
import { totpCode } from "../../packages/admin/src/simulated/totp.ts";
import { activityText } from "../../apps/web/src/lib/admin-text.ts";
import {
  Browser,
  SEED,
  adminFixture,
  key,
  signedIn,
  type AdminFixture,
  type Answer,
} from "./admin-fixture.ts";

const DAY = 86_400;

const patch = (browser: Browser, name: string, role: string, expectedRoles: string[]) =>
  browser.call("PATCH members/[id]", {
    path: `members/mem-${name}`,
    body: { role, expectedRoles, idempotencyKey: key() },
  });
const remove = (browser: Browser, name: string) =>
  browser.call("DELETE members/[id]", {
    path: `members/mem-${name}`,
    body: { expectedRoles: [name], idempotencyKey: key() },
  });
const signOutMember = (browser: Browser, name: string, idempotencyKey = key()) =>
  browser.call("POST members/[id]/sign-out", {
    path: `members/mem-${name}/sign-out`,
    body: { idempotencyKey },
  });

// Stored rows are loosely typed, so a test can damage them.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Tables = Record<string, Record<string, any>>;

function editRows(f: AdminFixture, edit: (tables: Tables) => void) {
  const snapshot = structuredClone(f.store.snapshot());
  edit(snapshot.tables as Tables);
  f.store.loadSnapshot(snapshot);
}

/** The later clean-up job, as the rule now reads: every audit row older than 24 months goes. */
function cleanUp(f: AdminFixture) {
  const cutoff = auditRetentionCutoff(f.clock.nowIso());
  editRows(f, (tables) => {
    for (const [id, row] of Object.entries(tables.audit_logs!)) {
      if (row.occurredAt < cutoff) delete tables.audit_logs![id];
    }
  });
}

const stateRow = (f: AdminFixture, name: string) =>
  f.store.snapshot().tables.settings![memberStateRowId(`sim-${name}`)]!;

describe("24-month audit retention", () => {
  it("keeps sign-in, checks, role changes and recovery working with every old row gone", async () => {
    const f = await adminFixture();
    const before = await signedIn(f, "owner");
    expect((await patch(before, "content", "analyst", ["content"])).ok).toBe(true);
    expect((await remove(before, "reviewer")).ok).toBe(true);
    const removed = f.identity.membershipOf({
      name: "reviewer",
      userId: "sim-reviewer",
      role: "reviewer",
      confirmed: true,
      enrolled: true,
      grant: "none",
    });

    f.clock.advanceSeconds(2 * 366 * DAY);
    expect(f.auditRows().length).toBeGreaterThan(10);
    cleanUp(f);
    expect(f.auditRows()).toEqual([]);

    const owner = await signedIn(f, "owner");
    const list = (await owner.call("GET members")).data;
    expect(list.differences).toEqual([]);
    expect(list.members.find((m: { id: string }) => m.id === "mem-content").roles).toEqual([
      "analyst",
    ]);
    expect((await signedIn(f, "content")).cookies.size).toBeGreaterThan(0);

    // The operator's check and its way to open setup again.
    const members = new MemoryMemberPort({
      members: f.identity.members.filter((m) => m.confirmed),
    });
    const operator = { members, rows: f.store, clock: f.clock };
    expect((await checkMembers(operator)).failures).toEqual([
      { code: "member_missing", userId: "sim-unconfirmed" },
    ]);
    expect((await openEnrolment(operator, { userId: "sim-late-owner" })).status).toBe("opened");

    // A role change, and the new role on the next sign-in.
    expect((await patch(owner, "support", "content", ["support"])).data.recorded).toBe(true);
    expect((await (await signedIn(f, "support")).call("GET settings")).ok).toBe(true);

    // Someone removed long ago stays removed, even if put back outside this app.
    f.identity.members.push(removed);
    expect((await new Browser(f).password("reviewer")).code).toBe("signin_failed");

    // Recovery: a recovery code, then a new authenticator.
    const lost = new Browser(f);
    await lost.password("owner");
    const [code] = simulatedRecoveryCodes(SEED, "sim-owner");
    expect((await lost.verify(code!, "recovery")).ok).toBe(true);
    expect((await lost.call("POST authenticator/remove")).ok).toBe(true);
    expect((await lost.password("owner")).data.next).toBe("enrol");
    const { setupKey } = (await lost.call("POST enrolment/start")).data;
    const next = () => {
      f.clock.advanceSeconds(30);
      return totpCode(setupKey, f.clock.nowMs());
    };
    expect((await lost.call("POST enrolment/confirm", { body: { code: next() } })).ok).toBe(true);
    expect((await lost.verify(next())).ok).toBe(true);
    expect((await lost.call("GET members")).ok).toBe(true);
  });

  it("refuses access while an audit row that must still exist is missing or differs", async () => {
    const f = await adminFixture();
    const owner = await signedIn(f, "owner");
    const auditId = JSON.parse(String(stateRow(f, "owner").valueJson)).auditId;
    // One day short of 24 months: this row may not have been deleted yet.
    f.clock.advanceSeconds(700 * DAY);
    const saved = structuredClone(f.store.snapshot());
    expect((await new Browser(f).password("owner")).ok).toBe(true);
    editRows(f, (tables) => delete tables.audit_logs![auditId]);
    expect((await new Browser(f).password("owner")).code).toBe("signin_failed");

    f.store.loadSnapshot(saved);
    editRows(f, (tables) => (tables.audit_logs![auditId].resourceId = "sim-someone"));
    expect((await new Browser(f).password("owner")).code).toBe("signin_failed");
    expect(f.logs.join()).toContain("member_state_refused");
    expect((await owner.call("GET me")).code).toBe("session_required");
  });

  it.each([
    ["missing", (tables: Tables, id: string) => delete tables.settings![id]],
    [
      "edited by hand",
      (tables: Tables, id: string) => {
        const row = tables.settings![id];
        row.valueJson = row.valueJson.replace("support", "owner");
      },
    ],
  ] as const)("ends access at once when the state row is %s", async (_, change) => {
    const f = await adminFixture();
    const support = await signedIn(f, "support");
    expect((await support.call("GET me")).ok).toBe(true);
    editRows(f, (tables) => void change(tables, memberStateRowId("sim-support")));
    expect((await support.call("GET me")).code).toBe("session_required");
    expect((await new Browser(f).password("support")).code).toBe("signin_failed");
  });

  it("gives nothing for a role or an owner made outside this app", async () => {
    const f = await adminFixture();
    const owner = await signedIn(f, "owner");
    const support = await signedIn(f, "support");
    const at = f.identity.members.findIndex((m) => m.id === "mem-support");
    f.identity.members[at] = { ...f.identity.members[at]!, roles: ["support", "owner"] };
    expect((await support.call("GET members")).code).toBe("forbidden");
    const accept = await owner.call("POST members/[id]/reconcile", {
      path: "members/mem-support/reconcile",
      body: { expectedRoles: ["support", "owner"], idempotencyKey: key() },
    });
    expect(accept.code).toBe("forbidden");
    expect((await support.call("GET members")).code).toBe("forbidden");
  });
});

describe("the member state row", () => {
  const entry = (userId: string): AuditEntry => ({
    actorType: "service",
    actorId: "operator",
    actionCode: "member.reconciled",
    resourceType: "member",
    resourceId: userId,
    outcome: "success",
    requestId: "req-state",
  });

  it("is saved with its audit row or not at all, and loses no change made at once", async () => {
    const store = new MemoryRowStore();
    const members = createAdminMemberRepository({ store: scopedStore(store, "admin_members") });
    const bump = () =>
      members.change({
        userId: "u1",
        next: (now) => ({ roles: ["support"], sessionEpoch: now.sessionEpoch + 1 }),
        entry: entry("u1"),
      });
    const first = await bump();
    await Promise.all([bump(), bump(), bump()]);
    expect((await members.get("u1"))!.sessionEpoch).toBe(first.sessionEpoch + 3);
    expect(Object.keys(store.snapshot().tables.audit_logs!)).toHaveLength(4);

    const broken = createAdminMemberRepository({
      store: scopedStore(store, "admin_members"),
    }).change({
      userId: "u1",
      next: () => ({ roles: ["owner"] }),
      entry: { ...entry("u1"), detail: { reason: "not a code" } },
    });
    await expect(broken).rejects.toMatchObject({ code: "invalid" });
    expect((await members.get("u1"))!.roles).toEqual(["support"]);
  });

  it("never gives access back from a damaged row, nor repeats a session number", async () => {
    const store = new MemoryRowStore();
    const members = createAdminMemberRepository({ store });
    const seen = new Set<number>();
    for (let i = 0; i < 3; i += 1) {
      const saved = await members.change({
        userId: "u1",
        next: (now) => ({ roles: ["owner"], sessionEpoch: now.sessionEpoch + 1 }),
        entry: entry("u1"),
      });
      seen.add(saved.sessionEpoch);
    }
    const snapshot = structuredClone(store.snapshot());
    snapshot.tables.settings![memberStateRowId("u1")]!.checksum = "0".repeat(64);
    store.loadSnapshot(snapshot);
    expect(await members.get("u1")).toBeNull();
    const after = await members.change({ userId: "u1", next: () => ({}), entry: entry("u1") });
    expect(after.roles).toEqual([]);
    expect(seen.has(after.sessionEpoch)).toBe(false);
  });

  it("can be written by nothing but member code, which can write no setting", async () => {
    const store = new MemoryRowStore();
    const write = (rowId: string): RowOperation[] => [
      { kind: "update", table: "settings", rowId, data: { status: "archived" } },
    ];
    for (const identity of ["config_admin", "migration_operator"] as const) {
      await expect(
        scopedStore(store, identity).commit(write(memberStateRowId("u1"))),
      ).rejects.toMatchObject({ code: "forbidden_table" });
    }
    await expect(
      scopedStore(store, "admin_members").commit(write("cfg_anything")),
    ).rejects.toMatchObject({ code: "forbidden_table" });
  });

  it("is never shown or changed by the settings screens, and holds no personal detail", async () => {
    const f = await adminFixture();
    const owner = await signedIn(f, "owner");
    const shown = JSON.stringify((await owner.call("GET settings")).data);
    expect(shown).not.toContain(MEMBER_STATE_KEY);
    expect(shown).not.toContain("adm_");
    const draft = await owner.call("POST settings/drafts", {
      body: {
        scope: "global",
        scopeId: "*",
        key: MEMBER_STATE_KEY,
        value: "x",
        isPublic: true,
        idempotencyKey: key(),
      },
    });
    expect(draft.ok).toBe(false);
    const id = memberStateRowId("sim-support");
    const edits: Promise<Answer>[] = [
      owner.call("PATCH settings/drafts/[id]", {
        path: `settings/drafts/${id}`,
        body: { expectedRev: 0, value: "x", isPublic: true, idempotencyKey: key() },
      }),
      owner.call("POST settings/revisions/[id]/retire", {
        path: `settings/revisions/${id}/retire`,
        body: { expectedRev: 0, expectedActivation: 1, idempotencyKey: key() },
      }),
    ];
    for (const answer of await Promise.all(edits)) expect(answer.ok).toBe(false);
    const row = stateRow(f, "support");
    expect(row.isPublic).toBe(false);
    expect(JSON.stringify(row)).not.toMatch(/@|Made-up/);
  });
});

describe("ending sessions without the identity service", () => {
  async function refusing(code: "not_permitted" | "unavailable" | "unknown_outcome") {
    const f = await adminFixture();
    f.identity.deleteUserSessions = async () => {
      throw new IdentityError(code);
    };
    const original = f.identity.forSession.bind(f.identity);
    f.identity.forSession = (secret) => ({
      ...original(secret),
      signOut: async (scope) => {
        // Only the extra step for other sessions is refused.
        if (scope === "others") throw new IdentityError(code);
        return original(secret).signOut(scope);
      },
    });
    return f;
  }
  const facts = (f: AdminFixture, action: string) =>
    f
      .auditRows()
      .filter((r) => r.actionCode === action)
      .map((r) => [r.outcome, JSON.parse(String(r.detailJson || "{}")).reason]);

  it.each(["not_permitted", "unavailable", "unknown_outcome"] as const)(
    "ends admin access at once when the service answers %s, and says both facts",
    async (code) => {
      const f = await refusing(code);
      const owner = await signedIn(f, "owner");
      const [one, two] = [await signedIn(f, "content"), await signedIn(f, "content")];
      const k = key();
      const answer = await signOutMember(owner, "content", k);
      expect(answer.data).toEqual({ recorded: true, replayed: false, serviceSessionsOpen: true });
      // Appwrite's own sessions are still there. They open nothing.
      const kept = [...f.identity.sessions.values()].filter((s) => s.userId === "sim-content");
      expect(kept).toHaveLength(2);
      for (const browser of [one, two]) {
        expect((await browser.call("GET me")).code).toBe("session_required");
      }
      expect(facts(f, "member.signed_out")).toEqual([["success", undefined]]);
      expect(facts(f, "session.service_ended")).toEqual([
        ["failed", code === "unknown_outcome" ? "unknown_outcome" : "refused"],
      ]);
      expect((await signOutMember(owner, "content", k)).data).toEqual({
        recorded: true,
        replayed: true,
        serviceSessionsOpen: true,
      });
      // A new sign-in works.
      expect((await (await signedIn(f, "content")).call("GET me")).ok).toBe(true);
    },
  );

  it("also ends them on removal, on a role change and for the person's other devices", async () => {
    const f = await refusing("not_permitted");
    const owner = await signedIn(f, "owner");
    const other = await signedIn(f, "owner");
    const content = await signedIn(f, "content");
    const support = await signedIn(f, "support");

    expect((await patch(owner, "content", "analyst", ["content"])).data.serviceSessionsOpen).toBe(
      true,
    );
    expect((await content.call("GET me")).code).toBe("session_required");
    expect((await remove(owner, "support")).data.serviceSessionsOpen).toBe(true);
    expect((await support.call("GET me")).code).toBe("session_required");

    const others = await owner.call("POST session/others/sign-out");
    expect(others.data).toEqual({ recorded: true, serviceSessionsOpen: true });
    expect((await other.call("GET me")).code).toBe("session_required");
    expect((await owner.call("GET me")).ok).toBe(true);
  });

  it("ends every session, this one too, when the authenticator is replaced", async () => {
    const f = await refusing("not_permitted");
    const other = await signedIn(f, "owner");
    const owner = await signedIn(f, "owner");
    const copy = new Map(owner.cookies);
    expect((await owner.call("POST authenticator/remove")).ok).toBe(true);
    expect((await other.call("GET me")).code).toBe("session_required");
    const stolen = new Browser(f);
    for (const [name, value] of copy) stolen.cookies.set(name, value);
    expect((await stolen.call("GET me")).ok).toBe(false);
  });

  it("does not revive a session that was ended while its request was on the way", async () => {
    const f = await adminFixture();
    const stolen = await signedIn(f, "owner");
    const owner = await signedIn(f, "owner");
    const request = {
      runtime: f.runtime,
      method: "POST",
      headers: stolen.request("POST session/others/sign-out").headers,
      requestId: "req_in_flight",
    };
    // It passed the guard just before the other device ended it.
    const actor = await requireAdmin(request, "account.self");
    expect((await owner.call("POST session/others/sign-out")).ok).toBe(true);
    for (const run of [signOutOthers, removeAuthenticator]) {
      const cookies: string[] = [];
      await expect(
        run(request, {}, actor, (header) => void cookies.push(header)),
      ).rejects.toMatchObject({ code: "session_required" });
      expect(cookies).toEqual([]);
    }
    expect((await owner.call("GET me")).ok).toBe(true);
    expect((await stolen.call("GET me")).code).toBe("session_required");
  });

  it("does not claim anything is open when the service confirmed it", async () => {
    const f = await adminFixture();
    const owner = await signedIn(f, "owner");
    await signedIn(f, "content");
    expect((await signOutMember(owner, "content")).data).toEqual({
      recorded: true,
      replayed: false,
    });
    expect(facts(f, "session.service_ended")).toEqual([["success", undefined]]);
  });

  it("is worded so that both facts can be read", () => {
    const line = (outcome: string) =>
      activityText({
        id: "aud_1",
        actorType: "admin",
        actorId: "sim-owner",
        actorName: null,
        action: "session.service_ended",
        outcome,
        occurredAt: "2026-12-23T12:00:00.000Z",
        targetName: null,
        detail: {},
      });
    expect(line("failed")).toBe(
      "Admin access ended, but the sign-in service did not confirm ending its own sign-ins",
    );
    expect(line("success")).toBe("The sign-in service ended its own sign-ins too");
  });
});

describe("accepted factors", () => {
  it.each([
    ["an email code", ["password", "email"]],
    ["a phone code", ["password", "phone"]],
    ["an email code next to the app", ["password", "totp", "email"]],
    ["a phone code next to the app", ["password", "totp", "phone"]],
    ["an email sign-in instead of the password", ["email", "totp"]],
    ["a phone sign-in instead of the password", ["phone", "totp"]],
    ["the app without a password", ["totp"]],
    ["the password alone", ["password"]],
    ["anything unknown", ["password", "totp", "passkey"]],
  ])("refuses %s", async (_, factors) => {
    const f = await adminFixture();
    const owner = await signedIn(f, "owner");
    expect((await owner.call("GET me")).ok).toBe(true);
    for (const session of f.identity.sessions.values()) session.factors = factors;
    expect((await owner.call("GET me")).code).toBe("mfa_required");
  });

  it("offers no other factor at the second step", async () => {
    const f = await adminFixture();
    const browser = new Browser(f);
    await browser.password("owner");
    for (const factor of ["email", "phone"]) {
      const answer = await browser.call("POST session/verify", {
        body: { factor, code: f.nextCode("owner") },
      });
      expect(answer.code).toBe("invalid_request");
    }
    expect((await browser.call("GET me")).ok).toBe(false);
  });
});

describe("one owner", () => {
  it.each(["analyst", "support", "reviewer", "content"])(
    "can publish alone, also while a %s test member exists",
    async (role) => {
      const f = await adminFixture({ team: ["owner", role] });
      expect(f.identity.members.every((m) => m.teamId === ADMIN_TEAM_ID)).toBe(true);
      const owner = await signedIn(f, "owner");
      const drafted = await owner.call("POST settings/drafts", {
        body: {
          scope: "global",
          scopeId: "*",
          key: "site.notice",
          value: "A made-up notice",
          isPublic: true,
          idempotencyKey: key(),
        },
      });
      const { id, rev } = drafted.data.revision;
      await owner.call("POST settings/drafts/[id]/submit", {
        path: `settings/drafts/${id}/submit`,
        body: { expectedRev: rev, idempotencyKey: key() },
      });
      const { data } = await owner.call("POST releases/preview", { body: { include: [id] } });
      expect(data.selfApproval).toBe("allowed");
      const published = await owner.call("POST releases/publish", {
        body: {
          include: [id],
          approvedChecksum: data.checksum,
          expectedActivation: data.expectedActivation,
          idempotencyKey: key(),
        },
      });
      expect(published.ok).toBe(true);
    },
  );
});
