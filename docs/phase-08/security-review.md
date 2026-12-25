# Phase 08 | Security review

25 December 2026. Code reading and tests on this computer with made-up births and simulated answers. An independent reviewer, who had not written the code, read the whole change against [the plan](implementation-plan.md) and proved suspicions with small throwaway tests. The writer fixed the findings. The reviewer then took out one fix at a time to see whether the tests notice it, found the gaps S9 to S11, and looked at the last fixes once more without a new finding.

**Result: no high finding. Two medium and nine low findings, all fixed. Three notes: two fixed, one accepted.** The reviewer found no leak of birth details, no double payment, no way past ₹3 for an order and no way to unlock real calls. AstrologyAPI was not called.

## Findings

| ID  | Severity | Defect                                                                                                                                   | Fix and test                                                                                                                                              |
| --- | -------- | ---------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| S1  | Medium   | A house counted as certain although a planet in it stood on a border. The strengths counted as certain in every case                     | A house is `near_border` when such a planet stands in it or may stand there. Strengths look at the borders they are made of. `astrology-findings.test.ts` |
| S2  | Medium   | From 60 degrees north or south the ascendant was never compared, but was marked as recalculated                                          | It is compared everywhere. There, both usual ways to measure latitude are allowed, and only what is the same for both is certain                          |
| S3  | Low      | After a lost database answer, one person could be told that their correction was saved when it was somebody else's                       | The saved details are compared. `birth-correction.test.ts`                                                                                                |
| S4  | Low      | For a very old person the known periods can end before the five years do, and nothing said so                                            | The missing part is listed as `periods_ended`                                                                                                             |
| S5  | Low      | A planet that turns around within the time had a certain direction                                                                       | It has none                                                                                                                                               |
| S6  | Low      | The form stayed open while waiting, so the review could show another town than the one ordered                                           | The form is closed until the answer is there                                                                                                              |
| S7  | Low      | A person could confirm an absurd offset, such as minutes typed as seconds                                                                | Refused when more than two hours from both the zone's time and the Sun's time                                                                             |
| S8  | Low      | A town search took 10 ms of the website's time, so a robot could keep it busy                                                            | Under 1 ms, with an index. There is still no limit on the number of searches, see O4                                                                      |
| S9  | Low      | From the recheck: the town could still be changed while the form waited                                                                  | The town list is closed too. A browser test holds the answer back                                                                                         |
| S10 | Low      | From the fix of S6: the button could lose the keyboard focus while waiting                                                               | It keeps it. Same browser test                                                                                                                            |
| S11 | Low      | Four fixes could have been taken out without a failing test, and Mahe, Yanam and Chandannagar were missing among the former French towns | A test for each, which fails without the fix. The three towns are named by their number                                                                   |
| N1  | Note     | Correcting only the name calculates everything again                                                                                     | Accepted. It is rare and stays inside ₹3                                                                                                                  |
| N2  | Note     | After an update of the town list, repeating an order whose answer was lost was refused                                                   | The request is compared by what the customer chose                                                                                                        |
| N3  | Note     | Two towns in Jammu and Kashmir carry Pakistan's clock in the source data. Places under Portugal and France may have had other clocks     | Such births wait for a person: these two towns always, Goa, Daman, Diu, Dadra and Nagar Haveli before 1962, Puducherry before 1955. `clock.test.ts`       |

## Held up

- Birth details were not found in logs, errors, job notes, usage rows, activity entries or answers. Digests use a secret key or encrypted text.
- The new identity reads one birth profile by its ID, writes nothing and sees no customer. Another customer's profile is refused before it is opened.
- Every call is reserved first. The ₹3 limit counts all revisions and calls with an unknown result.
- Correction, worker, cancellation and clean-up exclude each other. Details do not come back after deletion.
- The browser sends a town ID only. Coordinates and offsets from a browser are refused.
- The town file matches its checksum and holds no markup. The outside package is fixed to one version.
- The Appwrite tool deletes only rows it noted. The second paid tool needs exact words, stops at 24 requests or ₹3, and refuses a second run.

## Open

| ID  | Risk                                                                                                                                                                                             | Before               |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------- |
| O1  | Real answers were compared for seven made-up births and [one real one](verification.md#one-real-report-for-the-owner). For others, a difference holds the order and does not make a wrong report | Live use             |
| O2  | Old clocks can be wrong in the public time zone data. Known weak places and years wait for a person. Others may exist                                                                            | Known limit          |
| O3  | Correcting details and confirming offsets has no screen and no second pair of eyes                                                                                                               | Phase 18             |
| O4  | The town search and the birth check have no limit on the number of requests                                                                                                                      | Real customers       |
| O5  | Points and strengths have few parts that can be compared. All points are recalculated, but only two of the six parts of the strengths are                                                        | Known limit          |
| O6  | A customer can press the wrong town or call a rough time exact. The review step shows both again                                                                                                 | Known limit          |
| O9  | Around the polar circle a slightly different formula could hold an order after up to ₹0.30 was spent. It would never be delivered wrong. The list has 30 towns beyond 66.5 degrees               | Known limit          |
| O10 | The version number of our result format is still 1, although the review changed some marks. It must go up with every change once lasting orders exist                                            | Live use             |
| O7  | The data key opens names, numbers, birth details and answers alike                                                                                                                               | Known since Phase 05 |
| O8  | Whether Appwrite's Node has the same time zone data is unknown. The engine refuses to calculate if not                                                                                           | Deployment           |

The open risks of [Phase 07](../phase-07/security-review.md#open) stay.
