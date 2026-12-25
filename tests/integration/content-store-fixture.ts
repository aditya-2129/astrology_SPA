/** The first content in a memory store, approved and published by a made-up person. */
import { CHECK_POINTS, CONTENT_LANGUAGES, createFixedClock } from "@arthaveda/core";
import {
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
