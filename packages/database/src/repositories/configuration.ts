/** Offline draft, review, publish, rollback and retire workflows. */
import {
  AppError,
  RELEASE_SCHEMA_VERSION,
  canonicalJson,
  defaultClock,
  digest,
  digestCanonical,
  getConfigKey,
  isStoreError,
  parseSetting,
  registryDefaults,
  revisionChecksum,
  revisionRowId,
  rowIdFrom,
  validateFlag,
  validateLanguageGraph,
  validateProvider,
  validateReleaseContent,
  type Clock,
  type ConfigScope,
  type FlagRecord,
  type LanguageRecord,
  type ProviderRecord,
  type ReleaseContent,
  type ReleaseSource,
} from "@arthaveda/core";
import type { RowData, RowOperation, RowStore, TableId } from "../store/port.ts";
import { readCatalogue, readLiveControls } from "./configuration-live.ts";
import { definitionsForSale } from "./definitions.ts";
import {
  ACTIVATION_KEY,
  GUARD_KEY,
  MAX_RELEASE_PARTS,
  RELEASE_KEY,
  REQUEST_KEY,
  VERSION_STRIDE,
  activationRowId,
  guardedUpdate,
  latestVersionRow,
  readActivation,
  readHead,
  releaseRowId,
  reservedRow,
  rowToRevision,
  splitParts,
  type ActivationRecord,
  type SettingRevision,
} from "./configuration-rows.ts";

/** Keeps one publish inside the 100-operation transaction limit. */
export const MAX_PUBLISH_CHANGES = 40;
const MAX_VALUE_CHARS = 16_000;
const LANGUAGE_GRAPH = "language-graph";
const MAX_ATTEMPTS = 4;
const ID_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,35}$/;

export interface DraftInput {
  readonly scope: ConfigScope;
  readonly scopeId: string;
  readonly key: string;
  readonly value: unknown;
  readonly isPublic?: boolean;
  readonly actorId: string;
}

export interface SettingSlot {
  readonly scope: ConfigScope;
  readonly scopeId: string;
  readonly key: string;
}

export interface ReleaseChange {
  /** IDs of revisions in review (or already published) to put into the release. */
  readonly include?: readonly string[];
  /** Overrides to drop, so the next lower layer applies. */
  readonly remove?: readonly SettingSlot[];
}

export interface Approval {
  readonly expectedActivation: number;
  readonly approvedChecksum: string;
  readonly idempotencyKey: string;
  readonly actorId: string;
}

export interface ActivationResult {
  readonly activation: number;
  readonly releaseNumber: number | null;
  readonly checksum: string | null;
  readonly replayed: boolean;
}

export interface Preview {
  readonly expectedActivation: number;
  readonly checksum: string;
  readonly content: ReleaseContent;
}

/** Reassembles a release and checks it against the checksum recorded when it was approved. */
export async function loadRelease(store: RowStore, releaseNumber: number) {
  const record = await readActivation(store, releaseNumber);
  if (!record || record.releaseNumber !== releaseNumber || record.releaseChecksum === null) {
    throw new AppError("not_found", `Release ${releaseNumber} does not exist`);
  }
  const corrupt = (reason: string) => new AppError("invalid", reason, "config_corrupt");
  // Only a publication creates a release, and it takes that activation's number.
  const { parts } = record;
  if (record.kind !== "publish" || !Number.isSafeInteger(parts)) {
    throw corrupt("Release record is damaged");
  }
  if (parts < 1 || parts > MAX_RELEASE_PARTS) throw corrupt("Release record is damaged");
  let json = "";
  for (let part = 0; part < record.parts; part += 1) {
    const row = await store.get("settings", releaseRowId(releaseNumber, part));
    if (!row) throw new AppError("unavailable", "Release is incomplete");
    json += String(row.valueJson);
  }
  if (digest(json) !== record.releaseChecksum) throw corrupt("Release checksum mismatch");
  let content: ReleaseContent;
  try {
    content = JSON.parse(json) as ReleaseContent;
  } catch {
    throw corrupt("Release is not readable");
  }
  // A matching checksum only proves the bytes are unchanged, not that they are acceptable.
  validateReleaseContent(content);
  return { content, checksum: record.releaseChecksum };
}

function requireActor(actorId: string): void {
  if (!ID_PATTERN.test(actorId)) throw new AppError("invalid", "actorId is not valid");
}

const slotOf = (s: { scope: string; scopeId: string; key: string }) =>
  `${s.scope}|${s.scopeId}|${s.key}`;

export function createConfigurationRepository(deps: { store: RowStore; clock?: Clock }) {
  const { store } = deps;
  const clock = deps.clock ?? defaultClock;

  async function getRevision(id: string): Promise<SettingRevision> {
    const row = await store.get("settings", id);
    if (!row || row.scope === "system" || /^(config|content)\./.test(String(row.settingKey))) {
      throw new AppError("not_found", "Setting revision does not exist");
    }
    return rowToRevision(row);
  }

  function checkedValue(input: Pick<DraftInput, "scope" | "scopeId" | "key" | "value">) {
    // Reserved and system rows are unreachable: neither is a registered key or scope.
    const value = parseSetting(input.key, input.scope, input.value);
    const global = input.scope === "global";
    if (global ? input.scopeId !== "*" : !ID_PATTERN.test(input.scopeId)) {
      throw new AppError("invalid", "scopeId does not match the scope");
    }
    const valueJson = canonicalJson(value);
    if (valueJson.length > MAX_VALUE_CHARS) throw new AppError("limit", "Setting is too large");
    return { value, valueJson };
  }

  function checkedVisibility(key: string, isPublic: boolean): boolean {
    if (isPublic && getConfigKey(key)?.publicAllowed !== true) {
      throw new AppError("invalid", `"${key}" may not be public`, "config_invalid");
    }
    return isPublic;
  }

  async function createDraft(input: DraftInput): Promise<SettingRevision> {
    requireActor(input.actorId);
    const { value, valueJson } = checkedValue(input);
    const isPublic = checkedVisibility(input.key, input.isPublic ?? false);
    const { scope, scopeId, key } = input;

    // A write with an unknown outcome may still land, so it is retried at the same version.
    let uncertain: number | undefined;
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
      let version = uncertain;
      if (version === undefined) {
        const latest = await latestVersionRow(store, scope, scopeId, key);
        version = latest ? Number(latest.version) + 1 : 1;
      }
      const id = revisionRowId(scope, scopeId, key, version);
      const checksum = revisionChecksum({ scope, scopeId, key, version, value, isPublic });
      try {
        await store.commit([
          {
            kind: "create",
            table: "settings",
            rowId: id,
            data: {
              scope,
              scopeId,
              settingKey: key,
              version,
              status: "draft",
              valueType: getConfigKey(key)!.valueType,
              valueJson,
              checksum,
              isPublic,
              updatedBy: input.actorId,
              rev: 0,
            },
          },
        ]);
        return getRevision(id);
      } catch (error) {
        if (!isStoreError(error)) throw error;
        if (error.code !== "conflict" && error.code !== "unknown_outcome") throw error;
        const unknown = error.code === "unknown_outcome";
        if (unknown || uncertain !== undefined) {
          const existing = await store.get("settings", id);
          if (existing?.checksum === checksum && existing.updatedBy === input.actorId) {
            return getRevision(id);
          }
        }
        uncertain = unknown ? version : undefined;
      }
    }
    if (uncertain !== undefined) {
      throw new AppError("unknown_outcome", "Draft outcome remained unknown");
    }
    throw new AppError("conflict", "Could not allocate a setting version");
  }

  /** Applies a guarded change to one revision, recovering an unknown outcome by reading back. */
  async function transition(
    id: string,
    expectedRev: number,
    from: SettingRevision["status"],
    data: (current: SettingRevision) => RowData,
  ): Promise<SettingRevision> {
    const current = await getRevision(id);
    if (current.rev !== expectedRev) throw new AppError("stale", "Revision has changed");
    if (current.status !== from) {
      throw new AppError("invalid_transition", `Revision is ${current.status}, not ${from}`);
    }
    const next = data(current);
    try {
      await store.commit(guardedUpdate("settings", current, next));
    } catch (error) {
      if (!isStoreError(error)) throw error;
      if (error.code === "conflict") throw new AppError("stale", "Revision has changed");
      if (error.code !== "unknown_outcome") throw error;
      const after = await getRevision(id);
      const applied =
        after.rev === expectedRev + 1 &&
        (next.status === undefined || after.status === next.status) &&
        (next.checksum === undefined || after.checksum === next.checksum);
      if (!applied) throw error;
    }
    return getRevision(id);
  }

  async function updateDraft(input: {
    id: string;
    expectedRev: number;
    value: unknown;
    isPublic?: boolean;
    actorId: string;
  }): Promise<SettingRevision> {
    requireActor(input.actorId);
    return transition(input.id, input.expectedRev, "draft", (current) => {
      const { value, valueJson } = checkedValue({ ...current, value: input.value });
      const isPublic = checkedVisibility(current.key, input.isPublic ?? current.isPublic);
      return {
        valueJson,
        isPublic,
        checksum: revisionChecksum({ ...current, value, isPublic }),
        updatedBy: input.actorId,
      };
    });
  }

  async function submitForReview(input: {
    id: string;
    expectedRev: number;
    actorId: string;
  }): Promise<SettingRevision> {
    requireActor(input.actorId);
    return transition(input.id, input.expectedRev, "draft", (current) => {
      checkedValue(current);
      return { status: "in_review", updatedBy: input.actorId };
    });
  }

  /**
   * A new or changed product version must name its form, call plan, report and PDF template, each published.
   * Only the first release of a project may start with a version that names none. It cannot be
   * ordered, and settings can still be changed around it.
   */
  async function requireDefinitions(
    versions: ReleaseContent["productVersions"],
    head: ActivationRecord | null,
  ) {
    const release = head?.releaseNumber ?? null;
    const isFirst = release === null;
    const active = isFirst ? [] : (await loadRelease(store, release)).content.productVersions;
    const known = new Set(active.map((version) => canonicalJson(version)));
    const checked = new Set<string>();
    for (const version of versions) {
      if (known.has(canonicalJson(version))) continue;
      const { formDefinitionId, calculationPlanId, reportDefinitionId, pdfTemplateId } = version;
      const ids = [formDefinitionId, calculationPlanId, reportDefinitionId, pdfTemplateId];
      if (isFirst && ids.every((id) => id === undefined)) continue;
      const name = ids.join();
      if (!checked.has(name)) await definitionsForSale(store, version);
      checked.add(name);
    }
  }

  async function compile(change: ReleaseChange, head: ActivationRecord | null) {
    const include = [...new Set(change.include ?? [])].sort();
    if (include.length > MAX_PUBLISH_CHANGES) {
      throw new AppError("limit", `At most ${MAX_PUBLISH_CHANGES} revisions per publish`);
    }
    const slots = new Map<string, ReleaseSource>();
    if (head?.releaseNumber != null) {
      for (const source of (await loadRelease(store, head.releaseNumber)).content.sources) {
        slots.set(slotOf(source), source);
      }
    }
    for (const slot of change.remove ?? []) {
      if (!slots.delete(slotOf(slot))) {
        throw new AppError("not_found", `"${slot.key}" is not in the active release`);
      }
    }
    const revisions: SettingRevision[] = [];
    const added = new Set<string>();
    for (const id of include) {
      const r = await getRevision(id);
      if (r.status !== "in_review" && r.status !== "published") {
        throw new AppError("invalid_transition", `A ${r.status} revision cannot be published`);
      }
      if (added.has(slotOf(r))) {
        throw new AppError("invalid", `Two revisions of "${r.key}" in one publish`);
      }
      added.add(slotOf(r));
      revisions.push(r);
      slots.set(slotOf(r), {
        id: r.id,
        scope: r.scope,
        scopeId: r.scopeId,
        key: r.key,
        version: r.version,
        checksum: r.checksum,
        isPublic: r.isPublic,
        value: r.value,
      });
    }

    const live = await readLiveControls(store);
    const catalogue = await readCatalogue(store);
    await requireDefinitions(catalogue.productVersions, head);
    const content: ReleaseContent = {
      schema: RELEASE_SCHEMA_VERSION,
      defaults: registryDefaults(),
      sources: [...slots.keys()].sort().map((k) => slots.get(k)!),
      ...live,
      ...catalogue,
    };
    validateReleaseContent(content);
    const json = canonicalJson(content);
    const parts = splitParts(json);
    if (parts.length > MAX_RELEASE_PARTS) throw new AppError("limit", "Release is too large");
    return { content, json, parts, checksum: digest(json), revisions };
  }

  async function preview(change: ReleaseChange): Promise<Preview> {
    const head = await readHead(store);
    const { content, checksum } = await compile(change, head);
    return { expectedActivation: head?.activation ?? 0, checksum, content };
  }

  async function replayOf(idempotencyKey: string, requestHash: string) {
    const row = await store.get("settings", rowIdFrom("set_", `config-request:${idempotencyKey}`));
    if (!row) return null;
    const saved = JSON.parse(String(row.valueJson)) as { requestHash: string; activation: number };
    if (saved.requestHash !== requestHash) {
      throw new AppError("idempotency_mismatch", "Idempotency key reused with a different request");
    }
    const record = (await readActivation(store, saved.activation))!;
    return {
      activation: record.activation,
      releaseNumber: record.releaseNumber,
      checksum: record.releaseChecksum,
      replayed: true,
    } satisfies ActivationResult;
  }

  /**
   * Appends activation N+1 with its request record and other writes in one
   * transaction. The head is read before `build` checks anything, so any
   * competing activation makes this one conflict.
   */
  async function activate(
    request: Record<string, unknown>,
    approval: Omit<Approval, "approvedChecksum">,
    build: (
      head: ActivationRecord | null,
      next: number,
    ) => Promise<{
      record: Omit<ActivationRecord, "activation" | "actorId" | "at">;
      writes: RowOperation[];
    }>,
  ): Promise<ActivationResult> {
    requireActor(approval.actorId);
    const { idempotencyKey, expectedActivation } = approval;
    if (!idempotencyKey || idempotencyKey.length < 16) {
      throw new AppError("invalid", "idempotencyKey must be at least 16 characters");
    }
    const requestHash = digestCanonical({
      ...request,
      expectedActivation,
      actorId: approval.actorId,
    });
    const replay = await replayOf(idempotencyKey, requestHash);
    if (replay) return replay;

    const head = await readHead(store);
    const current = head?.activation ?? 0;
    const stale = () => new AppError("stale", "Configuration changed since it was reviewed");
    let operations: RowOperation[];
    let result: ActivationResult;
    try {
      if (current !== expectedActivation) throw stale();
      const next = current + 1;
      const built = await build(head, next);
      const record: ActivationRecord = {
        ...built.record,
        activation: next,
        actorId: approval.actorId,
        at: clock.nowIso(),
      };
      operations = [
        ...built.writes,
        reservedRow(activationRowId(next), "*", ACTIVATION_KEY, next, canonicalJson(record)),
        reservedRow(
          rowIdFrom("set_", `config-request:${idempotencyKey}`),
          digest(idempotencyKey).slice(0, 32),
          REQUEST_KEY,
          1,
          canonicalJson({ requestHash, activation: next }),
        ),
      ];
      result = {
        activation: next,
        releaseNumber: record.releaseNumber,
        checksum: record.releaseChecksum,
        replayed: false,
      };
    } catch (error) {
      // The same request may have committed while this call was reading.
      const raced = await replayOf(idempotencyKey, requestHash);
      if (raced) return raced;
      throw error;
    }

    for (let attempt = 1; ; attempt += 1) {
      try {
        await store.commit(operations);
        return result;
      } catch (error) {
        if (!isStoreError(error)) throw error;
        if (error.code !== "conflict" && error.code !== "unknown_outcome") throw error;
        const done = await replayOf(idempotencyKey, requestHash);
        if (done) return done;
        if (error.code === "conflict") throw stale();
        if (attempt >= MAX_ATTEMPTS) throw error;
      }
    }
  }

  async function publish(input: ReleaseChange & Approval): Promise<ActivationResult> {
    const request = {
      op: "publish",
      include: [...(input.include ?? [])].sort(),
      remove: (input.remove ?? []).map(slotOf).sort(),
      approvedChecksum: input.approvedChecksum,
    };
    return activate(request, input, async (head, next) => {
      const compiled = await compile(input, head);
      if (compiled.checksum !== input.approvedChecksum) {
        throw new AppError("stale", "Content differs from the approved checksum");
      }
      const writes: RowOperation[] = compiled.parts.map((part, i) =>
        reservedRow(
          releaseRowId(next, i),
          "*",
          RELEASE_KEY,
          next * VERSION_STRIDE + i,
          part,
          "string",
        ),
      );
      for (const revision of compiled.revisions) {
        if (revision.status !== "in_review") continue;
        writes.push(
          ...guardedUpdate("settings", revision, {
            status: "published",
            updatedBy: input.actorId,
          }),
        );
      }
      return {
        record: {
          kind: "publish",
          releaseNumber: next,
          releaseChecksum: compiled.checksum,
          parts: compiled.parts.length,
        },
        writes,
      };
    });
  }

  /** The earlier release an activation used, if it may still be activated. */
  async function rollbackTarget(toActivation: number) {
    const target = await readActivation(store, toActivation);
    if (!target || target.releaseNumber === null) {
      throw new AppError("not_found", `Activation ${toActivation} has no release`);
    }
    const { content, checksum } = await loadRelease(store, target.releaseNumber);
    if (target.releaseChecksum !== checksum) {
      throw new AppError("invalid", "Release checksum mismatch", "config_corrupt");
    }
    for (const source of content.sources) {
      if ((await getRevision(source.id)).status === "retired") {
        throw new AppError("invalid_transition", `Release uses a retired "${source.key}" revision`);
      }
    }
    for (const product of content.products) {
      const row = await store.get("products", product.id);
      if (!row || row.status === "retired") {
        throw new AppError("invalid_transition", "Release uses a retired product");
      }
    }
    for (const version of content.productVersions) {
      const row = await store.get("product_versions", version.id);
      if (!row || row.status === "retired") {
        throw new AppError("invalid_transition", "Release uses a retired product version");
      }
    }
    const { parts } = (await readActivation(store, target.releaseNumber))!;
    return { releaseNumber: target.releaseNumber, checksum, content, parts };
  }

  async function previewRollback(toActivation: number): Promise<Preview> {
    const head = await readHead(store);
    const { checksum, content } = await rollbackTarget(toActivation);
    return { expectedActivation: head?.activation ?? 0, checksum, content };
  }

  async function rollback(input: Approval & { toActivation: number }): Promise<ActivationResult> {
    const request = {
      op: "rollback",
      toActivation: input.toActivation,
      approvedChecksum: input.approvedChecksum,
    };
    return activate(request, input, async () => {
      const target = await rollbackTarget(input.toActivation);
      if (target.checksum !== input.approvedChecksum) {
        throw new AppError("stale", "Release differs from the approved checksum");
      }
      return {
        record: {
          kind: "rollback",
          releaseNumber: target.releaseNumber,
          releaseChecksum: target.checksum,
          parts: target.parts,
        },
        writes: [],
      };
    });
  }

  async function retire(
    input: Omit<Approval, "approvedChecksum"> & { id: string; expectedRev: number },
  ): Promise<ActivationResult> {
    const request = { op: "retire", id: input.id, expectedRev: input.expectedRev };
    return activate(request, input, async (head) => {
      const revision = await getRevision(input.id);
      if (revision.rev !== input.expectedRev) throw new AppError("stale", "Revision has changed");
      if (revision.status === "retired") {
        throw new AppError("invalid_transition", "Revision is already retired");
      }
      if (head?.releaseNumber != null) {
        const { content } = await loadRelease(store, head.releaseNumber);
        if (content.sources.some((s) => s.id === input.id)) {
          throw new AppError("invalid_transition", "Revision is in the active release");
        }
      }
      return {
        record: {
          kind: "retire",
          releaseNumber: head?.releaseNumber ?? null,
          releaseChecksum: head?.releaseChecksum ?? null,
          parts: head?.parts ?? 0,
          retiredId: input.id,
        },
        writes: guardedUpdate("settings", revision, {
          status: "retired",
          updatedBy: input.actorId,
        }),
      };
    });
  }

  /** Newest first. Pass the last activation number as `before` for the next page. */
  async function history(options: { before?: number; limit?: number } = {}) {
    const rows = await store.list("settings", {
      filters: [
        { field: "scope", op: "eq", value: "global" },
        { field: "scopeId", op: "eq", value: "*" },
        { field: "settingKey", op: "eq", value: ACTIVATION_KEY },
        ...(options.before !== undefined
          ? [{ field: "version", op: "lt" as const, value: options.before }]
          : []),
      ],
      orderBy: { field: "version", direction: "desc" },
      limit: options.limit ?? 25,
    });
    return rows.map((row) => JSON.parse(String(row.valueJson)) as ActivationRecord);
  }

  // Live controls take effect at once, but only to tighten: see the reader.
  async function writeControl(
    table: TableId,
    rowId: string,
    expectedRev: number | null,
    data: RowData,
    extra: readonly RowOperation[] = [],
  ): Promise<void> {
    const existing = await store.get(table, rowId);
    const rev = existing ? Number(existing.rev) : null;
    if (rev !== expectedRev) throw new AppError("stale", "Row has changed");
    const operations: RowOperation[] =
      rev === null
        ? [{ kind: "create", table, rowId, data: { ...data, rev: 0 } }]
        : guardedUpdate(table, { id: rowId, rev }, data);
    try {
      await store.commit([...operations, ...extra]);
    } catch (error) {
      if (!isStoreError(error)) throw error;
      if (error.code === "conflict") throw new AppError("stale", "Row has changed");
      if (error.code !== "unknown_outcome") throw error;
      const after = await store.get(table, rowId);
      const wanted = rev === null ? 0 : rev + 1;
      const applied =
        after !== null &&
        Number(after.rev) === wanted &&
        // A cleared optional column may be read back as null or not at all.
        Object.entries(data).every(([k, v]) => v === undefined || (after[k] ?? null) === v);
      if (!applied) throw error;
    }
  }

  async function setFlag(
    flag: Omit<FlagRecord, "rev">,
    options: { expectedRev: number | null; actorId: string },
  ): Promise<void> {
    requireActor(options.actorId);
    validateFlag(flag);
    await writeControl("feature_flags", flagRowId(flag), options.expectedRev, {
      flagKey: flag.flagKey,
      scope: flag.scope,
      scopeId: flag.scopeId,
      isEnabled: flag.isEnabled,
      updatedBy: options.actorId,
    });
  }

  async function setLanguage(
    language: Omit<LanguageRecord, "rev">,
    options: { expectedRev: number | null },
  ): Promise<void> {
    // Fallbacks span rows, so every language write also claims the next graph revision.
    // It is read before the validation it protects.
    const graph = await latestVersionRow(store, "global", LANGUAGE_GRAPH, GUARD_KEY);
    const next = graph ? Number(graph.version) + 1 : 1;
    const others = (await readLiveControls(store)).languages.filter(
      (l) => l.code !== language.code,
    );
    validateLanguageGraph([...others, language]);
    await writeControl(
      "languages",
      languageRowId(language.code),
      options.expectedRev,
      { ...language, fallbackCode: language.fallbackCode ?? null },
      [
        reservedRow(
          rowIdFrom("set_", `config-guard:${LANGUAGE_GRAPH}:${next}`),
          LANGUAGE_GRAPH,
          GUARD_KEY,
          next,
          canonicalJson({ table: "languages" }),
        ),
      ],
    );
  }

  async function setProvider(
    provider: Omit<ProviderRecord, "rev">,
    options: { expectedRev: number | null },
  ): Promise<void> {
    validateProvider(provider);
    const { config, secretRef, ...rest } = provider;
    await writeControl(
      "service_providers",
      providerRowId(provider.providerKey),
      options.expectedRev,
      { ...rest, secretRef: secretRef ?? null, configJson: canonicalJson(config) },
    );
  }

  return {
    createDraft,
    updateDraft,
    submitForReview,
    getRevision,
    preview,
    publish,
    previewRollback,
    rollback,
    retire,
    history,
    setFlag,
    setLanguage,
    setProvider,
  };
}

export function flagRowId(flag: { flagKey: string; scope: string; scopeId: string }): string {
  return rowIdFrom("set_", `flag:${flag.flagKey}:${flag.scope}:${flag.scopeId}`);
}

export function languageRowId(code: string): string {
  return rowIdFrom("set_", `language:${code}`);
}

export function providerRowId(providerKey: string): string {
  return rowIdFrom("set_", `provider:${providerKey}`);
}
