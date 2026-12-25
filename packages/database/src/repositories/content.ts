/**
 * Interpretation rules and texts: import, approve, publish, roll back, withdraw. A row's words
 * never change. Another word is another version, with its own check and its own approval.
 * See docs/phase-09/implementation-plan.md sections 8 and 16.
 */
import {
  AppError,
  CONTENT_LANGUAGES,
  canonicalJson,
  contentRef,
  defaultClock,
  digest,
  contentProblem,
  digestCanonical,
  isAppError,
  isStoreError,
  parseCheckRecord,
  parseContentRelease,
  parseOwnerNote,
  parseRule,
  parseText,
  rowIdFrom,
  ruleChecksum,
  textChecksum,
  WITHDRAW_REASONS,
  type CheckRecord,
  type Clock,
  type ContentLanguage,
  type ContentRelease,
  type ContentStatus,
  type ReleasedRule,
  type ReleasedText,
  type RuleDefinition,
  type TextDefinition,
  type WithdrawReason,
} from "@arthaveda/core";
import type { Row, RowData, RowOperation, RowStore } from "../store/port.ts";
import { latestVersionRow, listAll, splitParts } from "./configuration-rows.ts";

/** The content of the one product. Tests use another set, so they cannot touch this one. */
/** The set of the files in `content/`. An order takes its set from the report definition. */
export const DHAN_YOG_CONTENT = "dhan-yog";
export const CONTENT_ACTIVATION_KEY = "content.activation";
const RELEASE_KEY = "content.release";
const REQUEST_KEY = "content.request";
const GUARD_KEY = "content.guard";
const PARTS_AT_ONCE = 6;
const MAX_PARTS = 28;
const PART_STRIDE = 32;
const MAX_ATTEMPTS = 4;
/** Two operations for each, inside the 100 of one transaction. */
export const MAX_CONTENT_CHANGES = 45;
/** What the settings table shows for a set and its rows. */
const SET = /^[a-z][a-z0-9-]{2,30}$/;
const ACTOR = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,35}$/;

type ContentTable = "interpretation_rules" | "knowledge_library";
export type ContentDefinition =
  | { readonly kind: "rule"; readonly definition: RuleDefinition }
  | { readonly kind: "text"; readonly definition: TextDefinition };

export type ContentItem = ContentDefinition & {
  readonly id: string;
  readonly key: string;
  /** "-" for a rule, which has no language. */
  readonly language: ContentLanguage | "-";
  readonly version: number;
  readonly status: ContentStatus;
  readonly checksum: string;
  readonly check: CheckRecord | null;
  readonly checkedAt: string | null;
  readonly approvedBy: string | null;
  readonly approvedAt: string | null;
  readonly ownerNote: string | null;
  readonly withdrawnAt: string | null;
  readonly withdrawReason: WithdrawReason | null;
  readonly rev: number;
  /**
   * False: exactly what was saved, but today's checks would refuse it. It can still be read and
   * withdrawn, and is never approved or published again.
   */
  readonly isUsable: boolean;
};

export type ContentImport = {
  readonly key: string;
  readonly definition: unknown;
  /** Without it the version is only a draft, and nobody can approve it. */
  readonly check?: unknown;
} & ({ readonly kind: "rule" } | { readonly kind: "text"; readonly language: ContentLanguage });

export interface ContentPin {
  readonly set: string;
  readonly release: number;
  readonly checksum: string;
}

export interface ContentActivation {
  readonly activation: number;
  readonly kind: "publish" | "rollback";
  readonly releaseNumber: number;
  readonly releaseChecksum: string;
  readonly parts: number;
  readonly actorId: string;
  readonly at: string;
}

export interface ContentApproval {
  readonly expectedActivation: number;
  readonly approvedChecksum: string;
  readonly idempotencyKey: string;
  readonly actorId: string;
}

const tableOf = (kind: "rule" | "text"): ContentTable =>
  kind === "rule" ? "interpretation_rules" : "knowledge_library";
const itemId = (
  set: string,
  kind: "rule" | "text",
  key: string,
  language: string,
  version: number,
) => rowIdFrom(kind === "rule" ? "irl_" : "knl_", `${set}:${key}:${language}:${version}`);
const settingsId = (what: string) => rowIdFrom("cnt_", what);
const corrupt = (what: string) => new AppError("invalid", what, "content_corrupt");
const stale = () => new AppError("stale", "Content changed since it was read");

function requireSet(set: string): string {
  if (!SET.test(set)) throw new AppError("invalid", "The content set is not valid");
  return set;
}

/** A private row in `settings` that only content code may write. */
function settingsRow(
  rowId: string,
  scopeId: string,
  settingKey: string,
  version: number,
  valueJson: string,
  valueType: "json" | "string" = "json",
): RowOperation {
  return {
    kind: "create",
    table: "settings",
    rowId,
    data: {
      scope: "global",
      scopeId,
      settingKey,
      version,
      status: "published",
      valueType,
      valueJson,
      checksum: digestCanonical(valueJson),
      isPublic: false,
      rev: 0,
    },
  };
}

const textOrNull = (value: unknown) =>
  value === undefined || value === null ? null : String(value);
/** Appwrite writes "+00:00" where we write "Z". Only one form can be compared with what was sent. */
const dateOrNull = (value: unknown) => (value ? new Date(String(value)).toISOString() : null);

/**
 * Reads one row back. A changed row throws. Words that today's checks refuse do not: otherwise a
 * new check would also stop the person who wants to withdraw them.
 */
function toItem(table: ContentTable, row: Row): ContentItem {
  const kind = table === "interpretation_rules" ? "rule" : "text";
  const [key, version] = [String(row.defKey), Number(row.version)];
  const language = kind === "rule" ? "-" : (String(row.languageCode) as ContentLanguage);
  const content = {
    kind,
    definition: JSON.parse(String(row.definitionJson)) as unknown,
  } as ContentDefinition;
  const checksum =
    content.kind === "rule"
      ? ruleChecksum(key, version, content.definition)
      : textChecksum(key, language as ContentLanguage, version, content.definition);
  const { ruleSetKey } = row;
  if (
    checksum !== row.checksum ||
    row.$id !== itemId(String(ruleSetKey), kind, key, language, version)
  ) {
    throw corrupt("A content row was changed");
  }
  let check: CheckRecord | null = null;
  let isUsable = true;
  try {
    if (content.kind === "rule") parseRule(content.definition, key);
    else if (parseText(key, content.definition, key).language !== language) isUsable = false;
    if (row.checkJson) check = parseCheckRecord(JSON.parse(String(row.checkJson)));
  } catch (error) {
    if (!isAppError(error)) throw error;
    isUsable = false;
  }
  return {
    ...content,
    id: row.$id,
    key,
    language,
    version,
    status: row.status as ContentStatus,
    checksum,
    check,
    checkedAt: dateOrNull(row.checkedAt),
    approvedBy: textOrNull(row.approvedBy),
    approvedAt: dateOrNull(row.approvedAt),
    ownerNote: textOrNull(row.ownerNote),
    withdrawnAt: dateOrNull(row.withdrawnAt),
    withdrawReason: textOrNull(row.withdrawReason) as WithdrawReason | null,
    rev: Number(row.rev),
    isUsable,
  };
}

const activationId = (set: string, activation: number) =>
  settingsId(`activation:${set}:${activation}`);

function toActivation(set: string, row: Row): ContentActivation {
  const json = String(row.valueJson);
  let record: Partial<ContentActivation> | null = null;
  if (row.settingKey === CONTENT_ACTIVATION_KEY && row.checksum === digestCanonical(json)) {
    try {
      record = JSON.parse(json) as Partial<ContentActivation> | null;
    } catch {
      record = null;
    }
  }
  const { activation = 0, releaseNumber = 0, parts = 0, releaseChecksum = "" } = record ?? {};
  const isWhole = [activation, releaseNumber, parts].every(
    (n) => Number.isSafeInteger(n) && n >= 1,
  );
  const fits =
    record?.kind === "publish" ? releaseNumber === activation : releaseNumber < activation;
  if (
    !record ||
    !isWhole ||
    !fits ||
    parts > MAX_PARTS ||
    (record.kind !== "publish" && record.kind !== "rollback") ||
    !/^[0-9a-f]{64}$/.test(releaseChecksum) ||
    row.version !== activation ||
    row.scopeId !== set ||
    row.$id !== activationId(set, activation)
  ) {
    throw corrupt("A content activation is damaged");
  }
  return record as ContentActivation;
}

async function readActivation(store: RowStore, set: string, activation: number) {
  const row = await store.get("settings", activationId(set, activation));
  return row ? toActivation(set, row) : null;
}

/** What is active now. Null: nothing was ever published. */
export async function readContentHead(
  store: RowStore,
  set: string,
): Promise<ContentActivation | null> {
  const row = await latestVersionRow(store, "global", requireSet(set), CONTENT_ACTIVATION_KEY);
  return row ? toActivation(set, row) : null;
}

/** For a new order: the release it keeps until it is finished. */
export async function activeContentPin(store: RowStore, set: string): Promise<ContentPin | null> {
  const head = await readContentHead(store, set);
  return head ? { set, release: head.releaseNumber, checksum: head.releaseChecksum } : null;
}

/**
 * The release for a new order, only when a report can be made with it. After a text that the
 * report needs was withdrawn, no order is accepted until a corrected one is published.
 */
export async function contentForNewOrder(
  store: RowStore,
  set: string,
  language: string,
  needed?: readonly string[],
): Promise<ContentPin> {
  const pin = await activeContentPin(store, set);
  if (!pin) {
    throw new AppError("invalid", "No report can be made at the moment", "content_missing");
  }
  const [content, withdrawn] = await Promise.all([
    loadContentRelease(store, pin),
    readWithdrawnContent(store, set),
  ]);
  const problem = contentProblem(content, withdrawn, language, needed);
  if (problem) throw new AppError("invalid", "No report can be made at the moment", problem);
  return pin;
}

/** Puts a release together again and checks it from the bytes up to every rule. */
export async function loadContentRelease(
  store: RowStore,
  pin: ContentPin,
): Promise<ContentRelease> {
  const record = await readActivation(store, requireSet(pin.set), pin.release);
  if (!record || record.kind !== "publish") {
    throw new AppError("not_found", "The content release does not exist", "content_missing");
  }
  if (record.releaseChecksum !== pin.checksum) throw corrupt("Another content release");
  // A few at a time: Appwrite drops connections when dozens of rows are read at the same moment.
  const rows: Awaited<ReturnType<RowStore["get"]>>[] = [];
  for (let from = 0; from < record.parts; from += PARTS_AT_ONCE) {
    const length = Math.min(PARTS_AT_ONCE, record.parts - from);
    const some = Array.from({ length }, (_, at) =>
      store.get("settings", settingsId(`release:${pin.set}:${pin.release}:${from + at}`)),
    );
    rows.push(...(await Promise.all(some)));
  }
  if (rows.some((row) => !row)) {
    throw new AppError("not_found", "The content release is incomplete", "content_missing");
  }
  const json = rows.map((row) => String(row!.valueJson)).join("");
  if (digest(json) !== pin.checksum) throw corrupt("The content release was changed");
  // The right checksum proves the same bytes, not that they are acceptable. One order needs the
  // same release several times, so these same bytes are not taken apart again.
  if (lastParsed?.checksum !== pin.checksum) {
    lastParsed = { checksum: pin.checksum, content: parseContentRelease(JSON.parse(json)) };
  }
  return lastParsed.content;
}
let lastParsed: { readonly checksum: string; readonly content: ContentRelease } | undefined;

/** `contentRef` of every withdrawn version. Read just before each use, never remembered. */
export async function readWithdrawnContent(
  store: RowStore,
  set: string,
): Promise<ReadonlySet<string>> {
  const filters = [
    { field: "ruleSetKey", op: "eq" as const, value: requireSet(set) },
    { field: "status", op: "eq" as const, value: "withdrawn" },
  ];
  const [rules, texts] = await Promise.all([
    listAll(store, "interpretation_rules", filters),
    listAll(store, "knowledge_library", filters),
  ]);
  return new Set([
    ...rules.map((row) => contentRef(String(row.defKey), "-", Number(row.version))),
    ...texts.map((row) =>
      contentRef(String(row.defKey), row.languageCode as ContentLanguage, Number(row.version)),
    ),
  ]);
}

const refOf = (item: Pick<ContentItem, "key" | "language" | "version">) =>
  contentRef(item.key, item.language, item.version);

export interface ContentCandidate {
  readonly content: ContentRelease;
  readonly checksum: string;
  readonly expectedActivation: number;
  /** Approved, but something that belongs to it is not. They stay out. */
  readonly waiting: readonly string[];
}

export function createContentRepository(deps: {
  readonly store: RowStore;
  readonly set: string;
  readonly clock?: Clock;
}) {
  const { store } = deps;
  const set = requireSet(deps.set);
  const clock = deps.clock ?? defaultClock;

  const requireActor = (actorId: string) => {
    if (!ACTOR.test(actorId)) throw new AppError("invalid", "actorId is not valid");
  };

  async function listItems(): Promise<ContentItem[]> {
    const filters = [{ field: "ruleSetKey", op: "eq" as const, value: set }];
    const both = await Promise.all(
      (["interpretation_rules", "knowledge_library"] as const).map(async (table) =>
        (await listAll(store, table, filters)).map((row) => toItem(table, row)),
      ),
    );
    return both.flat().sort((a, b) => a.key.localeCompare(b.key) || a.version - b.version);
  }

  /**
   * Adds versions. What is the same as the newest version is left alone, and words that were once
   * withdrawn are left out and named. It cannot approve.
   */
  async function importItems(items: readonly ContentImport[]) {
    const now = clock.nowIso();
    const newest = new Map<string, ContentItem>();
    const gone = new Set<string>();
    const wordsOf = (slot: string, definition: unknown) => `${slot}:${canonicalJson(definition)}`;
    for (const item of await listItems()) {
      const slot = `${item.key}/${item.language}`;
      newest.set(slot, item);
      if (item.status === "withdrawn") gone.add(wordsOf(slot, item.definition));
    }
    const added: string[] = [];
    const withdrawn: string[] = [];
    let unchanged = 0;
    const operations: RowOperation[] = [];
    const seen = new Set<string>();
    for (const item of items) {
      const language = item.kind === "rule" ? "-" : item.language;
      const slot = `${item.key}/${language}`;
      if (seen.has(slot)) throw new AppError("invalid", "The same content twice in one import");
      seen.add(slot);
      const content: ContentDefinition =
        item.kind === "rule"
          ? { kind: "rule", definition: parseRule(item.definition, item.key) }
          : { kind: "text", definition: parseText(item.key, item.definition, item.key) };
      if (content.kind === "text" && content.definition.language !== language) {
        throw new AppError("invalid", "The text has another language");
      }
      const check = item.check === undefined ? null : parseCheckRecord(item.check);
      if (gone.has(wordsOf(slot, content.definition))) {
        withdrawn.push(slot);
        continue;
      }
      const last = newest.get(slot);
      if (last && canonicalJson(last.definition) === canonicalJson(content.definition)) {
        if (last.status !== "draft" || !check) {
          unchanged += 1;
          continue;
        }
      }
      const version = (last?.version ?? 0) + 1;
      const id = itemId(set, item.kind, item.key, language, version);
      added.push(id);
      operations.push({
        kind: "create",
        table: tableOf(item.kind),
        rowId: id,
        data: {
          defKey: item.key,
          version,
          status: check ? "ai_checked" : "draft",
          definitionJson: canonicalJson(content.definition),
          checksum:
            content.kind === "rule"
              ? ruleChecksum(item.key, version, content.definition)
              : textChecksum(item.key, language as ContentLanguage, version, content.definition),
          authorId: "ai",
          rev: 0,
          ruleSetKey: set,
          ...(check ? { checkJson: canonicalJson(check), checkedAt: now } : {}),
          ...(content.kind === "rule"
            ? { priority: content.definition.priority }
            : { languageCode: language, kind: content.definition.kind }),
        },
      });
    }
    // Several transactions, each whole. A repeated import adds only what is missing.
    for (let at = 0; at < operations.length; at += MAX_CONTENT_CHANGES) {
      await createAll(operations.slice(at, at + MAX_CONTENT_CHANGES));
    }
    return { added, unchanged, withdrawn };
  }

  /** One transaction. After a lost answer, one of its rows tells whether all of them are there. */
  async function createAll(operations: readonly RowOperation[]): Promise<void> {
    for (let attempt = 1; ; attempt += 1) {
      try {
        return await store.commit(operations);
      } catch (error) {
        if (!isStoreError(error)) throw error;
        if (error.code !== "conflict" && error.code !== "unknown_outcome") throw error;
        // A conflict on the first try is somebody else's import. Later it can be our own.
        const [first] = operations as [RowOperation & { kind: "create" }];
        const mine = error.code === "unknown_outcome" || attempt > 1;
        const saved = mine ? await store.get(first.table, first.rowId) : null;
        if (saved?.checksum === first.data.checksum) return;
        if (error.code === "conflict") throw stale();
        if (attempt >= MAX_ATTEMPTS) throw error;
      }
    }
  }

  /**
   * In the order asked for, with at most one request for each table: Appwrite drops connections
   * when up to 45 rows are read one by one at the same moment.
   */
  async function getItems(ids: readonly string[]): Promise<ContentItem[]> {
    const found = new Map<string, ContentItem>();
    if (ids.length > 100 || !ids.every((id) => /^(irl|knl)_[0-9a-f]{32}$/.test(id))) {
      throw new AppError("not_found", "Content does not exist");
    }
    for (const table of ["interpretation_rules", "knowledge_library"] as const) {
      const prefix = table === "interpretation_rules" ? "irl_" : "knl_";
      const wanted = ids.filter((id) => id.startsWith(prefix));
      if (wanted.length === 0) continue;
      const filters = [
        { field: "ruleSetKey", op: "eq" as const, value: set },
        { field: "$id", op: "in" as const, value: wanted },
      ];
      for (const row of await store.list(table, { filters, limit: 100 })) {
        found.set(row.$id, toItem(table, row));
      }
    }
    return ids.map((id) => {
      const item = found.get(id);
      if (!item) throw new AppError("not_found", "Content does not exist");
      return item;
    });
  }
  const getItem = async (id: string) => (await getItems([id]))[0]!;

  /** Changes all of them or none. A guard row makes two writers from one `rev` conflict. */
  async function change(
    wanted: readonly { readonly item: ContentItem; readonly data: RowData }[],
  ): Promise<void> {
    const operations = wanted.flatMap(({ item, data }): RowOperation[] => {
      const rev = item.rev + 1;
      const table = tableOf(item.kind);
      return [
        settingsRow(
          settingsId(`guard:${item.id}:${rev}`),
          item.id,
          GUARD_KEY,
          rev,
          canonicalJson({ table }),
        ),
        { kind: "update", table, rowId: item.id, data: { ...data, rev } },
      ];
    });
    try {
      await store.commit(operations);
    } catch (error) {
      if (!isStoreError(error)) throw error;
      if (error.code === "conflict") throw stale();
      if (error.code !== "unknown_outcome") throw error;
      const after = await getItems(wanted.map(({ item }) => item.id));
      const isDone = wanted.every(
        ({ item, data }, at) =>
          after[at]!.rev === item.rev + 1 &&
          // Another person's change at the same moment has the same `rev`, but not the same rest.
          Object.entries(data).every(
            ([field, value]) =>
              field === "withdrawnBy" ||
              ((after[at] as unknown as RowData)[field] ?? null) === (value ?? null),
          ),
      );
      if (!isDone) throw error;
    }
  }

  async function current(input: { id: string; expectedRev: number }): Promise<ContentItem> {
    const item = await getItem(input.id);
    if (item.rev !== input.expectedRev) throw stale();
    return item;
  }

  /** The person approves exactly these words: the checksum is part of what they send. */
  async function approve(input: {
    readonly items: readonly {
      readonly id: string;
      readonly expectedRev: number;
      readonly checksum: string;
    }[];
    readonly actorId: string;
  }): Promise<void> {
    requireActor(input.actorId);
    const { length } = input.items;
    if (length < 1 || length > MAX_CONTENT_CHANGES) throw new AppError("limit", "Too many at once");
    if (new Set(input.items.map((i) => i.id)).size !== length) {
      throw new AppError("invalid", "The same content twice");
    }
    const items = await getItems(input.items.map(({ id }) => id));
    input.items.forEach((wanted, at) => {
      const { rev, checksum, status, check, isUsable } = items[at]!;
      if (rev !== wanted.expectedRev || checksum !== wanted.checksum) throw stale();
      if (status !== "ai_checked" || !check || !isUsable) {
        throw new AppError("invalid_transition", `Content is ${status}, not ai_checked`);
      }
    });
    const approved = { approvedBy: input.actorId, approvedAt: clock.nowIso(), ownerNote: null };
    await change(items.map((item) => ({ item, data: { status: "approved", ...approved } })));
  }

  /** It stays as it is, with a note, until a new version comes. */
  async function sendBack(input: { id: string; expectedRev: number; note: string }): Promise<void> {
    const note = parseOwnerNote(input.note);
    const item = await current(input);
    if (item.status !== "ai_checked") {
      throw new AppError("invalid_transition", `Content is ${item.status}, not ai_checked`);
    }
    await change([{ item, data: { ownerNote: note } }]);
  }

  /** From now on nobody uses it, also not an order that waits. It cannot be undone. */
  async function withdraw(input: {
    readonly id: string;
    readonly expectedRev: number;
    readonly reason: WithdrawReason;
    readonly actorId: string;
  }): Promise<void> {
    requireActor(input.actorId);
    if (!WITHDRAW_REASONS.includes(input.reason)) throw new AppError("invalid", "Unknown reason");
    const item = await current(input);
    if (item.status === "withdrawn") throw new AppError("invalid_transition", "Already withdrawn");
    const { actorId: withdrawnBy, reason: withdrawReason } = input;
    const withdrawnAt = clock.nowIso();
    await change([
      { item, data: { status: "withdrawn", withdrawnBy, withdrawnAt, withdrawReason } },
    ]);
  }

  /** The newest approved version of everything. A withdrawn one never brings an older one back. */
  async function compile() {
    const latest = new Map<string, ContentItem>();
    for (const item of await listItems()) {
      if (item.status !== "approved" && item.status !== "withdrawn") continue;
      const slot = `${item.key}/${item.language}`;
      if ((latest.get(slot)?.version ?? 0) < item.version) latest.set(slot, item);
    }
    const approved = [...latest.values()].filter((item) => item.status === "approved");
    const usable = approved.filter((item) => item.isUsable);
    const texts = usable.flatMap((item): ReleasedText[] =>
      item.kind === "text"
        ? [
            {
              key: item.key,
              language: item.language as ContentLanguage,
              version: item.version,
              checksum: item.checksum,
              definition: item.definition,
            },
          ]
        : [],
    );
    const isComplete = (key: string) =>
      CONTENT_LANGUAGES.every((language) =>
        texts.some((text) => text.key === key && text.language === language),
      );
    const waiting = approved.filter((item) => !item.isUsable).map((item) => item.key);
    const rules = usable.flatMap((item): ReleasedRule[] => {
      if (item.kind !== "rule") return [];
      if (!isComplete(item.definition.text)) {
        waiting.push(item.key);
        return [];
      }
      const { key, version, checksum, definition } = item;
      return [{ key, version, checksum, definition }];
    });
    const used = new Set(rules.map((rule) => rule.definition.text));
    const kept = texts.filter((text) => {
      const fits =
        isComplete(text.key) && (text.definition.kind !== "interpretation" || used.has(text.key));
      if (!fits) waiting.push(text.key);
      return fits;
    });
    const byKey = (a: { key: string }, b: { key: string }) => a.key.localeCompare(b.key);
    const content = parseContentRelease({
      schema: 1,
      mark: "test",
      rules: rules.sort(byKey),
      texts: kept.sort((a, b) => byKey(a, b) || a.language.localeCompare(b.language)),
    });
    const json = canonicalJson(content);
    const parts = splitParts(json);
    if (parts.length > MAX_PARTS) throw new AppError("limit", "The release is too large");
    return { content, parts, checksum: digest(json), waiting: [...new Set(waiting)].sort() };
  }

  async function preview(): Promise<ContentCandidate> {
    // Read first, so that a publication in between makes this one out of date.
    const head = await readContentHead(store, set);
    const { content, checksum, waiting } = await compile();
    return { content, checksum, waiting, expectedActivation: head?.activation ?? 0 };
  }

  const requestId = (idempotencyKey: string) => settingsId(`request:${set}:${idempotencyKey}`);

  async function replayOf(idempotencyKey: string, requestHash: string) {
    const row = await store.get("settings", requestId(idempotencyKey));
    if (!row) return null;
    const saved = JSON.parse(String(row.valueJson)) as { requestHash: string; activation: number };
    if (saved.requestHash !== requestHash) {
      throw new AppError("idempotency_mismatch", "Idempotency key reused with a different request");
    }
    return readActivation(store, set, saved.activation);
  }

  /** Adds activation N+1. Its ID is the same for everybody, so of two at once only one is saved. */
  async function activate(
    request: Readonly<Record<string, unknown>>,
    approval: ContentApproval,
    build: (next: number) => Promise<{
      readonly record: Pick<
        ContentActivation,
        "kind" | "releaseNumber" | "releaseChecksum" | "parts"
      >;
      readonly writes: readonly RowOperation[];
    }>,
  ): Promise<ContentActivation> {
    requireActor(approval.actorId);
    const { idempotencyKey, expectedActivation, actorId } = approval;
    if (idempotencyKey.length < 16) {
      throw new AppError("invalid", "idempotencyKey must be at least 16 characters");
    }
    const requestHash = digestCanonical({
      ...request,
      expectedActivation,
      actorId,
      approvedChecksum: approval.approvedChecksum,
    });
    const earlier = await replayOf(idempotencyKey, requestHash);
    if (earlier) return earlier;
    const head = await readContentHead(store, set);
    if ((head?.activation ?? 0) !== expectedActivation) throw stale();
    const activation = expectedActivation + 1;
    const { record, writes } = await build(activation);
    if (record.releaseChecksum !== approval.approvedChecksum) throw stale();
    const full: ContentActivation = { ...record, activation, actorId, at: clock.nowIso() };
    const operations = [
      ...writes,
      settingsRow(
        activationId(set, activation),
        set,
        CONTENT_ACTIVATION_KEY,
        activation,
        canonicalJson(full),
      ),
      settingsRow(
        requestId(idempotencyKey),
        digest(`${set}:${idempotencyKey}`).slice(0, 32),
        REQUEST_KEY,
        1,
        canonicalJson({ requestHash, activation }),
      ),
    ];
    for (let attempt = 1; ; attempt += 1) {
      try {
        await store.commit(operations);
        return full;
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

  const publish = (approval: ContentApproval) =>
    activate({ op: "publish", set }, approval, async (next) => {
      const { parts, checksum } = await compile();
      return {
        record: {
          kind: "publish",
          releaseNumber: next,
          releaseChecksum: checksum,
          parts: parts.length,
        },
        writes: parts.map((part, at) =>
          settingsRow(
            settingsId(`release:${set}:${next}:${at}`),
            set,
            RELEASE_KEY,
            next * PART_STRIDE + at,
            part,
            "string",
          ),
        ),
      };
    });

  /** An earlier release may come back, unless something in it was withdrawn since. */
  async function rollbackTarget(toRelease: number) {
    const record = await readActivation(store, set, toRelease);
    if (!record || record.kind !== "publish") {
      throw new AppError("not_found", "The content release does not exist");
    }
    const { releaseChecksum: checksum, parts } = record;
    const [content, withdrawn] = await Promise.all([
      loadContentRelease(store, { set, release: toRelease, checksum }),
      readWithdrawnContent(store, set),
    ]);
    const isGone =
      content.rules.some((rule) => withdrawn.has(refOf({ ...rule, language: "-" }))) ||
      content.texts.some((text) => withdrawn.has(refOf(text)));
    if (isGone) throw new AppError("invalid_transition", "The release holds withdrawn content");
    return { content, checksum, parts };
  }

  async function previewRollback(toRelease: number): Promise<ContentCandidate> {
    const head = await readContentHead(store, set);
    const { content, checksum } = await rollbackTarget(toRelease);
    return { content, checksum, waiting: [], expectedActivation: head?.activation ?? 0 };
  }

  const rollback = (approval: ContentApproval & { readonly toRelease: number }) =>
    activate({ op: "rollback", set, toRelease: approval.toRelease }, approval, async (next) => {
      if (approval.toRelease >= next) throw new AppError("not_found", "No such earlier release");
      const { checksum, parts } = await rollbackTarget(approval.toRelease);
      return {
        record: {
          kind: "rollback",
          releaseNumber: approval.toRelease,
          releaseChecksum: checksum,
          parts,
        },
        writes: [],
      };
    });

  /** Newest first. */
  async function history(limit = 25): Promise<ContentActivation[]> {
    const rows = await store.list("settings", {
      filters: [
        { field: "scope", op: "eq", value: "global" },
        { field: "scopeId", op: "eq", value: set },
        { field: "settingKey", op: "eq", value: CONTENT_ACTIVATION_KEY },
      ],
      orderBy: { field: "version", direction: "desc" },
      limit,
    });
    return rows.map((row) => toActivation(set, row));
  }

  return {
    listItems,
    getItem,
    importItems,
    approve,
    sendBack,
    withdraw,
    preview,
    publish,
    previewRollback,
    rollback,
    history,
  };
}
export type ContentRepository = ReturnType<typeof createContentRepository>;
