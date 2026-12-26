/**
 * Configuration screens. Every change goes through the Phase 03 engine with its audit row in the
 * same transaction. No rule of the engine is copied or loosened here.
 * See docs/phase-04/implementation-plan.md section 8.
 */
import {
  ADMIN_TEAM_ID,
  CONFIG_KEYS,
  FIXED_OFF_FLAGS,
  LOCKED_SETTING_KEYS,
  canonicalJson,
  capabilitiesFor,
  digestCanonical,
  draftCapabilityFor,
  enforceMandatory,
  getConfigKey,
  isPlainObject,
  registryDefaults,
  resolveConfig,
  type AuditAction,
  type AuditDetail,
  type ConfigScope,
  type FlagRecord,
  type LanguageRecord,
  type ProviderRecord,
  type ReleaseContent,
} from "@arthaveda/core";
import {
  HIDDEN_LANGUAGE_CODE,
  HIDDEN_PROVIDER_KEY,
  ORDERING_RECOVERY_MARKER,
  auditedStore,
  createConfigurationRepository,
  flagRowId,
  languageRowId,
  listControls,
  listRevisions,
  loadRelease,
  providerRowId,
  readRevision,
  type AdminFlag,
  type AdminRevision,
  type AuditRecord,
  type ReleaseChange,
  type RowOperation,
  type SettingSlot,
} from "@arthaveda/database";
import type { ReleaseDifference, SelfApproval } from "../contract.ts";
import { AdminError } from "../errors.ts";
import { assertFresh, deny, type AdminActor, type AdminRequest } from "../guard.ts";
import {
  ANY_TEXT,
  CHECKSUM,
  IDEMPOTENCY_KEY,
  ROW_ID,
  fields,
  flag,
  integer,
  omit,
  text,
  textList,
} from "../input.ts";
import { configStore, type AdminRuntime } from "../runtime.ts";

const repositoryOf = (runtime: AdminRuntime) =>
  createConfigurationRepository({ store: configStore(runtime), clock: runtime.clock });

type Repository = ReturnType<typeof createConfigurationRepository>;

interface Described {
  readonly resourceType: string;
  readonly resourceId: string;
  readonly detail?: AuditDetail;
}

/** Runs one change with its audit row. A repeated submission returns the earlier record. */
async function audited<T>(
  request: AdminRequest,
  actor: AdminActor,
  input: {
    action: AuditAction;
    idempotencyKey: string;
    asked: unknown;
    describe: (operations: readonly RowOperation[]) => Described;
  },
  change: (repo: Repository) => Promise<T>,
) {
  const { runtime } = request;
  const wrapped = auditedStore(
    configStore(runtime),
    {
      actorType: "admin",
      actorId: actor.userId,
      actionCode: input.action,
      requestId: request.requestId,
      idempotencyKey: input.idempotencyKey,
      requestHash: digestCanonical({ action: input.action, asked: input.asked }),
      describe: input.describe,
    },
    { clock: runtime.clock },
  );
  const repo = createConfigurationRepository({ store: wrapped.store, clock: runtime.clock });
  return wrapped.run(() => change(repo));
}

function requireUnlocked(key: string): void {
  if (LOCKED_SETTING_KEYS.includes(key)) throw new AdminError("locked_setting");
}

/** Reserved, system and probe rows do not exist as far as the admin area is concerned. */
async function visibleRevision(runtime: AdminRuntime, id: string): Promise<AdminRevision> {
  const revision = ROW_ID.test(id) ? await readRevision(configStore(runtime), id) : null;
  if (revision) return revision;
  const hidden = ROW_ID.test(id) && (await configStore(runtime).get("settings", id)) !== null;
  throw new AdminError("not_found", { reserved: hidden });
}

async function requireDraftCapability(request: AdminRequest, actor: AdminActor, key: string) {
  const capability = draftCapabilityFor(key);
  if (!actor.capabilities.has(capability)) await deny(request, actor.userId, capability);
}

/**
 * Names of the people who wrote or published something, never a member list. Null when the
 * person is no longer a member or the list cannot be read.
 */
export async function memberNames(runtime: AdminRuntime) {
  const members = await runtime.identity.listMemberships().catch(() => []);
  const names = new Map(members.map((m) => [m.userId, m.displayName]));
  return (userId: string | null | undefined): string | null => names.get(userId ?? "") ?? null;
}

const revisionView = (r: AdminRevision, actor: AdminActor) => ({
  id: r.id,
  scope: r.scope,
  scopeId: r.scopeId,
  key: r.key,
  version: r.version,
  status: r.status,
  value: r.value,
  isPublic: r.isPublic,
  rev: r.rev,
  updatedBy: r.updatedBy,
  updatedAt: r.updatedAt,
  mine: r.updatedBy === actor.userId,
});

export async function liveRelease(runtime: AdminRuntime) {
  const head = (await repositoryOf(runtime).history({ limit: 1 }))[0];
  const releaseNumber = head?.releaseNumber ?? null;
  const content =
    releaseNumber === null
      ? null
      : (await loadRelease(configStore(runtime), releaseNumber)).content;
  return { activation: head?.activation ?? 0, releaseNumber, content, head: head ?? null };
}

export async function listSettings(request: AdminRequest, actor: AdminActor) {
  const { runtime } = request;
  const [live, revisions, nameOf] = await Promise.all([
    liveRelease(runtime),
    listRevisions(configStore(runtime), ["draft", "in_review", "published", "retired"]),
    memberNames(runtime),
  ]);
  const values = live.content
    ? resolveConfig(live.content).values
    : enforceMandatory(registryDefaults());
  return {
    activation: live.activation,
    releaseNumber: live.releaseNumber,
    publishedAt: live.head?.at ?? null,
    publishedBy: live.head?.actorId ?? null,
    publishedByName: nameOf(live.head?.actorId),
    settings: CONFIG_KEYS.map((definition) => {
      const locked = LOCKED_SETTING_KEYS.includes(definition.key);
      return {
        key: definition.key,
        valueType: definition.valueType,
        scopes: definition.scopes,
        publicAllowed: definition.publicAllowed,
        locked,
        canDraft: !locked && actor.capabilities.has(draftCapabilityFor(definition.key)),
        fixedFields:
          definition.key === "delivery.policy"
            ? ["websiteDownload", "emailRequired", "paidFallback"]
            : [],
        defaultValue: definition.defaultValue,
        live: values[definition.key],
        liveSources: (live.content?.sources ?? [])
          .filter((s) => s.key === definition.key)
          .map(({ id, scope, scopeId, version, value, isPublic }) => ({
            id,
            scope,
            scopeId,
            version,
            value,
            isPublic,
          })),
        revisions: revisions
          .filter((r) => r.key === definition.key)
          .map((r) => ({ ...revisionView(r, actor), updatedByName: nameOf(r.updatedBy) })),
      };
    }),
  };
}

export async function createDraft(request: AdminRequest, body: unknown, actor: AdminActor) {
  const input = fields(body, ["scope", "scopeId", "key", "value", "isPublic", "idempotencyKey"]);
  if (input.scope === "system") throw new AdminError("invalid_request", { reserved: true });
  const scope = text(input.scope, /^(global|product|product_version)$/) as ConfigScope;
  const scopeId = text(input.scopeId, /^(\*|[A-Za-z0-9][A-Za-z0-9._-]{0,35})$/);
  const key = text(input.key, ANY_TEXT);
  if (!getConfigKey(key)) {
    throw new AdminError("not_found", { reserved: /^(config\.|synthetic:)/.test(key) });
  }
  await requireDraftCapability(request, actor, key);
  requireUnlocked(key);
  const draft = {
    scope,
    scopeId,
    key,
    value: input.value,
    isPublic: flag(input.isPublic),
    actorId: actor.userId,
  };
  const result = await audited(
    request,
    actor,
    {
      action: "config.draft_created",
      idempotencyKey: text(input.idempotencyKey, IDEMPOTENCY_KEY),
      asked: draft,
      describe: (operations) => {
        const op = operations.find((o) => o.kind === "create" && o.table === "settings");
        const version = op?.kind === "create" ? Number(op.data.version) : 0;
        return {
          resourceType: "setting",
          resourceId: op!.rowId,
          detail: { settingKey: key, scope, scopeId, version, rev: 0 },
        };
      },
    },
    (repo) => repo.createDraft(draft),
  );
  const id = result.replayed ? result.record.resourceId : result.value.id;
  return {
    revision: revisionView(await visibleRevision(request.runtime, id), actor),
    replayed: result.replayed,
  };
}

const settingDetail = (revision: AdminRevision, rev: number) => () => ({
  resourceType: "setting",
  resourceId: revision.id,
  detail: {
    settingKey: revision.key,
    scope: revision.scope,
    scopeId: revision.scopeId,
    version: revision.version,
    rev,
  },
});

export async function updateDraft(
  request: AdminRequest,
  body: unknown,
  actor: AdminActor,
  id: string,
) {
  const input = fields(body, ["expectedRev", "value", "isPublic", "idempotencyKey"]);
  const revision = await visibleRevision(request.runtime, id);
  await requireDraftCapability(request, actor, revision.key);
  requireUnlocked(revision.key);
  const change = {
    id: revision.id,
    expectedRev: integer(input.expectedRev),
    value: input.value,
    isPublic: flag(input.isPublic),
    actorId: actor.userId,
  };
  const result = await audited(
    request,
    actor,
    {
      action: "config.draft_updated",
      idempotencyKey: text(input.idempotencyKey, IDEMPOTENCY_KEY),
      asked: change,
      describe: settingDetail(revision, change.expectedRev + 1),
    },
    (repo) => repo.updateDraft(change),
  );
  return {
    revision: revisionView(await visibleRevision(request.runtime, id), actor),
    replayed: result.replayed,
  };
}

export async function submitDraft(
  request: AdminRequest,
  body: unknown,
  actor: AdminActor,
  id: string,
) {
  const input = fields(body, ["expectedRev", "idempotencyKey"]);
  const revision = await visibleRevision(request.runtime, id);
  await requireDraftCapability(request, actor, revision.key);
  requireUnlocked(revision.key);
  // The author is whoever saved it last, and only the author submits it.
  if (revision.status === "draft" && revision.updatedBy !== actor.userId) {
    await deny(request, actor.userId, draftCapabilityFor(revision.key));
  }
  const change = {
    id: revision.id,
    expectedRev: integer(input.expectedRev),
    actorId: actor.userId,
  };
  const result = await audited(
    request,
    actor,
    {
      action: "config.submitted",
      idempotencyKey: text(input.idempotencyKey, IDEMPOTENCY_KEY),
      asked: change,
      describe: settingDetail(revision, change.expectedRev + 1),
    },
    (repo) => repo.submitForReview(change),
  );
  return {
    revision: revisionView(await visibleRevision(request.runtime, id), actor),
    replayed: result.replayed,
  };
}

const SITE_LISTS = ["removeProducts", "categories", "removeCategories", "removePages"] as const;
/** Everything a release can change. Empty parts are left out. */
const CHANGE_FIELDS = ["include", "remove", "products", "pages", ...SITE_LISTS] as const;

function siteChange(input: Record<string, unknown>): Omit<ReleaseChange, "include" | "remove"> {
  const listOf = (value: unknown) => {
    if (!Array.isArray(value) || value.length > 40) throw new AdminError("invalid_request");
    return value as unknown[];
  };
  return {
    ...(input.products === undefined
      ? {}
      : {
          products: listOf(input.products).map((item) => {
            const { id, versionId } = fields(item, ["id"], ["versionId"]);
            return {
              id: text(id, ROW_ID),
              ...(versionId === undefined ? {} : { versionId: text(versionId, ROW_ID) }),
            };
          }),
        }),
    ...(input.pages === undefined
      ? {}
      : {
          pages: listOf(input.pages).map((item) => {
            const { key, version } = fields(item, ["key", "version"]);
            return { key: text(key, ROW_ID), version: integer(version) };
          }),
        }),
    ...Object.fromEntries(
      SITE_LISTS.filter((name) => input[name] !== undefined).map((name) => [
        name,
        textList(input[name], ROW_ID, 40),
      ]),
    ),
  };
}

function releaseChange(input: Record<string, unknown>): ReleaseChange & {
  include: string[];
  remove: SettingSlot[];
} {
  const include = textList(input.include ?? [], ROW_ID, 40);
  const remove = input.remove ?? [];
  if (!Array.isArray(remove) || remove.length > 40) throw new AdminError("invalid_request");
  return {
    ...siteChange(input),
    include,
    remove: remove.map((item) => {
      const slot = fields(item, ["scope", "scopeId", "key"]);
      return {
        scope: text(slot.scope, /^(global|product|product_version)$/) as ConfigScope,
        scopeId: text(slot.scopeId, ANY_TEXT),
        key: text(slot.key, ANY_TEXT),
      };
    }),
  };
}

async function checkedChange(runtime: AdminRuntime, change: ReleaseChange) {
  for (const slot of change.remove ?? []) requireUnlocked(slot.key);
  return Promise.all((change.include ?? []).map((id) => visibleRevision(runtime, id)));
}

const isOwner = (actor: AdminActor) => actor.roles.includes("owner");

/** Whether another confirmed member is able to publish. Prices and contact details only an owner can. */
async function hasAnotherPublisher(
  runtime: AdminRuntime,
  actor: AdminActor,
  isForOwners: boolean,
): Promise<boolean> {
  return (await runtime.identity.listMemberships()).some(
    (m) =>
      m.confirmed &&
      m.teamId === ADMIN_TEAM_ID &&
      m.userId !== actor.userId &&
      capabilitiesFor(m.roles).has("config.publish") &&
      (!isForOwners || m.roles.includes("owner")),
  );
}

/**
 * Whether the actor may publish these. An author may not approve their own work while another
 * confirmed member can publish the same, and only an owner may ever do so. Ordinary work stays
 * ordinary when a price is published with it.
 */
async function selfApprovalOf(
  runtime: AdminRuntime,
  actor: AdminActor,
  revisions: readonly AdminRevision[],
  change: ReleaseChange,
): Promise<{ selfApproval: SelfApproval; anotherPublisher: boolean }> {
  const { content } = await liveRelease(runtime);
  const versions = await Promise.all(
    (change.products ?? []).flatMap(({ versionId }) =>
      versionId ? [configStore(runtime).get("product_versions", versionId)] : [],
    ),
  );
  const livePrice = (productId: unknown) => {
    const versionId = content?.products.find((p) => p.id === productId)?.publishedVersionId;
    return content?.productVersions.find((v) => v.id === versionId)?.priceMinor ?? 0;
  };
  // Words of pages have an approval of their own, which only the owner gives.
  const own = [
    ...revisions
      .filter((r) => r.status === "in_review" && r.updatedBy === actor.userId)
      .map((r) => ({ isForOwners: r.key === "site.contact" })),
    ...versions
      .filter((v) => v?.status === "in_review" && v.authorId === actor.userId)
      .map((v) => ({ isForOwners: v!.priceMinor !== livePrice(v!.productId) })),
  ];
  const isForOwners = own.length > 0 && own.every((item) => item.isForOwners);
  const anotherPublisher = await hasAnotherPublisher(runtime, actor, isForOwners);
  const selfApproval =
    own.length === 0 ? "none" : !anotherPublisher && isOwner(actor) ? "allowed" : "refused";
  return { selfApproval, anotherPublisher };
}

/** Differences in what a release holds, leaving out the synthetic probes. */
function differences(before: ReleaseContent | null, after: ReleaseContent): ReleaseDifference[] {
  const out: ReleaseDifference[] = [];
  type Item = Omit<ReleaseDifference, "before" | "after"> & { value: unknown };
  const compare = (read: (content: ReleaseContent) => Item[]) => {
    const key = (i: Item) => `${i.ref}|${i.scope ?? ""}|${i.scopeId ?? ""}`;
    const was = new Map((before ? read(before) : []).map((i) => [key(i), i]));
    const now = new Map(read(after).map((i) => [key(i), i]));
    for (const id of [...new Set([...was.keys(), ...now.keys()])].sort()) {
      const old = was.get(id);
      const next = now.get(id);
      if (old && next && canonicalJson(old.value) === canonicalJson(next.value)) continue;
      const label = omit((next ?? old)!, "value");
      out.push({ ...label, before: old?.value ?? null, after: next?.value ?? null });
    }
  };
  compare((c) =>
    c.sources.map((s) => ({
      kind: "setting",
      ref: s.key,
      scope: s.scope,
      scopeId: s.scopeId,
      value: { value: s.value, isPublic: s.isPublic },
    })),
  );
  compare((c) =>
    c.flags.map((f) => ({
      kind: "flag",
      ref: f.flagKey,
      scope: f.scope,
      scopeId: f.scopeId,
      value: f.isEnabled,
    })),
  );
  compare((c) =>
    c.languages
      .filter((l) => l.code !== HIDDEN_LANGUAGE_CODE)
      .map((l) => ({ kind: "language", ref: l.code, value: omit(l, "rev") })),
  );
  compare((c) =>
    c.providers
      .filter((p) => p.providerKey !== HIDDEN_PROVIDER_KEY)
      .map((p) => ({ kind: "provider", ref: p.providerKey, value: omit(p, "rev") })),
  );
  compare((c) => c.products.map((p) => ({ kind: "product", ref: p.id, value: p })));
  compare((c) => c.productVersions.map((v) => ({ kind: "productVersion", ref: v.id, value: v })));
  compare((c) => (c.categories ?? []).map((v) => ({ kind: "category", ref: v.id, value: v })));
  compare((c) =>
    (c.pages ?? []).map(({ key, language, version, checksum }) => ({
      kind: "page",
      ref: key,
      scope: "language",
      scopeId: language,
      value: { version, checksum },
    })),
  );
  return out;
}

export async function previewRelease(request: AdminRequest, body: unknown, actor: AdminActor) {
  const { runtime } = request;
  const input = fields(body, [], [...CHANGE_FIELDS, "toActivation"]);
  const live = await liveRelease(runtime);
  const repo = repositoryOf(runtime);
  let revisions: AdminRevision[] = [];
  let change: ReleaseChange = {};
  let preview;
  if (input.toActivation !== undefined) {
    if (CHANGE_FIELDS.some((field) => input[field] !== undefined)) {
      throw new AdminError("invalid_request");
    }
    preview = await repo.previewRollback(integer(input.toActivation));
  } else {
    change = releaseChange(input);
    revisions = await checkedChange(runtime, change);
    preview = await repo.preview(change);
  }
  return {
    checksum: preview.checksum,
    expectedActivation: preview.expectedActivation,
    changes: differences(live.content, preview.content),
    ...(await selfApprovalOf(runtime, actor, revisions, change)),
    findings: preview.findings,
    ownerParts: preview.ownerParts,
    isOwner: isOwner(actor),
  };
}

/** Reads the activation record out of the operations about to be committed. */
function activationIn(operations: readonly RowOperation[]) {
  for (const op of operations) {
    if (op.kind === "create" && op.data.settingKey === "config.activation") {
      return JSON.parse(String(op.data.valueJson)) as {
        activation: number;
        releaseNumber: number | null;
        releaseChecksum: string | null;
      };
    }
  }
  throw new AdminError("unavailable");
}

const releaseDetail =
  (extra: () => AuditDetail = () => ({})) =>
  (operations: readonly RowOperation[]) => {
    const record = activationIn(operations);
    return {
      resourceType: "release",
      resourceId: `activation-${record.activation}`,
      detail: {
        activation: record.activation,
        ...(record.releaseNumber === null ? {} : { releaseNumber: record.releaseNumber }),
        ...(record.releaseChecksum === null ? {} : { checksum: record.releaseChecksum }),
        ...extra(),
      },
    };
  };

function activationAnswer(
  result:
    | { replayed: true; record: AuditRecord }
    | {
        replayed: false;
        value: {
          activation: number;
          releaseNumber: number | null;
          checksum: string | null;
          replayed: boolean;
        };
      },
) {
  if (!result.replayed) return result.value;
  const { detail } = result.record;
  return {
    activation: Number(detail.activation),
    releaseNumber: detail.releaseNumber === undefined ? null : Number(detail.releaseNumber),
    checksum: detail.checksum === undefined ? null : String(detail.checksum),
    replayed: true,
  };
}

export async function publishRelease(request: AdminRequest, body: unknown, actor: AdminActor) {
  const input = fields(
    body,
    ["approvedChecksum", "expectedActivation", "idempotencyKey"],
    CHANGE_FIELDS,
  );
  const change = releaseChange(input);
  const approval = {
    ...change,
    approvedChecksum: text(input.approvedChecksum, CHECKSUM),
    expectedActivation: integer(input.expectedActivation),
    idempotencyKey: text(input.idempotencyKey, IDEMPOTENCY_KEY),
    actorId: actor.userId,
  };
  let selfApproved = false;
  const result = await audited(
    request,
    actor,
    {
      action: "config.published",
      idempotencyKey: approval.idempotencyKey,
      asked: approval,
      describe: releaseDetail(() => ({ selfApproved })),
    },
    async (repo) => {
      const revisions = await checkedChange(request.runtime, change);
      const { selfApproval: self } = await selfApprovalOf(
        request.runtime,
        actor,
        revisions,
        change,
      );
      if (self === "refused") throw new AdminError("self_approval");
      selfApproved = self === "allowed";
      return repo.publish({ ...approval, ordinaryOnly: !isOwner(actor) });
    },
  );
  return activationAnswer(result);
}

export async function rollbackRelease(request: AdminRequest, body: unknown, actor: AdminActor) {
  const input = fields(
    body,
    ["toActivation", "approvedChecksum", "expectedActivation", "idempotencyKey"],
    ["acceptNoPages"],
  );
  const approval = {
    toActivation: integer(input.toActivation),
    approvedChecksum: text(input.approvedChecksum, CHECKSUM),
    expectedActivation: integer(input.expectedActivation),
    idempotencyKey: text(input.idempotencyKey, IDEMPOTENCY_KEY),
    actorId: actor.userId,
  };
  const result = await audited(
    request,
    actor,
    {
      action: "config.rolled_back",
      idempotencyKey: approval.idempotencyKey,
      asked: approval,
      describe: releaseDetail(),
    },
    (repo) =>
      repo.rollback({
        ...approval,
        ordinaryOnly: !isOwner(actor),
        acceptNoPages: input.acceptNoPages === undefined ? false : flag(input.acceptNoPages),
      }),
  );
  return activationAnswer(result);
}

export async function retireRevision(
  request: AdminRequest,
  body: unknown,
  actor: AdminActor,
  id: string,
) {
  const input = fields(body, ["expectedRev", "expectedActivation", "idempotencyKey"]);
  const revision = await visibleRevision(request.runtime, id);
  requireUnlocked(revision.key);
  const change = {
    id: revision.id,
    expectedRev: integer(input.expectedRev),
    expectedActivation: integer(input.expectedActivation),
    idempotencyKey: text(input.idempotencyKey, IDEMPOTENCY_KEY),
    actorId: actor.userId,
  };
  const result = await audited(
    request,
    actor,
    {
      action: "config.retired",
      idempotencyKey: change.idempotencyKey,
      asked: change,
      describe: (operations) => ({
        resourceType: "setting",
        resourceId: revision.id,
        detail: {
          settingKey: revision.key,
          activation: activationIn(operations).activation,
        },
      }),
    },
    (repo) => repo.retire(change),
  );
  return activationAnswer(result);
}

export async function releaseHistory(request: AdminRequest, query: URLSearchParams) {
  const before = query.get("before");
  if (before !== null && !/^\d{1,9}$/.test(before)) throw new AdminError("invalid_request");
  const limit = 25;
  const nameOf = await memberNames(request.runtime);
  const releases = await repositoryOf(request.runtime).history({
    limit,
    ...(before !== null ? { before: Number(before) } : {}),
  });
  return {
    releases: await Promise.all(
      releases.map(async ({ activation, kind, releaseNumber, actorId, at, retiredId }) => {
        const retired = retiredId
          ? await readRevision(configStore(request.runtime), retiredId)
          : null;
        return {
          activation,
          kind,
          releaseNumber,
          actorId,
          actorName: nameOf(actorId),
          at,
          retiredId: retiredId ?? null,
          retiredKey: retired?.key ?? null,
          retiredVersion: retired?.version ?? null,
        };
      }),
    ),
    nextBefore: releases.length === limit ? releases[releases.length - 1]!.activation : null,
  };
}

/** A switch that a failed hosted check left off. Only `restore-config` may turn it back on. */
export function isRecoveryHold(f: AdminFlag): boolean {
  return (
    f.flagKey === "ordering.enabled" && !f.isEnabled && f.updatedBy === ORDERING_RECOVERY_MARKER
  );
}

export async function listFlags(request: AdminRequest) {
  const { flags } = await listControls(configStore(request.runtime));
  const live = await liveRelease(request.runtime);
  return {
    flags: flags.map((f) => ({
      flagKey: f.flagKey,
      scope: f.scope,
      scopeId: f.scopeId,
      isEnabled: f.isEnabled,
      rev: f.rev,
      locked: isRecoveryHold(f),
      fixedOff: FIXED_OFF_FLAGS.includes(f.flagKey),
      inActiveRelease:
        live.content?.flags.find(
          (l) => l.flagKey === f.flagKey && l.scope === f.scope && l.scopeId === f.scopeId,
        )?.isEnabled ?? null,
    })),
  };
}

export async function listLanguages(request: AdminRequest) {
  const { languages } = await listControls(configStore(request.runtime));
  const live = await liveRelease(request.runtime);
  return {
    languages: languages.map((language) => ({
      ...omit(language, "id"),
      inActiveRelease:
        live.content?.languages.find((l) => l.code === language.code)?.status ?? null,
    })),
  };
}

export async function listProviders(request: AdminRequest) {
  const { providers } = await listControls(configStore(request.runtime));
  const live = await liveRelease(request.runtime);
  return {
    // The name of the secret is shown. The database never holds its value.
    providers: providers.map((provider) => ({
      ...omit(omit(provider, "id"), "secretRef"),
      secretName: provider.secretRef ?? null,
      inActiveRelease:
        live.content?.providers.find((p) => p.providerKey === provider.providerKey)?.mode ?? null,
    })),
  };
}

const expectedRevOf = (value: unknown) => (value === null ? null : integer(value));

/** Turning something on again needs a recent challenge. Turning it off never does. */
function requireFreshToEnable(request: AdminRequest, actor: AdminActor, enabling: boolean): void {
  if (enabling) assertFresh(request.runtime, actor, true);
}

const controlDetail =
  (resourceType: string, resourceId: string, rev: number | null, detail: AuditDetail) => () => ({
    resourceType,
    resourceId,
    detail: { ...detail, rev: rev === null ? 0 : rev + 1 },
  });

export async function saveFlag(request: AdminRequest, body: unknown, actor: AdminActor) {
  const input = fields(body, [
    "expectedRev",
    "flagKey",
    "scope",
    "scopeId",
    "isEnabled",
    "idempotencyKey",
  ]);
  const next: Omit<FlagRecord, "rev"> = {
    flagKey: text(input.flagKey, ANY_TEXT),
    scope: text(input.scope, ANY_TEXT),
    scopeId: text(input.scopeId, ANY_TEXT),
    isEnabled: flag(input.isEnabled),
  };
  if (next.scope === "language" && next.scopeId === HIDDEN_LANGUAGE_CODE) {
    throw new AdminError("not_found", { reserved: true });
  }
  if (next.isEnabled && FIXED_OFF_FLAGS.includes(next.flagKey)) throw new AdminError("fixed_off");
  const expectedRev = expectedRevOf(input.expectedRev);
  const rowId = flagRowId(next);
  const result = await audited(
    request,
    actor,
    {
      action: "flag.changed",
      idempotencyKey: text(input.idempotencyKey, IDEMPOTENCY_KEY),
      asked: { next, expectedRev },
      describe: controlDetail("flag", rowId, expectedRev, {
        reason: next.isEnabled ? "on" : "off",
        ...(/^[A-Za-z0-9_.:*-]{1,64}$/.test(next.scopeId)
          ? { scope: next.scope, scopeId: next.scopeId }
          : {}),
      }),
    },
    async (repo) => {
      const current = (await listControls(configStore(request.runtime))).flags.find(
        (f) => f.id === rowId,
      );
      if (current && isRecoveryHold(current)) throw new AdminError("locked_setting");
      requireFreshToEnable(request, actor, next.isEnabled && !current?.isEnabled);
      await repo.setFlag(next, { expectedRev, actorId: actor.userId });
    },
  );
  return { replayed: result.replayed };
}

const LANGUAGE_LEVEL: Record<string, number> = { disabled: 0, in_review: 1, enabled: 2 };

export async function saveLanguage(request: AdminRequest, body: unknown, actor: AdminActor) {
  const input = fields(
    body,
    [
      "expectedRev",
      "code",
      "englishName",
      "nativeName",
      "script",
      "direction",
      "fontKey",
      "status",
      "sortOrder",
      "idempotencyKey",
    ],
    ["fallbackCode"],
  );
  const fallback = input.fallbackCode;
  const next: Omit<LanguageRecord, "rev"> = {
    code: text(input.code, ANY_TEXT),
    englishName: text(input.englishName, ANY_TEXT),
    nativeName: text(input.nativeName, ANY_TEXT),
    script: text(input.script, ANY_TEXT),
    direction: text(input.direction, ANY_TEXT),
    fontKey: text(input.fontKey, ANY_TEXT),
    status: text(input.status, ANY_TEXT),
    sortOrder: integer(input.sortOrder),
    ...(fallback === undefined || fallback === null || fallback === ""
      ? {}
      : { fallbackCode: text(fallback, ANY_TEXT) }),
  };
  if (next.code === HIDDEN_LANGUAGE_CODE) throw new AdminError("not_found", { reserved: true });
  const expectedRev = expectedRevOf(input.expectedRev);
  const rowId = languageRowId(next.code);
  const result = await audited(
    request,
    actor,
    {
      action: "language.changed",
      idempotencyKey: text(input.idempotencyKey, IDEMPOTENCY_KEY),
      asked: { next, expectedRev },
      describe: controlDetail("language", rowId, expectedRev, {}),
    },
    async (repo) => {
      const current = (await listControls(configStore(request.runtime))).languages.find(
        (l) => l.id === rowId,
      );
      requireFreshToEnable(
        request,
        actor,
        (LANGUAGE_LEVEL[next.status] ?? 0) > (LANGUAGE_LEVEL[current?.status ?? "disabled"] ?? 0),
      );
      await repo.setLanguage(next, { expectedRev });
    },
  );
  return { replayed: result.replayed };
}

function withStoredModel(config: Record<string, unknown>, current: unknown) {
  const rest = omit(config, "modelLabel");
  const stored = isPlainObject(current) ? current.modelLabel : undefined;
  return stored === undefined ? rest : { ...rest, modelLabel: stored };
}

export async function saveProvider(request: AdminRequest, body: unknown, actor: AdminActor) {
  const input = fields(body, [
    "expectedRev",
    "providerKey",
    "kind",
    "adapterKey",
    "mode",
    "config",
    "currency",
    "idempotencyKey",
  ]);
  if (!isPlainObject(input.config)) throw new AdminError("invalid_request");
  const asked = {
    providerKey: text(input.providerKey, ANY_TEXT),
    kind: text(input.kind, ANY_TEXT),
    adapterKey: text(input.adapterKey, ANY_TEXT),
    mode: text(input.mode, ANY_TEXT),
    config: input.config,
    currency: text(input.currency, ANY_TEXT),
  };
  if (asked.providerKey === HIDDEN_PROVIDER_KEY) {
    throw new AdminError("not_found", { reserved: true });
  }
  const expectedRev = expectedRevOf(input.expectedRev);
  const rowId = providerRowId(asked.providerKey);
  const result = await audited(
    request,
    actor,
    {
      action: "provider.changed",
      idempotencyKey: text(input.idempotencyKey, IDEMPOTENCY_KEY),
      asked: { asked, expectedRev },
      describe: controlDetail("provider", rowId, expectedRev, {}),
    },
    async (repo) => {
      const current = (await listControls(configStore(request.runtime))).providers.find(
        (p) => p.id === rowId,
      );
      requireFreshToEnable(request, actor, asked.mode === "mock" && current?.mode !== "mock");
      const next: Omit<ProviderRecord, "rev"> = {
        ...asked,
        // A model name is never set here. A stored one stays as it is.
        ...(asked.kind === "ai" ? { config: withStoredModel(asked.config, current?.config) } : {}),
        // Neither can be set here: the ceiling is fixed at zero and the secret name is kept.
        spendCeilingMicros: 0,
        ...(current?.secretRef ? { secretRef: current.secretRef } : {}),
      };
      await repo.setProvider(next, { expectedRev });
    },
  );
  return { replayed: result.replayed };
}
