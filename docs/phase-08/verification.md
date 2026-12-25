# Phase 08 | Verification

**Status, 25 December 2026: built and checked with made-up births and simulated answers, on this computer and on `arthaveda-dev`. The town choice, the time offset, the handling of rough times, the common result format and corrections work. No AstrologyAPI call was made and nothing was paid. The product makes no real calls, the calculation is off by default and nothing is deployed.**

**Still open:** real answers for any birth other than the one of the Phase 07 live test. The other eleven reference cases prove our own code and the sky, not AstrologyAPI. A second live test is [planned](implementation-plan.md#16-optional-live-test-calls) but not approved.

## Final local run

`npm.cmd run check` on Windows, Node 24.15.0: exit 0, on the final code. Afterwards only the documents changed, and their formatting was checked again.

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
| **Exit check**                  | Twelve reference cases against NASA, and the list of what is left out, both below. **With simulated answers**, except R1, whose real answers from Phase 07 were read again on this computer                                                                           |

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

What NASA does not cover: Rahu and Ketu (mean node, by formula), the Lahiri value, the ascendant and everything derived from them. Those follow from published formulas and were compared with real answers for R1 only.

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

- **No live call.** `scripts/astrology-live-more.ts` is ready for the [second live test](implementation-plan.md#16-optional-live-test-calls): at most 24 requests and ₹3.00, once. It was tested with a stand-in for the network and never started with a key.
- Correcting details and confirming an offset has no screen. Until Phase 18 a developer has to do it.
- The deployed Functions do not have this version, and none of the lasting keys exists. Whether Appwrite's Node has the same time zone data is unknown. The engine refuses to calculate if not.
- Historical clocks can be wrong in the time zone data itself. Only a birth paper or a newspaper of that day proves them.
- AstrologyAPI's written answer about selling reports is still missing.
- This is a calculation, not a report. Yogas and meanings are Phase 09.

Open risks: [security review](security-review.md#open).
