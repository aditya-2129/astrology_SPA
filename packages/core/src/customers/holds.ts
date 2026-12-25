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

export const HOLD_REASONS: Readonly<Record<string, HoldReason>> = {
  ...BIRTH_HOLDS,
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
