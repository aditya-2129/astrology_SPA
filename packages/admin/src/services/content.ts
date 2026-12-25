/**
 * Reading, approving, publishing and withdrawing the rules and texts of the report. Every change
 * has its audit row in the same transaction. Nothing here can change a word.
 * See docs/phase-09/implementation-plan.md sections 8 and 15.
 */
import {
  NEEDED_TEXTS,
  RULE_CHAPTERS,
  WITHDRAW_REASONS,
  contentProblem,
  contentRef,
  describeCondition,
  digestCanonical,
  isAppError,
  textsNeededBy,
  type AuditAction,
  type AuditDetail,
  type ContentRelease,
  type RuleDefinition,
  type WithdrawReason,
} from "@arthaveda/core";
import {
  CONTENT_ACTIVATION_KEY,
  DHAN_YOG_CONTENT,
  auditedStore,
  countOrdersUsing,
  createContentRepository,
  loadContentRelease,
  newestReport,
  readContentHead,
  scopedStore,
  type AuditRecord,
  type ContentActivation,
  type ContentItem,
  type ContentRepository,
  type RowOperation,
} from "@arthaveda/database";
import {
  MAX_APPROVALS,
  type ContentCard,
  type ContentOverview,
  type ContentPreview,
  type ContentReleaseEntry,
  type ContentVersion,
} from "../contract.ts";
import { AdminError } from "../errors.ts";
import type { AdminActor, AdminRequest } from "../guard.ts";
import { ANY_TEXT, CHECKSUM, IDEMPOTENCY_KEY, ROW_ID, fields, integer, text } from "../input.ts";
import type { AdminRuntime } from "../runtime.ts";
import { memberNames } from "./configuration.ts";

const contentStore = (runtime: AdminRuntime) => scopedStore(runtime.store, "content_admin");

/** The report whose texts are shown here. A second product will need a choice on the page. */
const REPORT = "dhan_yog";
/** Its set of texts and those it cannot be without. Before its first definition: our own files. */
async function reportTexts(runtime: AdminRuntime) {
  const report = await newestReport(scopedStore(runtime.store, "definition_reader"), REPORT);
  if (!report) return { set: DHAN_YOG_CONTENT, needed: NEEDED_TEXTS };
  return { set: report.definition.contentSet, needed: textsNeededBy(report.definition) };
}

export async function contentOf(runtime: AdminRuntime): Promise<ContentRepository> {
  const { set } = await reportTexts(runtime);
  return createContentRepository({ store: contentStore(runtime), set, clock: runtime.clock });
}

/** Runs one change with its audit row. A repeated submission returns the earlier record. */
async function audited<T>(
  request: AdminRequest,
  actor: AdminActor,
  input: {
    readonly action: AuditAction;
    readonly idempotencyKey: string;
    readonly asked: unknown;
    readonly describe: (operations: readonly RowOperation[]) => {
      readonly resourceType: string;
      readonly resourceId: string;
      readonly detail: AuditDetail;
    };
  },
  change: (content: ContentRepository) => Promise<T>,
) {
  const { clock } = request.runtime;
  const wrapped = auditedStore(
    contentStore(request.runtime),
    {
      actorType: "admin",
      actorId: actor.userId,
      actionCode: input.action,
      requestId: request.requestId,
      idempotencyKey: input.idempotencyKey,
      requestHash: digestCanonical({ action: input.action, asked: input.asked }),
      describe: input.describe,
    },
    { clock },
  );
  const { set } = await reportTexts(request.runtime);
  const content = createContentRepository({ store: wrapped.store, set, clock });
  return wrapped.run(() => change(content));
}

const refsOf = (release: ContentRelease) => [
  ...release.rules.map((rule) => ({ ...rule, language: "-" as const })),
  ...release.texts,
];

/** A release that cannot be used must not close the screen that replaces it. */
async function liveContent(runtime: AdminRuntime) {
  const store = contentStore(runtime);
  const { set } = await reportTexts(runtime);
  const head = await readContentHead(store, set);
  if (!head) return { head, release: null, isBroken: false };
  try {
    const release = await loadContentRelease(store, {
      set,
      release: head.releaseNumber,
      checksum: head.releaseChecksum,
    });
    return { head, release, isBroken: false };
  } catch (error) {
    if (!isAppError(error)) throw error;
    return { head, release: null, isBroken: true };
  }
}

const STANCE_WORDS = { helps: "a good sign", limits: "a difficult sign", neutral: "neither" };
/** What else a rule decides. All of it is under the checksum that the person approves. */
function factsOf(rule: RuleDefinition): string[] {
  return [
    `Counts as ${STANCE_WORDS[rule.stance]} for ${rule.topic}, about ${rule.about.replaceAll("_", " ")}`,
    rule.onBorder === "with_note" ? "On a border: shown with a note" : "On a border: left out",
    `Place in its chapter: ${rule.priority}`,
    ...(rule.replaces.length ? [`Takes the place of: ${rule.replaces.join(", ")}`] : []),
    ...(rule.together.length ? [`May stand together with: ${rule.together.join(", ")}`] : []),
  ];
}

/** Words of an older format may not have the shape we expect today. */
function shownOr<T>(show: () => T, otherwise: T): T {
  try {
    return show();
  } catch {
    return otherwise;
  }
}

function versionView(item: ContentItem, isLive: boolean): ContentVersion {
  const { id, version, status, rev, checksum, check, ownerNote, withdrawReason } = item;
  const { definition, isUsable } = item;
  const isRule = item.kind === "rule";
  const isPractice = "safety" in definition;
  const sources = "sources" in definition ? definition.sources : [];
  return {
    id,
    version,
    status,
    rev,
    checksum,
    isLive,
    lines:
      "when" in definition
        ? shownOr(() => describeCondition(definition.when), [])
        : "text" in definition
          ? [{ level: 0, text: String(definition.text) }]
          : [],
    facts: "when" in definition ? shownOr(() => factsOf(definition), []) : [],
    isUsable,
    words: "words" in definition ? definition.words : null,
    sources: sources.map(({ work, verses }) => ({ work, verses })),
    sourcesDiffer: isRule && "sourcesDiffer" in definition && definition.sourcesDiffer,
    changed: isPractice ? definition.changed : null,
    safety: isPractice ? definition.safety : null,
    check: check && { checkedOn: check.checkedOn, note: check.note, share: check.share },
    ownerNote,
    withdrawReason,
  };
}

/** The chapters of the statements first, then practices and everything around the statements. */
export const CONTENT_GROUPS = [...RULE_CHAPTERS, "practices", "around"] as const;

export async function listContent(request: AdminRequest): Promise<ContentOverview> {
  const { runtime } = request;
  const [items, live, nameOf] = await Promise.all([
    contentOf(runtime).then((content) => content.listItems()),
    liveContent(runtime),
    memberNames(runtime),
  ]);
  const inUse = new Set(
    (live.release ? refsOf(live.release) : []).map((r) => contentRef(r.key, r.language, r.version)),
  );
  const versionsOf = (key: string, language: ContentItem["language"]) =>
    items
      .filter((item) => item.key === key && item.language === language)
      .sort((a, b) => b.version - a.version)
      .map((item) => versionView(item, inUse.has(contentRef(key, language, item.version))));
  const cardOf = (rule: string | null, words: string): ContentCard => ({
    key: rule ?? words,
    rule: rule ? versionsOf(rule, "-") : [],
    en: versionsOf(words, "en"),
    hi: versionsOf(words, "hi"),
  });

  const groups = new Map<string, ContentCard[]>(CONTENT_GROUPS.map((key) => [key, []]));
  const rules = new Map<string, ContentItem & { kind: "rule" }>();
  // Sorted by version, so the newest stays.
  for (const item of items) if (item.kind === "rule") rules.set(item.key, item);
  const ordered = [...rules.values()].sort((a, b) => a.definition.priority - b.definition.priority);
  const shown = new Set<string>();
  for (const { key, definition } of ordered) {
    (groups.get(definition.chapter) ?? groups.get("around")!).push(cardOf(key, definition.text));
    shown.add(definition.text);
  }
  for (const item of items) {
    if (item.kind === "rule" || shown.has(item.key)) continue;
    shown.add(item.key);
    groups
      .get(item.definition.kind === "remedy" ? "practices" : "around")!
      .push(cardOf(null, item.key));
  }
  return {
    activation: live.head?.activation ?? 0,
    releaseNumber: live.head?.releaseNumber ?? null,
    publishedAt: live.head?.at ?? null,
    publishedByName: nameOf(live.head?.actorId),
    isLiveBroken: live.isBroken,
    chapters: [...groups].map(([key, cards]) => ({ key, cards })).filter((g) => g.cards.length > 0),
  };
}

export async function approveContent(request: AdminRequest, body: unknown, actor: AdminActor) {
  const input = fields(body, ["items", "idempotencyKey"]);
  if (!Array.isArray(input.items) || input.items.length < 1)
    throw new AdminError("invalid_request");
  if (input.items.length > MAX_APPROVALS) throw new AdminError("limit");
  const items = input.items.map((one) => {
    const item = fields(one, ["id", "expectedRev", "checksum"]);
    return {
      id: text(item.id, ROW_ID),
      expectedRev: integer(item.expectedRev),
      checksum: text(item.checksum, CHECKSUM),
    };
  });
  const result = await audited(
    request,
    actor,
    {
      action: "content.approved",
      idempotencyKey: text(input.idempotencyKey, IDEMPOTENCY_KEY),
      asked: items,
      describe: () => ({
        resourceType: "content",
        resourceId: items.length === 1 ? items[0]!.id : DHAN_YOG_CONTENT,
        // The checksum says exactly which words were approved.
        detail: {
          items: items.length,
          checksum: digestCanonical(items.map((item) => item.checksum).sort()),
        },
      }),
    },
    (content) => content.approve({ items, actorId: actor.userId }),
  );
  return { approved: items.length, replayed: result.replayed };
}

const describeItem = (item: ContentItem, extra: AuditDetail) => () => ({
  resourceType: "content",
  resourceId: item.id,
  detail: {
    contentKey: item.key,
    version: item.version,
    ...(item.language === "-" ? {} : { language: item.language }),
    ...extra,
  },
});

/** The note stays with the text. The audit log only says that there is one. */
export async function sendBackContent(
  request: AdminRequest,
  body: unknown,
  actor: AdminActor,
  id: string,
) {
  const input = fields(body, ["expectedRev", "note", "idempotencyKey"]);
  const change = {
    id,
    expectedRev: integer(input.expectedRev),
    note: text(input.note, /^[\s\S]{3,500}$/).trim(),
  };
  const item = await (await contentOf(request.runtime)).getItem(id);
  const result = await audited(
    request,
    actor,
    {
      action: "content.sent_back",
      idempotencyKey: text(input.idempotencyKey, IDEMPOTENCY_KEY),
      asked: change,
      describe: describeItem(item, {}),
    },
    (content) => content.sendBack(change),
  );
  return { replayed: result.replayed };
}

/** How many waiting orders would lose this version. Asked just before withdrawing. */
export async function contentUse(request: AdminRequest, id: string) {
  const { runtime } = request;
  const item = await (await contentOf(runtime)).getItem(id);
  const { set, needed } = await reportTexts(runtime);
  const [orders, { release }] = await Promise.all([
    countOrdersUsing(runtime.store, set, item),
    liveContent(runtime),
  ]);
  const ref = contentRef(item.key, item.language, item.version);
  // The same question that an order asks: could a report still be made without it?
  const stopsOrders =
    release !== null &&
    contentProblem(release, new Set([ref]), item.language, needed) === "content_withdrawn";
  return { orders, stopsOrders };
}

export async function withdrawContent(
  request: AdminRequest,
  body: unknown,
  actor: AdminActor,
  id: string,
) {
  const input = fields(body, ["expectedRev", "reason", "idempotencyKey"]);
  const reason = text(input.reason, ANY_TEXT) as WithdrawReason;
  if (!WITHDRAW_REASONS.includes(reason)) throw new AdminError("invalid_request");
  const change = {
    id,
    expectedRev: integer(input.expectedRev),
    reason,
    actorId: actor.userId,
  };
  const item = await (await contentOf(request.runtime)).getItem(id);
  const result = await audited(
    request,
    actor,
    {
      action: "content.withdrawn",
      idempotencyKey: text(input.idempotencyKey, IDEMPOTENCY_KEY),
      asked: change,
      describe: describeItem(item, { reason }),
    },
    (content) => content.withdraw(change),
  );
  return { replayed: result.replayed };
}

export async function previewContent(
  request: AdminRequest,
  body: unknown,
): Promise<ContentPreview> {
  const input = fields(body, [], ["toRelease"]);
  const content = await contentOf(request.runtime);
  // The candidate first: a publication in between then makes it out of date, never wrong.
  const candidate =
    input.toRelease === undefined
      ? await content.preview()
      : await content.previewRollback(integer(input.toRelease));
  const { release } = await liveContent(request.runtime);
  const slot = (r: { key: string; language: string }) =>
    r.language === "-" ? r.key : `${r.key}/${r.language}`;
  const before = new Map((release ? refsOf(release) : []).map((r) => [slot(r), r.checksum]));
  const after = new Map(refsOf(candidate.content).map((r) => [slot(r), r.checksum]));
  return {
    checksum: candidate.checksum,
    expectedActivation: candidate.expectedActivation,
    rules: candidate.content.rules.length,
    texts: candidate.content.texts.length,
    added: [...after.keys()].filter((name) => !before.has(name)),
    changed: [...after]
      .filter(([n, sum]) => before.has(n) && before.get(n) !== sum)
      .map(([n]) => n),
    removed: [...before.keys()].filter((name) => !after.has(name)),
    waiting: candidate.waiting,
  };
}

/** Reads the activation out of the rows about to be saved. */
function describeActivation(operations: readonly RowOperation[]) {
  const row = operations.find(
    (op) => op.kind === "create" && op.data.settingKey === CONTENT_ACTIVATION_KEY,
  );
  if (row?.kind !== "create") throw new AdminError("unavailable");
  const saved = JSON.parse(String(row.data.valueJson)) as ContentActivation;
  return {
    resourceType: "content",
    resourceId: `content-activation-${saved.activation}`,
    detail: {
      activation: saved.activation,
      releaseNumber: saved.releaseNumber,
      checksum: saved.releaseChecksum,
    },
  };
}

const answerOf = (
  result: { replayed: true; record: AuditRecord } | { replayed: false; value: ContentActivation },
) => {
  const from = result.replayed ? result.record.detail : result.value;
  return { activation: Number(from.activation), releaseNumber: Number(from.releaseNumber) };
};

export async function publishContent(request: AdminRequest, body: unknown, actor: AdminActor) {
  const input = fields(body, ["approvedChecksum", "expectedActivation", "idempotencyKey"]);
  const approval = {
    approvedChecksum: text(input.approvedChecksum, CHECKSUM),
    expectedActivation: integer(input.expectedActivation),
    idempotencyKey: text(input.idempotencyKey, IDEMPOTENCY_KEY),
    actorId: actor.userId,
  };
  return answerOf(
    await audited(
      request,
      actor,
      {
        action: "content.published",
        idempotencyKey: approval.idempotencyKey,
        asked: approval,
        describe: describeActivation,
      },
      (content) => content.publish(approval),
    ),
  );
}

export async function rollbackContent(request: AdminRequest, body: unknown, actor: AdminActor) {
  const input = fields(body, [
    "toRelease",
    "approvedChecksum",
    "expectedActivation",
    "idempotencyKey",
  ]);
  const approval = {
    toRelease: integer(input.toRelease),
    approvedChecksum: text(input.approvedChecksum, CHECKSUM),
    expectedActivation: integer(input.expectedActivation),
    idempotencyKey: text(input.idempotencyKey, IDEMPOTENCY_KEY),
    actorId: actor.userId,
  };
  return answerOf(
    await audited(
      request,
      actor,
      {
        action: "content.rolled_back",
        idempotencyKey: approval.idempotencyKey,
        asked: approval,
        describe: describeActivation,
      },
      (content) => content.rollback(approval),
    ),
  );
}

export async function contentReleases(
  request: AdminRequest,
): Promise<{ releases: ContentReleaseEntry[] }> {
  const [releases, nameOf] = await Promise.all([
    contentOf(request.runtime).then((content) => content.history()),
    memberNames(request.runtime),
  ]);
  return {
    releases: releases.map(({ activation, kind, releaseNumber, actorId, at }) => ({
      activation,
      kind,
      releaseNumber,
      actorName: nameOf(actorId),
      at,
    })),
  };
}
