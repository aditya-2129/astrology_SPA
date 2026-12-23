# Phase 02 | Corrections, round 2

Claude's review of round 1 at `b706cb9`. C1 to C7 are accepted, apart from the items below. All limits in [gemini-instructions.md](gemini-instructions.md) still apply.

**Checked independently:** 104 of 104 tests, ESLint, Prettier, unchanged round 1 cases, and all 30 tables against the specification. The root type check failed at `fe46cd4` and passes at `b706cb9`. The web build, browser tests and Windows run were not repeated.

Start by moving `docs/phase-02/review-02.test.ts.txt` to `tests/integration/review-02.test.ts`, unchanged. Its seven cases fail today and must pass.

## Corrections

**E1 Type check.** Fixed in `b706cb9`. From now on, run the type check before every commit, not only at the end.

**E2 Datetimes after an unknown result (S-1).** `matchesExpectedFields` compares text. Appwrite returns `+00:00` where our code writes `Z`, so a saved claim, checkpoint or finish is taken for a lost lease. Compare datetime columns as instants. Put one helper in `packages/core` and use it for seeding as well.

**E3 Unexpected order states (S-2, S-3).**

- When the order's state does not allow the intended change at claim time, fail only that job with `order_state_invalid`, leave the order alone and try the next candidate.
- When an order is closed while its job is running, `finish`, `retry` and `hold` leave the order alone. The job ends as `failed` with `order_closed`, or in `review_hold` if an operation is pending.
- An error raised while recording a failure, including `lease_lost`, is logged by code. The run continues with the next job.

**E4 Scheduled runs (S-4).** An empty request body means limit 10, because the hourly sweep is the safety net. The sweep also wakes the report engine with limit 10. Requests with a body keep the default of 1. The time budget still applies.

**E5 Continuation after a yield (S-5).** After `yieldForBudget`, schedule a delayed execution for the next whole minute, as for a retry. Otherwise long work waits for the hourly sweep.

**E6 Duplicate helpers.** Keep one copy of the minute rounding, jitter, failure classification and body reading helpers, in `packages/core`.

## Finish

1. One local commit for the review files and one for the corrections.
2. Clean install, development browser test and full `npm.cmd run check`. Record real exit codes, including the failed type check from round 1.
3. Update verification.md, review-handoff.md sections 1 to 8 and progress.md for both rounds, with a table: correction, commit, test. Leave section 9 to Claude.
4. Stop. Stage 02I remains closed.
