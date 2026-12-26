/** What the order form holds, and quick checks before sending. The server checks everything again. */
import type {
  BirthBody,
  ClockChoiceName,
  DetailField,
  DetailProblems,
  FormConditionName,
  FormFieldKeyName,
  Offer,
  OfferFormField,
  RelationName,
  SubmitBody,
  TimeMarginName,
  TimePrecisionName,
  TownMatch,
} from "@arthaveda/checkout/contract";

export interface OrderForm {
  readonly relation: RelationName | "";
  readonly buyerName: string;
  readonly subjectName: string;
  readonly phone: string;
  readonly day: string;
  readonly month: string;
  readonly year: string;
  readonly precision: TimePrecisionName | "";
  readonly birthTime: string;
  /** `more`: less sure than an hour, which is the same as not knowing the time. */
  readonly margin: `${TimeMarginName}` | "more" | "";
  /** Asked only when the clocks showed this time twice. */
  readonly clock: ClockChoiceName | "";
  readonly town: TownMatch | null;
  readonly language: string;
  readonly whatsapp: boolean;
  readonly emailCopy: boolean;
  readonly email: string;
  readonly keep: boolean;
  readonly website: string;
}

export const emptyForm = (language: string): OrderForm => ({
  relation: "",
  buyerName: "",
  subjectName: "",
  phone: "",
  day: "",
  month: "",
  year: "",
  precision: "",
  birthTime: "",
  margin: "",
  clock: "",
  town: null,
  language,
  whatsapp: false,
  emailCopy: false,
  email: "",
  keep: false,
  website: "",
});

export interface FormConditionState {
  readonly relation: RelationName | "";
  readonly precision: TimePrecisionName | "";
  readonly emailOffered: boolean;
  readonly emailCopy: boolean;
  readonly asksClock: boolean;
}

const FIELD_TO_DETAIL: Readonly<Record<FormFieldKeyName, DetailField | null>> = {
  relation: "relation",
  buyer_name: "buyerName",
  subject_name: "subjectName",
  phone: "phone",
  birth_date: "birthDate",
  time_precision: "timePrecision",
  birth_time: "birthTime",
  time_margin: "timeMargin",
  birth_place: "place",
  clock: "clock",
  language: "language",
  delivery_whatsapp: null,
  delivery_email: null,
  email: "email",
  profile_saving: null,
};

const DEFAULT_ERROR_ORDER: readonly DetailField[] = [
  "relation",
  "buyerName",
  "subjectName",
  "phone",
  "birthDate",
  "timePrecision",
  "birthTime",
  "timeMargin",
  "place",
  "clock",
  "language",
  "email",
  "agreement",
];

/** Mirrors `isFormConditionMet` in @arthaveda/core without importing server code. */
export function isFieldVisible(when: FormConditionName, state: FormConditionState): boolean {
  switch (when) {
    case "always":
      return true;
    case "relation_not_self":
      return Boolean(state.relation) && state.relation !== "self";
    case "time_known":
      return state.precision === "exact" || state.precision === "approximate";
    case "time_approximate":
      return state.precision === "approximate";
    case "clock_ambiguous":
      return state.asksClock;
    case "email_offered":
      return state.emailOffered;
    case "email_opted_in":
      return state.emailOffered && state.emailCopy;
  }
}

export const offerField = (offer: Offer, key: FormFieldKeyName): OfferFormField | undefined =>
  offer.form.fields.find((field) => field.key === key);

export function errorFieldOrder(offer?: Offer): readonly DetailField[] {
  if (!offer) return DEFAULT_ERROR_ORDER;
  const fields = offer.form.fields
    .map((field) => FIELD_TO_DETAIL[field.key])
    .filter((field): field is DetailField => field !== null);
  return [...fields, "agreement"];
}

/** Identifies the exact notice, language, price and offer fingerprint a customer agreed to. */
export function agreementKey(offer: Offer, reportLanguage: string): string {
  const fingerprint = offer.fingerprints[reportLanguage] ?? "";
  return `${offer.notice.version}|${offer.notice.language}|${offer.priceMinor ?? "none"}|${fingerprint}`;
}

export function clearHiddenValues(form: OrderForm, offer: Offer, asksClock: boolean): OrderForm {
  const state: FormConditionState = {
    relation: form.relation,
    precision: form.precision,
    emailOffered: offer.emailOffered,
    emailCopy: form.emailCopy,
    asksClock,
  };
  const visible = new Set(
    offer.form.fields
      .filter((field) => isFieldVisible(field.when, state))
      .map((field) => field.key),
  );
  return {
    ...form,
    ...(visible.has("subject_name") ? {} : { subjectName: "" }),
    ...(visible.has("birth_time") ? {} : { birthTime: "" }),
    ...(visible.has("time_margin") ? {} : { margin: "" as const }),
    ...(visible.has("clock") ? {} : { clock: "" as const }),
    ...(visible.has("delivery_email") ? {} : { emailCopy: false, email: "" }),
    ...(visible.has("email") ? {} : { email: "" }),
  };
}

/** This report cannot be made. The server decides about the time and place together. */
export const lacksTime = (form: OrderForm) =>
  form.precision === "unknown" || (form.precision === "approximate" && form.margin === "more");

const digits = (value: string) => value.normalize("NFKC").trim();

export function birthDate(form: OrderForm): string {
  const [day, month, year] = [form.day, form.month, form.year].map(digits) as [
    string,
    string,
    string,
  ];
  return `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`;
}

function dateProblem(form: OrderForm, now: Date): "date_invalid" | "under_age" | null {
  const text = birthDate(form);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return "date_invalid";
  const date = new Date(`${text}T00:00:00Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== text) {
    return "date_invalid";
  }
  const today = new Date(now.getTime() + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10);
  if (text > today || text < "1900") return "date_invalid";
  return `${Number(text.slice(0, 4)) + 18}${text.slice(4)}` <= today ? null : "under_age";
}

/** Everything but the agreement, which belongs to the review. */
export function checkForm(form: OrderForm, offer?: Offer, now = new Date()): DetailProblems {
  const problems: { -readonly [K in keyof DetailProblems]: DetailProblems[K] } = {};
  const state: FormConditionState = {
    relation: form.relation,
    precision: form.precision,
    emailOffered: offer ? offer.emailOffered : true,
    emailCopy: form.emailCopy,
    asksClock: Boolean(form.clock),
  };
  const fieldFor = (key: FormFieldKeyName) => (offer ? offerField(offer, key) : undefined);
  const shown = (key: FormFieldKeyName, fallback: boolean) => {
    const field = fieldFor(key);
    if (!offer) return fallback;
    return field ? isFieldVisible(field.when, state) : false;
  };

  const relationField = fieldFor("relation");
  if (
    !form.relation ||
    (relationField?.options && !relationField.options.includes(form.relation))
  ) {
    problems.relation = "missing";
  }
  if (!form.buyerName.trim()) problems.buyerName = "missing";
  // Their name is asked only once someone else is chosen.
  if (shown("subject_name", Boolean(form.relation) && form.relation !== "self")) {
    if (!form.subjectName.trim()) problems.subjectName = "missing";
  }
  // Only what is certainly wrong. The server knows every accepted way of writing a number.
  if (form.phone.replace(/[^\p{Nd}]/gu, "").length < 10) problems.phone = "phone_invalid";
  const date = dateProblem(form, now);
  if (date) problems.birthDate = date;

  const precisionField = fieldFor("time_precision");
  if (!form.precision) {
    problems.timePrecision = "missing";
  } else if (form.precision === "unknown") {
    problems.timePrecision = "time_needed";
  } else if (precisionField?.options && !precisionField.options.includes(form.precision)) {
    problems.timePrecision = "missing";
  } else if (!form.birthTime) {
    problems.birthTime = "missing";
  }

  if (form.precision === "approximate") {
    const marginField = fieldFor("time_margin");
    if (!form.margin) {
      problems.timeMargin = "missing";
    } else if (form.margin === "more") {
      problems.timeMargin = "time_needed";
    } else if (marginField?.options && !marginField.options.includes(Number(form.margin))) {
      problems.timeMargin = "missing";
    }
  }
  if (!form.town) problems.place = "missing";
  if (!form.language || (offer && !offer.languages.some((l) => l.code === form.language))) {
    problems.language = "missing";
  }
  if (shown("email", form.emailCopy) && !/^\S+@\S+\.\S+$/.test(form.email.trim())) {
    problems.email = "missing";
  }
  return problems;
}

/** Only complete forms are sent, so nothing here is missing. */
export const birthBody = (form: OrderForm): BirthBody => ({
  birthDate: birthDate(form),
  timePrecision: form.precision as TimePrecisionName,
  ...(form.precision === "exact" || form.precision === "approximate"
    ? { birthTime: form.birthTime }
    : {}),
  ...(form.precision === "approximate"
    ? { marginMinutes: Number(form.margin) as TimeMarginName }
    : {}),
  placeId: form.town?.id ?? "",
  ...(form.clock ? { clock: form.clock } : {}),
});

export function toBody(
  form: OrderForm,
  input: {
    ref: string;
    noticeVersion: string;
    priceMinor: number | null;
    agreed: boolean;
    emailOffered: boolean;
    offer?: string;
  },
): SubmitBody {
  return {
    ref: input.ref,
    language: form.language,
    noticeVersion: input.noticeVersion,
    priceMinor: input.priceMinor,
    ...(input.offer === undefined ? {} : { offer: input.offer }),
    buyer: {
      name: form.buyerName,
      phone: form.phone,
      ...(input.emailOffered && form.emailCopy ? { email: form.email } : {}),
    },
    subject: {
      relation: form.relation as RelationName,
      ...(form.relation === "self" ? {} : { name: form.subjectName }),
      ...birthBody(form),
    },
    choices: {
      data_processing: input.agreed,
      delivery_whatsapp: form.whatsapp,
      ...(input.emailOffered ? { delivery_email: form.emailCopy } : {}),
      profile_saving: form.keep,
    },
    website: form.website,
  };
}
