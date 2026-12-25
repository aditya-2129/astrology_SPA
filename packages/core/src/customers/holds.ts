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
    next: "This order keeps its release, so it cannot be finished. Close it. A new order is possible once a corrected text is published.",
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
    next: "Calculate again, which costs money.",
    isPaidFor: true,
  },
} as const satisfies Record<string, HoldReason>;

export const HOLD_REASONS: Readonly<Record<string, HoldReason>> = {
  ...BIRTH_HOLDS,
  ...CONTENT_HOLDS,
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
