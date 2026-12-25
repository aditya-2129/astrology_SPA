/** The first content in a memory store, approved and published by a made-up person. */
import {
  CHECK_POINTS,
  CONTENT_LANGUAGES,
  canonicalJson,
  createFixedClock,
  digest,
  digestCanonical,
  textChecksum,
  type ContentRelease,
  type TextDefinition,
} from "@arthaveda/core";
import {
  type ContentPin,
  createContentRepository,
  scopedStore,
  type ContentImport,
  type ContentItem,
  type ContentRepository,
  type RowStore,
} from "@arthaveda/database";
import { readContent } from "../unit/content-fixture.ts";

export const SET = "test-set";
export const OWNER = "made-up-owner";
export const CONTENT_NOW = "2026-12-25T12:00:00.000Z";
export const CHECK = {
  schema: 1,
  by: "ai",
  checkedOn: "2026-12-25",
  passed: [...CHECK_POINTS],
  note: "Checked by a second AI.",
  share: 8,
};

export function firstContent(check: unknown = CHECK): ContentImport[] {
  const more = check === null ? {} : { check };
  return [
    ...Object.entries(readContent("rules.json")).map(([key, definition]): ContentImport => ({
      kind: "rule",
      key,
      definition,
      ...more,
    })),
    ...CONTENT_LANGUAGES.flatMap((language) =>
      Object.entries(readContent(`texts.${language}.json`)).map(
        ([key, definition]): ContentImport => ({
          kind: "text",
          key,
          language,
          definition,
          ...more,
        }),
      ),
    ),
  ];
}

export function contentOf(store: RowStore, set: string = SET) {
  const clock = createFixedClock(CONTENT_NOW);
  return {
    importer: createContentRepository({ store: scopedStore(store, "content_import"), set, clock }),
    owner: createContentRepository({ store: scopedStore(store, "content_admin"), set, clock }),
    reader: scopedStore(store, "content_reader"),
  };
}

export const wantedOf = (items: readonly ContentItem[]) =>
  items.map(({ id, rev, checksum }) => ({ id, expectedRev: rev, checksum }));

export async function approveAll(owner: ContentRepository): Promise<void> {
  const waiting = (await owner.listItems()).filter((item) => item.status === "ai_checked");
  for (let at = 0; at < waiting.length; at += 40) {
    await owner.approve({ items: wantedOf(waiting.slice(at, at + 40)), actorId: OWNER });
  }
}

let requests = 0;
export const nextRequest = () => `content-request-${String((requests += 1)).padStart(6, "0")}`;

export async function publishNow(owner: ContentRepository, idempotencyKey = nextRequest()) {
  const { expectedActivation, checksum } = await owner.preview();
  return owner.publish({
    expectedActivation,
    approvedChecksum: checksum,
    idempotencyKey,
    actorId: OWNER,
  });
}

/** Imported, approved and published as release 1. */
export async function publishedContent(store: RowStore, set: string = SET) {
  const content = contentOf(store, set);
  await content.importer.importItems(firstContent());
  await approveAll(content.owner);
  const first = await publishNow(content.owner);
  const pin = { set, release: first.releaseNumber, checksum: first.releaseChecksum };
  return { ...content, first, pin };
}

/**
 * As if a text had been approved before today's checks knew that its words are bad: the row, the
 * release and every checksum fit, only the words do not. Gives the pin of that release.
 */
export async function refusedToday(store: RowStore, pin: ContentPin, key: string) {
  const bad = (definition: TextDefinition) => ({ ...definition, text: "You will be rich." });
  const row = (
    await store.list("knowledge_library", {
      limit: 100,
      filters: [
        { field: "ruleSetKey", op: "eq", value: pin.set },
        { field: "defKey", op: "eq", value: key },
      ],
    })
  ).find((r) => r.languageCode === "en")!;
  const definition = bad(JSON.parse(String(row.definitionJson)) as TextDefinition);
  const checksum = textChecksum(key, "en", 1, definition);

  const settings = await store.list("settings", {
    limit: 100,
    filters: [
      { field: "scope", op: "eq", value: "global" },
      { field: "scopeId", op: "eq", value: pin.set },
    ],
  });
  const parts = settings
    .filter((r) => r.settingKey === "content.release")
    .sort((a, b) => Number(a.version) - Number(b.version));
  const release = JSON.parse(parts.map((r) => String(r.valueJson)).join("")) as ContentRelease;
  const json = canonicalJson({
    ...release,
    texts: release.texts.map((t) =>
      t.key === key && t.language === "en" ? { ...t, checksum, definition } : t,
    ),
  });
  const head = settings.find((r) => r.settingKey === "content.activation")!;
  const releaseChecksum = digest(json);
  const valueJson = canonicalJson({ ...JSON.parse(String(head.valueJson)), releaseChecksum });
  const size = String(parts[0]!.valueJson).length;
  await store.commit([
    {
      kind: "update",
      table: "knowledge_library",
      rowId: row.$id,
      data: { definitionJson: canonicalJson(definition), checksum },
    },
    {
      kind: "update",
      table: "settings",
      rowId: head.$id,
      data: { valueJson, checksum: digestCanonical(valueJson) },
    },
    ...parts.map((part, at) => ({
      kind: "update" as const,
      table: "settings" as const,
      rowId: part.$id,
      data: {
        valueJson: json.slice(at * size, at === parts.length - 1 ? undefined : (at + 1) * size),
      },
    })),
  ]);
  return { ...pin, checksum: releaseChecksum };
}
