# Phase 07 | Security review

25 December 2026. Code reading and tests on this computer with made-up births and simulated answers. Two independent reviewers, who had not written the code, read the whole change against [the plan](implementation-plan.md): one for money and simultaneous work, one for privacy, untrusted answers and access. They proved suspicions with small scripts. The writer fixed the findings, and the reviewers then tried to break the fixes: the money fixes once, the others twice. The last small fixes (R18 to R20) are tested, but not reviewed again.

**Result: no high finding. Six medium and fourteen low findings. All are fixed, except the parts listed as accepted below.** AstrologyAPI was not called during the review. The [live test](verification.md#live-test) came afterwards. The small change that followed it was tested, but not reviewed.

## Findings

| ID  | Severity | Defect                                                                                                                 | Fix and test                                                                                                                                                                                    |
| --- | -------- | ---------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| R1  | Medium   | A wrong lookup key, or a changed digest in the database, made an order pay again for answers it already had            | The question is sealed in with the answer. A paid answer that cannot be matched holds the order. `astrology-runner.test.ts`, `astrology-answers-saved.test.ts`                                  |
| R2  | Medium   | Good answers about somebody else's birth passed and completed the report                                               | `fit.ts` compares each answer with the birth and the earlier answers. The Sun and the ascendant are worked out by us. The first fix still let a birth within 12 hours pass, the second does not |
| R3  | Medium   | An order held on a call with an unknown result could never close after day 210                                         | The clean-up ends it then. The call becomes `uncertain`, and its money stays counted. `retention.test.ts`                                                                                       |
| R4  | Medium   | An order that ended late kept contact and birth details up to 180 days beyond the promised latest date                 | The latest date always counts, 210 days after ordering                                                                                                                                          |
| R5  | Medium   | 100 versions of settings made every order fail                                                                         | All versions are read. An absurd number holds the order                                                                                                                                         |
| R6  | Medium   | A raised day or month limit worked only from the next day or month                                                     | Counters store the highest limit in the code, and the setting applies to each call                                                                                                              |
| R7  | Low      | At midnight, a job could wait a whole extra day or month                                                               | The end of the period that was looked at is used                                                                                                                                                |
| R8  | Low      | One failed read after a reservation sent the job to a person, although nothing had been sent                           | The saved state is known without the read. Every read step is tested with one and with three failures                                                                                           |
| R9  | Low      | One collision stopped the whole clean-up                                                                               | It is counted as waiting, and the run goes on                                                                                                                                                   |
| R10 | Low      | The mark that stops a second paid test was easy to delete                                                              | It is in the user's own folder, outside the project                                                                                                                                             |
| R11 | Low      | A missing limit in a row counted as the highest limit, or as none                                                      | It counts as zero                                                                                                                                                                               |
| R12 | Low      | Words in an answer could hold web addresses, phone numbers or instructions                                             | Short names only. See O5                                                                                                                                                                        |
| R13 | Low      | Some unusual ways of importing got past the import rules                                                               | Refused. The website's own server files are searched for the service's address as well                                                                                                          |
| R14 | Low      | The word `simulated` was enough to pass as the simulated sender                                                        | Only objects made by the simulator count. A test helper that could undo this has its own entry, which the product may not use                                                                   |
| R15 | Low      | Impossible periods, and phone numbers or e-mail addresses typed as a place, would have been sent                       | Refused, in digits of any script. What was checked cannot be changed afterwards                                                                                                                 |
| R16 | Low      | From the fix of R12: one unusual town name made a whole paid answer invalid                                            | Only that town is left out                                                                                                                                                                      |
| R17 | Low      | From the fix of R2: a Moon exactly on a border could be refused                                                        | The same tiny tolerance as in the other check                                                                                                                                                   |
| R18 | Low      | From the fix of R15: a very long place text blocked the process, and a part of a phone number could pass as a PIN code | The length is checked first, and a PIN code must stand alone                                                                                                                                    |
| R19 | Low      | From the fix of R2: north of 60 degrees, a correct answer might be refused                                             | The ascendant is not compared there. India is not affected                                                                                                                                      |
| R20 | Low      | Import rules did not read `.js` files, and a later change could have exported the test helper                          | Both are tested                                                                                                                                                                                 |

## Held up

- 4,800 random runs with failures of the database, lost workers, releases, clean-ups and changes of day and month: no request without its own reservation, no limit passed, no wrong refund. An unknown result was never asked again without a person.
- A worker that comes back late, after the clean-up or a release, can save nothing.
- Birth details, the token and guessable digests were not found in any row, log or error after nine kinds of failure.
- The token goes to one fixed address only. Redirects are not followed.
- Broken, huge and hostile answers are refused safely.
- No setting can start real calls: the product knows only `off` and `simulated`, and a fixed lock in the code refuses live use.
- Saved answers are encrypted, belong to one order, and are emptied with the birth details.
- 1,500 made-up births and 72,000 comparisons of the ascendant: no correct answer refused.

## Accepted

- `shadbala` and `sarvashtak` repeat nothing that could be compared. A mix-up in only these two is not noticed.
- Somebody born at the same moment at a place with nearly the same ascendant has nearly the same chart.
- If a save is confirmed too late and three reads in a row then fail, a person has to release the job, and ₹0.10 is counted for nothing.
- Someone who can change the database by hand can mark an answer as empty, and it is paid for once more.
- Someone who can change our code can get past import rules. They catch mistakes, not intent.

## Open

| ID  | Risk                                                                                                                                                                                           | Before               |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------- |
| O1  | Real answers were seen for one made-up birth only. Other births, old dates, other countries and most errors come from documentation. A difference holds orders and does not make wrong reports | Live use             |
| O2  | The terms do not clearly allow selling reports made from the answers, or keeping them for 210 days. See [the plan](implementation-plan.md#may-we-sell-reports-made-from-their-answers)         | Live use             |
| O3  | AstrologyAPI says it does not keep the details of such calls, but not whether its logs do, or in which country they are processed. The privacy notice must name them                           | Real customers       |
| O4  | The limits count list prices without GST. In the [live test](verification.md#real-charge) the wallet showed less than we counted, never more. Nothing compares them automatically              | Live use             |
| O5  | A phrase of up to four words can still pass as a name. Whoever writes the report must treat every value as data, never as an instruction                                                       | Phases 10 and 11     |
| O6  | There is no alert and no screen for held orders. An operator releases them with code                                                                                                           | Phase 18             |
| O7  | An order held for months and then released keeps its details only until day 210, so the customer may have a few days to read the report                                                        | Phase 17             |
| O8  | An order that waits 30 days for a budget is closed by the clean-up, like any unfinished order                                                                                                  | Live use             |
| O9  | On Appwrite the server key can reach every table. The narrow access is enforced in our code only                                                                                               | Known since Phase 02 |
| O10 | The clean-up does not run by itself                                                                                                                                                            | Real customers       |
