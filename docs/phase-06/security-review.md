# Phase 06 | Security review

24 December 2026. Code reading and tests on this computer with made-up data. An independent reviewer, who had not written the code, read the whole change against [the plan](implementation-plan.md) and ran small scripts to confirm suspicions. The writer fixed the findings. The reviewer then tried to break the fixes: they held, except that one limit was incomplete and three smaller points came up (R7 to R10). Those are fixed and tested, but not reviewed again.

**Result: no high finding. Five medium and five low findings, all fixed except R6, which is an accepted risk.**

## Findings

| ID  | Severity | Defect                                                                                                                                          | Fix and test                                                                                                                                        |
| --- | -------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| R1  | Medium   | A session, remembered browser or recovery code that ended during a request could still be used by it. One recovery code could open two browsers | The access is read again after the account, and every end changes the account. `accounts-review.test.ts` interrupts requests at every read and save |
| R2  | Medium   | A few addresses could fill the sign-in limit and keep an owner from stopping a change of number for 48 hours                                    | A remembered browser has extra starts of its own, before the shared limit                                                                           |
| R3  | Medium   | Changes in an account had no limit. One account could use up the database quota that ordering needs too                                         | Limits for adding orders, remembering browsers and new recovery codes                                                                               |
| R4  | Medium   | "Stop this change" also ends the recovery code. An owner whose sign-in was older could not get a new one and lost the account                   | A fresh sign-in comes first. Stopping without it is possible, and the page says what it means                                                       |
| R5  | Low      | A browser forgotten at the last moment could still change the number without waiting                                                            | Checked again at the moment of saving. The same for the recovery code when a change is asked for                                                    |
| R6  | Low      | Two people who both have the recovery code can restart each other's 48-hour wait for ever                                                       | Accepted, see O5                                                                                                                                    |
| R7  | Medium   | Rest of R3: "Forget the others" wrote to the database even with nothing to forget                                                               | Nothing is saved when nothing changes                                                                                                               |
| R8  | Low      | From the fix of R2: a stolen session could use up the owner's extra starts                                                                      | Counted for the remembered browser itself, apart from sessions. When they are used up, the normal limits count                                      |
| R9  | Low      | From the fix of R3: five accounts could stop everyone from removing orders                                                                      | Removing is not limited. It needs an earlier, counted addition                                                                                      |
| R10 | Low      | One damaged message could make a whole call from WhatsApp fail                                                                                  | Such a message is skipped, the others count                                                                                                         |

## Held up

- A message that someone was tricked into sending, or a number that changed hands, opens only a new and empty account.
- Only a call with Meta's signature over the exact body, for our number, inside the time, is accepted. It works once and signs nobody in.
- No answer, log or limit depends on whether a number is known. None of the three access roles can list or search customers.
- Every session has a new secret. A repeated answer gives back only its own session. Other websites cannot trigger any action.
- An order is added only with its own cookie and the same number. All refusals look the same.
- Admin and customers share no cookie, key, code or user. Incomplete settings mean off.
- The WhatsApp simulator refuses any Appwrite setting, and any address other than this computer.

## Open

| ID  | Risk                                                                                                                                                                                    | Before                             |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------- |
| O1  | No real WhatsApp message was ever received. Meta's real calls, a business account and its settings are not tested                                                                       | Live sign-in                       |
| O2  | Someone tricked into sending the text gives their number to a stranger's new, empty account. They can still open their own                                                              | Accepted, explained in the message |
| O3  | A few addresses can pause sign-in for new browsers, and accounts can pause adding orders for a day. Ordering goes on. A human check adds an outside service, so it is an owner decision | Public launch                      |
| O4  | Many accounts together could still use up the Free plan's reads or writes. Status questions are not limited by the server. There is no alert                                            | Public launch                      |
| O5  | An owner whose number is gone, and whose recovery code someone else has too, may need a person to help. There is no support process                                                     | Phase 18                           |
| O6  | Losing the number, the remembered browsers and the recovery code means losing the account. That is intended                                                                             | Accepted                           |
| O7  | The clean-up does not run by itself. Digests of ended sign-ins stay until it runs                                                                                                       | Real customers                     |
| O8  | On Appwrite the server key can reach every table. The narrow access is enforced in our code only                                                                                        | Known since Phase 02               |
| O9  | The visitor's address and cookies on a real site are not tested. The limits for an address depend on it                                                                                 | Public launch                      |
| O10 | The account notice needs a lawyer                                                                                                                                                       | Real customers                     |
