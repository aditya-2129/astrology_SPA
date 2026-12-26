/**
 * Every admin endpoint and what it needs. The handler applies the guard from this table, so a
 * route cannot forget it. `public` routes are the two that start and end a session.
 */
import type { Capability } from "@arthaveda/core";
import type { AdminActor, AdminRequest, FreshOptions } from "./guard.ts";
import type { SessionCookie } from "./cookies.ts";
import { listActivity } from "./services/activity.ts";
import * as config from "./services/configuration.ts";
import * as content from "./services/content.ts";
import * as members from "./services/members.ts";
import * as reports from "./services/reports.ts";
import * as site from "./services/site.ts";
import { overview } from "./services/overview.ts";
import * as sessions from "./services/sessions.ts";

export interface RouteContext {
  readonly request: AdminRequest;
  readonly body: unknown;
  readonly query: URLSearchParams;
  /** The `[id]` part of the path, or an empty string. */
  readonly id: string;
  readonly setCookie: sessions.SetCookie;
}

export type AdminRoute =
  | { readonly access: "public"; readonly run: (context: RouteContext) => Promise<unknown> }
  | {
      /** Signed in with a password, second step not yet passed. */
      readonly access: "pre_mfa";
      readonly run: (context: RouteContext, cookie: SessionCookie) => Promise<unknown>;
    }
  | {
      readonly access: "admin";
      readonly capability: Capability;
      readonly fresh?: FreshOptions["fresh"];
      readonly run: (context: RouteContext, actor: AdminActor) => unknown;
    };

type Run = (context: RouteContext, actor: AdminActor) => unknown;

const admin = (
  capability: Capability,
  run: Run,
  fresh: FreshOptions["fresh"] = false,
): AdminRoute => ({ access: "admin", capability, fresh, run });

export const ADMIN_ROUTES = {
  "POST session": {
    access: "public",
    run: (c) => sessions.signIn(c.request, c.body, c.setCookie),
  },
  "DELETE session": {
    access: "public",
    run: (c) => sessions.signOut(c.request, c.setCookie),
  },
  "POST session/verify": {
    access: "pre_mfa",
    run: (c, cookie) => sessions.verify(c.request, c.body, cookie, c.setCookie),
  },
  "POST enrolment/start": {
    access: "pre_mfa",
    run: (c, cookie) => sessions.startEnrolment(c.request, c.body, cookie),
  },
  "POST enrolment/confirm": {
    access: "pre_mfa",
    run: (c, cookie) => sessions.confirmEnrolment(c.request, c.body, cookie, c.setCookie),
  },
  "POST recovery-codes": admin(
    "account.self",
    (c, actor) => sessions.recoveryCodes(c.request, c.body, actor),
    "recovery_allowed",
  ),
  "POST authenticator/remove": admin(
    "account.self",
    (c, actor) => sessions.removeAuthenticator(c.request, c.body, actor, c.setCookie),
    "recovery_allowed",
  ),
  "POST session/confirm": admin("account.self", (c, actor) =>
    sessions.confirmSession(c.request, c.body, actor, c.setCookie),
  ),
  "POST session/touch": admin("account.self", (c, actor) =>
    sessions.touch(c.request, c.body, actor, c.setCookie),
  ),
  "POST session/others/sign-out": admin("account.self", (c, actor) =>
    sessions.signOutOthers(c.request, c.body, actor, c.setCookie),
  ),
  "GET me": admin("account.self", (c, actor) => sessions.me(c.request, actor)),
  "GET overview": admin("overview.read", (c, actor) => overview(c.request, actor)),

  "GET settings": admin("config.read", (c, actor) => config.listSettings(c.request, actor)),
  // The capability for the key itself is checked once the key is known.
  "POST settings/drafts": admin("content.draft", (c, actor) =>
    config.createDraft(c.request, c.body, actor),
  ),
  "PATCH settings/drafts/[id]": admin("content.draft", (c, actor) =>
    config.updateDraft(c.request, c.body, actor, c.id),
  ),
  "POST settings/drafts/[id]/submit": admin("content.draft", (c, actor) =>
    config.submitDraft(c.request, c.body, actor, c.id),
  ),
  "POST releases/preview": admin("config.publish", (c, actor) =>
    config.previewRelease(c.request, c.body, actor),
  ),
  "POST releases/publish": admin(
    "config.publish",
    (c, actor) => config.publishRelease(c.request, c.body, actor),
    true,
  ),
  "POST releases/rollback": admin(
    "config.publish",
    (c, actor) => config.rollbackRelease(c.request, c.body, actor),
    true,
  ),
  "POST settings/revisions/[id]/retire": admin(
    "config.publish",
    (c, actor) => config.retireRevision(c.request, c.body, actor, c.id),
    true,
  ),
  "GET releases": admin("config.read", (c) => config.releaseHistory(c.request, c.query)),
  "GET flags": admin("config.read", (c) => config.listFlags(c.request)),
  "PUT flags": admin("controls.write", (c, actor) => config.saveFlag(c.request, c.body, actor)),
  "GET languages": admin("config.read", (c) => config.listLanguages(c.request)),
  "PUT languages": admin("controls.write", (c, actor) =>
    config.saveLanguage(c.request, c.body, actor),
  ),
  "GET providers": admin("config.read", (c) => config.listProviders(c.request)),
  "PUT providers": admin("controls.write", (c, actor) =>
    config.saveProvider(c.request, c.body, actor),
  ),

  "GET reports": admin("reviews.read", (c) => reports.listReports(c.request)),
  "GET reports/[id]": admin("reviews.read", (c, actor) =>
    reports.openSavedReport(c.request, c.query, actor, c.id),
  ),
  "GET reports/[id]/pdf": admin("reviews.read", (c, actor) =>
    reports.downloadPdf(c.request, c.query, actor, c.id),
  ),
  "POST reports/[id]/pdf": admin(
    "reviews.decide",
    (c, actor) => reports.remakeSavedPdf(c.request, c.body, actor, c.id),
    true,
  ),
  "POST reports/[id]/decide": admin(
    "reviews.decide",
    (c, actor) => reports.decide(c.request, c.body, actor, c.id),
    true,
  ),
  "POST reports/[id]/remake": admin(
    "reviews.decide",
    (c, actor) => reports.remake(c.request, c.body, actor, c.id),
    true,
  ),

  "GET content": admin("config.read", (c) => content.listContent(c.request)),
  "GET content/releases": admin("config.read", (c) => content.contentReleases(c.request)),
  "POST content/approve": admin(
    "content.approve",
    (c, actor) => content.approveContent(c.request, c.body, actor),
    true,
  ),
  "POST content/items/[id]/send-back": admin("content.approve", (c, actor) =>
    content.sendBackContent(c.request, c.body, actor, c.id),
  ),
  "GET content/items/[id]/use": admin("content.publish", (c) =>
    content.contentUse(c.request, c.id),
  ),
  "POST content/items/[id]/withdraw": admin(
    "content.publish",
    (c, actor) => content.withdrawContent(c.request, c.body, actor, c.id),
    true,
  ),
  "POST content/preview": admin("content.publish", (c) =>
    content.previewContent(c.request, c.body),
  ),
  "POST content/publish": admin(
    "content.publish",
    (c, actor) => content.publishContent(c.request, c.body, actor),
    true,
  ),
  "POST content/rollback": admin(
    "content.publish",
    (c, actor) => content.rollbackContent(c.request, c.body, actor),
    true,
  ),

  "GET pages": admin("config.read", (c) => site.listPages(c.request)),
  "GET pages/[id]": admin("config.read", (c, actor) =>
    site.readPage(c.request, c.query, actor, c.id),
  ),
  "POST pages": admin("content.draft", (c, actor) =>
    site.createPageDraft(c.request, c.body, actor),
  ),
  "PATCH pages/[id]": admin("content.draft", (c, actor) =>
    site.updatePageDraft(c.request, c.body, actor, c.id),
  ),
  "POST pages/[id]/submit": admin("content.draft", (c, actor) =>
    site.submitPage(c.request, c.body, actor, c.id),
  ),
  "POST pages/[id]/approve": admin(
    "content.approve",
    (c, actor) => site.approvePage(c.request, c.body, actor, c.id),
    true,
  ),
  "POST pages/[id]/retire": admin("content.approve", (c, actor) =>
    site.retirePage(c.request, c.body, actor, c.id),
  ),
  "GET products": admin("catalogue.manage", (c) => site.readCatalogueView(c.request)),
  "POST products": admin("catalogue.manage", (c, actor) =>
    site.createProduct(c.request, c.body, actor),
  ),
  "PATCH products/[id]": admin("catalogue.manage", (c, actor) =>
    site.updateProduct(c.request, c.body, actor, c.id),
  ),
  // Pausing in an emergency needs no new code. Selling again and ending for good do.
  "POST products/[id]/status": admin("catalogue.manage", (c, actor) =>
    site.setProductStatus(c.request, c.body, actor, c.id),
  ),
  "POST products/[id]/versions": admin("catalogue.manage", (c, actor) =>
    site.createProductVersion(c.request, c.body, actor, c.id),
  ),
  "POST categories": admin("catalogue.manage", (c, actor) =>
    site.createCategory(c.request, c.body, actor),
  ),
  "PATCH categories/[id]": admin("catalogue.manage", (c, actor) =>
    site.updateCategory(c.request, c.body, actor, c.id),
  ),

  "GET members": admin("members.read", (c, actor) => members.listMembers(c.request, actor)),
  "PATCH members/[id]": admin(
    "members.manage",
    (c, actor) => members.changeRole(c.request, c.body, actor, c.id),
    true,
  ),
  "DELETE members/[id]": admin(
    "members.manage",
    (c, actor) => members.removeMember(c.request, c.body, actor, c.id),
    true,
  ),
  "POST members/[id]/sign-out": admin(
    "members.manage",
    (c, actor) => members.signOutMember(c.request, c.body, actor, c.id),
    true,
  ),
  "POST members/[id]/reconcile": admin(
    "members.manage",
    (c, actor) => members.reconcileMember(c.request, c.body, actor, c.id),
    true,
  ),
  "GET audit": admin("audit.read", (c) => listActivity(c.request, c.query)),
} as const satisfies Record<string, AdminRoute>;

export type AdminRouteName = keyof typeof ADMIN_ROUTES;
