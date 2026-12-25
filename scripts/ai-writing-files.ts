/** Reads the general texts, prompts, settings and planted mistakes of the workshop from Git. */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { digestCanonical, parseText, type ContentLanguage } from "@arthaveda/core";
import { readContentFiles } from "@arthaveda/infrastructure";
import {
  TASKS,
  WORD_LIST,
  createPrompts,
  parsePromptFile,
  parseSettings,
  type Library,
  type PromptFile,
  type Task,
} from "@arthaveda/writing";
import type { PlantedFile } from "./ai-writing-list.ts";

const FOLDER = resolve(import.meta.dirname, "../content/writing");
const json = (file: string): unknown => JSON.parse(readFileSync(resolve(FOLDER, file), "utf8"));

export function readWorkshop() {
  const texts: Record<string, Record<ContentLanguage, string>> = {};
  const words: Record<ContentLanguage, Record<string, string>> = { en: {}, hi: {} };
  const keys: string[] = [];
  for (const item of readContentFiles()) {
    if (item.kind !== "text") continue;
    const text = parseText(item.key, item.definition, item.key);
    if (!keys.includes(item.key)) keys.push(item.key);
    if (item.key === WORD_LIST && "words" in text) words[item.language] = { ...text.words };
    else
      (texts[item.key] ??= { en: "", hi: "" })[item.language] =
        "words" in text ? Object.values(text.words).join(", ") : text.text;
  }
  const library: Library = { texts, words };
  const settings = parseSettings(json("settings.json"));
  const files = Object.fromEntries(
    TASKS.map((task) => [
      task,
      parsePromptFile(json(`prompts/${task}.v${settings.prompts[task]}.json`)),
    ]),
  ) as Record<Task, PromptFile>;
  const planted = json("planted.json") as PlantedFile;
  // The list of Phase 10 stays as it was approved, whatever texts come later.
  const firstKeys = json("first-set.json") as readonly string[];
  return {
    library,
    keys: firstKeys,
    newKeys: keys.filter((key) => !firstKeys.includes(key)),
    settings,
    files,
    planted,
    prompts: createPrompts(library, files, planted.mistakes),
    checksums: Object.fromEntries(TASKS.map((t) => [t, digestCanonical(files[t])])),
  };
}
