import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync, rmSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { afterAll, describe, expect, it, vi } from "vitest";
import { ADMIN_ROUTES, authorizePage, type AdminRouteName } from "@arthaveda/admin";
import { ADMIN_ROLES, CAPABILITIES, capabilitiesFor } from "@arthaveda/core";
import { sessionCookieHeader } from "../../packages/admin/src/cookies.ts";
import { Browser, ORIGIN, SEED, adminFixture, signedIn } from "./admin-fixture.ts";

const ROOT = resolve(import.meta.dirname, "../..");
const API = join(ROOT, "apps/web/src/app/api/admin");
const STATE = join(ROOT, "dist", `admin-guard-test-${process.pid}.json`);
const names = Object.keys(ADMIN_ROUTES) as AdminRouteName[];
const pathOf = (route: string) => route.split(" ")[1]!.replace("[id]", "some-id");

afterAll(() => {
  rmSync(STATE, { force: true });
  vi.unstubAllEnvs();
});

type Handler = (request: Request) => Promise<Response>;

/** The route files on disk, as Next serves them. */
async function routesOnDisk() {
  const found = new Map<string, Handler>();
  for (const entry of readdirSync(API, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    // Nothing but route files belongs here.
    expect(entry.name).toBe("route.ts");
    const file = join(entry.parentPath, entry.name);
    const path = relative(API, entry.parentPath).replaceAll("\\", "/");
    const exported = (await import(pathToFileURL(file).href)) as Record<string, Handler>;
    for (const [method, handler] of Object.entries(exported)) {
      const name = `${method} ${path}`;
      expect(readFileSync(file, "utf8"), name).toContain(`handleAdmin("${name}", request)`);
      found.set(name, handler);
    }
  }
  return found;
}

describe("every route on disk is declared and guarded", () => {
  it("matches the route table exactly", async () => {
    const found = await routesOnDisk();
    expect([...found.keys()].sort()).toEqual([...names].sort());
    for (const name of names) {
      const route = ADMIN_ROUTES[name];
      if (route.access === "admin") expect(CAPABILITIES).toContain(route.capability);
    }
    // Only signing in and out need no session.
    expect(names.filter((n) => ADMIN_ROUTES[n].access === "public")).toEqual([
      "POST session",
      "DELETE session",
    ]);
  });

  it("refuses a request without a cookie, and one from another origin", async () => {
    execFileSync(process.execPath, [join(ROOT, "scripts/admin-sim-state.ts"), STATE], {
      cwd: ROOT,
      stdio: "pipe",
    });
    // Simulated mode refuses to run next to a real setting, whatever this machine holds.
    for (const name of Object.keys(process.env)) {
      if (name.startsWith("APPWRITE_") || name.startsWith("ARTHAVEDA_INFRA_")) {
        vi.stubEnv(name, "");
      }
    }
    vi.stubEnv("ARTHAVEDA_DATA_TARGET", "none");
    vi.stubEnv("ARTHAVEDA_ADMIN_IDENTITY", "simulated");
    vi.stubEnv("ARTHAVEDA_ADMIN_SIM_SEED", SEED);
    vi.stubEnv("ARTHAVEDA_ADMIN_SIM_STATE", STATE);
    const found = await routesOnDisk();
    const f = await adminFixture();
    const stranger = new Browser(f);
    for (const [name, handler] of found) {
      const route = name as AdminRouteName;
      const answer = await handler(stranger.request(route, { path: pathOf(name) }));
      const body = (await answer.json()) as { code: string };
      // Signing in takes no cookie: an empty request is simply invalid.
      expect(body.code, name).toBe(
        name === "POST session" ? "invalid_request" : "session_required",
      );
      expect(answer.headers.get("cache-control"), name).toBe("private, no-store");
      if (name.startsWith("GET ")) continue;
      const forgeries: Record<string, string | null>[] = [
        { origin: "https://evil.example" },
        { origin: "null" },
        { origin: null },
        { "content-type": "application/x-www-form-urlencoded" },
        { "x-arthaveda-admin": null },
        { "sec-fetch-site": "cross-site" },
      ];
      for (const headers of forgeries) {
        const forged = await handler(stranger.request(route, { path: pathOf(name), headers }));
        expect(((await forged.json()) as { code: string }).code, name).toBe("bad_origin");
      }
    }
  }, 30_000);
});

describe("roles against every route (B-03)", () => {
  it.each(ADMIN_ROLES)(
    "%s is allowed and refused exactly as the capability map says",
    async (role) => {
      const f = await adminFixture();
      const browser = await signedIn(f, role);
      for (const name of names) {
        const route = ADMIN_ROUTES[name];
        if (route.access !== "admin") continue;
        // A body nothing accepts, so an allowed request changes nothing.
        const answer = await browser.call(name, { path: pathOf(name), body: { unused: 1 } });
        if (capabilitiesFor([role]).has(route.capability)) {
          // The made-up ID of a read does not exist.
          const fine = name.startsWith("GET") && name.includes("[id]") ? [404] : [200, 400];
          expect(fine, `${role} ${name} ${answer.code}`).toContain(answer.status);
        } else {
          expect(answer.code, `${role} ${name}`).toBe("forbidden");
        }
      }
      const denied = f.auditRows().filter((r) => r.actionCode === "access.denied");
      expect(denied.every((r) => r.actorId === `sim-${role}`)).toBe(true);
      if (role !== "owner") expect(denied.length).toBeGreaterThan(0);
    },
  );
});

describe("who is refused (B-01, B-02, B-04, B-05)", () => {
  it("gives a guest 401 on every protected route and a sign-in page state", async () => {
    const f = await adminFixture();
    for (const name of names.filter((n) => ADMIN_ROUTES[n].access !== "public")) {
      const answer = await new Browser(f).call(name, { path: pathOf(name) });
      expect(answer.status, name).toBe(401);
    }
    const page = await authorizePage(new Headers(), "overview.read", { runtime: f.runtime });
    expect(page.status).toBe("signin");
    expect(f.auditRows().some((r) => r.actionCode === "access.denied")).toBe(false);
  });

  it("refuses an ordinary user holding a real identity session", async () => {
    const f = await adminFixture();
    const { email, password } = f.identity.users.get("sim-outsider")!;
    const { session, secret } = await f.identity.createPasswordSession({
      email,
      password,
      durationSeconds: 3600,
    });
    const now = f.clock.nowMs();
    const cookie = sessionCookieHeader(f.runtime, {
      secret,
      sessionId: session.id,
      userId: session.userId,
      tag: "x",
      epoch: 1,
      issuedAt: now,
      seenAt: now,
      via: "totp",
    });
    const browser = new Browser(f);
    browser.keep(new Headers({ "set-cookie": cookie }));
    // No second factor on the session, whatever the cookie says.
    expect((await browser.call("GET me")).code).toBe("mfa_required");
    f.identity.sessions.get(secret)!.factors.push("totp");
    f.identity.sessions.get(secret)!.mfaUpdatedAt = f.clock.nowIso();
    f.identity.users.get("sim-outsider")!.mfa = true;
    browser.keep(new Headers({ "set-cookie": cookie }));
    expect((await browser.call("GET me")).code).toBe("session_required");
    expect(f.identity.sessions.size).toBe(0);
  });

  it.each([
    ["removed", "session_required", (m: object[]) => m.splice(0, 1)],
    ["moved to another team", "session_required", { teamId: "other-team" }],
    ["unconfirmed", "session_required", { confirmed: false }],
    ["given only unknown roles", "forbidden", { roles: ["superuser"] }],
    ["given a lesser role", "forbidden", { roles: ["support"] }],
  ] as const)("acts on the next request when a member is %s (B-04)", async (_, code, change) => {
    const f = await adminFixture();
    const browser = await signedIn(f, "administrator");
    expect((await browser.call("GET settings")).ok).toBe(true);
    const at = f.identity.members.findIndex((m) => m.userId === "sim-administrator");
    if (typeof change === "function") f.identity.members.splice(at, 1);
    else f.identity.members[at] = { ...f.identity.members[at]!, ...change };
    expect((await browser.call("GET settings")).code).toBe(code);
  });

  it("takes no role or user ID from the request (B-05)", async () => {
    const f = await adminFixture();
    const browser = await signedIn(f, "support");
    const answer = await browser.call("GET audit", {
      headers: { "x-role": "owner", "x-user-id": "sim-owner" },
    });
    expect(answer.code).toBe("forbidden");
    browser.cookies.set("role", "owner");
    const publish = await browser.call("POST releases/publish", {
      body: { role: "owner", actorId: "sim-owner" },
    });
    expect(publish.code).toBe("forbidden");
    const owner = await signedIn(f, "owner");
    const extra = await owner.call("PUT flags", {
      body: { actorId: "sim-content", flagKey: "ai.writing" },
    });
    expect(extra.code).toBe("invalid_request");
  });
});

describe("the identity service failing (B-07)", () => {
  it.each(["unreachable", "slow", "shape"] as const)("answers 503 when it is %s", async (fault) => {
    const f = await adminFixture({ identityTimeoutMs: 20 });
    const browser = await signedIn(f, "owner");
    f.identity.fault = fault;
    for (const route of ["GET me", "GET settings", "GET members"] as const) {
      const answer = await browser.call(route);
      expect([answer.status, answer.code], route).toEqual([503, "unavailable"]);
    }
    const page = await authorizePage(browser.request("GET me").headers, "overview.read", {
      runtime: f.runtime,
    });
    expect(page.status).toBe("unavailable");
    f.identity.fault = null;
    expect((await browser.call("GET me")).ok).toBe(true);
  });

  it("answers 503 to every admin route when nothing is configured", async () => {
    const f = await adminFixture();
    const { handleAdmin } = await import("@arthaveda/admin");
    for (const name of names) {
      const request = new Browser(f).request(name, { path: pathOf(name) });
      const answer = await handleAdmin(name, request, { runtime: null });
      expect(answer.status, name).toBe(503);
      expect(((await answer.json()) as { code: string }).code).toBe("admin_unavailable");
    }
    const page = await authorizePage(new Headers({ origin: ORIGIN }), "overview.read", {
      runtime: null,
    });
    expect(page.status).toBe("unavailable");
  });
});

describe("fresh authentication (B-08)", () => {
  const sensitive: [AdminRouteName, string][] = [
    ["POST releases/publish", "releases/publish"],
    ["POST releases/rollback", "releases/rollback"],
    ["POST settings/revisions/[id]/retire", "settings/revisions/some-id/retire"],
    ["PATCH members/[id]", "members/mem-content"],
    ["DELETE members/[id]", "members/mem-content"],
    ["POST members/[id]/sign-out", "members/mem-content/sign-out"],
    ["POST members/[id]/reconcile", "members/mem-content/reconcile"],
    ["POST recovery-codes", "recovery-codes"],
    ["POST authenticator/remove", "authenticator/remove"],
  ];

  it("is needed after 10 minutes and restored by confirming", async () => {
    const f = await adminFixture();
    const browser = await signedIn(f, "owner");
    f.clock.advanceSeconds(10 * 60);
    for (const [name, path] of sensitive) {
      const answer = await browser.call(name, { path, body: { unused: 1 } });
      expect(answer.code, name).toBe("fresh_auth_required");
    }
    expect((await browser.confirm("owner")).data.freshUntil).toBeTruthy();
    for (const [name, path] of sensitive) {
      const answer = await browser.call(name, { path, body: { unused: 1 } });
      expect(answer.code, name).toBe("invalid_request");
    }
  });

  it("is needed to turn something on, not off", async () => {
    const f = await adminFixture();
    const browser = await signedIn(f, "owner");
    f.clock.advanceSeconds(10 * 60);
    const current = (await browser.call("GET flags")).data.flags.find(
      (x: { flagKey: string; scope: string }) =>
        x.scope === "global" && x.flagKey === "delivery.email",
    );
    const put = (isEnabled: boolean, expectedRev: number | null) =>
      browser.call("PUT flags", {
        body: {
          expectedRev,
          flagKey: "delivery.email",
          scope: "global",
          scopeId: "*",
          isEnabled,
          idempotencyKey: `flag-change-${isEnabled}-${expectedRev}-key`,
        },
      });
    let rev: number | null = current ? current.rev : null;
    if (current?.isEnabled) {
      expect((await put(false, rev)).ok).toBe(true);
      rev = rev! + 1;
    }
    expect((await put(true, rev)).code).toBe("fresh_auth_required");
    await browser.confirm("owner");
    expect((await put(true, rev)).ok).toBe(true);
    f.clock.advanceSeconds(10 * 60);
    expect((await put(false, rev === null ? 0 : rev + 1)).ok).toBe(true);
  });
});
