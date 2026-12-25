# Phase 09 | Security review

25 December 2026. Code reading and tests on this computer with made-up births and simulated answers. An independent AI reviewer, who had not written the code, read the whole change against [the plan](implementation-plan.md) and proved suspicions with small throwaway programs. The writer fixed the findings, and the same reviewer checked the fixes.

**Result: no high finding. Three medium and seven low findings: nine fixed, one accepted.** The reviewer found no way for anybody but the owner to approve, publish, go back or withdraw, no way for unapproved words into a report, and no way past the `test` lock.

## Findings

| ID  | Severity | Defect                                                                                                                                                           | Fix and test                                                                                                                                                                                     |
| --- | -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| M1  | Medium   | Saved texts were checked again with today's word list on every read. A stricter list would have closed the content page, and the bad text could not be withdrawn | Reading checks the ID and the checksum only. A text that today's checks refuse is marked, can be withdrawn, and is never approved or published again. `content.test.ts`, `admin-content.test.ts` |
| M2  | Medium   | The same change, or a release with too many tests, ended an order as failed. In one case after the calls were paid                                               | Every problem with rules and texts makes the order wait for a person. The work a release can cause is measured before it is published. `interpretation-engine.test.ts`, `interpretation.test.ts` |
| M3  | Medium   | After withdrawing a text that every report needs, new orders were still accepted, although no report could be made                                               | Such an order is refused before it is saved. The withdraw dialog warns the owner. `content.test.ts`                                                                                              |
| L1  | Low      | A withdrawal at the same moment as a publication can leave a withdrawn text in the new release                                                                   | **Accepted.** It is the same state as publishing first and withdrawing after. The engine never uses the text, and M3 stops new orders if it is needed                                            |
| L2  | Low      | One damaged order blocked every withdrawal in the browser                                                                                                        | It counts as waiting. The owner can also withdraw when the number cannot be read                                                                                                                 |
| L3  | Low      | The owner approved parts of a rule that the page did not show, and names without the thing they stand for                                                        | Everything under the checksum is shown                                                                                                                                                           |
| L4  | Low      | When the planetary periods were not known, the report said that no rule applies                                                                                  | It says that not everything could be checked                                                                                                                                                     |
| L5  | Low      | A note to a text accepted a birth date in Hindi digits or with a month name, and links                                                                           | Refused                                                                                                                                                                                          |
| L6  | Low      | Withdrawn words could come back through the import as a third version, and one withdrawn text stopped the whole import                                           | Compared with all withdrawn versions, left out and named                                                                                                                                         |
| L7  | Low      | Easy gaps in the list of blocked words, such as "you'll be rich"                                                                                                 | Closed. The list stays a net, not a proof                                                                                                                                                        |
| N1  | Note     | Two opposite statements about spending could stand in one report when a planet stood on a border                                                                 | The uncertain one steps back. `interpretation.test.ts`                                                                                                                                           |
| N2  | Note     | The content code could have changed a saved release, although it never does                                                                                      | Releases, activations and guards can be written once only                                                                                                                                        |

## Check of the fixes

The reviewer went through the fixes, tried to break them and took out 12 of them one at a time in a copy. Nothing high or medium came up, and the reviewer agreed with accepting L1. In 60,000 random tests the measured limit for the work of a rule was never too low.

| ID  | Severity | Found in the fixes                                                                         | What was done                                                                                   |
| --- | -------- | ------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------- |
| R1  | Low      | Notes such as "house 2 may sound odd" were refused, while "12-May-1990" was accepted       | Both corrected. Verse numbers are still refused, because they look like times. The page says so |
| R2  | Low      | While no order can be accepted, the form still opened. The customer typed everything first | Refused before the form opens, and before an attempt is counted. `checkout-orders.test.ts`      |
| R3  | Low      | More gaps in the blocked words, such as "wealth awaits you"                                | Closed                                                                                          |
| R4  | Note     | Five fixes could have been removed without a test failing                                  | Each has a test now. The writer took each one out again, and a test failed every time           |

These last changes are small. The writer tested them; the reviewer did not look at them again.

## Held up

- Only the owner role decides. Approving, publishing, going back and withdrawing need a fresh authenticator code. The import cannot approve, the approval cannot change a word, and the engine cannot write content.
- An approval is bound to the checksum and the state that was read. Reused keys with another request, lost answers and two people at once end in one result.
- Hostile rules (3,000 levels, names such as `__proto__`, circles, empty lists) are refused. No slow pattern was found.
- With findings taken away at random from 400 charts, no definite answer changed, and "none found" never stood where the full chart had a combination.
- Logs, activity entries and job notes hold codes, counts and digests. No key, note, birth detail or true rule was found in them.
- Texts and notes are shown as plain text in the browser.

## Open

| ID  | Risk                                                                                                                                                           | Before         |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------- |
| O1  | Nobody but AI has compared the texts with their sources or read the Hindi. The writer, the checkers and the reviewer are AI and can share the same blind spots | Real customers |
| O2  | The first set is small. [Verification](verification.md#how-much-a-report-says) has the numbers                                                                 | Real customers |
| O3  | A release for real customers does not exist: `test` is the only mark. Another mark is a code change that needs the owner's yes                                 | Real customers |
| O4  | The list of blocked words does not understand meaning                                                                                                          | Known limit    |
| O5  | An order that waits with a withdrawn needed text cannot be moved to a newer release. It has to be closed                                                       | Phase 18       |
| O7  | A note is a free text. The page asks for no names, and dates, numbers and links are refused, but a name would be saved                                         | Known limit    |
| O8  | The deployed Functions do not have this version                                                                                                                | Deployment     |

The open risks of [Phase 08](../phase-08/security-review.md#open) stay.
