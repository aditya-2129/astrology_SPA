# Phase 15 local verification

26 December 2026 · merged through [pull request 34](https://github.com/aditya-2129/astrology_SPA/pull/34) · implementation `a8fb853` · [plan](implementation-plan.md) · [security review](security-review.md)

## Verdict

The synthetic guest path passed. An English or Hindi guest could order without account, payment or email, follow processing, give a second browser read-only access and download a private PDF. Recovery was tested independently using snapshots. No hosted or live verification was attempted.

## Evidence

| Area                              | Check and result                                                                                                                                                                                                                                                                                                                                                                                                              |
| --------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Published forms and frozen offers | `phase-15-forms.test.ts`, `phase-15-binding.test.ts`, checkout and notice suites cover schema compatibility, conditions, invalid choices, changes during review, concurrent submission and replay. A product-only start is restricted to opted-in simulated builders.                                                                                                                                                         |
| Reuse                             | `account-profiles.test.ts` passed 13 service checks including linked self orders, retention, consent and session binding. Draft v2 notices are synthetic. The picker had no browser test at this point, see [the second review](#second-review).                                                                                                                                                                              |
| Recovery                          | `phase15-resume.test.ts` drops a wake, repeats submission and restores fresh stores after job commits and after file creation. A clock advance allows lease recovery. Resumable snapshots produced one report and byte-identical Typst PDF, with exactly the remaining simulated requests. Uncertain operations stopped for review without resending. A stalled wake was bounded and burst protection reset after the window. |
| Access                            | `order-progress.test.ts` and `order-transfer.test.ts` cover safe status, concurrent redemption, tampering, expiry, parent revocation, copied cookies after device clearing, shared download limits and missing or damaged files.                                                                                                                                                                                              |
| Dedicated processing              | `tests/e2e/processing.spec.ts` passed 2 mobile and 2 desktop development runs. Each used a fresh second browser and verified the PDF response.                                                                                                                                                                                                                                                                                |
| Normal development                | Playwright passed 91 per screen size. Each skipped two production performance checks and the two dedicated processing cases.                                                                                                                                                                                                                                                                                                  |
| Final aggregate                   | `npm.cmd run check` exited 0 in an isolated worktree. Lint, formatting, type checks, 148 Vitest files (1,946 passed, four saved-answer checks skipped), mock infrastructure plan, Function packaging, guarded production build and 192 browser tests passed. The four dedicated cases were skipped in this suite. Hosted-mode checks used local stubs.                                                                        |

## Second review

On the same day another assistant read the order, access, profile and dispatch code and repeated lint, types and all 148 test files. It found no blocking fault and no open high or medium security point, and named three gaps. All three are closed:

- GitHub skipped the order-to-PDF test. Both development jobs run it now, and `workflow.test.ts` fails if that step goes missing.
- The saved-profile picker had no browser test. The new one found a real fault: choosing a profile set the town, but the search box stayed empty. It is fixed. The test also covers a guest without the picker, editing, and a sign-out in another tab that clears the details.
- The message for a changed form did not say that the details have to be entered again. It does now, in both languages. No person has read the new Hindi.

Checked on this computer after the fixes: lint, types, 1,947 tests with the four saved-answer checks skipped, the guarded build, 93 browser tests of the built app on the phone size, and the profile test on both sizes. The built app on the desktop size passed here as well (93).

GitHub then ran everything on the final commit of [pull request 34](https://github.com/aditya-2129/astrology_SPA/pull/34): 148 test files, 192 browser tests of the built app (93 phone, 93 desktop, 6 local hosted sign-in), 182 in development mode and the 6 worker tests. All passed, before the merge and again on `main`.

## Corrections and limits

The first production run measured 180,867 bytes of guest checkout JavaScript. Lazy loading the signed-in picker reduced that to 179,193 bytes in both languages on both screen sizes, under the unchanged 180,000-byte ceiling. Older adapter checks now read the offer through the public checkout page API. The final suite passed after fixing import boundaries and synthetic fixtures. Node printed module-type and colour warnings.

This was an isolated Windows run with existing dependencies. The simulator holds data in memory. Snapshot recovery does not establish hosted durability, cost, latency or permissions. No manual screen-reader or human Hindi sign-off was performed. Review the bilingual notice, profile consent, shared-network limits and provider rights before release. Keep paid generation and messaging closed.

## Rollback

Revert the implementation checkpoint on a local branch and restart with fresh synthetic state. Preserve existing orders and agreements. No hosted rollback is needed. For future release sequencing see [section 9](implementation-plan.md#9-tests-stages-and-undo).
