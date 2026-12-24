import { describe, expect, it } from "vitest";
import { StoreError, createFixedClock, digestCanonical, type AuditAction } from "@arthaveda/core";
import {
  ALL_TABLES,
  MemoryRowStore,
  SERVICE_ACCESS_MATRIX,
  auditRowId,
  auditedStore,
  createAuditRepository,
  createConfigurationRepository,
  getTableDefinition,
  readLiveControls,
  scopedStore,
  str,
  type AuditEntry,
  type AuditedEntry,
  type RowOperation,
  type RowStore,
  type ServiceIdentity,
} from "@arthaveda/database";
import { NOW, actorId, fixture, nextKey, reviewed } from "./config-fixture.ts";

const clock = createFixedClock(NOW);

const event = (overrides: Partial<AuditEntry> = {}): AuditEntry => ({
  actorType: "admin",
  actorId: "user-owner",
  actionCode: "signin.password",
  resourceType: "user",
  resourceId: "user-owner",
  outcome: "success",
  requestId: "req-1",
  ...overrides,
});

const auditRows = (store: MemoryRowStore) =>
  Object.values(store.snapshot().tables.audit_logs ?? {});

/** Everything except the audit table. */
const stateOf = (store: MemoryRowStore) => {
  const tables = Object.entries(store.snapshot().tables);
  return JSON.stringify(tables.filter(([id, rows]) => id !== "audit_logs" && rows));
};

describe("audit repository", () => {
  it("adds and reads rows, newest first, with no way to change them", async () => {
    let now = NOW;
    const store = new MemoryRowStore();
    const audit = createAuditRepository({
      store,
      clock: { ...clock, nowIso: () => now },
    });
    expect(Object.keys(audit).sort()).toEqual([
      "append",
      "appendBestEffort",
      "appendOp",
      "get",
      "list",
      "recordedChange",
    ]);
    for (let i = 0; i < 5; i += 1) {
      now = `2026-12-23T12:00:0${i}.000Z`;
      await audit.append(event({ requestId: `req-${i}` }));
    }
    await audit.append(event({ actorId: "other", actionCode: "access.denied", outcome: "denied" }));

    const first = await audit.list({ actorId: "user-owner", limit: 3 });
    expect(first.records.map((r) => r.requestId)).toEqual(["req-4", "req-3", "req-2"]);
    const second = await audit.list({ actorId: "user-owner", limit: 3, cursor: first.nextCursor! });
    expect(second.records.map((r) => r.requestId)).toEqual(["req-1", "req-0"]);
    expect(second.nextCursor).toBeNull();
    expect((await audit.list()).records).toHaveLength(6);
    expect((await audit.list({ group: "access" })).records).toHaveLength(1);
  });

  it("refuses unsafe details and identifiers before writing", async () => {
    const store = new MemoryRowStore();
    const audit = createAuditRepository({ store, clock });
    for (const bad of [
      event({ detail: { reason: "person@example.test" } }),
      event({ detail: { reason: "free text here" } }),
      event({ actorId: "person@example.test" }),
      event({ resourceId: "+91 98765 43210" }),
      event({ actionCode: "made.up" as AuditAction }),
    ]) {
      await expect(audit.append(bad)).rejects.toMatchObject({ code: "invalid" });
    }
    expect(store.writeCount).toBe(0);
  });

  it("refuses update, increment and decrement for every identity", async () => {
    const raw = new MemoryRowStore();
    await createAuditRepository({ store: raw, clock }).append(event(), "aud_fixed");
    const operations: RowOperation[] = [
      { kind: "update", table: "audit_logs", rowId: "aud_fixed", data: { outcome: "failed" } },
      { kind: "increment", table: "audit_logs", rowId: "aud_fixed", column: "x", by: 1, max: 9 },
      { kind: "decrement", table: "audit_logs", rowId: "aud_fixed", column: "x", by: 1, min: 0 },
    ];
    const identities = Object.keys(SERVICE_ACCESS_MATRIX) as ServiceIdentity[];
    expect(identities).toContain("admin_security");
    for (const identity of identities) {
      for (const operation of operations) {
        await expect(scopedStore(raw, identity).commit([operation])).rejects.toMatchObject({
          code: "forbidden_table",
        });
      }
    }
    expect((await raw.get("audit_logs", "aud_fixed"))!.outcome).toBe("success");
  });

  it("gives the three admin identities only what they need", () => {
    expect(SERVICE_ACCESS_MATRIX.admin_members).toEqual({
      read: ["settings", "audit_logs"],
      write: ["settings", "audit_logs"],
    });
    expect(SERVICE_ACCESS_MATRIX.admin_security).toEqual({
      read: ["audit_logs", "usage_counters"],
      write: ["audit_logs", "usage_counters"],
    });
    expect(SERVICE_ACCESS_MATRIX.config_admin.write).toContain("audit_logs");
    expect(SERVICE_ACCESS_MATRIX.web_server).toEqual({ read: [], write: [] });
  });

  it("saves the row once after an unknown outcome and follows the failure rules", async () => {
    const lost = new MemoryRowStore({
      faultPlan: [{ commitNumber: 1, phase: "after_applied" }],
    });
    await createAuditRepository({ store: lost, clock }).append(event());
    expect(auditRows(lost)).toHaveLength(1);

    const down = new MemoryRowStore({
      faultPlan: [
        { commitNumber: 1, phase: "before" },
        { commitNumber: 2, phase: "before" },
      ],
    });
    const audit = createAuditRepository({ store: down, clock });
    await expect(audit.append(event())).rejects.toMatchObject({ code: "unavailable" });
    const lines: Record<string, unknown>[] = [];
    expect(await audit.appendBestEffort(event(), { write: (l) => lines.push(l) })).toBe(false);
    expect(lines).toEqual([expect.objectContaining({ code: "audit_write_failed" })]);
    expect(auditRows(down)).toHaveLength(0);
  });

  it("records a request first, then the result, around an outside change", async () => {
    const requested = event({ actionCode: "member.removed.requested", resourceType: "member" });
    const result = event({ actionCode: "member.removed", resourceType: "member" });
    const run = async (commitNumber: number | null, change: () => Promise<string>) => {
      const store = new MemoryRowStore(
        commitNumber ? { faultPlan: [{ commitNumber, phase: "before" }] } : {},
      );
      const outcome = await createAuditRepository({ store, clock })
        .recordedChange({ requested, change, result })
        .catch((error: unknown) => error);
      return { outcome, rows: auditRows(store).map((r) => `${r.actionCode}:${r.outcome}`) };
    };

    let changed = false;
    const refused = await run(1, async () => {
      changed = true;
      return "done";
    });
    expect(changed).toBe(false);
    expect(refused.rows).toEqual([]);

    expect((await run(2, async () => "done")).outcome).toEqual({ value: "done", recorded: false });

    const failed = await run(null, async () => {
      throw new StoreError("unavailable", "x");
    });
    expect(failed.rows.sort()).toEqual([
      "member.removed.requested:success",
      "member.removed:failed",
    ]);
    const unknown = await run(null, async () => {
      throw new StoreError("unknown_outcome", "x");
    });
    expect(unknown.rows).toEqual(["member.removed.requested:success"]);
  });
});

type Repo = ReturnType<typeof createConfigurationRepository>;
type Env = Awaited<ReturnType<typeof fixture>>;

interface Write {
  readonly name: string;
  readonly action: AuditAction;
  /** Prepares without auditing, then returns the change to audit. */
  readonly prepare: (env: Env) => Promise<(repo: Repo, key: string) => Promise<unknown>>;
}

const draftInput = {
  scope: "global",
  scopeId: "*",
  key: "site.notice",
  value: "audited text",
  actorId,
} as const;

const approve = async (env: Env, key: string, change: { include: string[] }) => {
  const preview = await env.repo.preview(change);
  return {
    ...change,
    expectedActivation: preview.expectedActivation,
    approvedChecksum: preview.checksum,
    idempotencyKey: key,
    actorId,
  };
};

const WRITES: readonly Write[] = [
  {
    name: "draft",
    action: "config.draft_created",
    prepare: async () => (repo) => repo.createDraft(draftInput),
  },
  {
    name: "update",
    action: "config.draft_updated",
    prepare: async (env) => {
      const d = await env.repo.createDraft(draftInput);
      return (repo) => repo.updateDraft({ id: d.id, expectedRev: d.rev, value: "edited", actorId });
    },
  },
  {
    name: "submit",
    action: "config.submitted",
    prepare: async (env) => {
      const d = await env.repo.createDraft(draftInput);
      return (repo) => repo.submitForReview({ id: d.id, expectedRev: d.rev, actorId });
    },
  },
  {
    name: "publish",
    action: "config.published",
    prepare: async (env) => {
      const r = await reviewed(env.repo, "limits.familyProfiles", 7);
      const preview = await env.repo.preview({ include: [r.id] });
      return (repo, key) =>
        repo.publish({
          include: [r.id],
          expectedActivation: preview.expectedActivation,
          approvedChecksum: preview.checksum,
          idempotencyKey: key,
          actorId,
        });
    },
  },
  {
    name: "rollback",
    action: "config.rolled_back",
    prepare: async (env) => {
      const r = await reviewed(env.repo, "limits.familyProfiles", 7);
      await env.repo.publish(await approve(env, nextKey("audit"), { include: [r.id] }));
      const preview = await env.repo.previewRollback(1);
      return (repo, key) =>
        repo.rollback({
          toActivation: 1,
          expectedActivation: preview.expectedActivation,
          approvedChecksum: preview.checksum,
          idempotencyKey: key,
          actorId,
        });
    },
  },
  {
    name: "retire",
    action: "config.retired",
    prepare: async (env) => {
      const r = await reviewed(env.repo, "limits.familyProfiles", 9);
      return (repo, key) =>
        repo.retire({
          id: r.id,
          expectedRev: r.rev,
          expectedActivation: 1,
          idempotencyKey: key,
          actorId,
        });
    },
  },
  {
    name: "flag",
    action: "flag.changed",
    prepare: async (env) => {
      const flag = { flagKey: "audit.probe", scope: "global", scopeId: "*", isEnabled: false };
      const existing = (await readLiveControls(env.store)).flags[0];
      const { rev, ...record } = existing ?? { ...flag, rev: null };
      return (repo) => repo.setFlag({ ...record, isEnabled: false }, { expectedRev: rev, actorId });
    },
  },
  {
    name: "language",
    action: "language.changed",
    prepare: async (env) => {
      const { rev, ...record } = (await readLiveControls(env.store)).languages.find(
        (l) => l.code === "en",
      )!;
      return (repo) =>
        repo.setLanguage({ ...record, englishName: "English edited" }, { expectedRev: rev });
    },
  },
  {
    name: "provider",
    action: "provider.changed",
    prepare: async (env) => {
      const { rev, ...record } = (await readLiveControls(env.store)).providers[0]!;
      return (repo) => repo.setProvider(record, { expectedRev: rev });
    },
  },
];
/** Table of the changed row, taken from the first operation of the commit. */
const describeFirst: AuditedEntry["describe"] = (operations) => {
  const first = operations[0]!;
  return { resourceType: first.table, resourceId: first.rowId };
};

const entryFor = (write: Write, key: string, content: unknown = write.name): AuditedEntry => ({
  actorType: "admin",
  actorId,
  actionCode: write.action,
  requestId: "req-audited",
  idempotencyKey: key,
  requestHash: digestCanonical(content),
  describe: describeFirst,
});

/** A repository whose writes are audited, over any store. */
function audited(store: RowStore, entry: AuditedEntry) {
  const wrapped = auditedStore(store, entry, { clock });
  const repo = createConfigurationRepository({ store: wrapped.store, clock });
  return { ...wrapped, repo };
}

/** Reads and writes as normal, but every audit row is refused by the store. */
function withBrokenAudit(store: MemoryRowStore): MemoryRowStore {
  const table = getTableDefinition("audit_logs");
  const broken = new MemoryRowStore({
    now: () => NOW,
    tables: ALL_TABLES.map((t) =>
      t.id === "audit_logs" ? { ...table, columns: [...table.columns, str("unfilled", 8)] } : t,
    ),
  });
  broken.loadSnapshot(store.snapshot());
  return broken;
}

/** The next commit reports an unknown outcome, having been applied. */
function losingAnswer(store: MemoryRowStore): RowStore {
  let armed = true;
  return {
    get: (table, id) => store.get(table, id),
    list: (table, query) => store.list(table, query),
    async commit(operations) {
      await store.commit(operations);
      if (armed) {
        armed = false;
        throw new StoreError("unknown_outcome", "lost");
      }
    },
  };
}

describe("audited configuration writes", () => {
  it.each(WRITES)("$name: no audit row, no change", async (write) => {
    const env = await fixture();
    const change = await write.prepare(env);
    const store = withBrokenAudit(env.store);
    const before = stateOf(store);
    const key = nextKey("audit");
    const { repo, run } = audited(store, entryFor(write, key));
    await expect(run(() => change(repo, key))).rejects.toMatchObject({ code: "invalid" });
    expect(stateOf(store)).toBe(before);
    expect(auditRows(store)).toHaveLength(0);
  });

  it.each(WRITES)("$name: a lost answer leaves one change and one row", async (write) => {
    const env = await fixture();
    const change = await write.prepare(env);
    // The same change without a lost answer, to compare the number of rows written.
    const clean = new MemoryRowStore({ now: () => NOW });
    clean.loadSnapshot(env.store.snapshot());
    const key = nextKey("audit");
    const reference = audited(clean, entryFor(write, key));
    await reference.run(() => change(reference.repo, key));

    const { repo, run } = audited(losingAnswer(env.store), entryFor(write, key));
    await run(() => change(repo, key));
    expect(auditRows(env.store)).toHaveLength(1);
    const count = (s: MemoryRowStore) =>
      Object.values(s.snapshot().tables).reduce((n, t) => n + Object.keys(t).length, 0);
    expect(count(env.store)).toBe(count(clean));
  });

  it.each(WRITES)("$name: the same key gives one change", async (write) => {
    const env = await fixture();
    const change = await write.prepare(env);
    const key = nextKey("audit");
    const first = audited(env.store, entryFor(write, key));
    expect((await first.run(() => change(first.repo, key))).replayed).toBe(false);
    const after = JSON.stringify(env.store.snapshot().tables);

    const again = audited(env.store, entryFor(write, key));
    const replay = await again.run(() => change(again.repo, key));
    expect(replay).toMatchObject({ replayed: true, record: { actionCode: write.action } });
    expect(JSON.stringify(env.store.snapshot().tables)).toBe(after);

    const other = audited(env.store, entryFor(write, key, "other content"));
    await expect(other.run(() => change(other.repo, key))).rejects.toMatchObject({
      code: "idempotency_mismatch",
    });
    expect(JSON.stringify(env.store.snapshot().tables)).toBe(after);
  });

  it("makes one draft when the same submission runs twice at once", async () => {
    const env = await fixture();
    const write = WRITES[0]!;
    const key = nextKey("audit");
    const before = Object.keys(env.store.snapshot().tables.settings!).length;
    const submit = () => {
      const { repo, run } = audited(env.store, entryFor(write, key));
      return run(() => repo.createDraft(draftInput));
    };
    const results = await Promise.all([submit(), submit()]);
    expect(results.map((r) => r.replayed).sort()).toEqual([false, true]);
    expect(Object.keys(env.store.snapshot().tables.settings!)).toHaveLength(before + 1);
    expect(auditRows(env.store)).toHaveLength(1);
    expect(auditRows(env.store)[0]!.$id).toBe(auditRowId(actorId, write.action, key));
  });
});
