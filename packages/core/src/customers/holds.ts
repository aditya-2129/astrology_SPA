import type { ReportProblem, ReviewReason } from "../report/saved.ts";

/**
 * Why an order waits for a person, in plain words. The admin screen for it is Phase 18.
 * `isPaidFor`: calls may have been made before it stopped.
 */
export interface HoldReason {
  readonly meaning: string;
  readonly next: string;
  readonly isPaidFor: boolean;
}

export const BIRTH_HOLDS = {
  birth_time_needed: {
    meaning: "There is no birth time, or it is too rough to say which sign was rising.",
    next: "Ask the customer for a closer time, then correct the details.",
    isPaidFor: false,
  },
  rising_sign_on_border: {
    meaning:
      "One minute more or less decides which sign was rising, so the houses are not certain.",
    next: "Ask for the time on the birth record. If it is right, close the order: it cannot be made.",
    isPaidFor: false,
  },
  offset_unsure: {
    meaning: "The records about the clocks of that time and place are weak.",
    next: "Look up the clock time and confirm the time offset.",
    isPaidFor: false,
  },
  offset_differs: {
    meaning: "The website and the engine worked out different time offsets.",
    next: "Look up the clock time and confirm the time offset.",
    isPaidFor: false,
  },
  place_missing: {
    meaning: "An older order with a typed place. Nobody chose a town from the list.",
    next: "Choose the town, then correct the details.",
    isPaidFor: false,
  },
  details_unreadable: {
    meaning: "The birth details could not be opened: a wrong key or damaged data.",
    next: "Check the keys of the engine first. Do not calculate with other details.",
    isPaidFor: false,
  },
  details_missing: {
    meaning: "The order has no birth details, or they were deleted.",
    next: "Nothing can be calculated. Close the order.",
    isPaidFor: false,
  },
} as const satisfies Record<string, HoldReason>;
export type BirthHoldCode = keyof typeof BIRTH_HOLDS;

/**
 * The rules and texts of a report. The first five are looked for before anything
 * is paid and once more afterwards, so calls may have been made.
 */
export const CONTENT_HOLDS = {
  content_missing: {
    meaning: "The order has no published rules and texts, or they cannot be read.",
    next: "Have a developer look at the release of the order.",
    isPaidFor: true,
  },
  content_changed: {
    meaning: "The rules and texts are not the ones that were approved.",
    next: "Have a developer find out who changed them. Do not let the order continue before.",
    isPaidFor: true,
  },
  content_refused: {
    meaning: "The release of the order no longer passes today's checks of rules and wording.",
    next: "This order cannot be finished with it. Close it, or have a developer look first.",
    isPaidFor: true,
  },
  language_missing: {
    meaning: "A text is missing in the language of the order. Another language is never used.",
    next: "Close this order, or have a developer look at the release.",
    isPaidFor: true,
  },
  content_withdrawn: {
    meaning: "A text that every report needs was withdrawn after the order.",
    next: "Publish a corrected text, then make a new version with today's texts.",
    isPaidFor: true,
  },
  statements_conflict: {
    meaning: "Two statements for this birth say opposite things.",
    next: "Withdraw the rule that is wrong, then let the order continue.",
    isPaidFor: true,
  },
  blocked_statement: {
    meaning: "A finished statement contains something that a report must not say.",
    next: "Withdraw that text, then let the order continue.",
    isPaidFor: true,
  },
  too_little_to_say: {
    meaning: "Not one statement fits this birth, so there would be nothing to read.",
    next: "Close the order. Nobody should pay for an empty report.",
    isPaidFor: true,
  },
  answer_missing: {
    meaning: "The calculation was finished, but one of its saved answers is not there.",
    next: "Calculate again, which costs money. For a new version of a report only a correction of the birth details does that. Otherwise the order closes by itself.",
    isPaidFor: true,
  },
} as const satisfies Record<string, HoldReason>;

const DEVELOPER = "Have a developer look at it. Do not approve it until then.";
const NEW_VERSION = "Make a new version with today's texts.";
const PDF_AGAIN = "Approve the report again. Its PDF is then made once more, without new costs.";
const reason = (meaning: string, next: string): HoldReason => ({ meaning, next, isPaidFor: true });

/** Found in a finished report. It cannot be approved, whoever looks at it. */
export const REPORT_PROBLEM_TEXTS: Readonly<Record<ReportProblem, HoldReason>> = {
  chapter_missing: reason("A chapter that every report needs is missing.", DEVELOPER),
  chapter_empty: reason("A chapter has a title and nothing in it.", DEVELOPER),
  text_changed: reason("A sentence is not the one that was approved.", DEVELOPER),
  rule_changed: reason("A rule is not the one that was approved.", DEVELOPER),
  text_withdrawn: reason("A rule or text in this report was withdrawn since.", NEW_VERSION),
  evidence_missing: reason("A statement has no place in the chart, or no source.", DEVELOPER),
  evidence_wrong: reason("A statement does not fit the calculation.", DEVELOPER),
  summary_wrong: reason("The summary does not fit what the chapters say.", DEVELOPER),
  words_blocked: reason("A sentence contains something that a report must not say.", DEVELOPER),
  private_detail: reason("The text contains a detail about the person.", DEVELOPER),
  statements_opposite: reason("Two statements say opposite things.", DEVELOPER),
  said_twice: reason("The same statement or heading is there twice.", DEVELOPER),
  costs_wrong: reason("The costs do not fit the calls that were counted.", DEVELOPER),
  source_wrong: reason("The calculation comes from a source this order must not have.", DEVELOPER),
  birth_replaced: reason(
    "The birth details were corrected after this report was made.",
    "Wait for the new version. This one stays here only for you.",
  ),
  versions_changed: reason(
    "The rules, texts or chapters it was made with cannot be read, or were changed.",
    DEVELOPER,
  ),
};
/** A complete report that a person looks at before it goes out. */
export const REVIEW_REASON_TEXTS: Readonly<Record<ReviewReason, HoldReason>> = {
  few_statements: reason(
    "The report says less than usual.",
    "Read it and decide whether it is worth its price.",
  ),
  many_on_border: reason(
    "Many statements depend on a planet that stands near a border.",
    "Read it and decide whether it still says enough.",
  ),
  many_left_out: reason(
    "More than half of the chapters have nothing to say.",
    "Read it and decide whether it is worth its price.",
  ),
  offset_confirmed: reason(
    "A person confirmed the clock time of the birth place.",
    "Check that the confirmed time is right, then approve it.",
  ),
  new_version: reason(
    "This is a new version. An earlier one was kept back, replaced or corrected.",
    "Check that what was wrong before is right now, then approve it.",
  ),
  all_reports: reason(
    "Every report of this version is looked at first.",
    "Read it, then approve it.",
  ),
};
export const REPORT_HOLDS = {
  ...REPORT_PROBLEM_TEXTS,
  ...REVIEW_REASON_TEXTS,
  definition_missing: {
    meaning: "The form, calculation or chapters of the product are not published for this order.",
    next: "Have a developer look at the versions of the product.",
    isPaidFor: false,
  },
  definition_changed: {
    meaning: "The form, calculation or chapters are not the ones the order was placed with.",
    next: "Have a developer find out who changed them.",
    isPaidFor: true,
  },
  plan_unknown: {
    meaning: "The engine does not know the calculation this order was placed with.",
    next: "Have a developer look at the version of the engine.",
    isPaidFor: false,
  },
  engine_without_keys: {
    meaning: "The engine runs without its keys, so it can neither make nor check a report.",
    next: "Have a developer look at the settings of the engine.",
    isPaidFor: false,
  },
  report_too_large: reason("The report is larger than any report should be.", DEVELOPER),
  report_damaged: reason(
    "The saved report cannot be opened: a wrong key or changed data.",
    "Check the keys first. Otherwise make a new version.",
  ),
  report_missing: reason("The order has no report that could be delivered.", NEW_VERSION),
  report_not_approved: reason("The report was not approved.", "Read it, then decide."),
  report_rejected: reason(
    "You kept this report back.",
    "Make a new version, or let the order close when its time ends.",
  ),
  // The report itself is fine. Only its PDF could not be made or saved.
  pdf_letter_missing: reason(
    "A name, the place or another text has a letter that the PDF cannot show.",
    "Check the name and the place with the customer, then have a developer correct them.",
  ),
  pdf_text_differs: reason("The PDF does not say exactly what the report says.", DEVELOPER),
  pdf_too_large: reason(
    "The PDF has more pages or is larger than any report should be.",
    DEVELOPER,
  ),
  pdf_not_made: reason("The PDF could not be made from this report.", DEVELOPER),
  pdf_font_changed: reason("A font or template of the PDF is not the expected file.", DEVELOPER),
  pdf_template_missing: reason("The engine does not know the look of this PDF.", DEVELOPER),
  pdf_too_slow: reason("Making the PDF took too long.", PDF_AGAIN),
  pdf_too_much_memory: reason("Making the PDF needed too much memory.", PDF_AGAIN),
  pdf_stopped: reason("The program that makes the PDF stopped.", PDF_AGAIN),
  pdf_failed: reason("The PDF could not be made after several tries.", PDF_AGAIN),
  pdf_not_saved: reason("The PDF was made, but could not be saved.", PDF_AGAIN),
  pdf_lost: reason("The saved PDF is missing or was changed.", PDF_AGAIN),
  delivery_stopped: reason(
    "The report and its PDF are ready, but the delivery failed several times.",
    "Approve the report again. The delivery then starts anew, without new costs.",
  ),
  engine_without_pdf: reason(
    "The engine cannot make or read PDFs.",
    "Have a developer look at the settings of the engine.",
  ),
} as const satisfies Record<string, HoldReason>;

export const HOLD_REASONS: Readonly<Record<string, HoldReason>> = {
  ...BIRTH_HOLDS,
  ...CONTENT_HOLDS,
  ...REPORT_HOLDS,
  answer_invalid: {
    meaning: "AstrologyAPI answered, but the answer does not fit this birth or itself.",
    next: "Have a developer look at the check that failed. Do not simply repeat it.",
    isPaidFor: true,
  },
  answer_damaged: {
    meaning: "A saved answer could not be opened or was changed.",
    next: "Check the keys of the engine. Otherwise calculate again, which costs money.",
    isPaidFor: true,
  },
  result_unknown: {
    meaning: "The connection broke, so nobody knows whether a call was paid.",
    next: "Compare with AstrologyAPI's usage page, then let the order continue.",
    isPaidFor: true,
  },
  uncertain_operation: {
    meaning: "The engine stopped during a call, so nobody knows whether it was paid.",
    next: "Compare with AstrologyAPI's usage page, then let the order continue.",
    isPaidFor: true,
  },
  request_refused: {
    meaning: "AstrologyAPI refused the question.",
    next: "Have a developer look at it.",
    isPaidFor: true,
  },
  provider_refused: {
    meaning: "AstrologyAPI refused the key, or the balance is empty.",
    next: "Check the key and the wallet. Other orders wait as well.",
    isPaidFor: true,
  },
  provider_busy: {
    meaning: "AstrologyAPI was busy several times.",
    next: "Let the order continue later.",
    isPaidFor: true,
  },
  not_sent: {
    meaning: "AstrologyAPI could not be reached several times.",
    next: "Let the order continue later.",
    isPaidFor: false,
  },
  budget_exhausted: {
    meaning: "The order would cost more than the limit for one report.",
    next: "Find out why it was calculated so often.",
    isPaidFor: true,
  },
  operation_disabled: {
    meaning: "A calculation is switched off in the settings.",
    next: "Switch it on again, then let the order continue.",
    isPaidFor: false,
  },
  input_invalid: {
    meaning: "The birth details cannot be sent.",
    next: "Correct the details.",
    isPaidFor: false,
  },
  order_ended: {
    meaning: "The order was closed, or its details are due to be deleted.",
    next: "Nothing more can be calculated.",
    isPaidFor: false,
  },
  too_many_rows: {
    meaning: "There are more saved rows than there should ever be.",
    next: "Have a developer look at it.",
    isPaidFor: false,
  },
};
