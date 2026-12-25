# Phase 11 | Security review

An independent AI agent that did not write the code reviewed the branch `phase-11/plan` on 26 December 2026. It changed nothing, sent no request and did not open `.env.local`. Its first look found **no high, two medium, four low findings and three notes**. After the fixes it looked a second time, with its own tests: **all six are closed.** It then found one more low point and four notes. A third look confirmed those fixes too, and a last one found nothing wrong with the change of the spending counter that the [Appwrite steps](verification.md#appwrite) had led to. **No high or medium finding is open.**

## Findings

| #   | Finding                                                                                                                                                                           | Weight | What was done                                                                                                                             |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ | ----------------------------------------------------------------------------------------------------------------------------------------- |
| M1  | The check before an approval looked at the saved report again, but forgot what only the engine could find, such as an evidence that does not fit. Such a report could be approved | Medium | The codes of the engine count in every later check, on the page, at the approval and at delivery. Without them a report counts as damaged |
| M2  | A person kept a report back. The new version could then go out without anyone looking at it                                                                                       | Medium | Every version after the first waits for a person, also after a correction of the birth details                                            |
| L1  | The pages under `/account/orders` did not have the headers that keep a private page out of caches and frames                                                                      | Low    | All pages under `/account` have them. A test fails if a later page about a person lacks them                                              |
| L2  | After the last day a report stayed readable until the clean-up ran, and nothing runs it by itself yet                                                                             | Low    | The day itself counts, for the customer and in the admin area                                                                             |
| L3  | "Read your report" stayed on the page after the report was deleted                                                                                                                | Low    | The clean-up removes the reference, and the button looks at the day                                                                       |
| L4  | A new version that was waiting could be told to throw its answers away. It would then have calculated again, with new calls                                                       | Low    | Refused                                                                                                                                   |
| L5  | Second look: after the last day the admin page still showed the private note of a decision                                                                                        | Low    | A note ends with its report                                                                                                               |

Smaller remarks of the second look, all fixed: the admin page failed for an order with 50 versions, the text for a missing answer promised too much, and an order without its closing date stayed readable up to 30 days longer.

## Open

- **One key opens everything.** The customer data key protects names, birth details, answers and now reports, and the admin site needs it to show a report. This is known since Phase 05. Separate keys are a decision for the time before the first deployment.
- **State and check result are not encrypted.** Someone who can already write to the database could change "waiting" to "approved" or empty the list of problems. They could not change or exchange the report itself: encryption and a keyed checksum notice it. Database access is limited to the server key and the owner.
- **The note of a decision is free text.** It refuses numbers, dates, links and emails, but it cannot recognise a name. The page asks not to write one.
- **The clean-up still does not run by itself.** That needs a deployment, which is not approved. Expired reports are closed to everybody, but their encrypted rows stay until someone runs it.

## Looked at and found sound

Who may open a report (order cookie, account, admin right), the same answer for a missing and a foreign order, encryption bound to table, row and field, the single transaction for report, order and job, two workers at once, decisions with fresh code and record, no call to AstrologyAPI from a new version, plain text only on the pages, and logs without words of a report.

**Not looked at by the reviewer:** the hosted project, headers of a deployed site, and the finished browser files. The [Appwrite steps](verification.md#appwrite) and the build check cover a part of it.
