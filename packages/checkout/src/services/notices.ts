/**
 * The texts that someone agrees to. They are asked for live, never taken from a copy, and only
 * the ones that the active release names count.
 */
import type { NoticeKey, PageLanguage, ShownNotice } from "@arthaveda/core";
import { noticeName } from "@arthaveda/core";
import {
  createConfigurationReader,
  isReleasedNotice,
  releasedNotice,
  scopedStore,
  type RowStore,
} from "@arthaveda/database";

async function published(rows: RowStore) {
  const store = scopedStore(rows, "site_reader");
  const { content } = await createConfigurationReader({ store }).current();
  return { store, content };
}

/** Null: nothing is published, so there is nothing to agree to. */
export async function publishedNotice(
  rows: RowStore,
  key: NoticeKey,
  language: PageLanguage,
): Promise<ShownNotice | null> {
  const { store, content } = await published(rows);
  return releasedNotice(store, content, key, language);
}

/** The notice a page really showed, in its own language. Null: it is not the published one now. */
export async function shownNoticeStillPublished(
  rows: RowStore,
  key: NoticeKey,
  name: string,
): Promise<ShownNotice | null> {
  const { store, content } = await published(rows);
  const language = isReleasedNotice(content, key, name);
  return language && releasedNotice(store, content, key, language);
}

/**
 * For the record of someone who takes an agreement back. That is always possible, also when the
 * website is empty or cannot be read. Version 0 says that no notice was shown.
 */
export async function noticeForWithdrawal(
  rows: RowStore,
  key: NoticeKey,
  language: PageLanguage,
): Promise<Pick<ShownNotice, "version" | "language">> {
  const notice = await publishedNotice(rows, key, language).catch(() => null);
  return notice ?? { version: noticeName(key, language, 0), language };
}
