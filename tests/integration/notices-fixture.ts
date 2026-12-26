/** The two notices, approved and named by the active release. Nobody can order without them. */
import { readFileSync } from "node:fs";
import { NOTICE_KEYS, type NoticeKey, type PageLanguage } from "@arthaveda/core";
import {
  createConfigurationRepository,
  createPagesRepository,
  type PageWords,
  type RowStore,
} from "@arthaveda/database";
import { actorId, publish } from "./config-fixture.ts";

const file = (language: PageLanguage) =>
  JSON.parse(
    readFileSync(new URL(`../../content/site/pages.${language}.json`, import.meta.url), "utf8"),
  ) as Record<string, Record<string, unknown>>;
const WORDS = { en: file("en"), hi: file("hi") };

export async function approvedNotice(
  store: RowStore,
  key: NoticeKey,
  words: PageWords = { en: WORDS.en[key], hi: WORDS.hi[key] },
) {
  const pages = createPagesRepository({ store });
  const { version } = (await pages.createDraft({ key, words, actorId })).en;
  const waiting = await pages.submit({ key, version, expectedRev: 0 });
  await pages.approve({
    key,
    version,
    expectedRev: 1,
    checksums: { en: waiting.en.checksum, hi: waiting.hi.checksum },
    actorId,
  });
  return { key, version };
}

export async function publishNotices(store: RowStore) {
  const pages = [];
  for (const key of NOTICE_KEYS) pages.push(await approvedNotice(store, key));
  await publish(createConfigurationRepository({ store }), { pages });
}
