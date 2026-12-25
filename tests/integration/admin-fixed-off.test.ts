/** AI writing stays off and takes no model name here (docs/phase-10 section 13). */
import { describe, expect, it } from "vitest";
import { CODE_TEXT, activityText } from "../../apps/web/src/lib/admin-text.ts";
import { Browser, adminFixture, key, signedIn, type AdminFixture } from "./admin-fixture.ts";

const flagBody = (over: object) => ({
  flagKey: "ai.writing",
  scope: "global",
  scopeId: "*",
  isEnabled: true,
  idempotencyKey: key(),
  ...over,
});

const flagsOf = (f: AdminFixture) => JSON.stringify(f.store.snapshot().tables.feature_flags);

const currentFlag = async (browser: Browser, scope = "global") =>
  (await browser.call("GET flags")).data.flags.find(
    (x: { flagKey: string; scope: string }) => x.flagKey === "ai.writing" && x.scope === scope,
  );

describe("AI writing is fixed off", () => {
  it("is said in plain words", () => {
    expect(CODE_TEXT.fixed_off.title).toBe(
      "AI writing can't be turned on here. It needs a change in the code that the owner approves.",
    );
  });

  it.each(["owner", "administrator"])("can't be turned on by the %s", async (name) => {
    const f = await adminFixture();
    const browser = await signedIn(f, name);
    const current = await currentFlag(browser);
    expect(current).toMatchObject({ fixedOff: true, isEnabled: false });
    const before = flagsOf(f);
    for (const over of [
      { expectedRev: current.rev },
      { expectedRev: null, scope: "product", scopeId: "made-up" },
    ]) {
      const answer = await browser.call("PUT flags", { body: flagBody(over) });
      expect([answer.status, answer.code]).toEqual([409, "fixed_off"]);
    }
    expect(flagsOf(f)).toBe(before);
    expect(f.auditRows().filter((r) => r.actionCode === "flag.changed")).toHaveLength(0);
    // The refusal is noted once per thing, like other rules that stop someone.
    const owner = await signedIn(f, "owner");
    const shown = (await owner.call("GET audit")).data.records.find(
      (r: { action: string }) => r.action === "flag.changed.refused",
    );
    expect(shown.outcome).toBe("denied");
    expect(activityText(shown)).toContain("change in the code");
  });

  it("gives a role without the switches no other answer than before", async () => {
    const f = await adminFixture();
    const content = await signedIn(f, "content");
    const before = flagsOf(f);
    const answer = await content.call("PUT flags", { body: flagBody({ expectedRev: null }) });
    expect(answer.code).toBe("forbidden");
    expect(flagsOf(f)).toBe(before);
  });

  it.each([
    ["global", "*"],
    ["product", "made-up"],
  ])("can be turned off when stored on (%s)", async (scope, scopeId) => {
    const f = await adminFixture();
    const owner = await signedIn(f, "owner");
    const current = await currentFlag(owner, scope);
    await f.repo.setFlag(
      { flagKey: "ai.writing", scope, scopeId, isEnabled: true },
      { expectedRev: current?.rev ?? null, actorId: "test-admin" },
    );
    const { rev } = await currentFlag(owner, scope);
    const off = flagBody({ scope, scopeId, isEnabled: false, expectedRev: rev });
    expect((await owner.call("PUT flags", { body: off })).ok).toBe(true);
    expect((await currentFlag(owner, scope)).isEnabled).toBe(false);
  });
});

describe("the model name of an AI provider", () => {
  async function setUp(stored?: string) {
    const f = await adminFixture();
    const owner = await signedIn(f, "owner");
    const read = async () =>
      (await owner.call("GET providers")).data.providers.find(
        (p: { kind: string }) => p.kind === "ai",
      );
    if (stored) {
      const p = await read();
      await f.repo.setProvider(
        {
          providerKey: p.providerKey,
          kind: p.kind,
          adapterKey: p.adapterKey,
          mode: p.mode,
          config: { ...p.config, modelLabel: stored },
          currency: p.currency,
          spendCeilingMicros: 0,
          ...(p.secretName ? { secretRef: p.secretName } : {}),
        },
        { expectedRev: p.rev },
      );
    }
    const save = async (config: object) => {
      const p = await read();
      return owner.call("PUT providers", {
        body: {
          expectedRev: p.rev,
          providerKey: p.providerKey,
          kind: p.kind,
          adapterKey: p.adapterKey,
          mode: p.mode,
          config,
          currency: p.currency,
          idempotencyKey: key(),
        },
      });
    };
    return { read, save };
  }

  it("is never set from here", async () => {
    const { read, save } = await setUp();
    const before = (await read()).config.modelLabel;
    expect((await save({ timeoutMs: 900, modelLabel: "made-up-model" })).ok).toBe(true);
    const after = (await read()).config;
    expect(after.timeoutMs).toBe(900);
    expect(after.modelLabel).toBe(before);
  });

  it("stays as stored while the limits are saved", async () => {
    const { read, save } = await setUp("stored-model");
    for (const config of [
      { timeoutMs: 800, modelLabel: "stored-model" },
      { timeoutMs: 900, modelLabel: "another-model" },
      { timeoutMs: 950 },
    ]) {
      expect((await save(config)).ok).toBe(true);
      expect((await read()).config).toEqual({ ...config, modelLabel: "stored-model" });
    }
  });
});
