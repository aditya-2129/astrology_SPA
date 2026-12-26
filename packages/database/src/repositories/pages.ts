/**
 * The words of the public pages. A version holds both languages, so they are written, approved
 * and published together. A draft can change. After it was handed in, its words never change
 * again: another word is another version. Whether visitors see a version is decided only by the
 * active release. See docs/phase-14/implementation-plan.md section 5.
 */
import {
  AppError,
  CONTENT_LANGUAGES,
  canonicalJson,
  claimsIn,
  defaultClock,
  isStoreError,
  pageChecksum,
  pageRowId,
  pageTypeOf,
  parseSitePage,
  structureDifference,
  wordsOf,
  type Clock,
  type PageLanguage,
  type SitePage,
} from "@arthaveda/core";
import type { Row, RowOperation, RowStore } from "../store/port.ts";
import { guardedUpdate, listAll } from "./configuration-rows.ts";

export type PageStatus = "draft" | "in_review" | "published" | "retired";
export interface PageRecord {
  readonly id: string;
  readonly key: string;
  readonly language: PageLanguage;
  readonly version: number;
  /** "published" means: the owner approved the words. Visitors need a release as well. */
  readonly status: PageStatus;
  readonly checksum: string;
  readonly definition: SitePage;
  readonly authorId: string | null;
  readonly updatedAt: string | null;
  readonly rev: number;
}
/** One version in both languages. */
export type PageVersion = Readonly<Record<PageLanguage, PageRecord>>;
export type PageWords = Readonly<Record<PageLanguage, unknown>>;

const ID_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,35}$/;
const corrupt = () => new AppError("invalid", "A page was changed", "page_corrupt");

/** From the saved bytes to every field. A changed row is refused, whoever changed it. */
export function rowToPage(row: Row): PageRecord {
  const [key, version] = [String(row.defKey), Number(row.version)];
  const language = row.languageCode as PageLanguage;
  let definition: SitePage;
  try {
    definition = parseSitePage(key, JSON.parse(String(row.definitionJson)));
  } catch {
    throw corrupt();
  }
  const checksum = pageChecksum(key, language, version, definition);
  if (checksum !== row.checksum || row.$id !== pageRowId(key, language, version)) throw corrupt();
  return {
    id: row.$id,
    key,
    language,
    version,
    status: row.status as PageStatus,
    checksum,
    definition,
    authorId: row.authorId ? String(row.authorId) : null,
    updatedAt: row.$updatedAt ?? null,
    rev: Number(row.rev),
  };
}

/** Exactly the version that a release names, by its ID. There is no search for visitors. */
export async function readReleasedPage(
  store: RowStore,
  page: {
    readonly key: string;
    readonly language: PageLanguage;
    readonly version: number;
    readonly checksum: string;
  },
): Promise<PageRecord> {
  const row = await store.get("page_content", pageRowId(page.key, page.language, page.version));
  if (!row) throw new AppError("not_found", "A page is missing", "page_missing");
  const record = rowToPage(row);
  // A draft can never carry the checksum of a release, but its status is asked as well.
  if (record.checksum !== page.checksum || record.status === "draft") throw corrupt();
  return record;
}

export async function readPageVersion(
  store: RowStore,
  key: string,
  version: number,
): Promise<PageVersion | null> {
  const [en, hi] = await Promise.all(
    CONTENT_LANGUAGES.map((language) =>
      store.get("page_content", pageRowId(key, language, version)),
    ),
  );
  return en && hi ? { en: rowToPage(en), hi: rowToPage(hi) } : null;
}

export function createPagesRepository(deps: { store: RowStore; clock?: Clock }) {
  const { store } = deps;
  const clock = deps.clock ?? defaultClock;

  function checked(key: string, words: PageWords): Readonly<Record<PageLanguage, SitePage>> {
    if (pageTypeOf(key) === null) throw new AppError("not_found", "There is no such page");
    return { en: parseSitePage(key, words.en, "en"), hi: parseSitePage(key, words.hi, "hi") };
  }
  const requireActor = (actorId: string) => {
    if (!ID_PATTERN.test(actorId)) throw new AppError("invalid", "actorId is not valid");
  };

  async function get(key: string, version: number): Promise<PageVersion> {
    const found = await readPageVersion(store, key, version);
    if (!found) throw new AppError("not_found", "This version of the page does not exist");
    return found;
  }

  async function listVersions(key: string): Promise<PageVersion[]> {
    const rows = await listAll(store, "page_content", [{ field: "defKey", op: "eq", value: key }]);
    const byVersion = new Map<number, Partial<Record<PageLanguage, PageRecord>>>();
    for (const page of rows.map(rowToPage)) {
      byVersion.set(page.version, { ...byVersion.get(page.version), [page.language]: page });
    }
    return [...byVersion.values()]
      .filter((v): v is PageVersion => v.en !== undefined && v.hi !== undefined)
      .sort((a, b) => b.en.version - a.en.version);
  }

  /** Commits, and reads back when nobody can say whether it worked. */
  async function save(operations: RowOperation[], isDone: () => Promise<boolean>): Promise<void> {
    try {
      await store.commit(operations);
    } catch (error) {
      if (!isStoreError(error)) throw error;
      if (error.code === "conflict") throw new AppError("stale", "The page has changed");
      if (error.code !== "unknown_outcome" || !(await isDone())) throw error;
    }
  }

  async function createDraft(input: {
    key: string;
    words: PageWords;
    actorId: string;
  }): Promise<PageVersion> {
    requireActor(input.actorId);
    const { key } = input;
    const words = checked(key, input.words);
    const [latest] = await store.list("page_content", {
      filters: [
        { field: "defKey", op: "eq", value: key },
        { field: "languageCode", op: "eq", value: "en" },
      ],
      orderBy: { field: "version", direction: "desc" },
      limit: 1,
    });
    const version = latest ? Number(latest.version) + 1 : 1;
    await save(
      CONTENT_LANGUAGES.map((language) => ({
        kind: "create",
        table: "page_content",
        rowId: pageRowId(key, language, version),
        data: {
          defKey: key,
          version,
          status: "draft",
          definitionJson: canonicalJson(words[language]),
          checksum: pageChecksum(key, language, version, words[language]),
          languageCode: language,
          pageType: pageTypeOf(key)!,
          authorId: input.actorId,
          rev: 0,
        },
      })),
      async () => {
        const saved = await readPageVersion(store, key, version);
        return CONTENT_LANGUAGES.every(
          (l) => saved?.[l].checksum === pageChecksum(key, l, version, words[l]),
        );
      },
    );
    return get(key, version);
  }

  /** Both languages change in one step, or neither does. */
  async function change(
    input: { key: string; version: number; expectedRev: number },
    from: readonly PageStatus[],
    next: (page: PageRecord) => Record<string, string | null>,
    /** Looks at the very words that are then changed. */
    check?: (current: PageVersion) => void,
  ): Promise<PageVersion> {
    const current = await get(input.key, input.version);
    for (const language of CONTENT_LANGUAGES) {
      const page = current[language];
      if (page.rev !== input.expectedRev) throw new AppError("stale", "The page has changed");
      if (!from.includes(page.status)) {
        throw new AppError("invalid_transition", `This version is ${page.status}`);
      }
    }
    check?.(current);
    await save(
      CONTENT_LANGUAGES.flatMap((l) => guardedUpdate("page_content", current[l], next(current[l]))),
      async () => {
        const saved = await get(input.key, input.version);
        return CONTENT_LANGUAGES.every((l) => {
          const wanted = next(current[l]);
          return (
            saved[l].rev === input.expectedRev + 1 &&
            (wanted.status === undefined || saved[l].status === wanted.status) &&
            (wanted.checksum === undefined || saved[l].checksum === wanted.checksum)
          );
        });
      },
    );
    return get(input.key, input.version);
  }

  async function updateDraft(input: {
    key: string;
    version: number;
    expectedRev: number;
    words: PageWords;
    actorId: string;
  }) {
    requireActor(input.actorId);
    const words = checked(input.key, input.words);
    return change(input, ["draft"], ({ language }) => ({
      definitionJson: canonicalJson(words[language]),
      checksum: pageChecksum(input.key, language, input.version, words[language]),
      authorId: input.actorId,
    }));
  }

  /** From here on the words are fixed. Forbidden claims and two different structures stop it. */
  async function submit(input: { key: string; version: number; expectedRev: number }) {
    return change(
      input,
      ["draft"],
      () => ({ status: "in_review" }),
      ({ en, hi }) => {
        const place = structureDifference(en.definition, hi.definition);
        if (place !== null) {
          throw new AppError(
            "invalid",
            `The languages differ at "${place}"`,
            "page_languages_differ",
          );
        }
        for (const { language, definition } of [en, hi]) {
          const claim = wordsOf(definition).find(({ text }) => claimsIn(text).length > 0);
          if (claim) {
            throw new AppError(
              "invalid",
              `Forbidden claim at "${language}.${claim.path}"`,
              "page_claim",
            );
          }
        }
      },
    );
  }

  /** The owner approves exactly the words that were shown: both checksums have to fit. */
  async function approve(input: {
    key: string;
    version: number;
    expectedRev: number;
    checksums: Readonly<Record<PageLanguage, string>>;
    actorId: string;
  }) {
    requireActor(input.actorId);
    const current = await get(input.key, input.version);
    if (CONTENT_LANGUAGES.some((l) => current[l].checksum !== input.checksums[l])) {
      throw new AppError("stale", "The words differ from the ones that were shown");
    }
    const at = clock.nowIso();
    return change(input, ["in_review"], () => ({
      status: "published",
      publishedAt: at,
      publishedBy: input.actorId,
    }));
  }

  /** Takes a version out of the lists. The caller makes sure that no active release names it. */
  async function retire(input: { key: string; version: number; expectedRev: number }) {
    return change(input, ["draft", "in_review", "published"], () => ({ status: "retired" }));
  }

  return { get, listVersions, createDraft, updateDraft, submit, approve, retire };
}
export type PagesRepository = ReturnType<typeof createPagesRepository>;
