# Owner actions

## Outstanding: Phase 04

| #   | What                                                                                                                                                                                                                                          | Why                                                                               |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| 1   | **Make sure MFA is on for your Appwrite Console account.** The status was given to you directly. In the Console: your name, top right, then **Account**, then multi-factor authentication. Save its recovery codes apart from the admin codes | It is the only way back after a total lockout, and it can override the admin area |
| 2   | On or after 25 December 2026, look at the Appwrite Console billing page once more (C15). On 24 December: Free plan, no invoice, no payment method, about 1% of the highest limit used                                                         | The last open hosted check                                                        |
| 3   | Optional: limit or replace the `dev` key ([your choice](phase-04/hosted-verification-plan.md#the-dev-key-your-choice))                                                                                                                        | It can do almost anything and never expires                                       |
| 4   | Review and merge the Phase 04 pull request                                                                                                                                                                                                    | Nothing is merged without you                                                     |

**The admin area is closed for now, on purpose.** Email/password sign-in is off and there is no public site. Your account, authenticator and recovery codes are kept. To open it again, follow the undo note in [Part 7](phase-04/hosted-verification-plan.md#part-7--close-down). If you lose your phone: [recovery guide](phase-04/recovery.md).

Never send a password, key, code or secret to anyone, including the team.

## Done

Phase 04, 24 December 2026: approved Parts 1 to 7, created your owner account and set up its authenticator, did the hosted checks and the close-down. Evidence: [hosted results](phase-04/verification.md#hosted-results).

Evidence: [Phase 03 verification, closure status](phase-03/verification.md#closure-status). Both were the owner's Console tasks, confirmed by a read-only check of `arthaveda-dev` on 24 December 2026.

- Removed the temporary test user: the project has no users.
- Restored the project's sign-in setting: email/password sign-in is off.

## Optional, not agreed

- A hosted demonstration of the [ordering recovery](phase-03/verification.md#ordering-recovery-24-december-2026) has not been done. It has only been tested with simulated services. It would need separate owner approval.
