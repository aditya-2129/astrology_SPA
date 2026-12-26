/** What the order form holds, and quick checks before sending. The server checks everything again. */
import type {
  BirthBody,
  ClockChoiceName,
  DetailProblems,
  RelationName,
  SubmitBody,
  TimeMarginName,
  TownMatch,
  TimePrecisionName,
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
export function checkForm(form: OrderForm, now = new Date()): DetailProblems {
  const problems: { -readonly [K in keyof DetailProblems]: DetailProblems[K] } = {};
  if (!form.relation) problems.relation = "missing";
  if (!form.buyerName.trim()) problems.buyerName = "missing";
  // Their name is asked only once someone else is chosen.
  if (form.relation && form.relation !== "self" && !form.subjectName.trim()) {
    problems.subjectName = "missing";
  }
  // Only what is certainly wrong. The server knows every accepted way of writing a number.
  if (form.phone.replace(/[^\p{Nd}]/gu, "").length < 10) problems.phone = "phone_invalid";
  const date = dateProblem(form, now);
  if (date) problems.birthDate = date;
  if (!form.precision) problems.timePrecision = "missing";
  else if (form.precision === "unknown") problems.timePrecision = "time_needed";
  else if (!form.birthTime) problems.birthTime = "missing";
  if (form.precision === "approximate") {
    if (!form.margin) problems.timeMargin = "missing";
    if (form.margin === "more") problems.timeMargin = "time_needed";
  }
  if (!form.town) problems.place = "missing";
  if (!form.language) problems.language = "missing";
  if (form.emailCopy && !/^\S+@\S+\.\S+$/.test(form.email.trim())) problems.email = "missing";
  return problems;
}

/** Only complete forms are sent, so nothing here is missing. */
export const birthBody = (form: OrderForm): BirthBody => ({
  birthDate: birthDate(form),
  timePrecision: form.precision as TimePrecisionName,
  birthTime: form.birthTime,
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
  },
): SubmitBody {
  return {
    ref: input.ref,
    language: form.language,
    noticeVersion: input.noticeVersion,
    priceMinor: input.priceMinor,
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
