import { describe, expect, it } from "vitest";
import { createConfigurationRepository } from "@arthaveda/database";
import { restoreConfiguration } from "../../infrastructure/appwrite/src/check-config.ts";
import { Browser, adminFixture, key, signedIn, type AdminFixture } from "./admin-fixture.ts";
import { reviewed } from "./config-fixture.ts";

/** One owner and nobody else who can publish. */
const SOLO = ["owner", "content"];

const draftBody = (value: unknown, extra: object = {}) => ({
  scope: "global",
  scopeId: "*",
  key: "site.notice",
  value,
  isPublic: true,
  idempotencyKey: key(),
  ...extra,
});

async function draft(browser: Browser, value: unknown = "A made-up notice") {
  const answer = await browser.call("POST settings/drafts", { body: draftBody(value) });
  if (!answer.ok) throw new Error(`draft: ${answer.code}`);
  return answer.data.revision as { id: string; rev: number };
}

const submit = (browser: Browser, id: string, expectedRev: number) =>
  browser.call("POST settings/drafts/[id]/submit", {
    path: `settings/drafts/${id}/submit`,
    body: { expectedRev, idempotencyKey: key() },
  });

async function submitted(browser: Browser, value?: unknown) {
  const { id, rev } = await draft(browser, value);
  expect((await submit(browser, id, rev)).ok).toBe(true);
  return id;
}

async function preview(browser: Browser, body: object) {
  const answer = await browser.call("POST releases/preview", { body });
  if (!answer.ok) throw new Error(`preview: ${answer.code}`);
  return answer.data;
}

const publishBody = (include: string[], approved: Record<string, unknown>) => ({
  include,
  approvedChecksum: approved.checksum,
  expectedActivation: approved.expectedActivation,
  idempotencyKey: key(),
});

const activations = async (f: AdminFixture) => (await f.repo.history()).length;
const rowsOf = (f: AdminFixture, action: string) =>
  f.auditRows().filter((r) => r.actionCode === action);

describe("drafts and review (D-01)", () => {
  it("lets content edit its three settings and nothing else", async () => {
    const f = await adminFixture();
    const content = await signedIn(f, "content");
    await draft(content);
    const other = await content.call("POST settings/drafts", {
      body: draftBody(2, { key: "limits.familyProfiles", isPublic: false }),
    });
    expect(other.code).toBe("forbidden");
    expect(rowsOf(f, "access.denied")).toHaveLength(1);
  });

  it("gives the second of two editors a conflict and saves nothing of theirs", async () => {
    const f = await adminFixture();
    const owner = await signedIn(f, "owner");
    const content = await signedIn(f, "content");
    const { id, rev } = await draft(owner);
    const edit = (browser: Browser, value: string) =>
      browser.call("PATCH settings/drafts/[id]", {
        path: `settings/drafts/${id}`,
        body: { expectedRev: rev, value, isPublic: true, idempotencyKey: key() },
      });
    expect((await edit(content, "Second text")).ok).toBe(true);
    const late = await edit(owner, "Lost text");
    expect([late.status, late.code]).toEqual([409, "stale"]);
    const settings = (await owner.call("GET settings")).data.settings;
    const revision = settings
      .find((s: { key: string }) => s.key === "site.notice")
      .revisions.find((r: { id: string }) => r.id === id);
    expect(revision).toMatchObject({ value: "Second text", mine: false });
    // Only the person who saved it last may submit it.
    expect((await submit(owner, id, revision.rev)).code).toBe("forbidden");
    expect((await submit(content, id, revision.rev)).ok).toBe(true);
  });

  it("repeats a submission without doing it twice", async () => {
    const f = await adminFixture();
    const owner = await signedIn(f, "owner");
    const body = draftBody("Once");
    const [first, second] = await Promise.all([
      owner.call("POST settings/drafts", { body }),
      owner.call("POST settings/drafts", { body }),
    ]);
    const third = await owner.call("POST settings/drafts", { body });
    expect(second.data.revision.id).toBe(first.data.revision.id);
    expect(third.data).toMatchObject({ replayed: true });
    expect(rowsOf(f, "config.draft_created")).toHaveLength(1);
    const reused = await owner.call("POST settings/drafts", {
      body: { ...body, value: "Other" },
    });
    expect(reused.code).toBe("idempotency_mismatch");
  });

  it("names the field that was refused", async () => {
    const f = await adminFixture();
    const owner = await signedIn(f, "owner");
    const answer = await owner.call("POST settings/drafts", { body: draftBody("<b>no</b>") });
    expect([answer.status, answer.code, answer.body.fields]).toEqual([
      422,
      "config_invalid",
      ["site.notice"],
    ]);
  });
});

describe("approval of what was reviewed (D-02)", () => {
  it.each(["content", "flag", "language", "activation"])(
    "refuses after the %s changed",
    async (what) => {
      const f = await adminFixture({ team: SOLO });
      const owner = await signedIn(f, "owner");
      const id = await submitted(owner);
      const approved = await preview(owner, { include: [id] });
      const body = publishBody([id], approved);
      if (what === "content") {
        body.include = [(await reviewed(f.repo, "limits.familyProfiles", 5)).id];
      } else if (what === "flag") {
        await f.repo.setFlag(
          { flagKey: "ai.writing", scope: "product", scopeId: "made-up", isEnabled: false },
          { expectedRev: null, actorId: "test-admin" },
        );
      } else if (what === "language") {
        await f.repo.setLanguage(
          {
            code: "qq",
            englishName: "Made-up",
            nativeName: "Made-up",
            script: "Latn",
            direction: "ltr",
            fontKey: "noto-sans",
            status: "disabled",
            sortOrder: 90,
          },
          { expectedRev: null },
        );
      } else {
        const other = await reviewed(f.repo, "limits.familyProfiles", 3);
        const otherApproval = await preview(owner, { include: [other.id] });
        await owner.call("POST releases/publish", {
          body: publishBody([other.id], otherApproval),
        });
      }
      const before = await activations(f);
      const answer = await owner.call("POST releases/publish", { body });
      expect([answer.status, answer.code]).toEqual([409, "stale"]);
      expect(await activations(f)).toBe(before);
    },
  );
});

describe("publishing and rollback (D-03)", () => {
  it("activates once and records once, however often it is sent", async () => {
    let loseAnswer = false;
    const f = await adminFixture({
      team: SOLO,
      wrapStore: (store) => ({
        get: (t, id) => store.get(t, id),
        list: (t, q) => store.list(t, q),
        async commit(ops) {
          await store.commit(ops);
          if (loseAnswer && ops.some((o) => o.table === "audit_logs" && ops.length > 1)) {
            loseAnswer = false;
            const { StoreError } = await import("@arthaveda/core");
            throw new StoreError("unknown_outcome", "lost");
          }
        },
      }),
    });
    const owner = await signedIn(f, "owner");
    const id = await submitted(owner);
    const approved = await preview(owner, { include: [id] });
    expect(approved.changes).toEqual([
      expect.objectContaining({ kind: "setting", ref: "site.notice" }),
    ]);
    const before = await activations(f);
    const body = publishBody([id], approved);
    loseAnswer = true;
    const [one, two] = await Promise.all([
      owner.call("POST releases/publish", { body }),
      owner.call("POST releases/publish", { body }),
    ]);
    const three = await owner.call("POST releases/publish", { body });
    for (const answer of [one, two, three]) {
      expect(answer.data.activation).toBe(approved.expectedActivation + 1);
    }
    expect(three.data.replayed).toBe(true);
    expect(await activations(f)).toBe(before + 1);
    expect(rowsOf(f, "config.published")).toHaveLength(1);

    const back = await preview(owner, { toActivation: approved.expectedActivation });
    const rollback = {
      toActivation: approved.expectedActivation,
      approvedChecksum: back.checksum,
      expectedActivation: back.expectedActivation,
      idempotencyKey: key(),
    };
    const results = await Promise.all([
      owner.call("POST releases/rollback", { body: rollback }),
      owner.call("POST releases/rollback", { body: rollback }),
    ]);
    expect(results.map((r) => r.status)).toEqual([200, 200]);
    expect(await activations(f)).toBe(before + 2);
    expect(rowsOf(f, "config.rolled_back")).toHaveLength(1);

    // The revision is no longer live, so it can be retired, once.
    const revision = (await f.repo.getRevision(id))!;
    const retire = {
      expectedRev: revision.rev,
      expectedActivation: before + 2,
      idempotencyKey: key(),
    };
    const path = `settings/revisions/${id}/retire`;
    for (const expected of [false, true]) {
      const answer = await owner.call("POST settings/revisions/[id]/retire", {
        path,
        body: retire,
      });
      expect(answer.data.replayed).toBe(expected);
    }
    expect(rowsOf(f, "config.retired")).toHaveLength(1);
    const history = (await owner.call("GET releases")).data.releases;
    expect(history[0]).toMatchObject({ kind: "retire", actorId: "sim-owner" });
  });

  it("changes nothing when the audit row cannot be saved", async () => {
    let broken = false;
    const f = await adminFixture({
      wrapStore: (store) => ({
        get: (t, id) => store.get(t, id),
        list: (t, q) => store.list(t, q),
        commit: (ops) =>
          broken && ops.some((o) => o.table === "audit_logs")
            ? Promise.reject(new Error("down"))
            : store.commit(ops),
      }),
    });
    const owner = await signedIn(f, "owner");
    const settingsBefore = JSON.stringify(f.store.snapshot().tables.settings);
    broken = true;
    const answer = await owner.call("POST settings/drafts", { body: draftBody("Unsaved") });
    expect(answer.code).toBe("unavailable");
    expect(JSON.stringify(f.store.snapshot().tables.settings)).toBe(settingsBefore);
  });
});

describe("what the admin area cannot reach (D-04)", () => {
  it("locks the mandatory limits and hides reserved rows and probes", async () => {
    const f = await adminFixture();
    const owner = await signedIn(f, "owner");
    for (const locked of ["spend.policy", "privacy.policy"]) {
      const answer = await owner.call("POST settings/drafts", {
        body: draftBody({}, { key: locked, isPublic: false }),
      });
      expect([answer.status, answer.code]).toEqual([403, "locked_setting"]);
      const removal = await owner.call("POST releases/preview", {
        body: { remove: [{ scope: "global", scopeId: "*", key: locked }] },
      });
      expect(removal.code).toBe("locked_setting");
    }
    for (const hidden of ["synthetic:check", "config.activation"]) {
      const answer = await owner.call("POST settings/drafts", {
        body: draftBody("x", { key: hidden }),
      });
      expect(answer.code).toBe("not_found");
    }
    const system = await owner.call("POST settings/drafts", {
      body: draftBody("x", { scope: "system" }),
    });
    expect(system.code).toBe("invalid_request");

    // A seeded locked revision cannot be retired or edited by ID.
    const rows = Object.values(f.store.snapshot().tables.settings!);
    const locked = rows.find((r) => r.settingKey === "spend.policy");
    const reserved = rows.find((r) => r.settingKey === "config.activation")!;
    for (const [id, code] of [
      [locked?.$id, "locked_setting"],
      [reserved.$id, "not_found"],
      ["chk_made_up", "not_found"],
    ] as const) {
      if (!id) continue;
      const answer = await owner.call("POST settings/revisions/[id]/retire", {
        path: `settings/revisions/${id}/retire`,
        body: { expectedRev: 0, expectedActivation: 1, idempotencyKey: key() },
      });
      expect(answer.code).toBe(code);
    }

    const zz = await owner.call("PUT languages", {
      body: {
        expectedRev: null,
        code: "zz",
        englishName: "x",
        nativeName: "x",
        script: "Latn",
        direction: "ltr",
        fontKey: "noto-sans",
        status: "disabled",
        sortOrder: 1,
        idempotencyKey: key(),
      },
    });
    expect(zz.code).toBe("not_found");
    const probe = {
      expectedRev: null,
      providerKey: "synthetic-check",
      kind: "ai",
      adapterKey: "mock-groq",
      mode: "disabled",
      config: {},
      currency: "INR",
      idempotencyKey: key(),
    };
    expect((await owner.call("PUT providers", { body: probe })).code).toBe("not_found");
    const listed = JSON.stringify([
      (await owner.call("GET settings")).data,
      (await owner.call("GET providers")).data,
      (await owner.call("GET languages")).data,
    ]);
    for (const hidden of ["synthetic:check", "synthetic-check", "config.", '"zz"', "chk_"]) {
      expect(listed, hidden).not.toContain(hidden);
    }
  });

  it("keeps spending fixed at zero, live mode refused and the secret name unchanged", async () => {
    const f = await adminFixture();
    const owner = await signedIn(f, "owner");
    const provider = (await owner.call("GET providers")).data.providers[0];
    expect(provider.spendCeilingMicros).toBe(0);
    const body = {
      expectedRev: provider.rev,
      providerKey: provider.providerKey,
      kind: provider.kind,
      adapterKey: provider.adapterKey,
      mode: "live",
      config: provider.config,
      currency: provider.currency,
      idempotencyKey: key(),
    };
    expect((await owner.call("PUT providers", { body })).code).toBe("config_invalid");
    const spend = { ...body, mode: "disabled", spendCeilingMicros: 5 };
    expect((await owner.call("PUT providers", { body: spend })).code).toBe("invalid_request");
    const off = { ...body, mode: "disabled", idempotencyKey: key() };
    expect((await owner.call("PUT providers", { body: off })).ok).toBe(true);
    const after = (await owner.call("GET providers")).data.providers[0];
    expect(after.secretName).toBe(provider.secretName);
    expect(rowsOf(f, "provider.changed")).toHaveLength(1);
  });
});

describe("the ordering recovery marker (D-05)", () => {
  it("cannot be turned on here, and restore-config still works", async () => {
    const f = await adminFixture();
    const target = (await f.repo.history())[0]!.activation;
    const current = () =>
      Object.values(f.store.snapshot().tables.feature_flags!).find(
        (r) => r.flagKey === "ordering.enabled" && r.scope === "global",
      )!;
    // As a failed hosted check leaves it.
    await createConfigurationRepository({ store: f.store }).setFlag(
      { flagKey: "ordering.enabled", scope: "global", scopeId: "*", isEnabled: false },
      { expectedRev: Number(current().rev), actorId: "hosted-check" },
    );
    const owner = await signedIn(f, "owner");
    const listed = (await owner.call("GET flags")).data.flags.find(
      (x: { flagKey: string }) => x.flagKey === "ordering.enabled",
    );
    expect(listed.locked).toBe(true);
    expect((await owner.call("GET overview")).data.configuration.orderingRecoveryHold).toBe(true);
    for (const isEnabled of [true, false]) {
      const answer = await owner.call("PUT flags", {
        body: {
          expectedRev: listed.rev,
          flagKey: "ordering.enabled",
          scope: "global",
          scopeId: "*",
          isEnabled,
          idempotencyKey: key(),
        },
      });
      expect(answer.code).toBe("locked_setting");
    }
    const restored = await restoreConfiguration(f.store, target);
    expect(restored.ok).toBe(true);
    expect(current().isEnabled).toBe(true);
  });
});

describe("approving your own work (D-06)", () => {
  async function ownWork(team: string[] | undefined, author: string) {
    const f = await adminFixture(team ? { team } : {});
    const browser = await signedIn(f, author);
    const id = await submitted(browser);
    const approved = await preview(browser, { include: [id] });
    const answer = await browser.call("POST releases/publish", {
      body: publishBody([id], approved),
    });
    return { f, approved, answer };
  }

  it("is allowed and marked for the only publisher, if an owner", async () => {
    const { f, approved, answer } = await ownWork(SOLO, "owner");
    expect(approved.selfApproval).toBe("allowed");
    expect(answer.ok).toBe(true);
    expect(String(rowsOf(f, "config.published")[0]!.detailJson)).toContain('"selfApproved":true');
  });

  it("is refused when someone else can publish", async () => {
    const { approved, answer } = await ownWork(["owner", "administrator"], "owner");
    expect(approved.selfApproval).toBe("refused");
    expect(answer.code).toBe("self_approval");
  });

  it("is always refused for an administrator", async () => {
    const { answer } = await ownWork(["administrator"], "administrator");
    expect(answer.code).toBe("self_approval");
  });

  it("lets another publisher approve it", async () => {
    const f = await adminFixture();
    const content = await signedIn(f, "content");
    const id = await submitted(content);
    const admin = await signedIn(f, "administrator");
    const approved = await preview(admin, { include: [id] });
    expect(approved.selfApproval).toBe("none");
    const answer = await admin.call("POST releases/publish", {
      body: publishBody([id], approved),
    });
    expect(answer.ok).toBe(true);
  });
});

describe("overview and activity", () => {
  it("shows each role only its own sections", async () => {
    const f = await adminFixture();
    const owner = (await (await signedIn(f, "owner")).call("GET overview")).data;
    expect(owner.configuration.releaseNumber).toBeGreaterThan(0);
    expect(owner.members.count).toBeGreaterThan(1);
    const content = (await (await signedIn(f, "content")).call("GET overview")).data;
    expect(Object.keys(content).sort()).toEqual([
      "configuration",
      "hasLaterTools",
      "recoveryCodesMissing",
      "recoveryCodesOld",
    ]);
    const analyst = (await (await signedIn(f, "analyst")).call("GET overview")).data;
    expect(analyst).toEqual({
      recoveryCodesMissing: false,
      recoveryCodesOld: false,
      hasLaterTools: true,
    });
  });

  it("pages and filters the audit log without request hashes", async () => {
    const f = await adminFixture();
    const owner = await signedIn(f, "owner");
    // The clock stands still, and entries with the same time are ordered by a random ID.
    f.clock.advanceSeconds(1);
    await draft(owner);
    const all = (await owner.call("GET audit")).data;
    expect(all.records[0]).toMatchObject({ action: "config.draft_created" });
    expect(JSON.stringify(all)).not.toContain("requestHash");
    const signins = await owner.call("GET audit", { path: "audit?group=signin&actor=sim-owner" });
    expect(
      signins.data.records.every((r: { action: string }) => r.action.startsWith("signin")),
    ).toBe(true);
    for (const query of ["group=nope", "actor=a@b.c", "resource=x", "limit=1000"]) {
      expect((await owner.call("GET audit", { path: `audit?${query}` })).code, query).toBe(
        "invalid_request",
      );
    }
  });
});
