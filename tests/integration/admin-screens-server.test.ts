/** What the admin screens needed the server to add: the sign-in step and people's names. */
import { readFileSync, readdirSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { authStep } from "@arthaveda/admin";
import { simulatedRecoveryCodes } from "@arthaveda/admin/simulated-accounts";
import { Browser, SEED, adminFixture, key, signedIn } from "./admin-fixture.ts";

const PAGES = resolve(import.meta.dirname, "../../apps/web/src/app/admin/(console)");

const step = (browser: Browser) =>
  authStep(browser.request("GET me").headers, { runtime: browser.runtime });

describe("admin screen support", () => {
  it("says which sign-in page comes next, without granting anything", async () => {
    const f = await adminFixture();
    const browser = new Browser(f);
    expect((await step(browser)).step).toBe("none");

    await browser.password("owner");
    expect(await step(browser)).toEqual({ step: "verify", simulated: true });
    expect((await browser.call("GET me")).ok).toBe(false);

    await browser.verify(f.nextCode("owner"));
    expect((await step(browser)).step).toBe("complete");

    const fresh = new Browser(f);
    await fresh.password("new-owner");
    expect((await step(fresh)).step).toBe("enrol");

    expect((await authStep(new Headers(), { runtime: null })).step).toBe("unavailable");
  });

  it("names the people and things in settings, releases and activity", async () => {
    const f = await adminFixture();
    const content = await signedIn(f, "content");
    const saved = await content.call("POST settings/drafts", {
      body: {
        scope: "global",
        scopeId: "*",
        key: "site.notice",
        value: "A made-up notice",
        isPublic: true,
        idempotencyKey: key(),
      },
    });
    expect(saved.code).toBeUndefined();
    const { id, rev } = saved.data.revision;
    await content.call("POST settings/drafts/[id]/submit", {
      path: `settings/drafts/${id}/submit`,
      body: { expectedRev: rev, idempotencyKey: key() },
    });

    const owner = await signedIn(f, "owner");
    const setting = await owner.call("GET settings");
    expect(JSON.stringify(setting.data)).toContain('"updatedByName":"Made-up content"');

    const approved = await owner.call("POST releases/preview", { body: { include: [id] } });
    // A second owner could have published someone else's work.
    expect(approved.data.anotherPublisher).toBe(true);
    await owner.call("POST releases/publish", {
      body: {
        include: [id],
        approvedChecksum: approved.data.checksum,
        expectedActivation: approved.data.expectedActivation,
        idempotencyKey: key(),
      },
    });

    const releases = await owner.call("GET releases");
    expect(JSON.stringify(releases.data)).toContain('"actorName":"Made-up owner"');
    const activity = await owner.call("GET audit");
    expect(JSON.stringify(activity.data)).toContain('"actorName":"Made-up content"');
  });
});

describe("every dashboard page on disk calls the guard itself (B-01)", () => {
  it("asks for exactly the planned capability", () => {
    const found = readdirSync(PAGES, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.name === "page.tsx")
      .map((entry) => {
        const source = readFileSync(join(entry.parentPath, entry.name), "utf8");
        const guard = /await requireAdminPage\(\s*"([a-z.]+)"/.exec(source);
        const page = relative(PAGES, entry.parentPath).replaceAll("\\", "/");
        return [page, guard?.[1]];
      });
    expect(Object.fromEntries(found)).toEqual({
      "": "overview.read",
      "[...missing]": "account.self",
      account: "account.self",
      activity: "audit.read",
      content: "config.read",
      flags: "config.read",
      languages: "config.read",
      members: "members.read",
      pages: "config.read",
      "pages/[key]": "config.read",
      products: "catalogue.manage",
      "products/[id]": "catalogue.manage",
      providers: "config.read",
      releases: "config.read",
      reports: "reviews.read",
      "reports/[id]": "reviews.read",
      settings: "config.read",
      "settings/[key]": "config.read",
    });
  });
});

describe("audit rows for account changes and signing a member out (E-01)", () => {
  it("records who, what and the result", async () => {
    const f = await adminFixture();
    // Entries that were there before the test.
    const SEEDED = new Set(["cli_test", "cli_simulated"]);
    const rows = (action: string) =>
      f
        .auditRows()
        .filter((r) => r.actionCode === action && !SEEDED.has(r.requestId as string))
        .map((r) => [r.actorId, r.resourceType, r.resourceId, r.outcome]);
    const own = [["sim-owner", "user", "sim-owner", "success"]];

    const owner = new Browser(f);
    await owner.password("owner");
    await owner.verify(simulatedRecoveryCodes(SEED, "sim-owner")[0]!, "recovery");
    expect(rows("signin.recovery")).toEqual(own);
    await owner.confirm("owner");
    expect(rows("session.confirmed")).toEqual(own);
    await owner.call("POST session/others/sign-out");
    expect(rows("session.others_signed_out")).toEqual(own);
    await owner.call("POST recovery-codes");
    expect(rows("mfa.recovery_codes_replaced")).toEqual(own);

    await owner.call("POST members/[id]/sign-out", {
      path: "members/mem-content/sign-out",
      body: { idempotencyKey: key() },
    });
    const member = [["sim-owner", "member", "sim-content", "success"]];
    expect(rows("member.signed_out.requested")).toEqual(member);
    expect(rows("member.signed_out")).toEqual(member);

    f.identity.users.get("sim-owner")!.recoveryCodes.clear();
    await owner.call("POST recovery-codes");
    expect(rows("mfa.recovery_codes_created")).toEqual(own);
    await owner.call("POST authenticator/remove");
    expect(rows("mfa.authenticator_removed")).toEqual(own);
  });
});
