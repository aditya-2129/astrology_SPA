import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { digestCanonical } from "@arthaveda/core";
import {
  MemoryAdminStore,
  MemoryRowStore,
  StoreError,
  createConfigurationReader,
  createConfigurationRepository,
  flagRowId,
  type RowStore,
} from "@arthaveda/database";
import {
  restoreConfiguration,
  runConfigChecks,
} from "../../infrastructure/appwrite/src/check-config.ts";
import { runCli } from "../../infrastructure/appwrite/src/cli.ts";

const ENV = {
  ARTHAVEDA_INFRA_ENDPOINT: "https://sgp.cloud.appwrite.io/v1",
  ARTHAVEDA_INFRA_PROJECT_ID: "proj-stub-1",
  ARTHAVEDA_INFRA_API_KEY: "stub-key-never-printed",
  ARTHAVEDA_INFRA_ALLOW: "apply",
};
const READ = { ...ENV, ARTHAVEDA_INFRA_ALLOW: "read" };
const WRITE_COMMANDS = ["seed-config", "publish-config", "check-config", "restore-config"];

const ORDERING = { flagKey: "ordering.enabled", scope: "global", scopeId: "*" } as const;

const refuse = async (): Promise<never> => {
  throw Object.assign(new Error("no"), { code: 401 });
};
const anonymous = {
  getRow: refuse,
  listRows: refuse,
  createRow: refuse,
  listFiles: refuse,
  getFile: refuse,
  createFile: refuse,
  startFunction: refuse,
};

async function project() {
  const admin = new MemoryAdminStore();
  const rows = new MemoryRowStore();
  const run = (argv: string[], env: Record<string, string> = ENV) =>
    runCli([...argv, "--target", "hosted", "--project", "proj-stub-1"], {
      env,
      hostedClientFactory: async () => ({ admin, rows, anonymous }),
      pollIntervalMs: 0,
      retryDelayMs: 0,
    });
  const hash = async () => String((await run(["plan"])).output.planHash);
  const write = async (command: string, ...extra: string[]) =>
    run([command, "--plan-hash", await hash(), ...extra]);
  return { admin, rows, run, hash, write };
}

/** Schema applied, fixtures and configuration seeded, activation 1 published. */
async function published() {
  const p = await project();
  await p.write("apply");
  await p.write("seed");
  await p.write("seed-config");
  const preview = (await p.run(["preview-config"], READ)).output;
  await p.write(
    "publish-config",
    "--checksum",
    String(preview.checksum),
    "--expected-activation",
    String(preview.expectedActivation),
  );
  return p;
}

const release = (rows: RowStore) => createConfigurationReader({ store: rows }).current();
const statuses = (checks: { id: string; status: string; reason?: string }[]) =>
  checks.map((c) => [c.id, c.status, c.reason]);

const FLAG_ID = flagRowId(ORDERING);
const flagRow = (rows: RowStore) => rows.get("feature_flags", FLAG_ID);

/** Writes the ordering flag as the given actor, from whatever revision it is at. */
async function setOrdering(rows: RowStore, isEnabled: boolean, actorId: string) {
  const flag = await flagRow(rows);
  await createConfigurationRepository({ store: rows }).setFlag(
    { ...ORDERING, isEnabled },
    { expectedRev: Number(flag!.rev), actorId },
  );
}

/** A second release, so that restoring activation 1 has something to roll back. */
async function publishNotice(rows: RowStore) {
  const repo = createConfigurationRepository({ store: rows });
  const draft = await repo.createDraft({
    scope: "global",
    scopeId: "*",
    key: "site.notice",
    value: "left behind",
    actorId: "test-admin",
  });
  await repo.submitForReview({ id: draft.id, expectedRev: draft.rev, actorId: "test-admin" });
  const change = await repo.preview({ include: [draft.id] });
  await repo.publish({
    include: [draft.id],
    expectedActivation: change.expectedActivation,
    approvedChecksum: change.checksum,
    idempotencyKey: "test-left-behind-0001",
    actorId: "test-admin",
  });
}

/** Activation 1 can be restored from activation 2. Activation 99 does not exist. */
const RELEASE_CASES = [
  { to: "1", ok: true, exitCode: 0, release: "rolled_back" },
  { to: "99", ok: false, exitCode: 1, release: "failed" },
] as const;

/** Overwrites the newest release with text that cannot be read. */
async function damageNewestRelease(rows: RowStore) {
  const parts = await rows.list("settings", {
    filters: [{ field: "settingKey", op: "eq", value: "config.release" }],
    orderBy: { field: "version", direction: "desc" },
    limit: 1,
  });
  await rows.commit([
    { kind: "update", table: "settings", rowId: parts[0]!.$id, data: { valueJson: "x" } },
  ]);
}

/**
 * Gives the active activation record a wrong release checksum. The record stays
 * well formed and names the same release, so only reading the release tells.
 */
async function damageActiveRecord(rows: RowStore) {
  const [head] = await rows.list("settings", {
    filters: [{ field: "settingKey", op: "eq", value: "config.activation" }],
    orderBy: { field: "version", direction: "desc" },
    limit: 1,
  });
  const record = JSON.parse(String(head!.valueJson)) as Record<string, unknown>;
  const valueJson = JSON.stringify({ ...record, releaseChecksum: "0".repeat(64) });
  const data = { valueJson, checksum: digestCanonical(valueJson) };
  await rows.commit([{ kind: "update", table: "settings", rowId: head!.$id, data }]);
}

interface Target {
  restore(to: string): ReturnType<typeof runCli>;
  /** Reads or changes the target's rows between commands. */
  withRows<T>(action: (rows: MemoryRowStore) => Promise<T>): Promise<T>;
  close(): void;
}

async function hostedTarget(): Promise<Target> {
  const p = await published();
  return {
    restore: (to) => p.write("restore-config", "--to-activation", to),
    withRows: (action) => action(p.rows),
    close: () => {},
  };
}

async function mockTarget(): Promise<Target> {
  const dir = mkdtempSync(join(tmpdir(), "arthaveda-restore-"));
  const state = join(dir, "state.json");
  const run = (...argv: string[]) => runCli([...argv, "--target", "mock", "--state", state]);
  for (const command of ["apply", "seed", "seed-config"]) await run(command);
  const preview = (await run("preview-config")).output;
  const approve = ["--checksum", String(preview.checksum), "--expected-activation", "0"];
  expect((await run("publish-config", ...approve)).output.published).toBe(true);
  return {
    restore: (to) => run("restore-config", "--to-activation", to),
    async withRows(action) {
      const saved = JSON.parse(readFileSync(state, "utf8"));
      const rows = new MemoryRowStore();
      rows.loadSnapshot(saved.rows);
      const result = await action(rows);
      writeFileSync(state, JSON.stringify({ ...saved, rows: rows.snapshot() }));
      return result;
    },
    close: () => rmSync(dir, { recursive: true, force: true }),
  };
}

const TARGETS = [
  { name: "hosted", open: hostedTarget },
  { name: "mock", open: mockTarget },
];

/** How the ordering flag is found when a recovery starts, always off unless stated. */
const FLAG_STATES = {
  off_by_check: (rows: MemoryRowStore) => setOrdering(rows, false, "hosted-check"),
  off_by_admin: (rows: MemoryRowStore) => setOrdering(rows, false, "test-admin"),
  off_null_author: async (rows: MemoryRowStore) => editFlag(rows, "null_author"),
  off_no_author: async (rows: MemoryRowStore) => editFlag(rows, "no_author"),
  on: async () => {},
  no_row: async (rows: MemoryRowStore) => editFlag(rows, "no_row"),
};

/** Rewrites the flag row directly, for states that no command would write. */
function editFlag(rows: MemoryRowStore, edit: "null_author" | "no_author" | "no_row") {
  const snap = rows.snapshot();
  const table = snap.tables["feature_flags"]!;
  const row: Record<string, unknown> = { ...table[FLAG_ID]!, isEnabled: false };
  if (edit === "null_author") row.updatedBy = null;
  else delete row.updatedBy;
  if (edit === "no_row") delete table[FLAG_ID];
  else table[FLAG_ID] = row as (typeof table)[string];
  rows.loadSnapshot(snap);
}

/** A store on which `before` runs ahead of the first commit that writes the flag. */
function beforeFlagWrite(
  rows: MemoryRowStore,
  before: () => Promise<void>,
  when: (isEnabled: unknown) => boolean = () => true,
): RowStore {
  let done = false;
  return {
    get: (t, id) => rows.get(t, id),
    list: (t, q) => rows.list(t, q),
    async commit(ops) {
      const flag = ops.find((op) => op.table === "feature_flags" && op.rowId === FLAG_ID);
      if (!done && flag && "data" in flag && when(flag.data?.isEnabled)) {
        done = true;
        await before();
      }
      await rows.commit(ops);
    },
  };
}

describe("hosted configuration commands", () => {
  it("refuse to write without apply mode, the plan hash or a complete schema", async () => {
    const p = await project();
    const before = await p.hash();
    for (const command of [...WRITE_COMMANDS, "preview-config"]) {
      const res = await p.run([command, "--plan-hash", before]);
      expect(res.exitCode, command).toBe(1);
      expect(res.output.code).toBe("invalid");
    }
    expect(p.rows.writeCount).toBe(0);

    await p.write("apply");
    const writes = p.rows.writeCount;
    for (const command of WRITE_COMMANDS) {
      expect((await p.run([command, "--plan-hash", "stale"])).exitCode, command).toBe(3);
      const readOnly = await p.run([command, "--plan-hash", await p.hash()], READ);
      expect(readOnly.exitCode, command).toBe(3);
    }
    expect(p.rows.writeCount).toBe(writes);
  });

  it("publishes only the approved preview, and a repeat writes nothing", async () => {
    const p = await project();
    await p.write("apply");
    await p.write("seed");
    const seeded = await p.write("seed-config");
    expect(seeded.exitCode).toBe(0);
    expect(seeded.output.preserved).toEqual([]);

    const writes = p.rows.writeCount;
    const preview = await p.run(["preview-config"], READ);
    expect(preview.output).toMatchObject({ ok: true, expectedActivation: 0 });
    expect(p.rows.writeCount).toBe(writes);

    const unapproved = await p.write("publish-config");
    expect(unapproved.output.code).toBe("invalid");
    const wrong = await p.write(
      "publish-config",
      "--checksum",
      "0".repeat(64),
      "--expected-activation",
      "0",
    );
    expect(wrong.output.code).toBe("stale");
    expect(p.rows.writeCount).toBe(writes);

    const approve = ["--checksum", String(preview.output.checksum), "--expected-activation", "0"];
    const first = await p.write("publish-config", ...approve);
    expect(first.output).toMatchObject({ published: true, activation: 1 });
    const after = p.rows.writeCount;
    const again = await p.write("publish-config", ...approve);
    expect(again.output).toMatchObject({ ok: true, published: false });
    expect(p.rows.writeCount).toBe(after);
    expect(JSON.stringify(first.output)).not.toContain(ENV.ARTHAVEDA_INFRA_API_KEY);
  });

  it("passes the configuration checks twice and leaves the release as it was", async () => {
    const p = await published();
    const before = await release(p.rows);
    for (let run = 0; run < 2; run += 1) {
      const res = await p.write("check-config");
      expect(res.output.checks).toEqual([
        { id: "H3-05", status: "pass" },
        { id: "H3-06", status: "pass" },
        { id: "H3-07", status: "pass" },
      ]);
      expect((await release(p.rows)).checksum).toBe(before.checksum);
      const flag = await p.rows.get("feature_flags", flagRowId(ORDERING));
      expect(flag?.isEnabled).toBe(true);
    }
  });

  it("publishes and checks after the access probes have written their rows", async () => {
    const p = await project();
    await p.write("apply");
    await p.write("seed");
    expect((await p.write("check")).output.ok).toBe(true);
    expect((await p.write("seed-config")).exitCode).toBe(0);
    const preview = (await p.run(["preview-config"], READ)).output;
    const approve = ["--checksum", String(preview.checksum), "--expected-activation", "0"];
    expect((await p.write("publish-config", ...approve)).output.published).toBe(true);
    expect((await p.write("check-config")).output.ok).toBe(true);

    // The checks leave newer revisions behind, which a later seed reports and keeps.
    const writes = p.rows.writeCount;
    const reseeded = (await p.write("seed-config")).output;
    expect(reseeded.created).toEqual([]);
    expect(reseeded.preserved).toEqual([
      "setting:site.notice",
      "setting:retry.jobs",
      "setting:report.rules",
    ]);
    expect(p.rows.writeCount).toBe(writes);
  });

  it("will not preview or publish a seed that did not finish", async () => {
    const p = await project();
    await p.write("apply");
    await p.write("seed");
    const writes = p.rows.writeCount;
    const unseeded = await p.write("publish-config");
    expect(unseeded.output.message).toMatch(/incomplete/);
    expect((await p.run(["preview-config"], READ)).output.checksum).toBeNull();
    expect(p.rows.writeCount).toBe(writes);
  });

  it.each([
    { ...RELEASE_CASES[0], ordering: "turned_on", enabled: true },
    { ...RELEASE_CASES[1], ordering: "left_off_release_not_restored", enabled: false },
  ])(
    "turns its own check's ordering flag on only with the release restored (activation $to)",
    async ({ to, ok, exitCode, release: outcome, ordering, enabled }) => {
      const p = await published();
      await publishNotice(p.rows);
      await setOrdering(p.rows, false, "hosted-check");

      const res = await p.write("restore-config", "--to-activation", to);
      expect(res.exitCode).toBe(exitCode);
      expect(res.output).toMatchObject({
        ok,
        release: outcome,
        ordering,
        orderingEnabled: enabled,
      });
      expect((await flagRow(p.rows))?.isEnabled).toBe(enabled);
    },
  );

  it.each(RELEASE_CASES)(
    "leaves ordering off when someone else turned it off (activation $to)",
    async ({ to, ok, exitCode, release: outcome }) => {
      const p = await published();
      await publishNotice(p.rows);
      await setOrdering(p.rows, false, "test-admin");
      const flag = await flagRow(p.rows);

      const res = await p.write("restore-config", "--to-activation", to);
      expect(res.exitCode).toBe(exitCode);
      expect(res.output).toMatchObject({
        ok,
        release: outcome,
        ordering: ok ? "left_off_changed_by_other" : "left_off_release_not_restored",
        orderingEnabled: false,
      });
      expect(await flagRow(p.rows)).toEqual(flag);
    },
  );

  it.each(
    (["null_author", "no_author", "no_row"] as const).flatMap((edit) =>
      RELEASE_CASES.map((c) => ({ ...c, edit })),
    ),
  )(
    "writes nothing to the flag for $edit (activation $to)",
    async ({ edit, to, ok, exitCode, release: outcome }) => {
      const p = await published();
      await publishNotice(p.rows);
      editFlag(p.rows, edit);
      const flag = await flagRow(p.rows);

      const res = await p.write("restore-config", "--to-activation", to);
      expect(res.exitCode).toBe(exitCode);
      expect(res.output).toMatchObject({
        ok,
        release: outcome,
        ordering:
          edit === "no_row"
            ? "left_off_no_flag_row"
            : ok
              ? "left_off_changed_by_other"
              : "left_off_release_not_restored",
        orderingEnabled: false,
      });
      expect(await flagRow(p.rows)).toEqual(flag);
    },
  );

  it.each([true, false])(
    "keeps a change made during recovery (other writer sets enabled %s)",
    async (theirs) => {
      for (const moment of ["after_read", "before_commit"] as const) {
        const p = await published();
        await setOrdering(p.rows, false, "hosted-check");
        const change = () => setOrdering(p.rows, theirs, "test-admin");
        let changed = false;
        const racing: RowStore =
          moment === "before_commit"
            ? beforeFlagWrite(p.rows, change)
            : {
                async get(t, id) {
                  const row = await p.rows.get(t, id);
                  if (!changed && id === FLAG_ID) {
                    changed = true;
                    await change();
                  }
                  return row;
                },
                list: (t, q) => p.rows.list(t, q),
                commit: (ops) => p.rows.commit(ops),
              };

        const result = await restoreConfiguration(racing, 1);
        expect(result, moment).toMatchObject({
          ok: false,
          release: "unchanged",
          ordering: "not_restored_changed_during_recovery",
          orderingEnabled: false,
        });
        expect(await flagRow(p.rows), moment).toMatchObject({
          isEnabled: theirs,
          updatedBy: "test-admin",
          rev: 2,
        });
      }
    },
  );

  it("does not report an unknown write outcome as a change by someone else", async () => {
    const p = await published();
    await setOrdering(p.rows, false, "hosted-check");
    const lost = beforeFlagWrite(p.rows, async () => {
      throw new StoreError("unknown_outcome", "raw server text");
    });

    const result = await restoreConfiguration(lost, 1);
    expect(result).toMatchObject({
      ok: false,
      release: "unchanged",
      ordering: "not_restored_error",
      orderingEnabled: false,
    });
    expect(JSON.stringify(result)).not.toContain("raw server text");
  });

  it("restores a release and the ordering flag its own check left behind", async () => {
    const p = await published();
    const baseline = await release(p.rows);
    await publishNotice(p.rows);
    await setOrdering(p.rows, false, "hosted-check");
    // The newer release is damaged, which must not block the way back.
    const parts = await p.rows.list("settings", {
      filters: [{ field: "settingKey", op: "eq", value: "config.release" }],
      orderBy: { field: "version", direction: "desc" },
      limit: 1,
    });
    await p.rows.commit([
      { kind: "update", table: "settings", rowId: parts[0]!.$id, data: { valueJson: "x" } },
    ]);

    const restored = await p.write("restore-config", "--to-activation", "1");
    expect(restored.output).toMatchObject({ rolledBack: true, orderingEnabled: true });
    expect((await release(p.rows)).checksum).toBe(baseline.checksum);
    const writes = p.rows.writeCount;
    const again = await p.write("restore-config", "--to-activation", "1");
    expect(again.exitCode).toBe(0);
    expect(again.output).toMatchObject({
      ok: true,
      release: "unchanged",
      ordering: "already_on",
      rolledBack: false,
      orderingEnabled: false,
    });
    expect(p.rows.writeCount).toBe(writes);
  });

  describe.each(TARGETS)("restore-config on the $name target", ({ open }) => {
    const use = async (action: (target: Target) => Promise<void>) => {
      const target = await open();
      try {
        await action(target);
      } finally {
        target.close();
      }
    };

    it.each([
      { found: "off_by_check", ordering: "left_off_release_not_restored" },
      { found: "off_by_admin", ordering: "left_off_release_not_restored" },
      { found: "off_null_author", ordering: "left_off_release_not_restored" },
      { found: "off_no_author", ordering: "left_off_release_not_restored" },
      { found: "on", ordering: "already_on" },
      { found: "no_row", ordering: "left_off_no_flag_row" },
    ] as const)(
      "writes nothing to the flag when the release is not restored ($found)",
      ({ found, ordering }) =>
        use(async (target) => {
          const before = await target.withRows(async (rows) => {
            await publishNotice(rows);
            await FLAG_STATES[found](rows);
            return flagRow(rows);
          });

          const res = await target.restore("99");
          expect(res.exitCode).toBe(1);
          expect(res.output).toMatchObject({
            ok: false,
            release: "failed",
            releaseError: "not_found",
            ordering,
            orderingEnabled: false,
          });
          expect(await target.withRows(flagRow)).toEqual(before);
        }),
    );

    it("turns ordering back on when a later attempt restores the release", () =>
      use(async (target) => {
        await target.withRows(async (rows) => {
          await publishNotice(rows);
          await setOrdering(rows, false, "hosted-check");
        });
        expect((await target.restore("99")).exitCode).toBe(1);

        const res = await target.restore("1");
        expect(res.exitCode).toBe(0);
        expect(res.output).toMatchObject({
          ok: true,
          release: "rolled_back",
          ordering: "turned_on",
        });
        expect((await target.withRows(flagRow))?.isEnabled).toBe(true);
      }));

    it("recovers from a damaged newer release, and a repeat changes nothing", () =>
      use(async (target) => {
        const baseline = await target.withRows(async (rows) => {
          const before = await release(rows);
          await publishNotice(rows);
          await setOrdering(rows, false, "hosted-check");
          await damageNewestRelease(rows);
          return before;
        });

        const res = await target.restore("1");
        expect(res.exitCode).toBe(0);
        expect(res.output).toMatchObject({ rolledBack: true, orderingEnabled: true });
        const after = await target.withRows(async (rows) => rows.snapshot().tables);
        expect((await target.withRows(release)).checksum).toBe(baseline.checksum);

        const again = await target.restore("1");
        expect(again.exitCode).toBe(0);
        expect(again.output).toMatchObject({
          ok: true,
          release: "unchanged",
          ordering: "already_on",
          rolledBack: false,
          orderingEnabled: false,
        });
        expect(await target.withRows(async (rows) => rows.snapshot().tables)).toEqual(after);
      }));

    it.each([
      {
        // Only release 1 exists, so the newest release is the active one.
        what: "release",
        prepare: damageNewestRelease,
      },
      {
        what: "activation record",
        // After a rollback, the active record is not the one the release was made by.
        async prepare(rows: MemoryRowStore) {
          await publishNotice(rows);
          expect((await restoreConfiguration(rows, 1)).release).toBe("rolled_back");
          await damageActiveRecord(rows);
        },
      },
    ])("does not report success when already on a release with a damaged $what", ({ prepare }) =>
      use(async (target) => {
        const before = await target.withRows(async (rows) => {
          await prepare(rows);
          await setOrdering(rows, false, "hosted-check");
          return flagRow(rows);
        });

        const res = await target.restore("1");
        expect(res.exitCode).toBe(1);
        expect(res.output).toMatchObject({
          ok: false,
          release: "failed",
          ordering: "left_off_release_not_restored",
        });
        expect(await target.withRows(flagRow)).toEqual(before);
      }),
    );
  });
  it("reports an unreadable flag as an error after a failed restoration", async () => {
    const p = await published();
    await setOrdering(p.rows, false, "hosted-check");
    const writes = p.rows.writeCount;
    const unreadable: RowStore = {
      async get(t, id) {
        if (id === FLAG_ID) throw new StoreError("unknown_outcome", "raw server text");
        return p.rows.get(t, id);
      },
      list: (t, q) => p.rows.list(t, q),
      commit: (ops) => p.rows.commit(ops),
    };

    const result = await restoreConfiguration(unreadable, 99);
    expect(result).toMatchObject({
      ok: false,
      release: "failed",
      ordering: "not_restored_error",
      orderingEnabled: false,
    });
    expect(JSON.stringify(result)).not.toContain("raw server text");
    expect(p.rows.writeCount).toBe(writes);
  });
  it("works with rows shaped like Appwrite's: extra system fields and null columns", async () => {
    const p = await published();
    const nullable = ["updatedBy", "fallbackCode", "secretRef", "reasonCode", "publishedVersionId"];
    const shape = <T extends object>(row: T) => ({
      ...Object.fromEntries(nullable.map((k) => [k, null])),
      ...row,
      $sequence: "1",
      $permissions: [],
    });
    const rows = {
      async get(table: Parameters<RowStore["get"]>[0], id: string) {
        const row = await p.rows.get(table, id);
        return row ? shape(row) : null;
      },
      async list(...args: Parameters<RowStore["list"]>) {
        return (await p.rows.list(...args)).map(shape);
      },
      commit: (ops: Parameters<RowStore["commit"]>[0]) => p.rows.commit(ops),
    } as RowStore;
    expect((await runConfigChecks({ rows })).map((c) => c.status)).toEqual([
      "pass",
      "pass",
      "pass",
    ]);
  });

  it("passes the checks when the random tag is all digits", async () => {
    const p = await published();
    const idSource = { randomHex: () => "1234567890123456", randomId: () => "unused" };
    expect(statuses(await runConfigChecks({ rows: p.rows, idSource }))).toEqual([
      ["H3-05", "pass", undefined],
      ["H3-06", "pass", undefined],
      ["H3-07", "pass", undefined],
    ]);
  });

  it("prints no unexpected error text on a hosted run", async () => {
    const res = await runCli(["preview-config", "--target", "hosted", "--project", "proj-stub-1"], {
      env: READ,
      hostedClientFactory: async () => {
        throw new Error("raw server text");
      },
    });
    expect(res.output.message).toBe("Request failed");
  });

  it("refuses a flag, language or provider read by an outsider", async () => {
    for (const table of ["feature_flags", "languages", "service_providers"]) {
      const p = await published();
      const res = await runCli(
        ["check", "--plan-hash", await p.hash(), "--target", "hosted", "--project", "proj-stub-1"],
        {
          env: ENV,
          hostedClientFactory: async () => ({
            admin: p.admin,
            rows: p.rows,
            anonymous: {
              ...anonymous,
              listRows: async (id: string) => (id === table ? { rows: [] } : refuse()),
            },
          }),
        },
      );
      expect(res.output.checks).toContainEqual({
        id: "H-06",
        status: "fail",
        reason: `not_refused:list:${table}`,
      });
    }
  });
});

describe("configuration checks find faults", () => {
  it("stops when nothing is published, writing nothing", async () => {
    const rows = new MemoryRowStore();
    expect(statuses(await runConfigChecks({ rows }))).toEqual([
      ["H3-ready", "fail", "not_published"],
    ]);
    expect(rows.writeCount).toBe(0);
  });

  it("fails when two publishes both win, and still restores the release", async () => {
    const p = await published();
    // Without the unique activation row, a competing publish is not refused.
    const careless: RowStore = {
      get: (t, id) => p.rows.get(t, id),
      list: (t, q) => p.rows.list(t, q),
      async commit(ops) {
        for (const op of ops) await p.rows.commit([op]).catch(() => {});
      },
    };
    const before = await release(p.rows);
    const checks = await runConfigChecks({ rows: careless });
    expect(checks[0]).toMatchObject({ id: "H3-05", status: "fail" });
    // The release was restored, so the failure does not stop the ordering check.
    expect(checks.at(-1)).toEqual({ id: "H3-07", status: "pass" });
    expect((await release(p.rows)).checksum).toBe(before.checksum);
  });

  it.each(["first", "every"] as const)(
    "leaves the flag alone in H3-07 when %s release restoration fails",
    async (which) => {
      const p = await published();
      let failures = 0;
      let flagWrites = 0;
      const stuck: RowStore = {
        get: (t, id) => p.rows.get(t, id),
        list: (t, q) => p.rows.list(t, q),
        async commit(ops) {
          const rollback = ops.some(
            (op) => "data" in op && String(op.data?.valueJson).includes('"kind":"rollback"'),
          );
          if (rollback && (which === "every" || failures === 0)) {
            failures += 1;
            throw new Error("raw server text");
          }
          if (ops.some((op) => op.table === "feature_flags")) flagWrites += 1;
          await p.rows.commit(ops);
        },
      };
      const flag = await flagRow(p.rows);

      const checks = await runConfigChecks({ rows: stuck });
      expect(checks[0]).toMatchObject({
        id: "H3-05",
        status: "fail",
        reason: "restore_failed:release:activation_1",
      });
      expect(checks[1]!.status).toBe(which === "every" ? "fail" : "pass");
      expect(statuses(checks).at(-1)).toEqual(["H3-07", "fail", "not_run:release_not_restored"]);
      expect(flagWrites).toBe(0);
      expect(await flagRow(p.rows)).toEqual(flag);
    },
  );

  it("fails when an earlier order would accept a disabled flag", async () => {
    const p = await published();
    const id = flagRowId({ flagKey: "ordering.enabled", scope: "global", scopeId: "*" });
    // The store keeps reporting the flag as enabled, whatever was written.
    const stuck: RowStore = {
      get: (t, rowId) => p.rows.get(t, rowId),
      commit: (ops) => p.rows.commit(ops),
      async list(t, q) {
        const found = await p.rows.list(t, q);
        return found.map((r) => (r.$id === id ? { ...r, isEnabled: true } : r));
      },
    };
    const checks = await runConfigChecks({ rows: stuck });
    expect(statuses(checks).at(-1)).toEqual(["H3-07", "fail", "order_accepted_while_disabled"]);
    expect((await p.rows.get("feature_flags", id))?.isEnabled).toBe(true);
  });

  it.each([true, false])(
    "does not pass H3-07 when someone sets enabled %s during the restore",
    async (theirs) => {
      const p = await published();
      // The other writer acts just as the check is about to turn ordering back on.
      const racing = beforeFlagWrite(
        p.rows,
        () => setOrdering(p.rows, theirs, "test-admin"),
        (isEnabled) => isEnabled === true,
      );
      const checks = await runConfigChecks({ rows: racing });
      expect(statuses(checks).at(-1)).toEqual([
        "H3-07",
        "fail",
        "restore_failed:ordering_flag:not_restored_changed_during_recovery",
      ]);
      expect(await flagRow(p.rows)).toMatchObject({ isEnabled: theirs, updatedBy: "test-admin" });
    },
  );

  it.each([
    { theirs: false, outcome: "left_off_changed_by_other" },
    { theirs: true, outcome: "already_on" },
  ])(
    "does not pass H3-07 when someone sets enabled $theirs after the disable",
    async ({ theirs, outcome }) => {
      const p = await published();
      let changed = false;
      const meddled: RowStore = {
        get: (t, id) => p.rows.get(t, id),
        list: (t, q) => p.rows.list(t, q),
        async commit(ops) {
          await p.rows.commit(ops);
          if (!changed && (await flagRow(p.rows))?.isEnabled === false) {
            changed = true;
            await setOrdering(p.rows, theirs, "test-admin");
          }
        },
      };
      const checks = await runConfigChecks({ rows: meddled });
      // Either the check's own assertion or the restore reports it, never a pass.
      expect(checks.at(-1)).toMatchObject({
        id: "H3-07",
        status: "fail",
        reason: `restore_failed:ordering_flag:${outcome}`,
      });
      expect(await flagRow(p.rows)).toMatchObject({ isEnabled: theirs, updatedBy: "test-admin" });
    },
  );
});
