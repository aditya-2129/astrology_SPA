# Phase 05 | Security review

24 December 2026. Code reading and tests on this computer with made-up data. The review itself did not use Appwrite. The [Appwrite checks](verification.md#appwrite-results) came later. An independent reviewer, who had not written the code, read the whole change against [the plan](implementation-plan.md) and ran small scripts to confirm suspicions. The writer then fixed the findings. The reviewer then checked the fixes: all six hold, and four smaller problems came up (R7 to R10). Those are fixed and tested, but not reviewed again.

**Result: no high finding. Two medium and eight low findings, all fixed.**

## Fixed

| ID  | Severity | Defect                                                                                                                                                                   | Fix and test                                                                                                                                                                    |
| --- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| R1  | Medium   | After a lost answer, pressing the button again about two hours later, or on a device with a wrong clock, could place a second order                                      | A form that was sent keeps its checkout until the server says it ended. An order the page did not know about is shown before another is placed. Browser test with a moved clock |
| R2  | Medium   | Sending an order again still answered after access was removed or expired, or the order was cancelled. A copied cookie could confirm that an order and its details exist | The access check comes first and gives the same `order_unavailable`. `checkout-access.test.ts`, E-07                                                                            |
| R3  | Low      | A keyed digest of the sent details stayed on the order after deletion, as did relation and time precision                                                                | The digest is removed and the two values are neutralised. `retention.test.ts`, H-05                                                                                             |
| R4  | Low      | A guest cancelling at a certain moment made a worker stop its batch instead of taking the next job. The data stayed right                                                | The claim skips that job. `retention.test.ts`, both ways it can happen                                                                                                          |
| R5  | Low      | The clean-up could close an order whose paid operation still had an unknown result                                                                                       | Such orders wait. `retention.test.ts`                                                                                                                                           |
| R6  | Low      | Opening a fourth form silently ended the first, and could lose an order being saved                                                                                      | Forms younger than 10 minutes are kept, up to 10 together with orders. `checkout-access.test.ts`                                                                                |
| R7  | Low      | An order stuck on an operation nobody settled kept its details for ever                                                                                                  | Details go at the latest date, 210 days after the order. The job stays to be settled. `retention.test.ts`                                                                       |
| R8  | Low      | One damaged order row stopped the whole clean-up                                                                                                                         | It is erased like the others and stays marked as damaged. `retention.test.ts`                                                                                                   |
| R9  | Low      | A browser could collect 19 orders instead of 10                                                                                                                          | Orders and open forms share one limit. `checkout-access.test.ts`                                                                                                                |
| R10 | Low      | A form could get stuck when its order was removed in another tab                                                                                                         | The page says so, and the next press starts afresh. Browser test                                                                                                                |

R4 changed the shared job code. One existing test of the hosted checker (H-09) used the now handled error as its example of an unhandled one, so its example changed. What it expects did not. **The Functions on `arthaveda-dev` still run the older code.**

## Held up

- A typed number changes nothing: same answers, same cookie shape and the same database steps for a known and a new number. Checkout cannot read, list or change customers, profiles or choices.
- An order opens only with this browser's cookie. Missing, foreign, changed, expired and revoked look the same.
- Order, job, customer, profile, choices and access are saved together or not at all, also with failures injected around the save.
- Details of an open order are never deleted. A guest cancelling and a worker starting at the same moment: exactly one wins.
- No personal value in logs, addresses, answers, audit rows or browser files.
- Moving the admin cookie, origin and limit helpers did not change their behaviour. All admin tests pass.

## Open

| ID  | Risk                                                                                                                                                                                          | Before                    |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------- |
| O1  | Checked on Appwrite: transactions, indexes, races, refusal of strangers ([results](verification.md#appwrite-results)). Not checked: cookies and the visitor address header on a real site     | Public launch             |
| O2  | The clean-up does not run by itself and empties rows instead of removing them. Choices, tokens, finished jobs and counters are not deleted yet                                                | Real customers            |
| O3  | Orders are limited, but opening forms and pages is not. Someone could use up the Free plan's reads. A form visit cost about 270 reads before the fix of 24 December, and costs far fewer now  | Public launch             |
| O4  | Someone with many addresses can pause ordering for everyone. A human check adds an outside service, so it is an owner decision                                                                | Public launch             |
| O5  | Notice text, the 3-year period for choices, and whether a proof without a name is enough need a lawyer                                                                                        | Real customers            |
| O6  | A buyer can lie about age, agreement or the number. No message is sent to a typed number                                                                                                      | Accepted                  |
| O7  | On Appwrite the server key can reach every table. The narrow access is enforced in our code only                                                                                              | Known since Phase 02      |
| O8  | An order with an unsettled paid operation cannot be closed by the clean-up, which reports it as `waiting`. There is no tool to settle one yet                                                 | Paid operations, Phase 07 |
| O9  | If the answer to a cancellation is lost after the browser already dropped its cookie, the page says that the order can't be opened instead of confirming the deletion. The order is cancelled | Accepted                  |
