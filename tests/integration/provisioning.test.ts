import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  ADMIN_TEAM_ID,
  createFixedClock,
  type AdminMembership,
  type MemberAdminPort,
} from "@arthaveda/core";
import {
  MemoryAdminStore,
  MemoryMemberPort,
  MemoryRowStore,
  MEMBER_STATE_KEY,
  createAuditRepository,
} from "@arthaveda/database";
import {
  checkMembers,
  openEnrolment,
  provisionMember,
  provisionOwner,
  replaceOwner,
} from "@arthaveda/infrastructure";
import { runCli } from "../../infrastructure/appwrite/src/cli.ts";
import { createHostedMemberPort } from "../../infrastructure/appwrite/src/hosted/members.ts";

const NOW = "2026-12-23T12:00:00.000Z";
const later = createFixedClock("2026-12-23T14:00:00.000Z");

const deps = (options: { members?: MemoryMemberPort; rows?: MemoryRowStore } = {}) => ({
  members: options.members ?? new MemoryMemberPort(),
  rows: options.rows ?? new MemoryRowStore(),
  clock: createFixedClock(NOW),
});

const member = (overrides: Partial<AdminMembership> = {}): AdminMembership => ({
  id: "mem-x",
  userId: "outside-user",
  teamId: ADMIN_TEAM_ID,
  confirmed: true,
  mfa: true,
  roles: ["content"],
  displayName: "Made Up Person",
  ...overrides,
});

const rowCount = (rows: MemoryRowStore) =>
  Object.keys(rows.snapshot().tables.audit_logs ?? {}).length;

describe("owner provisioning", () => {
  it("adds the first owner, opens enrolment and changes nothing when repeated", async () => {
    const d = deps();
    expect(await provisionOwner(d, { userId: "user-1" })).toEqual({
      status: "provisioned",
      userId: "user-1",
      role: "owner",
      recorded: true,
      enrolmentOpen: true,
    });
    const writes = [d.members.writeCount, d.rows.writeCount];
    expect(await provisionOwner(d, { userId: "user-1" })).toMatchObject({
      status: "already_provisioned",
    });
    expect([d.members.writeCount, d.rows.writeCount]).toEqual(writes);
    expect(await checkMembers(d)).toMatchObject({
      ok: true,
      ownerCount: 1,
      failures: [],
      warnings: [{ code: "member_without_mfa", userId: "user-1" }],
    });
  });

  it("refuses a second owner, in every way", async () => {
    const d = deps();
    await provisionOwner(d, { userId: "user-1" });
    await expect(provisionOwner(d, { userId: "user-2" })).rejects.toMatchObject({
      code: "owner_exists",
    });
    expect(d.members.writeCount).toBe(1);
    // At the same moment, on an empty team.
    const empty = deps();
    const both = await Promise.allSettled(
      ["user-3", "user-4"].map((userId) => provisionOwner(empty, { userId })),
    );
    expect(both.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(empty.members.snapshot()).toHaveLength(1);
    // Still recorded, though no longer in the team.
    const gone = { ...d, members: new MemoryMemberPort() };
    await expect(provisionOwner(gone, { userId: "user-2" })).rejects.toMatchObject({
      code: "owner_exists",
    });
    // In the team without any record of ours.
    const byHand = deps({
      members: new MemoryMemberPort({ members: [member({ roles: ["owner"] })] }),
    });
    await expect(provisionOwner(byHand, { userId: "user-2" })).rejects.toMatchObject({
      code: "owner_exists",
    });
    // Added by hand in the Console: reported, and even one more is too many.
    const crowded = new MemoryMemberPort({
      members: [...d.members.snapshot(), member({ userId: "user-2", roles: ["owner"] })],
    });
    expect((await checkMembers({ ...d, members: crowded })).failures).toContainEqual({
      code: "too_many_owners",
    });
  });

  it("replaces a locked-out owner without ever having two", async () => {
    const d = deps();
    await provisionOwner(d, { userId: "old" });
    await provisionMember(d, { userId: "tester", role: "analyst" });
    const replace = (to: typeof d, userId = "new", previousUserId = "old") =>
      replaceOwner(to, { userId, previousUserId });

    // The old membership must be gone first, and nothing is changed until it is.
    const before = d.rows.writeCount;
    await expect(replace(d)).rejects.toMatchObject({ code: "owner_exists" });
    const without = (rows = d.rows) => ({
      ...d,
      rows,
      members: new MemoryMemberPort({
        members: d.members.snapshot().filter((m) => m.userId !== "old"),
        users: ["new"],
      }),
    });
    const console = without();
    await expect(replace(console, "new", "nobody")).rejects.toMatchObject({ code: "not_found" });
    await expect(replace(console, "new", "tester")).rejects.toMatchObject({ code: "invalid" });
    await expect(replace(console, "tester")).rejects.toMatchObject({ code: "member_exists" });
    await expect(replace(console, "old")).rejects.toMatchObject({ code: "invalid" });
    expect(d.rows.writeCount).toBe(before);

    expect(await replace(console)).toMatchObject({ status: "provisioned", recorded: true });
    expect(await replace(console)).toMatchObject({ status: "already_provisioned" });
    expect(await checkMembers(console)).toMatchObject({ ok: true, ownerCount: 1, memberCount: 2 });
    const { records } = await createAuditRepository({ store: d.rows }).list();
    expect(records.filter((r) => r.actionCode === "member.removed")).toEqual([
      expect.objectContaining({
        resourceId: "old",
        actorId: "operator",
        detail: expect.objectContaining({ reason: "owner_replaced" }),
      }),
    ]);
    // The old account cannot come back.
    await expect(provisionOwner(console, { userId: "old" })).rejects.toMatchObject({
      code: "owner_exists",
    });
  });

  it("finishes a replacement that stopped half way", async () => {
    const start = deps();
    await provisionOwner(start, { userId: "old" });
    // 1: old closed, 2: request, 3: result.
    for (const commitNumber of [1, 2, 3]) {
      const rows = new MemoryRowStore({ faultPlan: [{ commitNumber, phase: "before" }] });
      rows.loadSnapshot(start.rows.snapshot());
      const d = { ...start, rows, members: new MemoryMemberPort() };
      const run = () => replaceOwner(d, { userId: "new", previousUserId: "old" });
      const first = await run().catch((error: unknown) => error);
      expect(first).not.toMatchObject({ recorded: true });
      expect(await run()).toMatchObject({ status: "provisioned", recorded: true });
      expect(await checkMembers(d)).toMatchObject({ ok: true, ownerCount: 1 });
    }
  });

  it("reports a damaged member record", async () => {
    const d = deps();
    await provisionOwner(d, { userId: "user-1" });
    const snapshot = structuredClone(d.rows.snapshot());
    for (const row of Object.values(snapshot.tables.settings!)) {
      if (row.settingKey === MEMBER_STATE_KEY) row.valueJson = "{}";
    }
    const rows = new MemoryRowStore();
    rows.loadSnapshot(snapshot);
    expect((await checkMembers({ ...d, rows })).failures).toEqual([
      { code: "member_state_invalid", userId: "user-1" },
    ]);
  });

  it("never adopts or re-opens a member added outside the commands", async () => {
    const members = new MemoryMemberPort({
      members: [member({ userId: "user-1", roles: ["owner"], mfa: false })],
    });
    const d = deps({ members });
    await expect(provisionOwner(d, { userId: "user-1" })).rejects.toMatchObject({
      code: "unexpected_member",
    });
    await expect(openEnrolment(d, { userId: "user-1" })).rejects.toMatchObject({
      code: "unexpected_member",
    });
    expect(d.rows.writeCount).toBe(0);
  });

  it("records nothing and adds nobody when the request cannot be saved", async () => {
    const rows = new MemoryRowStore({ faultPlan: [{ commitNumber: 1, phase: "before" }] });
    const d = deps({ rows });
    await expect(provisionOwner(d, { userId: "user-1" })).rejects.toMatchObject({
      code: "unavailable",
    });
    expect(d.members.writeCount).toBe(0);
  });

  it("reports an unsaved result and finishes it on the next run", async () => {
    const rows = new MemoryRowStore({ faultPlan: [{ commitNumber: 2, phase: "before" }] });
    const d = deps({ rows });
    expect(await provisionOwner(d, { userId: "user-1" })).toMatchObject({
      recorded: false,
      enrolmentOpen: false,
    });
    expect((await checkMembers(d)).failures).toEqual([
      { code: "unexpected_member", userId: "user-1" },
    ]);
    expect(await provisionOwner(d, { userId: "user-1" })).toMatchObject({
      status: "provisioned",
      recorded: true,
      enrolmentOpen: true,
    });
    expect((await checkMembers(d)).ok).toBe(true);
  });

  it("adds other roles but never an owner through provision-member", async () => {
    const d = deps();
    await provisionOwner(d, { userId: "user-1" });
    await provisionMember(d, { userId: "user-2", role: "content" });
    for (const role of ["owner", "root", undefined]) {
      expect(() => provisionMember(d, { userId: "user-3", role })).toThrow("--role must be");
    }
    await expect(provisionMember(d, { userId: "user-2", role: "analyst" })).rejects.toMatchObject({
      code: "member_exists",
    });
    expect((await checkMembers(d)).ok).toBe(true);
  });

  it("reopens enrolment only for a known member without an authenticator", async () => {
    const d = deps();
    await provisionOwner(d, { userId: "user-1" });
    const count = rowCount(d.rows);
    expect(await openEnrolment(d, { userId: "user-1" })).toMatchObject({ status: "already_open" });
    expect(rowCount(d.rows)).toBe(count);
    expect(await openEnrolment({ ...d, clock: later }, { userId: "user-1" })).toMatchObject({
      status: "opened",
    });
    await expect(openEnrolment(d, { userId: "nobody" })).rejects.toMatchObject({
      code: "not_found",
    });
    const enrolled = new MemoryMemberPort({
      members: d.members.snapshot().map((m) => ({ ...m, mfa: true })),
    });
    await expect(
      openEnrolment({ ...d, members: enrolled }, { userId: "user-1" }),
    ).rejects.toMatchObject({ code: "already_enrolled" });
  });

  it("flags unexpected, unconfirmed, wrongly-roled and missing members without names", async () => {
    const d = deps();
    await provisionOwner(d, { userId: "user-1" });
    await provisionMember(d, { userId: "user-2", role: "content" });
    await provisionMember(d, { userId: "user-3", role: "support" });
    const [owner, content] = d.members.snapshot();
    const members = new MemoryMemberPort({
      members: [
        owner!,
        { ...content!, roles: ["administrator"], confirmed: false },
        member({ userId: "intruder", roles: ["superuser"] }),
      ],
    });
    const check = await checkMembers({ ...d, members });
    expect(check.ok).toBe(false);
    expect(check.failures).toEqual([
      { code: "unknown_role", userId: "intruder" },
      { code: "unexpected_member", userId: "intruder" },
      { code: "unconfirmed_member", userId: "user-2" },
      { code: "unexpected_role", userId: "user-2" },
      { code: "member_missing", userId: "user-3" },
    ]);
    expect(JSON.stringify(check)).not.toContain("Made Up Person");

    const empty = await checkMembers(deps());
    expect(empty.failures).toEqual([{ code: "no_confirmed_owner" }]);
    const crowded = new MemoryMemberPort({
      members: ["a", "b", "c"].map((userId) => member({ userId, roles: ["owner"] })),
    });
    expect((await checkMembers(deps({ members: crowded }))).failures).toContainEqual({
      code: "too_many_owners",
    });
  });

  it("writes rows holding no name, email or free text", async () => {
    const d = deps();
    await provisionOwner(d, { userId: "user-1" });
    const audit = createAuditRepository({ store: d.rows, clock: d.clock });
    const { records } = await audit.list();
    expect(records.map((r) => r.actionCode).sort()).toEqual([
      "member.provisioned",
      "member.provisioned.requested",
      "mfa.enrolment_opened",
    ]);
    for (const r of records) expect(r).toMatchObject({ actorType: "service", actorId: "operator" });
  });
});

describe("member commands in the CLI (mock target)", () => {
  const withState = async (test: (state: string) => Promise<void>) => {
    const dir = mkdtempSync(join(tmpdir(), "av-members-"));
    try {
      await test(join(dir, "state.json"));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  };
  const cli = (command: string, state: string, ...extra: string[]) =>
    runCli([command, "--target", "mock", "--state", state, ...extra], { env: {} });

  it("needs an applied state, keeps members in it and is safe to repeat", async () => {
    await withState(async (state) => {
      const early = await cli("provision-owner", state, "--user-id", "user-1");
      expect(early).toMatchObject({ exitCode: 1, output: { ok: false, code: "invalid" } });

      expect((await cli("apply", state)).exitCode).toBe(0);
      const first = await cli("provision-owner", state, "--user-id", "user-1");
      expect(first).toMatchObject({ exitCode: 0, output: { status: "provisioned" } });
      const saved = readFileSync(state, "utf8");
      const again = await cli("provision-owner", state, "--user-id", "user-1");
      expect(again.output.status).toBe("already_provisioned");
      expect(readFileSync(state, "utf8")).toBe(saved);

      const refused = await cli("provision-owner", state, "--user-id", "user-2");
      expect(refused).toMatchObject({ exitCode: 1, output: { code: "owner_exists" } });
      expect((await cli("check-members", state)).exitCode).toBe(0);
      // Another command keeps the members.
      expect((await cli("seed", state)).exitCode).toBe(0);
      expect((await cli("check-members", state)).output.ownerCount).toBe(1);
    });
  });

  it("reports a member added outside, printing no personal detail", async () => {
    await withState(async (state) => {
      await cli("apply", state);
      await cli("provision-owner", state, "--user-id", "user-1");
      const file = JSON.parse(readFileSync(state, "utf8"));
      file.members.push(member());
      writeFileSync(state, JSON.stringify(file));
      const check = await cli("check-members", state);
      expect(check.exitCode).toBe(1);
      expect(check.output.failures).toEqual([
        { code: "unexpected_member", userId: "outside-user" },
      ]);
      expect(JSON.stringify(check.output)).not.toContain("Made Up Person");
    });
  });

  it("has no second-owner switch, and replaces the owner instead", async () => {
    await withState(async (state) => {
      await cli("apply", state);
      await cli("provision-owner", state, "--user-id", "old");
      const second = await cli("provision-owner", state, "--user-id", "new", "--second-owner");
      expect(second.output).toMatchObject({ ok: false });
      const replace = ["--user-id", "new", "--previous-user-id", "old"];
      expect((await cli("replace-owner", state, ...replace)).output.code).toBe("owner_exists");
      const file = JSON.parse(readFileSync(state, "utf8"));
      writeFileSync(state, JSON.stringify({ ...file, members: [] }));
      expect(await cli("replace-owner", state, ...replace)).toMatchObject({
        exitCode: 0,
        output: { status: "provisioned", userId: "new" },
      });
      expect((await cli("check-members", state)).output).toMatchObject({ ok: true, ownerCount: 1 });
    });
  });

  it("accepts no password and repeats no refused value", async () => {
    await withState(async (state) => {
      await cli("apply", state);
      const before = readFileSync(state, "utf8");
      for (const extra of [
        ["--user-id", "user-1", "--password", "canary-value"],
        ["--user-id", "user-1", "--password=canary-value"],
        ["--user-id", "user-1", "canary-value"],
        ["--user-id", "canary-value@example.test"],
        ["--email", "canary-value@example.test"],
      ]) {
        const result = await cli("provision-owner", state, ...extra);
        expect(result.output.ok).toBe(false);
        expect(JSON.stringify(result.output)).not.toContain("canary-value");
      }
      expect(readFileSync(state, "utf8")).toBe(before);
    });
  });
});

describe("member commands behind the hosted gate (stubs)", () => {
  const env = {
    ARTHAVEDA_INFRA_ENDPOINT: "https://sgp.cloud.appwrite.io/v1",
    ARTHAVEDA_INFRA_PROJECT_ID: "proj-stub-1",
    ARTHAVEDA_INFRA_API_KEY: "stub-key-never-printed",
    ARTHAVEDA_INFRA_ALLOW: "apply",
  };

  it("needs the gate and the plan hash for every write", async () => {
    const admin = new MemoryAdminStore();
    const rows = new MemoryRowStore();
    const members = new MemoryMemberPort();
    const run = (argv: string[], overrides: Record<string, string> = {}) =>
      runCli([...argv, "--target", "hosted", "--project", "proj-stub-1"], {
        env: { ...env, ...overrides },
        hostedClientFactory: async () => ({ admin, rows, members }),
        pollIntervalMs: 0,
        retryDelayMs: 0,
      });
    const schema = await run(["plan"]);
    await run(["apply", "--plan-hash", String(schema.output.planHash)]);
    const planHash = String((await run(["plan"])).output.planHash);
    const provision = ["provision-owner", "--user-id", "user-1"];

    for (const refused of [
      await run(["replace-owner", "--user-id", "user-1", "--previous-user-id", "old"]),
      await run(provision),
      await run([...provision, "--plan-hash", "stale"]),
      await run([...provision, "--plan-hash", planHash], { ARTHAVEDA_INFRA_ALLOW: "read" }),
    ]) {
      expect(refused).toMatchObject({ exitCode: 3, output: { code: "gate_refused" } });
    }
    expect(members.writeCount).toBe(0);

    const done = await run([...provision, "--plan-hash", planHash]);
    expect(done).toMatchObject({ exitCode: 0, output: { status: "provisioned" } });
    const check = await run(["check-members"], { ARTHAVEDA_INFRA_ALLOW: "read" });
    expect(check).toMatchObject({ exitCode: 0, output: { ownerCount: 1 } });
    expect(JSON.stringify([done.output, check.output])).not.toContain("stub-key");
  });

  it("maps memberships from a stub Teams API and drops provider messages", async () => {
    const raw = {
      $id: "mem-1",
      userId: "user-1",
      teamId: ADMIN_TEAM_ID,
      confirm: true,
      mfa: false,
      roles: ["owner"],
      userName: "Made Up Person",
    };
    const calls: unknown[] = [];
    const port: MemberAdminPort = createHostedMemberPort({
      listMemberships: async () => ({ memberships: [raw] }),
      createMembership: async (params) => {
        calls.push(params);
        return raw;
      },
    });
    expect(await port.listMemberships()).toEqual([
      expect.objectContaining({ userId: "user-1", confirmed: true, roles: ["owner"] }),
    ]);
    await port.addMember({ userId: "user-1", roles: ["owner"] });
    expect(calls).toEqual([{ teamId: ADMIN_TEAM_ID, roles: ["owner"], userId: "user-1" }]);

    const failing = createHostedMemberPort({
      listMemberships: async () => {
        throw new Error("canary provider message");
      },
      createMembership: async () => {
        throw Object.assign(new Error("canary"), { code: 404, type: "user_not_found" });
      },
    });
    await expect(failing.listMemberships()).rejects.toMatchObject({
      code: "unavailable",
      message: "unavailable",
    });
    await expect(failing.addMember({ userId: "u", roles: [] })).rejects.toMatchObject({
      code: "not_found",
    });
  });
});
