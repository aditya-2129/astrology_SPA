# Phase 06 | Verification

**Status, 24 December 2026: built and checked with made-up numbers and simulated WhatsApp messages, on this computer and on `arthaveda-dev`. Real WhatsApp is not tested, so live sign-off stays open. Sign-in is off by default and nothing is deployed.**

## Final local run

`npm.cmd run check` on Windows, Node 24.15.0: exit 0. Afterwards only the hosted script and documents changed; types, lint and formatting were checked again.

| Part                                                                   | Result                                                                      |
| ---------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| Unit and integration tests                                             | 914 passed in 80 files                                                      |
| Production browser tests                                               | 60 passed: 27 on a phone size, 27 on a desktop size, 6 local hosted sign-in |
| ESLint, Prettier, route types, both TypeScript projects                | Passed                                                                      |
| Mock infrastructure plan, Function packaging, guarded production build | Passed                                                                      |

**Found by GitHub's checks afterwards:** a button pressed before the page's code had loaded did nothing. It showed in development mode, which the local command does not run. The buttons on the account, sign-in and order pages are now locked until the page is ready. Types, lint, all 914 tests and the 54 phone and desktop browser tests passed again, and the account and order tests also in development mode.

The lockfile gained only the new workspace, no outside package. No clean install was done.

## Checklist

| Roadmap item                                                                               | Evidence                                                                                                                                    |
| ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Meta's rules and cost                                                                      | [Plan, feasibility](implementation-plan.md), from official pages. Allowed and free on paper. **Not tried with Meta**                        |
| Prototype with the least webhook needed                                                    | `accounts-webhook.test.ts` W-01 to W-08. Nothing is sent                                                                                    |
| One entry for sign-in and new accounts, nothing revealed                                   | `accounts-signin.test.ts` A-01 to A-04                                                                                                      |
| Short-lived, random, single-use codes tied to browser, number and purpose                  | `accounts-signin.test.ts` B-01 to B-08, `accounts.test.ts`                                                                                  |
| Genuine, fresh, right sender, informed confirmation                                        | `accounts-webhook.test.ts`, `accounts.spec.ts` X-01, X-03, X-04                                                                             |
| Session only after verification, protected, ending                                         | `accounts-signin.test.ts` S-01 to S-08                                                                                                      |
| Separate evidence for older orders, shared and reassigned numbers, recovery, number change | `accounts-recovery.test.ts` C-01 to C-10, `accounts-review.test.ts`                                                                         |
| Off when unsure, guest orders go on                                                        | `accounts-signin.test.ts` G-01                                                                                                              |
| **Exit check**                                                                             | Wrong sender, replay, expired code, wrong browser and takeover pass at 360 and 1280 px with simulated messages. **Genuine sign-in is open** |

The QR code is our own small code. It was compared once with another library for all ten sizes and eight patterns, and another program read every one of them.

The browser files and generated pages were searched for made-up numbers, key names and simulator markers: none found. Screenshots were looked at, not only tested.

The [independent review](security-review.md) found ten defects in two rounds. Nine are fixed, one is an accepted risk.

## Appwrite results

24 December 2026, `arthaveda-dev`, steps A1 to A6 of [the plan](implementation-plan.md#12-appwrite-steps). Made-up customers and simulated signed messages, with the `dev` key, whose value was not shown. Migration `0009` added `signin_challenges`, `customer_access` and `account_orders`. Applying it again changed nothing, and 250 parts match.

`scripts/accounts-hosted.ts` signs customers in through the endpoints' own code.

| No. | Check                                                                                      | Result |
| --- | ------------------------------------------------------------------------------------------ | ------ |
| H1  | A signed message opens one account, and number and codes are not readable in the database  | Pass   |
| H2  | Without a key, reading, listing and adding are refused on the three new tables             | Pass   |
| H3  | Wrong sender, hidden number, forwarded, forged, late and repeated messages, other browser  | Pass   |
| H4  | Finishing three times at the same moment gives one account and one session, in every round | Pass   |
| H5  | A recovery code used in two browsers at the same moment opens one                          | Pass   |
| H6  | Another number waits 48 hours, and the owner can stop it                                   | Pass   |
| H7  | A signed-in customer changes the number                                                    | Pass   |
| H8  | Two accounts adding one order at the same moment: one gets it                              | Pass   |
| H9  | Signing out everywhere ends every session, copies too                                      | Pass   |
| H10 | The website's own hosted settings open an account                                          | Pass   |
| H11 | Deleting empties the account, and the clean-up by date empties the rest                    | Pass   |

**Two runs.** The first added the tables and did the checks, then stopped with an error after removing its rows. It printed no results, so it does not count as a pass. The cause was not recorded. The error came after the checks, where the script reads the project again, and those reads did not retry. The script now retries them, and prints results first. The second run passed 11 of 11.

**Measured:** a new account takes 6 reads and 18 writes. The plan had guessed 12 writes.

**Afterwards:** both runs removed their 283 made-up rows, and the three tables are empty. Row counts, the number of users (1) and the admin membership are as before the first run, except for one new record of the migration. Entries in the activity log stay. The first run used the code before the last review fixes (R7 to R10), the second the final code.

## Not done

- **No real WhatsApp message.** Meta's business account, app, number, settings and real calls come later and need the owner's approval.
- No real browser against Appwrite, and no deployment. The endpoints' code was run by a script.
- The clean-up of old sign-ins and unused accounts is not on a schedule.
- No lasting account key exists. The notice text is a draft and needs a lawyer.
- The rest is in the [open risks](security-review.md#open).
