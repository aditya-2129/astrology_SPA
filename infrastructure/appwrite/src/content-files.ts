/** Reads the rules and texts in `content/` for the import. Only words that were checked count. */
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import {
  AppError,
  CONTENT_LANGUAGES,
  DEFINITION_KINDS,
  digestCanonical,
  isPlainObject,
  type ContentLanguage,
} from "@arthaveda/core";
import type { ContentImport, NewDefinition } from "@arthaveda/database";

export const DHAN_YOG_FILES = resolve(import.meta.dirname, "../../../content/dhan-yog");

function readObject(dir: string, file: string): Record<string, unknown> {
  const value = JSON.parse(readFileSync(join(dir, file), "utf8")) as unknown;
  if (!isPlainObject(value)) throw new AppError("invalid", `${file} is not an object`);
  return value;
}

/** Form, call plan and report as they are written in the repository. Checked when imported. */
export function readDefinitionFile(dir: string = DHAN_YOG_FILES): NewDefinition[] {
  const file = readObject(dir, "definitions.json");
  return DEFINITION_KINDS.map((kind) => ({ ...(file[kind] as Omit<NewDefinition, "kind">), kind }));
}

/** How `checks.json` names one rule, or one text in one language. */
export const checkName = (key: string, language?: ContentLanguage) =>
  language ? `${key}/${language}` : key;

/**
 * `checks.json` holds, for each rule and text, the digest of the words that were checked and the
 * record of the check. After any change of the words the digest no longer fits, so the new words
 * arrive as a draft.
 */
export function readContentFiles(dir: string = DHAN_YOG_FILES): ContentImport[] {
  const checks = readObject(dir, "checks.json");
  const checkOf = (name: string, definition: unknown): { check?: unknown } => {
    const saved = checks[name];
    if (!isPlainObject(saved) || saved.words !== digestCanonical(definition)) return {};
    return { check: saved.check };
  };
  const rules = Object.entries(readObject(dir, "rules.json")).map(
    ([key, definition]): ContentImport => ({
      kind: "rule",
      key,
      definition,
      ...checkOf(checkName(key), definition),
    }),
  );
  const texts = CONTENT_LANGUAGES.flatMap((language) =>
    Object.entries(readObject(dir, `texts.${language}.json`)).map(
      ([key, definition]): ContentImport => ({
        kind: "text",
        key,
        language,
        definition,
        ...checkOf(checkName(key, language), definition),
      }),
    ),
  );
  return [...rules, ...texts];
}
