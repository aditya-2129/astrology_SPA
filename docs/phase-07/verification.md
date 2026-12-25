# Phase 07 | Verification

**Status, 25 December 2026: built and checked with made-up births and simulated answers, on this computer and on `arthaveda-dev`. The approved live test then asked the real AstrologyAPI 19 times with a made-up birth, and every answer passed. The wallet shows ₹1.26 for it, less than we counted. The terms do not clearly allow selling reports. The product makes no real calls, the calculation is off by default and nothing is deployed.**

## Final local run

`npm.cmd run check` on Windows, Node 24.15.0: exit 0, on the final code. Afterwards only the figures in the documents changed, and formatting was checked again.

| Part                                                                   | Result                                                                      |
| ---------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| Unit and integration tests                                             | 1,112 passed in 89 files                                                    |
| Production browser tests                                               | 60 passed: 27 on a phone size, 27 on a desktop size, 6 local hosted sign-in |
| Browser tests in development mode                                      | 27 on a phone size and 27 on a desktop size passed                          |
| ESLint, Prettier, route types, both TypeScript projects                | Passed                                                                      |
| Mock infrastructure plan, Function packaging, guarded production build | Passed                                                                      |

The lockfile gained only the new workspace, no outside package. No clean install was done on this computer.

## Checklist

| Roadmap item                                                      | Evidence                                                                                                                                                                              |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Sign-in with a wallet, terms, reuse                               | [Plan, feasibility](implementation-plan.md#1-feasibility), from official pages. **The terms do not clearly allow our use.** The question to AstrologyAPI is drafted and was not sent  |
| Inventory of what they offer, languages and gaps                  | [Plan](implementation-plan.md#what-they-offer)                                                                                                                                        |
| Inputs, outputs, cost, dependencies and version of each operation | [Coverage](coverage.md). `astrology-coverage.test.ts` keeps it equal to the code                                                                                                      |
| Server-only connection, simulated answers, checks, errors         | `astrology-answers.test.ts`, `astrology-connection.test.ts`, `boundaries.test.ts`, `tests/build.mjs`                                                                                  |
| Call plan and estimate before any request                         | `astrology-runner.test.ts`, `astrology-budget.test.ts`. No page searches for places yet                                                                                               |
| Approved live budget, real answers and charges compared           | Approved up to ₹3.00. [All 14 operations answered as expected](#live-test). [The wallet shows ₹1.26](#real-charge)                                                                    |
| Saved answers, usage, time limits, few repeats                    | `astrology-answers-saved.test.ts`, `astrology-runner.test.ts`, `retention.test.ts`                                                                                                    |
| **Exit check**                                                    | Published in [coverage](coverage.md): all 14 operations in the code are checked live. Disabled operations and used-up budgets stop before a request, locally and on Appwrite (G5, G6) |

Wrong, incomplete, slow and lost answers, repeated runs, two workers at the same moment, disabled operations and used-up budgets are all tested. The database is made to fail at every save and every read of a report: no request was ever sent twice.

The [independent review](security-review.md) found twenty defects over three rounds, none of them high. All are fixed. Some remaining limits are accepted and listed there.

## Appwrite results

`arthaveda-dev`, steps A1 to A6 of [the plan](implementation-plan.md#13-appwrite-steps), once, on 24 December 2026 from 19:05 to 19:09 UTC (25 December, 00:35 to 00:39 in India). With the `dev` key, whose value was not shown, made-up reports dated 2090, throwaway encryption keys and simulated answers. Migration `0010` added `astrology_endpoints`, `calculation_plans`, `calculation_cache` and `provider_usage`. Applying it again changed nothing, and 321 parts match.

`scripts/astrology-hosted.ts` runs the report engine's own code. Without a key, reading, listing and adding were refused on the four tables.

| No. | Check                                                                                                        | Result |
| --- | ------------------------------------------------------------------------------------------------------------ | ------ |
| G1  | A whole report: every call once, answers saved and encrypted, money counted, answers emptied by the clean-up | Pass   |
| G2  | A lost answer waits for a person, then only the rest is asked                                                | Pass   |
| G3  | Two workers at the same moment: every call once                                                              | Pass   |
| G4  | Two jobs want the last ten paise: one gets it                                                                | Pass   |
| G5  | A used-up day: nothing is sent, and the next day continues                                                   | Pass   |
| G6  | An operation switched off in the database: nothing is sent                                                   | Pass   |

**Measured:** one report takes about 43 seconds, 158 reads and 137 writes, with 12 calls answered at once. The plan expected about 150 writes. The whole run used about 920 reads and 750 writes.

**Afterwards:** the run removed its 165 made-up rows, and the four new tables are empty. Row counts, the number of users (1) and the admin membership are as before, except for one new record of the migration. Two entries in the activity log stay.

After this run, only small checks of place names, place input and far northern births changed ([R18 to R20](security-review.md#findings)). They do not touch the database.

## Live test

25 December 2026, 02:47 UTC, approved by the owner up to ₹3.00. `scripts/astrology-live-check.ts` ran once, for about two seconds, with the made-up birth from [the plan](implementation-plan.md#14-optional-live-test-calls). It cannot run again on this computer. 19 requests, at most ₹1.86 at list prices without GST. The raw answers stay on this computer, outside Git.

| No.   | Asked                                 | Result                                                                                       |
| ----- | ------------------------------------- | -------------------------------------------------------------------------------------------- |
| 1     | `birth_details` with a made-up token  | Refused with 401, as expected                                                                |
| 2     | `birth_details`                       | The wallet token works. Lahiri Ayanamsha, 0.004 degrees from our value                       |
| 3-4   | `astro_details`, `planets`            | They describe the same chart. Sun 0.006 and ascendant 0.002 degrees from our own calculation |
| 5-8   | `horo_chart` D2, D4, D9, D10          | All ten points follow the usual Parashara rules                                              |
| 9-11  | `shadbala`, `bhavabala`, `sarvashtak` | Sums hold. Houses are whole signs                                                            |
| 12-14 | `major_vdasha`, two `sub_vdasha`      | They fit each other and the Moon, to the minute                                              |
| 15-16 | `timezone_with_dst`                   | +5.5 for 1990, and +6.5 for India in 1943                                                    |
| 17    | `geo_details`, "Aurangabad"           | Two towns, in Bihar and Maharashtra                                                          |
| 18    | `planets` once more                   | Exactly the same answer                                                                      |
| 19    | `planets` with month 13               | Refused with 405 and a clear reason                                                          |

**Changed because of it:** the divided charts are now compared with the one rule they use, instead of two possible ones. The two unknown fields they send (`seconds`, `ascendant_lord`) are dropped, as planned. A lock in the code still refuses live use.

### Real charge

Read on the provider's cost page on 25 December 2026, soon after the test: **₹1.26 for 13 counted calls**, all between 08:00 and 09:00 in India. That is exactly the list price of those 13 calls, so no GST was taken from the wallet.

| Calls                                                                      | On the cost page                                              |
| -------------------------------------------------------------------------- | ------------------------------------------------------------- |
| 1 (wrong token) and 19 (month 13)                                          | Not counted                                                   |
| 18 (the same question again)                                               | Counted again. The provider does not reuse an answer for free |
| 9 `shadbala`, 11 `sarvashtak`, 12 `major_vdasha`, 13 `sub_vdasha` for Ketu | Answered, but not counted. The reason is unknown              |
| The other 12                                                               | Counted at list price                                         |

With those four, it would be ₹1.66, our lowest estimate. The page calls its costs estimates, and the four may still be added. We go on counting every call at the full price.

## Not done

- Four answered calls are missing on the provider's [cost page](#real-charge). GST on a top-up was not seen. Real answers were seen for one made-up birth only, and most errors were not seen.
- **No permission for commercial use.** The question to AstrologyAPI is not sent. Until there is a written answer, no report made from their data should be sold.
- No deployment: the Functions on Appwrite do not have the calculation, and the new tables hold no operation list.
- The report still calculates with one made-up birth. A customer's birth details, towns and old time zones are Phase 08.
- Ending an unsettled call after day 210 and reading many old settings were tested here only, not on Appwrite.
- There is no alert and no screen for held orders.
- The rest is in the [open risks](security-review.md#open).
