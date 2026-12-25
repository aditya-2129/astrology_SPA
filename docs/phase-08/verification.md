# Phase 08 | Verification

**Status, 25 December 2026: built and checked with made-up births and simulated answers, on this computer and on `arthaveda-dev`. The town choice, the time offset, the handling of rough times, the common result format and corrections work. No AstrologyAPI call was made and nothing was paid. The product makes no real calls, the calculation is off by default and nothing is deployed.**

**Second live test, 25 December 2026, approved by the owner up to ₹3.00:** 23 requests, at most ₹2.30 at list prices without GST. Seven made-up births now have real answers, and all of them fit ([details](#second-live-test)). **Still open:** real answers for R3, R6 to R8 and R11, and what the wallet shows for this test.

## Final local run

`npm.cmd run check` on Windows, Node 24.15.0: exit 0, on the final code. Afterwards only the documents and the test of the real answers changed. Unit and integration tests, types and formatting were run again: 1,257 passed, two more than before, because the private file of the second live test is on this computer.

| Part                                                                   | Result                                                                      |
| ---------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| Unit and integration tests                                             | 1,255 passed in 98 files                                                    |
| Production browser tests                                               | 62 passed: 28 on a phone size, 28 on a desktop size, 6 local hosted sign-in |
| Browser tests in development mode                                      | 28 on a phone size and 28 on a desktop size passed                          |
| ESLint, Prettier, route types, both TypeScript projects                | Passed                                                                      |
| Mock infrastructure plan, Function packaging, guarded production build | Passed                                                                      |

The lockfile gained the new workspace `packages/places` and one outside package, `astronomy-engine` 2.1.19, fixed to that version. No clean install was done on this computer.

## Checklist

| Roadmap item                    | Result                                                                                                                                                                                                                                                                |
| ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Birthplaces, offset, local time | The customer chooses from our own list with district, state and country. Nothing is chosen for them. Place, coordinates and offset are sealed with the order, and the engine works the offset out again                                                               |
| Exact, approximate and unknown  | A rough time has a margin. Only what is the same over the whole margin is kept. Without a time, or when two signs may have been rising, no report is made and nothing is asked                                                                                        |
| One format                      | Charts D1, D2, D4, D9 and D10, houses, planets, signs, Nakshatras, Lahiri Ayanamsha and mean node with our own names. Text from the provider is never a finding                                                                                                       |
| Charts, periods, strengths      | Divided charts, two levels of Dasha, Shadbala, Bhavabala and Ashtakavarga are mapped. **Annual charts, Doshas and remedies are not supported.** Every result names them as left out, with this reason ([owner decision 6](implementation-plan.md#18-owner-decisions)) |
| Transits                        | Checked: their answers are not proven to be Vedic. The product has no transit and no substitute. Every result says `not_verified`                                                                                                                                     |
| Source, date, version, checks   | Every finding names its operation, version, calculation date, mode and how it was checked. Missing, additional or contradicting parts hold the order                                                                                                                  |
| Reuse                           | Only inside the same order and the same revision of the details. A correction empties the old answers in the same step                                                                                                                                                |
| **Exit check**                  | Twelve reference cases against NASA, and the list of what is left out, both below. **With simulated answers**, except R1, R2, R4, R5, R9, R10 and R12, whose real answers were compared on this computer                                                              |

## Compared with NASA

Our own astronomy (`astronomy-engine`) against [JPL Horizons](https://ssd.jpl.nasa.gov/horizons/), for the moment of each made-up birth. Differences in arcseconds. One degree has 3,600. The limit in the test is 60.

| Case                          |  Sun | Moon | Mars | Mercury | Jupiter | Venus | Saturn |
| ----------------------------- | ---: | ---: | ---: | ------: | ------: | ----: | -----: |
| R1 Mumbai 1990                | -0.9 | -0.6 |  1.0 |    -0.8 |     0.3 |   0.6 |   -0.1 |
| R2 Delhi 1985, midnight       | -0.3 | -0.5 |  0.8 |    -0.5 |    -3.7 |   0.7 |    3.1 |
| R3 Chennai 1999, 23:59        | -0.6 |  0.2 |  2.2 |    -1.3 |     4.1 |  -2.0 |    1.7 |
| R4 Kolkata 1988, leap day     | -1.0 |  0.5 |  0.2 |    -1.4 |     1.9 |  -1.0 |    2.8 |
| R5 Nagpur 1943, wartime       | -0.4 |  0.6 | -1.7 |    -0.3 |     5.0 |  -2.5 |   -4.6 |
| R6 Lucknow 1945, clock twice  |  0.8 |  1.3 | -0.1 |     1.5 |    -2.3 |   0.8 |   -6.1 |
| R7 and R8 Aurangabad 1978     |  0.9 |  0.5 | -2.2 |     1.8 |    -2.3 |   2.3 |   -1.0 |
| R9 New York 1982, summer time | -0.1 |  0.5 |  0.1 |    -3.7 |    -5.1 |  -1.0 |    1.0 |
| R10 London 1970, +1 in winter | -0.2 |  0.3 | -0.7 |     6.1 |     0.6 |   0.0 |   -0.8 |
| R11 Kathmandu 1985            | -0.4 |  0.5 |  0.1 |     4.1 |    -3.7 |   1.6 |    2.7 |
| R12 Sydney 1995               |  0.0 |  1.3 |  0.6 |    -1.1 |     5.0 |  -0.6 |   -2.8 |

**The largest difference is 6.1 arcseconds**, under two thousandths of a degree. The Moon, which decides the Dasha dates, is within 1.3. It took 7 requests of the 100 allowed.

**R1, the real answers we already had:** all planets are within 0.001 degrees of our own sky, and points, strengths, periods and divided charts fit. They fill the common format completely. This test is skipped where the private file is missing, so GitHub does not run it.

What NASA does not cover: Rahu and Ketu (mean node, by formula), the Lahiri value, the ascendant and everything derived from them. Those follow from published formulas. Their ascendants were compared with real answers for seven births, and the rest for R1 and R5.

## What is left out

Number of parts in the result, with simulated answers. A result has 182 parts, or 191 when the five years touch two main periods instead of one. Four of them (annual charts, Doshas, remedies, transits) are always left out.

| Case | Exact | Within 5 min | Within 15 min | Within 30 min | Within an hour |
| ---- | ----: | -----------: | ------------: | ------------: | -------------- |
| R1   |   187 |          132 |           100 |           100 | No report      |
| R2   |   178 |          124 |           101 |     No report | No report      |
| R3   |   187 |          145 |            88 |            88 | No report      |
| R4   |   178 |          123 |            86 |            86 | No report      |
| R5   |   178 |          123 |           110 |            88 | No report      |
| R6   |   178 |          123 |            97 |            88 | No report      |
| R7   |   187 |          130 |            99 |            86 | No report      |
| R8   |   187 |          143 |            99 |            86 | No report      |
| R9   |   178 |          123 |     No report |     No report | No report      |
| R10  |   178 |          121 |           108 |            99 | No report      |
| R11  |   178 |          118 |     No report |     No report | No report      |
| R12  |   187 |          128 |            84 |            84 | No report      |

**"No report"** means that two signs may have been rising. The customer learns it before ordering, nothing is asked and nothing is paid. **"Within an hour" gave no report in any of the twelve cases**, because a sign rises for about two hours. It stays in the form as an honest answer.

For R1 these parts are left out, by reason:

| Reason              | Exact                           | Within 5 minutes                                                                  | Within 15 or 30 minutes                                                                  |
| ------------------- | ------------------------------- | --------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `not_supported`     | Annual charts, Doshas, remedies | The same                                                                          | The same                                                                                 |
| `not_verified`      | Transits                        | The same                                                                          | The same                                                                                 |
| `needs_exact_time`  | None                            | Strength of 7 planets and 12 houses, combustion of 6 planets, Tithi, Yoga, Karana | The same                                                                                 |
| `changes_in_margin` | None                            | Ascendant and houses of D4 and D10, Mars in D10                                   | Also the Nakshatra of the ascendant, ascendant and houses of D9, and all shorter periods |

Unknown time: all 191 parts, reason `time_unknown`. No report can be ordered.

Dates of Dasha periods are given as earliest, expected and latest day, also for an exact time, because one minute moves them.

## Cases tested

| Asked for                    | Where                                                                                                                                                              |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Midnight, boundary dates     | 00:00, 23:59, 31 December. `clock`, `checkout-birth`, R2 and R3                                                                                                    |
| Leap days                    | 29 February 1988 works, 29 February 1987 is refused                                                                                                                |
| Historical offsets           | Each side of India's four war changes, Mumbai's own time until 1955, New York, London 1970, Kathmandu 1985/86, Sydney. A clock shown twice, and one that never was |
| Same names                   | Aurangabad in Bihar and Maharashtra, the same name in two countries and twice in one district                                                                      |
| Missing and rough times      | Every margin, each result compared with full charts at both ends of the margin                                                                                     |
| Corrected details            | Held, waiting and finished orders, old answers, the ₹3 limit over several corrections                                                                              |
| Incomplete and wrong answers | Missing parts, the Moon moved by a tenth of a degree, points, strengths, periods and charts of another person: held                                                |
| Two workers                  | Two runs at the same moment, correction against worker, against correction, against cancellation and against the clean-up                                          |

## Second live test

25 December 2026, 05:20 UTC (10:50 in India), approved by the owner in this chat up to ₹3.00. `scripts/astrology-live-more.ts` ran once, with the made-up births of [the plan](implementation-plan.md#16-optional-live-test-calls). It cannot run again on this computer. **23 requests, at most ₹2.30** at list prices without GST, under the planned ₹2.40, because the five years of R5 touch one main period only. Every request was answered with 200. The raw answers stay on this computer, outside Git.

| No.   | Asked                                                                            | Result                                                                                                                            |
| ----- | -------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| 1     | `planets` for R5, Nagpur 1943 in wartime                                         | Fits our own sky, at the moment that our wartime offset of +6:30 gives                                                            |
| 2-6   | `planets` for R2, R4, R9, R10, R12                                               | All fit: midnight, a leap day, New York in summer time, London 1970 and Sydney                                                    |
| 7-10  | `timezone_with_dst` for Kolkata 1942, New York 1982, London 1970, Kathmandu 1985 | +5.5, -4, +1 and +5.5, the same as ours                                                                                           |
| 11-21 | The other calls of a full report for R5                                          | Points, divided charts, strengths, periods and sub-periods fit each other and our own sky. They fill the common format completely |
| 22-23 | `planet_panchang` for 1 January 2027 and 2030                                    | Answered. The positions are sidereal (Vedic), within 0.003 degrees of our own sky, also for a date in the future                  |

**How close:** in all six charts every planet is within 0.002 degrees of our own sky, and the ascendant within 0.005. A test (`astrology-sky.test.ts`) checks this and the complete R5 report again whenever the private file is on the computer. GitHub does not have it and skips it.

**What it means:** our offsets, our astronomy and their service agree for old dates, the war years and four countries. Transits stay `not_verified` in the product: `planet_panchang` looks usable for them, but using it needs its own check and a decision. The wallet's own figure for this test was not read.

## One real report for the owner

25 December 2026, 14:26 UTC (19:56 in India). The owner asked in the chat for a real report with their own birth details and accepted the cost. A tool written for this one run asked for the 12 calls of one report: **at most ₹1.20** at list prices without GST. Its own limit was 13 calls and ₹1.30, without repeats. Every request was answered with 200 and passed our checks. AstrologyAPI received the date, time, coordinates and time zone, and no name or number.

- **It was not an order.** The tool used the same call plan, checks, common format, 167 rules and texts as the engine. It did not use the order system, the encrypted details or Appwrite. The lock in the product did not change.
- **Compared with our own calculation:** every planet and the ascendant within 0.004 degrees, points and divided charts the same, periods at most a day apart. The strengths came only from AstrologyAPI and added one statement: 16 instead of 15.
- **The birth details, the answers and the report are only on the owner's computer,** outside Git. Never write them into the repository. The tool was not kept in it.
- **Not read:** the wallet's figure.

It showed two gaps. Both were **fixed the same day**:

1. **Simulated answers never called a planet combust,** meaning too close to the Sun. Real answers do, so a report from simulated answers could show a statement that a real one holds back. They now use the usual limits (`isCombust` in `packages/astrology/src/rules.ts`). In all seven saved real charts these limits name the same planets as AstrologyAPI. It does not publish its own limits, so a real answer is still taken as it is. The counts of the [second set](../second-set/verification.md#how-long-a-report-is-now) used charts of their own with combustion and were never affected.
2. **The town search missed common spellings,** for example "Kolhapoor", "Banglore", "Vijaywada", or a "w" where our list has a "v". It now also offers towns that sound alike, and, when there are none, names with one letter wrong. A small mistake in the state after the comma is accepted too. Exact names still come first, and a town typed correctly gets no guesses with one wrong letter. The customer always chooses, nothing is corrected for them. A name without a comma before its district ("Kolhapur Maharashtra") is still not understood.

**Checks after the fixes,** on this computer: lint, types, 1,589 tests in 113 files, infrastructure plan, Function packaging, build, and 66 browser tests of the built app passed. One browser test had expected that "Aurangabadd" finds nothing. It now checks that the town is offered and not chosen by itself. GitHub runs the browser tests in development mode. Nothing was changed on Appwrite, and no request was sent to AstrologyAPI for them.

## Appwrite results

`arthaveda-dev`, steps A1 to A5 of [the plan](implementation-plan.md), on 25 December 2026 from 04:31 UTC. With the `dev` key, whose value was not shown, made-up reports dated 2090, throwaway encryption keys and simulated answers. No migration was needed, and 321 parts match. Without a key, reading and listing were refused on `birth_profiles`, `customers` and `calculation_cache`.

`scripts/birth-hosted.ts` runs the report engine's own code.

| No. | Check                                                                                                        | Result |
| --- | ------------------------------------------------------------------------------------------------------------ | ------ |
| H1  | An exact time: the engine opens the sealed details itself, and nothing about the birth is readable elsewhere | Pass   |
| H2  | A rough time: the strengths are neither asked nor paid                                                       | Pass   |
| H3  | No time: nothing is asked until a person adds it                                                             | Pass   |
| H4  | An unsure clock waits until a person confirms the offset                                                     | Pass   |
| H5  | A wrong key opens nothing and pays nothing                                                                   | Pass   |
| H6  | Two workers at the same moment: every call once                                                              | Pass   |
| H7  | A correction empties the old answers and calculates anew                                                     | Pass   |
| H8  | A correction and a worker at the same moment: one wins                                                       | Pass   |
| H9  | The clean-up empties both revisions and all answers                                                          | Pass   |

**Three runs.** The first passed 6 of 9 and the second 5 of 9, each time with other checks failing. The fault was in the check itself: its own look-ups were not repeated when a connection was lost. After the second run a wrong guess about the cause was taken back, so the product was not changed for this. With repeated look-ups the third run passed 9 of 9. It repeated 8 of its own reads. The product met 4 database errors in that run, among them the expected ones of two workers at once, and every order still ended correctly.

**Measured:** about 2,370 reads and 1,850 writes for a whole run.

**Afterwards:** each run removed all its made-up rows (352, 388 and 388). Row counts, the number of users (1) and the admin membership are as before. The entries in the activity log about corrections and clean-ups stay, as in earlier phases.

## Differences from the plan

- **An order with an unsure offset is held**, so the planned left-out reason `offset_unsure` for single results is not used. After a person confirms the offset, the result says so (`offsetConfirmed`).
- **Unknown spellings of a Tithi, Yoga or Karana are accepted**, because our own name follows from the positions. Only a word that clearly names another one holds the order.
- The Horizons comparison took 7 requests instead of about 100.
- A `near_border` mark also stands in results of an exact time, where one minute would change them.

## Not done

- **The second live test ran once**, see [above](#second-live-test), and so did [one real report for the owner](#one-real-report-for-the-owner), which showed two gaps, now fixed. Five reference cases (R3, R6 to R8, R11) and orders of real customers have never been compared with real answers. Live use in the product stays locked.
- Correcting details and confirming an offset has no screen. Until Phase 18 a developer has to do it.
- The deployed Functions do not have this version, and none of the lasting keys exists. Whether Appwrite's Node has the same time zone data is unknown. The engine refuses to calculate if not.
- Historical clocks can be wrong in the time zone data itself. Only a birth paper or a newspaper of that day proves them.
- AstrologyAPI's written answer about selling reports is still missing.
- This is a calculation, not a report. Yogas and meanings are Phase 09.

Open risks: [security review](security-review.md#open).
