/**
 * What makes a product: which birth details its form asks for, which calls it may buy and which
 * chapters its report has. Closed lists only, no formulas and nothing that runs. A published
 * version never changes. See docs/phase-11/implementation-plan.md section 5.
 */
import { digestCanonical } from "../canonical.ts";
import { AppError } from "../errors.ts";
import { configId, sha256Hex } from "../config/release.ts";
import {
  integer,
  invalid,
  isPlainObject,
  list,
  matching,
  object,
  oneOf,
  type Parser,
} from "../config/validate.ts";
import { RELATIONS, type Relation, type TimePrecision } from "../customers/birth.ts";
import { TIME_MARGINS, type TimeMargin } from "../customers/birth-record.ts";
import { CONTENT_LANGUAGES, type ContentLanguage } from "../content/blocked.ts";
import {
  REPORT_CHAPTERS,
  TOPICS,
  type ReportChapter,
  type RuleDefinition,
  type Topic,
} from "../content/rules.ts";
import { FRAME_KEYS, REPORT_FRAME_KEYS } from "../content/texts.ts";

export const DEFINITION_KINDS = ["form", "plan", "report", "pdf"] as const;
export type DefinitionKind = (typeof DEFINITION_KINDS)[number];

/** The inputs that the code of the order form knows. */
export const FORM_INPUTS = ["birth_date", "birth_time", "birth_place"] as const;
export interface FormDefinitionV1 {
  readonly schema: 1;
  readonly inputs: readonly (typeof FORM_INPUTS)[number][];
  /** `unknown` stays out: the form explains why there is no order without a time. */
  readonly precisions: readonly TimePrecision[];
  readonly margins: readonly TimeMargin[];
}

export const FORM_FIELD_KEYS = [
  "relation",
  "buyer_name",
  "subject_name",
  "phone",
  "birth_date",
  "time_precision",
  "birth_time",
  "time_margin",
  "birth_place",
  "clock",
  "language",
  "delivery_whatsapp",
  "delivery_email",
  "email",
  "profile_saving",
] as const;
export type FormFieldKey = (typeof FORM_FIELD_KEYS)[number];

export const FORM_FIELD_TYPES = [
  "choice",
  "text",
  "phone",
  "date",
  "time",
  "town",
  "checkbox",
  "email",
] as const;
export type FormFieldType = (typeof FORM_FIELD_TYPES)[number];

export const FORM_CONDITIONS = [
  "always",
  "relation_not_self",
  "time_known",
  "time_approximate",
  "clock_ambiguous",
  "email_offered",
  "email_opted_in",
] as const;
export type FormCondition = (typeof FORM_CONDITIONS)[number];

export const FORM_VALIDATIONS = [
  "relation",
  "name",
  "indian_mobile",
  "adult_date",
  "time_precision",
  "birth_time",
  "time_margin",
  "town",
  "clock",
  "language",
  "boolean",
  "email",
] as const;
export type FormValidation = (typeof FORM_VALIDATIONS)[number];

export const FORM_DESTINATIONS = [
  "subject.relation",
  "buyer.name",
  "subject.name",
  "buyer.phone",
  "subject.birthDate",
  "subject.timePrecision",
  "subject.birthTime",
  "subject.marginMinutes",
  "subject.placeId",
  "subject.clock",
  "language",
  "choices.delivery_whatsapp",
  "choices.delivery_email",
  "buyer.email",
  "choices.profile_saving",
] as const;
export type FormDestination = (typeof FORM_DESTINATIONS)[number];

export const KNOWN_TIME_PRECISIONS = ["exact", "approximate"] as const;
export type KnownTimePrecision = (typeof KNOWN_TIME_PRECISIONS)[number];
export const FORM_CLOCK_OPTIONS = ["first", "second", "unknown"] as const;
export type FormClockOption = (typeof FORM_CLOCK_OPTIONS)[number];

export interface FormFieldDefinition {
  readonly key: FormFieldKey;
  readonly type: FormFieldType;
  readonly translationKey: string;
  readonly destination: FormDestination;
  readonly validation: FormValidation;
  readonly required: boolean;
  readonly when: FormCondition;
  readonly dependsOn: readonly FormFieldKey[];
  readonly options?: readonly (string | number)[];
}

export interface FormDefinitionV2 {
  readonly schema: 2;
  readonly fields: readonly FormFieldDefinition[];
}

export type FormDefinition = FormDefinitionV1 | FormDefinitionV2;

export interface FormDisplayModel {
  readonly schema: 1 | 2;
  readonly fields: readonly FormFieldDefinition[];
  readonly precisions: readonly KnownTimePrecision[];
  readonly margins: readonly TimeMargin[];
  readonly relations: readonly Relation[];
  readonly emailEnabled: boolean;
}

export interface FormConditionState {
  readonly relation?: Relation | "";
  readonly timePrecision?: TimePrecision | "";
  readonly emailOffered?: boolean;
  readonly emailOptedIn?: boolean;
  readonly clockAmbiguous?: boolean;
}

interface RegisteredFieldSpec {
  readonly type: FormFieldType;
  readonly translationKey: string;
  readonly destination: FormDestination;
  readonly validation: FormValidation;
  readonly required: boolean;
  readonly permittedConditions: readonly FormCondition[];
  readonly permittedDependsOn: readonly FormFieldKey[];
  readonly defaultWhen: FormCondition;
  readonly allowedOptions?: readonly (string | number)[];
  readonly requiresOptions?: boolean;
}

export const FORM_FIELD_SPECS: Readonly<Record<FormFieldKey, RegisteredFieldSpec>> = {
  relation: {
    type: "choice",
    translationKey: "order.relation",
    destination: "subject.relation",
    validation: "relation",
    required: true,
    permittedConditions: ["always"],
    permittedDependsOn: [],
    defaultWhen: "always",
    allowedOptions: RELATIONS,
    requiresOptions: true,
  },
  buyer_name: {
    type: "text",
    translationKey: "order.buyerName",
    destination: "buyer.name",
    validation: "name",
    required: true,
    permittedConditions: ["always"],
    permittedDependsOn: [],
    defaultWhen: "always",
  },
  subject_name: {
    type: "text",
    translationKey: "order.subjectName",
    destination: "subject.name",
    validation: "name",
    required: true,
    permittedConditions: ["relation_not_self"],
    permittedDependsOn: ["relation"],
    defaultWhen: "relation_not_self",
  },
  phone: {
    type: "phone",
    translationKey: "order.phone",
    destination: "buyer.phone",
    validation: "indian_mobile",
    required: true,
    permittedConditions: ["always"],
    permittedDependsOn: [],
    defaultWhen: "always",
  },
  birth_date: {
    type: "date",
    translationKey: "order.birthDate",
    destination: "subject.birthDate",
    validation: "adult_date",
    required: true,
    permittedConditions: ["always"],
    permittedDependsOn: [],
    defaultWhen: "always",
  },
  time_precision: {
    type: "choice",
    translationKey: "order.precision",
    destination: "subject.timePrecision",
    validation: "time_precision",
    required: true,
    permittedConditions: ["always"],
    permittedDependsOn: [],
    defaultWhen: "always",
    allowedOptions: KNOWN_TIME_PRECISIONS,
    requiresOptions: true,
  },
  birth_time: {
    type: "time",
    translationKey: "order.birthTime",
    destination: "subject.birthTime",
    validation: "birth_time",
    required: true,
    permittedConditions: ["time_known"],
    permittedDependsOn: ["time_precision"],
    defaultWhen: "time_known",
  },
  time_margin: {
    type: "choice",
    translationKey: "order.margin",
    destination: "subject.marginMinutes",
    validation: "time_margin",
    required: true,
    permittedConditions: ["time_approximate"],
    permittedDependsOn: ["time_precision"],
    defaultWhen: "time_approximate",
    allowedOptions: TIME_MARGINS,
    requiresOptions: true,
  },
  birth_place: {
    type: "town",
    translationKey: "town.label",
    destination: "subject.placeId",
    validation: "town",
    required: true,
    permittedConditions: ["always"],
    permittedDependsOn: [],
    defaultWhen: "always",
  },
  clock: {
    type: "choice",
    translationKey: "order.clock",
    destination: "subject.clock",
    validation: "clock",
    required: false,
    permittedConditions: ["clock_ambiguous"],
    permittedDependsOn: ["birth_date", "birth_time", "birth_place"],
    defaultWhen: "clock_ambiguous",
    allowedOptions: FORM_CLOCK_OPTIONS,
    requiresOptions: false,
  },
  language: {
    type: "choice",
    translationKey: "order.language",
    destination: "language",
    validation: "language",
    required: true,
    permittedConditions: ["always"],
    permittedDependsOn: [],
    defaultWhen: "always",
  },
  delivery_whatsapp: {
    type: "checkbox",
    translationKey: "order.whatsapp",
    destination: "choices.delivery_whatsapp",
    validation: "boolean",
    required: false,
    permittedConditions: ["always"],
    permittedDependsOn: [],
    defaultWhen: "always",
  },
  delivery_email: {
    type: "checkbox",
    translationKey: "order.emailCopy",
    destination: "choices.delivery_email",
    validation: "boolean",
    required: false,
    permittedConditions: ["email_offered"],
    permittedDependsOn: [],
    defaultWhen: "email_offered",
  },
  email: {
    type: "email",
    translationKey: "order.email",
    destination: "buyer.email",
    validation: "email",
    required: true,
    permittedConditions: ["email_opted_in"],
    permittedDependsOn: ["delivery_email"],
    defaultWhen: "email_opted_in",
  },
  profile_saving: {
    type: "checkbox",
    translationKey: "order.keep",
    destination: "choices.profile_saving",
    validation: "boolean",
    required: false,
    permittedConditions: ["always"],
    permittedDependsOn: [],
    defaultWhen: "always",
  },
};

export const REGISTERED_FORM_TRANSLATION_KEYS: readonly string[] = [
  ...new Set(Object.values(FORM_FIELD_SPECS).map((spec) => spec.translationKey)),
];

const REQUIRED_BASE_FORM_FIELDS: readonly FormFieldKey[] = [
  "relation",
  "buyer_name",
  "phone",
  "birth_date",
  "time_precision",
  "birth_time",
  "birth_place",
  "clock",
  "language",
  "delivery_whatsapp",
  "profile_saving",
];

const CONDITION_REQUIRED_DEPS: Readonly<Record<FormCondition, readonly FormFieldKey[]>> = {
  always: [],
  relation_not_self: ["relation"],
  time_known: ["time_precision"],
  time_approximate: ["time_precision"],
  clock_ambiguous: ["birth_date", "birth_time", "birth_place"],
  email_offered: [],
  email_opted_in: ["delivery_email"],
};

export const SCHEMA_1_FIELD_ORDER: readonly FormFieldKey[] = [
  "relation",
  "buyer_name",
  "subject_name",
  "phone",
  "birth_date",
  "time_precision",
  "birth_time",
  "time_margin",
  "birth_place",
  "clock",
  "language",
  "delivery_whatsapp",
  "delivery_email",
  "email",
  "profile_saving",
];

export interface PlanDefinition {
  readonly schema: 1;
  /** Names a call plan in the code. A definition can never add a call. */
  readonly plan: string;
  readonly planVersion: number;
}

export const SUMMARY_AREAS = ["earning", "keeping", "home", "base"] as const;
export type SummaryArea = (typeof SUMMARY_AREAS)[number];
export const REVIEW_MODES = ["problems", "all"] as const;
export type ReviewMode = (typeof REVIEW_MODES)[number];

export interface ChapterDefinition {
  readonly key: ReportChapter;
  /** What its rules may speak of. Empty for a chapter without rules. */
  readonly topics: readonly Topic[];
  /** The paid answers it rests on, by the names of the call plan. */
  readonly evidence: readonly string[];
}
export interface AreaDefinition {
  readonly key: SummaryArea;
  readonly chapters: readonly ReportChapter[];
  /** Statements about these things belong here, whatever their chapter. */
  readonly about: readonly string[];
  /** Out of a hundred made-up charts, how many lean to the helpful side. Measured, not assumed. */
  readonly helpfulShare: { readonly exact: number; readonly rough: number };
}
export interface SummaryDefinition {
  readonly areas: readonly AreaDefinition[];
  /** Fewer points than this say too little. */
  readonly few: number;
  /** Clearly more means: ahead by this many, and this many times as many. */
  readonly clearBy: number;
  readonly clearTimes: number;
}
export interface ReportDefinition {
  readonly schema: 1;
  /** The set of rules and texts. */
  readonly contentSet: string;
  readonly languages: readonly ContentLanguage[];
  /** In the order of the report. */
  readonly chapters: readonly ChapterDefinition[];
  readonly summary: SummaryDefinition | null;
  /** Below this a person looks at the report. */
  readonly fewestStatements: { readonly exact: number; readonly rough: number };
  readonly mostOnBorder: number;
  readonly review: ReviewMode;
}

/** Renderers in the code. A definition can only name one, and can never hold a template. */
export const PDF_RENDERERS = ["typst-report-1"] as const;
export type PdfRenderer = (typeof PDF_RENDERERS)[number];
export const PDF_COLOURS = ["accent", "ink", "soft", "line", "surface"] as const;
/** In points. */
export const PDF_SIZES = ["body", "summary", "table", "small", "foot"] as const;
export interface PdfTemplateDefinition {
  readonly schema: 1;
  readonly renderer: PdfRenderer;
  readonly languages: readonly ContentLanguage[];
  readonly colours: Readonly<Record<(typeof PDF_COLOURS)[number], string>>;
  readonly sizes: Readonly<Record<(typeof PDF_SIZES)[number], number>>;
  readonly chart: "north_indian" | "none";
  /** The exact fonts it was looked at with. Another file under the same name is refused. */
  readonly fonts: readonly { readonly file: string; readonly sha256: string }[];
}

const slug = matching(/^[a-z][a-z0-9]*(?:[-_.][a-z0-9]+)*$/, "a short name");
const shortSlug: Parser<string> = (value, path) =>
  typeof value === "string" && value.length <= 64 ? slug(value, path) : invalid(path, "too long");
const about = matching(/^[a-z][a-z0-9_]{0,39}(?::[0-9]{1,2})?$/, "what a rule speaks of");
const share = object({ exact: integer(0, 100), rough: integer(0, 100) });
const nullable =
  <T>(parse: Parser<T>): Parser<T | null> =>
  (value, path) =>
    value === null ? null : parse(value, path);

const margin: Parser<TimeMargin> = (value, path) =>
  (TIME_MARGINS as readonly unknown[]).includes(value)
    ? (value as TimeMargin)
    : invalid(path, "value is not registered");

const formV1Shape = object({
  schema: integer(1, 1) as Parser<1>,
  inputs: list(oneOf(FORM_INPUTS), {
    min: FORM_INPUTS.length,
    max: FORM_INPUTS.length,
    unique: true,
  }),
  precisions: list(oneOf(KNOWN_TIME_PRECISIONS), { min: 1, max: 2, unique: true }),
  margins: list(margin, { max: TIME_MARGINS.length, unique: true }),
});

const formFieldShape = object(
  {
    key: oneOf(FORM_FIELD_KEYS),
    type: oneOf(FORM_FIELD_TYPES),
    translationKey: matching(/^[a-z][a-zA-Z0-9]*\.[a-z][a-zA-Z0-9]*$/, "a translation key"),
    destination: oneOf(FORM_DESTINATIONS),
    validation: oneOf(FORM_VALIDATIONS),
    required: (value, path) =>
      typeof value === "boolean" ? value : invalid(path, "expected a boolean"),
    when: oneOf(FORM_CONDITIONS),
    dependsOn: list(oneOf(FORM_FIELD_KEYS), { max: FORM_FIELD_KEYS.length, unique: true }),
    options: (value, path) => {
      if (!Array.isArray(value)) return invalid(path, "expected a list");
      if (value.length < 1 || value.length > 20) return invalid(path, "list size out of range");
      const out = value.map((entry, i) => {
        if (
          typeof entry === "string" ||
          (typeof entry === "number" && Number.isSafeInteger(entry))
        ) {
          return entry;
        }
        return invalid(`${path}[${i}]`, "expected a string or integer option");
      });
      if (new Set(out).size !== out.length) return invalid(path, "duplicate entry");
      return out;
    },
  },
  ["options"],
);

const formV2Shape = object({
  schema: integer(2, 2) as Parser<2>,
  fields: list(formFieldShape, { min: 1, max: FORM_FIELD_KEYS.length }),
});
const planShape = object({
  schema: integer(1, 1) as Parser<1>,
  plan: shortSlug,
  planVersion: integer(1, 999),
});
const chapterShape = object({
  key: oneOf(REPORT_CHAPTERS),
  topics: list(oneOf(TOPICS), { max: TOPICS.length, unique: true }),
  evidence: list(shortSlug, { max: 20, unique: true }),
});
const areaShape = object({
  key: oneOf(SUMMARY_AREAS),
  chapters: list(oneOf(REPORT_CHAPTERS), { max: REPORT_CHAPTERS.length, unique: true }),
  about: list(about, { max: 20, unique: true }),
  helpfulShare: share,
});
const reportShape = object({
  schema: integer(1, 1) as Parser<1>,
  contentSet: shortSlug,
  languages: list(oneOf(CONTENT_LANGUAGES), { min: 1, max: 10, unique: true }),
  chapters: list(chapterShape, { min: 1, max: REPORT_CHAPTERS.length }),
  summary: nullable(
    object({
      areas: list(areaShape, { min: 2, max: SUMMARY_AREAS.length }),
      few: integer(1, 10),
      clearBy: integer(1, 20),
      clearTimes: integer(1, 20),
    }),
  ),
  fewestStatements: object({ exact: integer(1, 100), rough: integer(1, 100) }),
  mostOnBorder: integer(0, 100),
  review: oneOf(REVIEW_MODES),
});

const colour = matching(/^#[0-9a-f]{6}$/, "a colour such as #5b2a4e");
const size = (least: number, most: number) => (value: unknown, path: string) =>
  typeof value === "number" && value >= least && value <= most && Number.isInteger(value * 2)
    ? value
    : invalid(path, `needs ${least} to ${most} points in steps of a half`);
const pdfShape = object({
  schema: integer(1, 1) as Parser<1>,
  renderer: oneOf(PDF_RENDERERS),
  languages: list(oneOf(CONTENT_LANGUAGES), { min: 1, max: 10, unique: true }),
  colours: object({ accent: colour, ink: colour, soft: colour, line: colour, surface: colour }),
  // Nothing smaller than what can be read in print.
  sizes: object({
    body: size(12, 18),
    summary: size(12, 18),
    table: size(10, 16),
    small: size(10, 16),
    foot: size(9, 14),
  }),
  chart: oneOf(["north_indian", "none"] as const),
  fonts: list(
    object({ file: matching(/^[A-Za-z0-9]+-[A-Za-z]+\.ttf$/, "a font file"), sha256: sha256Hex }),
    { min: 1, max: 20 },
  ),
});

function assertNoDependencyCycle(fields: readonly FormFieldDefinition[], path: string): void {
  const byKey = new Map(fields.map((field) => [field.key, field]));
  const visiting = new Set<FormFieldKey>();
  const visited = new Set<FormFieldKey>();
  const visit = (key: FormFieldKey) => {
    if (visiting.has(key)) return invalid(`${path}.fields`, `dependency cycle at "${key}"`);
    if (visited.has(key)) return;
    visiting.add(key);
    for (const dep of byKey.get(key)?.dependsOn ?? []) visit(dep);
    visiting.delete(key);
    visited.add(key);
  };
  for (const field of fields) visit(field.key);
}

function parseFormV1(value: unknown, path: string): FormDefinitionV1 {
  const form = formV1Shape(value, path);
  if (form.precisions.includes("approximate") !== form.margins.length > 0) {
    return invalid(`${path}.margins`, "margins belong to an approximate time");
  }
  return form;
}

function parseFormV2(value: unknown, path: string): FormDefinitionV2 {
  const form = formV2Shape(value, path);
  const byKey = new Map<FormFieldKey, FormFieldDefinition>();
  for (const [index, field] of form.fields.entries()) {
    const where = `${path}.fields[${index}]`;
    if (byKey.has(field.key)) return invalid(where, `duplicate field "${field.key}"`);
    const spec = FORM_FIELD_SPECS[field.key];
    if (field.type !== spec.type) {
      return invalid(`${where}.type`, `field "${field.key}" requires type "${spec.type}"`);
    }
    if (field.translationKey !== spec.translationKey) {
      return invalid(
        `${where}.translationKey`,
        `field "${field.key}" requires translationKey "${spec.translationKey}"`,
      );
    }
    if (field.destination !== spec.destination) {
      return invalid(
        `${where}.destination`,
        `field "${field.key}" requires destination "${spec.destination}"`,
      );
    }
    if (field.validation !== spec.validation) {
      return invalid(
        `${where}.validation`,
        `field "${field.key}" requires validation "${spec.validation}"`,
      );
    }
    if (field.required !== spec.required) {
      return invalid(`${where}.required`, `field "${field.key}" cannot change requiredness`);
    }
    if (!spec.permittedConditions.includes(field.when)) {
      return invalid(`${where}.when`, `condition "${field.when}" is not permitted`);
    }
    for (const dep of field.dependsOn) {
      if (!spec.permittedDependsOn.includes(dep)) {
        return invalid(`${where}.dependsOn`, `dependency "${dep}" is not permitted`);
      }
    }
    for (const dep of CONDITION_REQUIRED_DEPS[field.when]) {
      if (!field.dependsOn.includes(dep)) {
        return invalid(`${where}.dependsOn`, `condition "${field.when}" requires "${dep}"`);
      }
    }
    if (spec.allowedOptions) {
      if (field.options === undefined) {
        if (spec.requiresOptions) {
          return invalid(`${where}.options`, `field "${field.key}" requires options`);
        }
      } else {
        for (const option of field.options) {
          if (!spec.allowedOptions.includes(option)) {
            return invalid(`${where}.options`, `option "${String(option)}" is not registered`);
          }
        }
      }
    } else if (field.options !== undefined) {
      return invalid(`${where}.options`, `field "${field.key}" does not accept options`);
    }
    byKey.set(field.key, field);
  }

  for (const field of form.fields) {
    for (const dep of field.dependsOn) {
      if (!byKey.has(dep)) {
        return invalid(`${path}.fields`, `field "${field.key}" depends on missing "${dep}"`);
      }
    }
  }
  assertNoDependencyCycle(form.fields, path);

  const missingBase = REQUIRED_BASE_FORM_FIELDS.find((key) => !byKey.has(key));
  if (missingBase) return invalid(`${path}.fields`, `missing required field "${missingBase}"`);

  const hasDeliveryEmail = byKey.has("delivery_email");
  const hasEmail = byKey.has("email");
  if (hasDeliveryEmail !== hasEmail) {
    return invalid(`${path}.fields`, "delivery_email and email belong together");
  }

  const relations = byKey.get("relation")!.options as readonly Relation[];
  const allowsOtherRelation = relations.some((option) => option !== "self");
  if (allowsOtherRelation !== byKey.has("subject_name")) {
    return invalid(`${path}.fields`, "subject_name belongs to non-self relations");
  }

  const precisions = byKey.get("time_precision")!.options as readonly KnownTimePrecision[];
  const allowsApproximate = precisions.includes("approximate");
  if (allowsApproximate !== byKey.has("time_margin")) {
    return invalid(`${path}.fields`, "time_margin belongs to an approximate time");
  }

  // Reject impossible conditions against the allowed options of referenced fields.
  for (const field of form.fields) {
    if (field.when === "relation_not_self" && !allowsOtherRelation) {
      return invalid(`${path}.fields`, `impossible condition for "${field.key}"`);
    }
    if (field.when === "time_approximate" && !allowsApproximate) {
      return invalid(`${path}.fields`, `impossible condition for "${field.key}"`);
    }
    if (field.when === "time_known" && precisions.length === 0) {
      return invalid(`${path}.fields`, `impossible condition for "${field.key}"`);
    }
    if (field.when === "email_opted_in" && !hasDeliveryEmail) {
      return invalid(`${path}.fields`, `impossible condition for "${field.key}"`);
    }
    if (
      field.when === "clock_ambiguous" &&
      (!byKey.has("birth_date") || !byKey.has("birth_time") || !byKey.has("birth_place"))
    ) {
      return invalid(`${path}.fields`, `impossible condition for "${field.key}"`);
    }
  }
  return form;
}

export function parseFormDefinition(value: unknown, path = "form"): FormDefinition {
  if (!isPlainObject(value)) return invalid(path, "expected a plain object");
  if (value.schema === 1) return parseFormV1(value, path);
  if (value.schema === 2) return parseFormV2(value, path);
  return invalid(`${path}.schema`, "unsupported form schema");
}

function fieldFromSpec(
  key: FormFieldKey,
  options?: readonly (string | number)[],
): FormFieldDefinition {
  const spec = FORM_FIELD_SPECS[key];
  return {
    key,
    type: spec.type,
    translationKey: spec.translationKey,
    destination: spec.destination,
    validation: spec.validation,
    required: spec.required,
    when: spec.defaultWhen,
    dependsOn: [...spec.permittedDependsOn],
    ...(options === undefined ? {} : { options: [...options] }),
  };
}

/** Translates a validated schema 1 or schema 2 form definition into the shared display model. */
export function toFormModel(form: FormDefinition): FormDisplayModel {
  if (form.schema === 1) {
    const allowsApproximate = form.precisions.includes("approximate");
    const precisions = form.precisions.filter(
      (precision): precision is KnownTimePrecision =>
        precision === "exact" || precision === "approximate",
    );
    const fields = SCHEMA_1_FIELD_ORDER.filter(
      (key) => key !== "time_margin" || allowsApproximate,
    ).map((key) => {
      if (key === "relation") return fieldFromSpec(key, RELATIONS);
      if (key === "time_precision") return fieldFromSpec(key, precisions);
      if (key === "time_margin") return fieldFromSpec(key, form.margins);
      if (key === "clock") return fieldFromSpec(key, FORM_CLOCK_OPTIONS);
      return fieldFromSpec(key);
    });
    return {
      schema: 1,
      fields,
      precisions: [...precisions],
      margins: [...form.margins],
      relations: [...RELATIONS],
      emailEnabled: true,
    };
  }

  const byKey = new Map(form.fields.map((field) => [field.key, field]));
  const relationOptions = (byKey.get("relation")?.options ?? []) as readonly Relation[];
  const precisionOptions = (byKey.get("time_precision")?.options ??
    []) as readonly KnownTimePrecision[];
  const marginOptions = (byKey.get("time_margin")?.options ?? []) as readonly TimeMargin[];
  const emailEnabled = byKey.has("delivery_email") && byKey.has("email");
  return {
    schema: 2,
    fields: form.fields.map((field) => ({
      ...field,
      dependsOn: [...field.dependsOn],
      ...(field.options === undefined ? {} : { options: [...field.options] }),
    })),
    precisions: [...precisionOptions],
    margins: [...marginOptions],
    relations: [...relationOptions],
    emailEnabled,
  };
}

/** Evaluates one named field condition without arbitrary expressions. */
export function isFormConditionMet(when: FormCondition, state: FormConditionState): boolean {
  switch (when) {
    case "always":
      return true;
    case "relation_not_self":
      return Boolean(state.relation) && state.relation !== "self";
    case "time_known":
      return state.timePrecision === "exact" || state.timePrecision === "approximate";
    case "time_approximate":
      return state.timePrecision === "approximate";
    case "clock_ambiguous":
      return state.clockAmbiguous === true;
    case "email_offered":
      return state.emailOffered === true;
    case "email_opted_in":
      return state.emailOffered === true && state.emailOptedIn === true;
  }
}

export function evaluateFormVisibility(
  model: FormDisplayModel,
  state: FormConditionState,
): ReadonlySet<FormFieldKey> {
  const visible = new Set<FormFieldKey>();
  for (const field of model.fields) {
    if (isFormConditionMet(field.when, state)) visible.add(field.key);
  }
  return visible;
}

/** Returns any translation keys required by a form that are absent from `knownKeys`. */
export function missingFormTranslations(
  form: FormDefinition,
  knownKeys: ReadonlySet<string>,
): readonly string[] {
  const model = toFormModel(form);
  return [...new Set(model.fields.map((field) => field.translationKey))].filter(
    (key) => !knownKeys.has(key),
  );
}

const PLAN_FORM_REQUIREMENTS: Readonly<
  Record<string, { readonly requiresBirthTime: true; readonly maxMarginMinutes: TimeMargin }>
> = {
  dhan_yog: { requiresBirthTime: true, maxMarginMinutes: 60 },
};

/** Checks that a form definition only asks combinations the calculation plan can handle. */
export function validateFormForPlan(
  form: FormDefinition,
  plan: PlanDefinition,
  path = "form",
): FormDisplayModel {
  const model = toFormModel(form);
  const requirement = Object.hasOwn(PLAN_FORM_REQUIREMENTS, plan.plan)
    ? PLAN_FORM_REQUIREMENTS[plan.plan]!
    : { requiresBirthTime: true, maxMarginMinutes: 60 as TimeMargin };
  const keys = new Set(model.fields.map((field) => field.key));
  for (const needed of ["birth_date", "birth_time", "birth_place", "time_precision"] as const) {
    if (!keys.has(needed)) {
      return invalid(path, `plan "${plan.plan}" requires "${needed}"`);
    }
  }
  if (requirement.requiresBirthTime) {
    if (
      model.precisions.length === 0 ||
      model.precisions.some((p) => p !== "exact" && p !== "approximate")
    ) {
      return invalid(path, `plan "${plan.plan}" requires a known birth time`);
    }
  }
  if (model.precisions.includes("approximate") !== model.margins.length > 0) {
    return invalid(path, "margins belong to an approximate time");
  }
  if (model.margins.some((m) => m > requirement.maxMarginMinutes)) {
    return invalid(
      path,
      `plan "${plan.plan}" rejects margins over ${requirement.maxMarginMinutes}`,
    );
  }
  return model;
}
export const parsePlanDefinition = (value: unknown, path = "plan"): PlanDefinition =>
  planShape(value, path);

export function parsePdfTemplate(value: unknown, path = "pdf"): PdfTemplateDefinition {
  const template = pdfShape(value, path);
  const files = template.fonts.map(({ file }) => file);
  if (new Set(files).size !== files.length) return invalid(`${path}.fonts`, "duplicate font");
  return template;
}

/** What the reader is always told, whatever the chart says. */
export const REQUIRED_CHAPTERS = [
  "introduction",
  "not_told",
  "how_made",
] as const satisfies readonly ReportChapter[];

export function parseReportDefinition(value: unknown, path = "report"): ReportDefinition {
  const report = reportShape(value, path);
  const keys = report.chapters.map((chapter) => chapter.key);
  if (new Set(keys).size !== keys.length) return invalid(`${path}.chapters`, "duplicate chapter");
  const gap = REQUIRED_CHAPTERS.find((key) => !keys.includes(key));
  if (gap) return invalid(`${path}.chapters`, `"${gap}" is missing`);
  if (keys.includes("summary") !== (report.summary !== null)) {
    return invalid(`${path}.summary`, "the chapter and its rules belong together");
  }
  for (const [at, area] of (report.summary?.areas ?? []).entries()) {
    const where = `${path}.summary.areas[${at}]`;
    if (area.chapters.some((key) => !keys.includes(key))) return invalid(where, "unknown chapter");
    if (area.chapters.length + area.about.length === 0) return invalid(where, "an empty area");
  }
  if (report.summary) {
    const areas = report.summary.areas.map((area) => area.key);
    if (new Set(areas).size !== areas.length) return invalid(`${path}.summary`, "duplicate area");
    // The headline compares these two.
    if (!areas.includes("earning") || !areas.includes("keeping")) {
      return invalid(`${path}.summary`, "earning and keeping are needed");
    }
  }
  return report;
}

export interface DefinitionOf {
  readonly form: FormDefinition;
  readonly plan: PlanDefinition;
  readonly report: ReportDefinition;
  readonly pdf: PdfTemplateDefinition;
}
export const DEFINITION_PARSERS: {
  readonly [K in DefinitionKind]: (value: unknown, path?: string) => DefinitionOf[K];
} = {
  form: parseFormDefinition,
  plan: parsePlanDefinition,
  report: parseReportDefinition,
  pdf: parsePdfTemplate,
};

/** What an order is bound to. */
export const definitionChecksum = (
  kind: DefinitionKind,
  key: string,
  version: number,
  definition: DefinitionOf[DefinitionKind],
): string => digestCanonical({ kind, key, version, definition });

export interface DefinitionPin {
  readonly id: string;
  readonly version: number;
  readonly checksum: string;
}
/** Orders from before the PDF have no template. Nothing is guessed for them. */
export type DefinitionPins = { readonly [K in Exclude<DefinitionKind, "pdf">]: DefinitionPin } & {
  readonly pdf?: DefinitionPin;
};

const pinShape = object({ id: configId, version: integer(1, 999_999), checksum: sha256Hex });
const pinsShape = object({ form: pinShape, plan: pinShape, report: pinShape, pdf: pinShape }, [
  "pdf",
]);
/** Pins come from a stored snapshot, so their shape is not assumed. */
export function parseDefinitionPins(value: unknown): DefinitionPins {
  if (!isPlainObject(value)) throw new AppError("invalid", "Not pins", "definition_corrupt");
  try {
    return pinsShape(value, "definitions");
  } catch {
    throw new AppError("invalid", "Definition pins are malformed", "definition_corrupt");
  }
}

/** Texts a report of this definition cannot be without. */
export function textsNeededBy(definition: ReportDefinition): readonly string[] {
  const has = (key: ReportChapter) => definition.chapters.some((chapter) => chapter.key === key);
  const isNeeded = (key: string) => {
    if (key.startsWith("title.") && key !== "title.report") return has(key.slice(6) as never);
    if (/^frame\.(short|lean|now|yogas_(some|none|open))|^frame\.(common|how_we)/.test(key)) {
      return has("summary");
    }
    if (/^frame\.(yogas_checked|told_elsewhere)$/.test(key)) return has("wealth_combinations");
    if (key.startsWith("frame.not_") && key !== "frame.not_all_checked") return has("not_told");
    return true;
  };
  return [...FRAME_KEYS, "words.names", ...REPORT_FRAME_KEYS, "words.report"].filter(isNeeded);
}

/** The rules of a release that this report may use. */
export const isRuleOf = (definition: ReportDefinition, rule: RuleDefinition): boolean =>
  definition.chapters.some(
    (chapter) => chapter.key === rule.chapter && chapter.topics.includes(rule.topic),
  );
