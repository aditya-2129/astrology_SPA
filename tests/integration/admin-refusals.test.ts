/** Refused changes leave one safe audit row each (E-01, E-02). */
import { describe, expect, it } from "vitest";
import { activityText } from "../../apps/web/src/lib/admin-text.ts";
import {
  Browser,
  adminFixture,
  key,
  signedIn,
  type AdminFixture,
  type AdminFixtureOptions,
} from "./admin-fixture.ts";

const CANARY = "Canary-made-up-value-4471";

const refusals = (f: AdminFixture) =>
  f
    .auditRows()
    .filter((r) => r.outcome !== "success" && !String(r.actionCode).startsWith("signin.password"))
    .map((r) => {
      const detail = JSON.parse(String(r.detailJson ?? "{}")) as { reason?: string };
      return `${r.actionCode}:${r.outcome}:${detail.reason ?? ""}`;
    });

const draft = (value: unknown, over: Record<string, unknown> = {}) => ({
  scope: "global",
  scopeId: "*",
  key: "site.notice",
  value,
  isPublic: true,
  idempotencyKey: key(),
  ...over,
});

/** A notice saved and sent for review, and the approval of it. */
async function inReview(browser: Browser, approver = browser) {
  const made = (await browser.call("POST settings/drafts", { body: draft(CANARY) })).data.revision;
  await browser.call("POST settings/drafts/[id]/submit", {
    path: `settings/drafts/${made.id}/submit`,
    body: { expectedRev: made.rev, idempotencyKey: key() },
  });
  const approved = (await approver.call("POST releases/preview", { body: { include: [made.id] } }))
    .data;
  return {
    id: made.id as string,
    publish: () => ({
      include: [made.id],
      approvedChecksum: approved.checksum,
      expectedActivation: approved.expectedActivation,
      idempotencyKey: key(),
    }),
  };
}

const patch = (browser: Browser, id: string, role: string, expectedRoles = ["content"]) =>
  browser.call("PATCH members/[id]", {
    path: `members/${id}`,
    body: { role, expectedRoles, idempotencyKey: key() },
  });

const remove = (browser: Browser, id: string, expectedRoles: string[]) =>
  browser.call("DELETE members/[id]", {
    path: `members/${id}`,
    body: { expectedRoles, idempotencyKey: key() },
  });

const flagBody = (over: Record<string, unknown>) => ({
  expectedRev: 99,
  flagKey: "ordering.enabled",
  scope: "global",
  scopeId: "*",
  isEnabled: false,
  idempotencyKey: key(),
  ...over,
});

/** Settings, releases and switches as they stand. */
const configuration = (f: AdminFixture) => {
  const t = f.store.snapshot().tables;
  return JSON.stringify([t.settings, t.feature_flags, t.languages, t.service_providers]);
};

describe("refused publications", () => {
  it("records self-approval, shown in Activity to the owner", async () => {
    const f = await adminFixture();
    const admin = await signedIn(f, "administrator");
    const work = await inReview(admin);
    const answer = await admin.call("POST releases/publish", { body: work.publish() });
    expect([answer.status, answer.code]).toEqual([403, "self_approval"]);
    expect(refusals(f)).toEqual(["config.published.refused:denied:self_approval"]);

    const owner = await signedIn(f, "owner");
    const shown = (await owner.call("GET audit")).data.records.find(
      (r: { outcome: string }) => r.outcome === "denied",
    );
    expect(activityText(shown)).toBe(
      "Refused: tried to publish a release. Someone else has to approve their work",
    );
  });

  it("records an out-of-date approval, rollback and retirement as failed", async () => {
    const f = await adminFixture();
    const content = await signedIn(f, "content");
    const owner = await signedIn(f, "owner");
    const work = await inReview(content, owner);
    const late = { ...work.publish(), expectedActivation: 0 };
    expect((await owner.call("POST releases/publish", { body: late })).code).toBe("stale");
    const back = {
      toActivation: 1,
      approvedChecksum: "0".repeat(64),
      expectedActivation: 0,
      idempotencyKey: key(),
    };
    expect((await owner.call("POST releases/rollback", { body: back })).code).toBe("stale");
    const retired = await owner.call("POST settings/revisions/[id]/retire", {
      path: `settings/revisions/${work.id}/retire`,
      body: { expectedRev: 99, expectedActivation: 1, idempotencyKey: key() },
    });
    expect(retired.code).toBe("stale");
    expect(refusals(f).sort()).toEqual([
      "config.published.refused:failed:stale",
      "config.retired.refused:failed:stale",
      "config.rolled_back.refused:failed:stale",
    ]);
  });
});

describe("refused configuration changes", () => {
  it("records locked and reserved settings and switches", async () => {
    const f = await adminFixture();
    const owner = await signedIn(f, "owner");
    const before = configuration(f);
    const create = (over: Record<string, unknown>) =>
      owner.call("POST settings/drafts", { body: draft(CANARY, { isPublic: false, ...over }) });
    expect((await create({ key: "spend.policy" })).code).toBe("locked_setting");
    expect((await create({ key: "config.activation" })).code).toBe("not_found");
    expect((await create({ scope: "system" })).code).toBe("invalid_request");
    const reserved = Object.values(f.store.snapshot().tables.settings!).find(
      (r) => r.settingKey === "config.activation",
    )!;
    const retired = await owner.call("POST settings/revisions/[id]/retire", {
      path: `settings/revisions/${reserved.$id}/retire`,
      body: { expectedRev: 0, expectedActivation: 1, idempotencyKey: key() },
    });
    expect(retired.code).toBe("not_found");
    const zz = flagBody({ scope: "language", scopeId: "zz" });
    expect((await owner.call("PUT flags", { body: zz })).code).toBe("not_found");
    expect((await owner.call("PUT flags", { body: flagBody({}) })).code).toBe("stale");

    expect(refusals(f).sort()).toEqual(
      [
        "config.draft_created.refused:denied:locked_setting",
        "config.draft_created.refused:denied:reserved",
        "config.draft_created.refused:denied:reserved",
        "config.retired.refused:denied:reserved",
        "flag.changed.refused:denied:reserved",
        "flag.changed.refused:failed:stale",
      ].sort(),
    );
    expect(configuration(f)).toBe(before);
  });

  it("records a provider that may not go live", async () => {
    const f = await adminFixture();
    const owner = await signedIn(f, "owner");
    const p = (await owner.call("GET providers")).data.providers[0];
    const body = {
      expectedRev: p.rev,
      providerKey: p.providerKey,
      kind: p.kind,
      adapterKey: p.adapterKey,
      mode: "live",
      config: p.config,
      currency: p.currency,
      idempotencyKey: key(),
    };
    expect((await owner.call("PUT providers", { body })).code).toBe("config_invalid");
    expect(refusals(f)).toEqual(["provider.changed.refused:failed:config_invalid"]);
  });

  it("writes nothing for a plain form mistake or an out-of-date draft", async () => {
    const f = await adminFixture();
    const owner = await signedIn(f, "owner");
    expect((await owner.call("POST settings/drafts", { body: draft(7) })).code).toBe(
      "config_invalid",
    );
    expect((await owner.call("POST releases/publish", { body: {} })).code).toBe("invalid_request");
    const made = (await owner.call("POST settings/drafts", { body: draft("Saved") })).data.revision;
    const late = await owner.call("PATCH settings/drafts/[id]", {
      path: `settings/drafts/${made.id}`,
      body: { expectedRev: 9, value: "Late", isPublic: true, idempotencyKey: key() },
    });
    expect(late.code).toBe("stale");
    expect(refusals(f)).toEqual([]);
  });
});

describe("refused member and second-factor changes", () => {
  it("records every rule that protects owners", async () => {
    const f = await adminFixture();
    const owner = await signedIn(f, "owner");
    const roles = JSON.stringify(f.identity.members);
    expect((await patch(owner, "mem-content", "owner")).code).toBe("forbidden");
    expect((await patch(owner, "mem-owner", "analyst", ["owner"])).code).toBe("forbidden");
    expect((await remove(owner, "mem-owner", ["owner"])).code).toBe("forbidden");
    expect((await patch(owner, "mem-content", "analyst", ["support"])).code).toBe("stale");
    expect((await remove(owner, "mem-nobody", ["content"])).code).toBe("not_found");
    expect(refusals(f).sort()).toEqual(
      [
        "member.removed.refused:denied:own_membership",
        "member.removed.refused:failed:not_found",
        "member.role_changed.refused:denied:own_membership",
        "member.role_changed.refused:denied:owner_role",
        "member.role_changed.refused:failed:stale",
      ].sort(),
    );
    expect(JSON.stringify(f.identity.members)).toBe(roles);
    const listed = (await owner.call("GET members")).data;
    expect([listed.differences, listed.unfinished]).toEqual([[], []]);
  });

  it("records a sensitive action tried without a recent code", async () => {
    const f = await adminFixture();
    const owner = await signedIn(f, "owner");
    f.clock.advanceSeconds(16 * 60);
    expect((await patch(owner, "mem-content", "analyst")).code).toBe("fresh_auth_required");
    expect((await owner.call("POST recovery-codes")).code).toBe("fresh_auth_required");
    expect(refusals(f).sort()).toEqual([
      "member.role_changed.refused:denied:fresh_auth_required",
      "mfa.recovery_codes_replaced.refused:denied:fresh_auth_required",
    ]);
  });

  it("records authenticator setup tried while it is closed", async () => {
    const f = await adminFixture();
    const closed = new Browser(f);
    await closed.password("content");
    expect((await closed.call("POST enrolment/start")).code).toBe("enrolment_closed");
    expect(refusals(f)).toEqual(["mfa.enrolled.refused:denied:enrolment_closed"]);
  });

  it("does not let a refusal close an unfinished change", async () => {
    const f = await adminFixture();
    const owner = await signedIn(f, "owner");
    await f.store.commit([
      {
        kind: "create",
        table: "audit_logs",
        rowId: "aud_unfinished",
        data: {
          actorType: "admin",
          actorId: "sim-owner",
          actionCode: "member.role_changed.requested",
          resourceType: "member",
          resourceId: "sim-content",
          outcome: "success",
          requestId: "req_made_up",
          occurredAt: f.clock.nowIso(),
        },
      },
    ]);
    f.clock.advanceSeconds(1);
    expect((await patch(owner, "mem-content", "analyst", ["support"])).code).toBe("stale");
    expect((await owner.call("GET members")).data.unfinished).toHaveLength(1);
  });
});

describe("what a refusal row holds, and how many there are", () => {
  it("never holds a submitted value, ID, email or note", async () => {
    const f = await adminFixture();
    const owner = await signedIn(f, "owner");
    await owner.call("POST settings/drafts", {
      body: draft(CANARY, { key: `config.${CANARY}` }),
    });
    await owner.call("POST settings/drafts", {
      body: draft(CANARY, { key: "privacy.policy", scopeId: CANARY, isPublic: false }),
    });
    await owner.call("PUT flags", { body: flagBody({ flagKey: CANARY, scopeId: CANARY }) });
    await remove(owner, CANARY, ["content"]);
    await owner.call("POST releases/publish", {
      body: {
        include: [CANARY],
        approvedChecksum: "0".repeat(64),
        expectedActivation: 1,
        idempotencyKey: key(),
      },
    });
    expect(refusals(f).length).toBeGreaterThan(3);
    const text = JSON.stringify([f.auditRows(), f.logs]);
    expect(text).not.toContain(CANARY);
    expect(text).not.toContain("@");
  });

  it("adds one row an hour however often, and whatever ID, is tried", async () => {
    const f = await adminFixture();
    const owner = await signedIn(f, "owner");
    for (let i = 0; i < 5; i += 1) {
      await patch(owner, "mem-content", "owner");
      await remove(owner, `mem-invented-${i}`, ["content"]);
      await owner.call("POST releases/publish", {
        body: {
          include: [`set_invented_${i}`],
          approvedChecksum: "0".repeat(64),
          expectedActivation: 1,
          idempotencyKey: key(),
        },
      });
    }
    expect(refusals(f)).toHaveLength(3);
    expect(f.logs.join()).not.toContain("audit_write_failed");
    f.clock.advanceSeconds(3600);
    const later = await signedIn(f, "owner");
    await patch(later, "mem-content", "owner");
    expect(refusals(f)).toHaveLength(4);
  });
});

describe("when a refusal row cannot be saved", () => {
  let broken = false;
  const options: AdminFixtureOptions = {
    wrapStore: (store) => ({
      get: (t, id) => store.get(t, id),
      list: (t, q) => store.list(t, q),
      commit: (ops) =>
        broken && ops.some((o) => o.table === "audit_logs")
          ? Promise.reject(new Error("down"))
          : store.commit(ops),
    }),
  };

  it("still gives the same answer and saves nothing", async () => {
    broken = false;
    const f = await adminFixture(options);
    const admin = await signedIn(f, "administrator");
    const work = await inReview(admin);
    const owner = await signedIn(f, "owner");
    const before = configuration(f);
    const roles = JSON.stringify(f.identity.members);
    broken = true;

    const published = await admin.call("POST releases/publish", { body: work.publish() });
    expect([published.status, published.code]).toEqual([403, "self_approval"]);
    const given = await patch(owner, "mem-content", "owner");
    expect([given.status, given.code]).toEqual([403, "forbidden"]);

    expect(refusals(f)).toEqual([]);
    expect(configuration(f)).toBe(before);
    expect(JSON.stringify(f.identity.members)).toBe(roles);
    expect(f.logs.filter((l) => l.includes("audit_write_failed"))).toHaveLength(2);
  });
});
