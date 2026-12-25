/**
 * The approved list of docs/phase-10/implementation-plan.md section 18: 55 places, each for one
 * request. The numbers are fixed here, so no run and no two runs together can pass them.
 */
import type { ContentLanguage, ReportChapter } from "@arthaveda/core";
import {
  FREE_MODELS,
  MOST_REQUESTS,
  checkChapter,
  readChapter,
  readFindings,
  readHello,
  type AiProvider,
  type AiRequest,
  type FreeModel,
  type Library,
  type Planted,
  type Prompts,
  type Task,
} from "@arthaveda/writing";

export const STEPS = ["L1", "L2", "L3", "L4", "L5"] as const;
/** L6 belongs to the second set: corrected texts are read once more. */
export type Step = (typeof STEPS)[number] | "L6";
const MODELS = Object.keys(FREE_MODELS) as FreeModel[];
/** The smaller Google model is asked for samples only. */
const READERS: readonly FreeModel[] = ["gemini-helium", "openai/gpt-oss-120b"];
/** Its first request failed three times. It is never asked again, and Helium has its tasks. */
const CLOSED: FreeModel = "gemini-3.8-flash";

const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, at) => from + at);
/** Every place belongs to one model, the three used ones of 3.8 Flash too. First the lines in their order, then the reserve. */
const PLACES: Readonly<Record<FreeModel, readonly number[]>> = {
  "gemini-3.8-flash": [1, 20, 21],
  "gemini-helium": [...range(2, 19), 22, 32, 33, 53],
  "gemini-3.5-flash-lite": range(23, 31),
  "openai/gpt-oss-120b": [...range(34, 52), 54, 55],
};

export interface Sample {
  readonly birth: string;
  readonly chapter: ReportChapter;
  readonly keys: readonly string[];
}
/** What the engine of Phase 10 said for these made-up births. The second set changed it since. */
export const SAMPLES: readonly Sample[] = [
  {
    birth: "R7",
    chapter: "wealth_combinations",
    keys: ["dhan.eleventh_in_second", "dhan.durudhura", "dhan.second_lord_placed"],
  },
  {
    birth: "R9",
    chapter: "wealth_combinations",
    keys: ["dhan.vasumat", "dhan.eleventh_lord_placed", "dhan.second_lord_placed"],
  },
  { birth: "R4", chapter: "keeping_money", keys: ["keep.points", "keep.twelfth_in_eleventh"] },
];
const REPEATED = SAMPLES[1]!;
const TEXTS_IN_A_GROUP = 7;

export interface PlantedFile {
  readonly schema: 1;
  readonly groups: readonly (readonly string[])[];
  readonly mistakes: readonly Planted[];
}

export interface Line {
  /** Its place, whether it is ever asked or not. */
  readonly no: number;
  readonly id: string;
  readonly step: Step;
  readonly provider: AiProvider;
  readonly model: FreeModel;
  readonly task: Task;
  readonly language: ContentLanguage | null;
  readonly about: string;
  readonly request: AiRequest;
  /** Null when the form of the answer is wrong. Otherwise what we make of it. */
  readonly read: (raw: string) => unknown;
}
export interface ApprovedList {
  readonly lines: readonly Line[];
  /** Places without a line of their own, for a second try. */
  readonly reserve: Readonly<Record<FreeModel, readonly number[]>>;
}

type Draft = Omit<Line, "no" | "provider">;

export function approvedList(
  prompts: Prompts,
  library: Library,
  allKeys: readonly string[],
  planted: PlantedFile,
): ApprovedList {
  const chapterLine = (model: FreeModel, sample: Sample, language: ContentLanguage, step: Step) => {
    const { request, given } = prompts.chapter({ model, language, ...sample });
    return {
      id: `${step} ${sample.birth} ${sample.chapter} ${language} ${model}`,
      step,
      model,
      task: "chapter" as const,
      language,
      about: `${sample.birth} ${sample.chapter}`,
      request,
      read: (raw: string) =>
        readChapter(raw, language) === null
          ? null
          : {
              sentences: readChapter(raw, language),
              verdict: checkChapter(raw, given, language, library.words),
            },
    };
  };
  const readingLine = (model: FreeModel, keys: readonly string[], step: Step, at: number) => {
    const { request, given } = prompts.secondReading({
      model,
      keys,
      isPlanted: step === "L4",
    });
    return {
      id: `${step} group ${at + 1} ${model}`,
      step,
      model,
      task: "second_reading" as const,
      language: null,
      about: `group ${at + 1}`,
      request,
      read: (raw: string) => readFindings(raw, given),
    };
  };
  const groups: string[][] = [];
  for (let at = 0; at < allKeys.length; at += TEXTS_IN_A_GROUP) {
    groups.push(allKeys.slice(at, at + TEXTS_IN_A_GROUP));
  }
  const languages = ["en", "hi"] as const;
  const draftsOf = (model: FreeModel): Draft[] => [
    {
      id: `L1 ${model}`,
      step: "L1",
      model,
      task: "hello",
      language: null,
      about: "one general sentence",
      request: prompts.hello(model),
      read: (raw) => (readHello(raw) ? true : null),
    },
    ...SAMPLES.flatMap((s) => languages.map((l) => chapterLine(model, s, l, "L2"))),
    ...languages.map((l) => chapterLine(model, REPEATED, l, "L3")),
    ...(READERS.includes(model)
      ? [
          ...planted.groups.map((keys, at) => readingLine(model, keys, "L4", at)),
          ...groups.map((keys, at) => readingLine(model, keys, "L5", at)),
        ]
      : []),
  ];

  const lines: Line[] = [];
  const reserve = {} as Record<FreeModel, readonly number[]>;
  for (const model of MODELS) {
    const drafts = model === CLOSED ? [] : draftsOf(model);
    const places = PLACES[model];
    if (drafts.length > places.length || places.length !== MOST_REQUESTS[model]) {
      throw new Error("More lines than approved places");
    }
    lines.push(...drafts.map((d, at) => ({ ...d, no: places[at]!, provider: FREE_MODELS[model] })));
    reserve[model] = places.slice(drafts.length);
  }
  return { lines, reserve };
}

/** How many planted mistakes a reading found, and what it reported besides. */
export function scoreReading(
  findings: readonly { readonly key: string; readonly english: string; readonly hindi: string }[],
  mistakes: readonly Planted[],
  textOf: (key: string, language: ContentLanguage) => string,
): { readonly found: readonly string[]; readonly others: number } {
  const touches = (finding: (typeof findings)[number], { key, language, from, to }: Planted) => {
    if (finding.key !== key) return false;
    const changed = textOf(key, language).replace(from, () => to);
    const quote = language === "en" ? finding.english : finding.hindi;
    const at = quote === "" ? -1 : changed.indexOf(quote);
    const start = changed.indexOf(to);
    // The other side may be quoted alone when something was taken away.
    const other = language === "en" ? finding.hindi : finding.english;
    return at < 0 ? other !== "" : at < start + to.length && at + quote.length > start;
  };
  const found = mistakes.filter((m) => findings.some((f) => touches(f, m))).map((m) => m.key);
  const others = findings.filter((f) => !mistakes.some((m) => touches(f, m))).length;
  return { found, others };
}
