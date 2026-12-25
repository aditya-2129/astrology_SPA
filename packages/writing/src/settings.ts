/** The file may choose and go lower. The highest values stand here, in code. */
import { AppError, isPlainObject } from "@arthaveda/core";
import { AI_PROVIDERS, FREE_MODELS, type AiProvider, type FreeModel } from "./contract.ts";
import { TASKS, type Task } from "./prompt.ts";

/**
 * 55 approved by the owner on 25 December 2026. More needs a new approval. 3.8 Flash never
 * answered. On the owner's wish Helium got its 22, taken from what the others had left.
 */
export const MOST_REQUESTS: Readonly<Record<FreeModel, number>> = {
  "gemini-3.8-flash": 3,
  "gemini-helium": 22,
  "gemini-3.5-flash-lite": 9,
  "openai/gpt-oss-120b": 21,
};
export const MOST_REQUESTS_IN_ALL = 55;
const MOST_A_MINUTE: Readonly<Record<AiProvider, number>> = { gemini: 5, groq: 1 };
/** Free requests to Helium wait in a queue: even a greeting took 34 seconds. */
const MOST_WAIT_SECONDS = 180;
const MOST_VERSIONS = 99;

export interface WritingSettings {
  readonly schema: 1;
  readonly prompts: Readonly<Record<Task, number>>;
  readonly waitSeconds: number;
  readonly requestsAMinute: Readonly<Record<AiProvider, number>>;
  readonly requestsAtMost: Readonly<Record<FreeModel, number>>;
}

export function parseSettings(value: unknown): WritingSettings {
  const refuse = (): never => {
    throw new AppError(
      "invalid",
      "The settings for AI writing are not allowed",
      "writing_settings",
    );
  };
  const fields = (part: unknown, names: readonly string[]): Record<string, unknown> => {
    if (!isPlainObject(part)) return refuse();
    const isExact =
      Object.keys(part).length === names.length && names.every((n) => Object.hasOwn(part, n));
    return isExact ? part : refuse();
  };
  const numbers = (
    part: unknown,
    names: readonly string[],
    most: (name: string) => number,
    least: number,
  ) => {
    for (const [name, n] of Object.entries(fields(part, names))) {
      if (!Number.isSafeInteger(n) || Number(n) < least || Number(n) > most(name)) refuse();
    }
  };
  const all = fields(value, [
    "schema",
    "prompts",
    "waitSeconds",
    "requestsAMinute",
    "requestsAtMost",
  ]);
  if (all.schema !== 1) refuse();
  numbers(all.prompts, TASKS, () => MOST_VERSIONS, 1);
  numbers({ wait: all.waitSeconds }, ["wait"], () => MOST_WAIT_SECONDS, 1);
  numbers(all.requestsAMinute, AI_PROVIDERS, (name) => MOST_A_MINUTE[name as AiProvider], 1);
  numbers(
    all.requestsAtMost,
    Object.keys(FREE_MODELS),
    (name) => MOST_REQUESTS[name as FreeModel],
    0,
  );
  return value as WritingSettings;
}
