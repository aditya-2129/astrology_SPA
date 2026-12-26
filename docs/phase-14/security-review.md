# Phase 14 | Security review

An independent AI agent that did not write the code reviewed the branch `phase-14/pages` on 26 December 2026, three times: the finished code, the fixes, and the last changes. It changed nothing and did not open `.env.local`. It found **no high point, one medium and eleven low ones**. All are closed. The very last fixes, points 10 to 12, were tested and not looked at again by the reviewer.

## Findings

| #   | Finding                                                                                                                                                              | Weight | What was done                                                                                                   |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ | --------------------------------------------------------------------------------------------------------------- |
| 1   | If the price changed while someone filled in the order form, the order took the new price without a word                                                             | Medium | The form sends the price of the screen. Another price is refused, nothing is saved, and the page asks to reload |
| 2   | The word list for forbidden promises did not look at category names, the line at the top and the contact details. An administrator could publish a new category name | Low    | They are checked. The owner publishes category names                                                            |
| 3   | A damaged page showed an error although a good copy was in memory                                                                                                    | Low    | The last good words stay for up to a day. Never for a notice, because people agree to it                        |
| 4   | From a damaged release one could go back to an empty website without being asked                                                                                     | Low    | It needs the express yes                                                                                        |
| 5   | While a product was paused, no page could be published, also no corrected policy                                                                                     | Low    | A pause stands in the product alone and stops nothing else                                                      |
| 6   | An administrator could end a product for good that was on the website, which also closes the way back                                                                | Low    | Owner only                                                                                                      |
| 7   | A long page in Hindi was too large to be saved                                                                                                                       | Low    | A larger limit for the two addresses that take page words, and only there                                       |
| 8   | After the first fix of 5, a product that was paused during a publication did not come back when sold again                                                           | Low    | Closed with the new rule in 5                                                                                   |
| 9   | An ordinary address such as "Flat No. 1" counted as praise and stopped every publication                                                                             | Low    | Only a hint for contact details, which are owner-only anyway                                                    |
| 10  | An owner could publish an ordinary change of their own without a second person by adding a price to it                                                               | Low    | Only the price itself counts as owner-only. A test tries the mixture                                            |
| 11  | The emergency command for going back took a lost connection for damage and could empty the website                                                                   | Low    | Only real damage counts. A test breaks each reading once                                                        |
| 12  | A category with the address `contact` was checked as softly as the contact details                                                                                   | Low    | The exception belongs to the contact details only                                                               |
| 13  | Links, pictures and choices could not be seen when approving words                                                                                                   | Note   | They are listed, also in the comparison                                                                         |
| 14  | Someone could change words between the check and the handing in                                                                                                      | Note   | Both happen on the same reading                                                                                 |
| 15  | Going back to typed words could bring older ones after a save, or lose them                                                                                          | Note   | They follow the last save                                                                                       |
| 16  | A visitor could wait ten seconds although a copy was at hand. Amounts in dollars were accepted by the server. Swapped texts were called "not different"              | Note   | Two seconds. Rupees only. The comparison says that the order changed                                            |

## Accepted

- **An order without a price is possible in tests.** The form then says that nobody has decided on a price. **Before a release can be marked for real customers (Phase 21), such an order must be refused.** Today no code can set that mark.
- **The first release of a new database** can hold contact details that nobody approved one by one. Only the owner can publish it.
- **An address typed as plain text** in a page is not recognised in every form. It is never a link.
- **Two rare refusals** show a general message instead of the exact reason.
- **An owner publishes their own work** when nobody else is allowed to publish it, for example a price. With a second owner, two people are needed.

Still open from before: [Phase 11](../phase-11/security-review.md#open) and [Phase 12](../phase-12/security-review.md#open).

## Looked at and found sound

Drafts and approved pages outside the release at every public address. The rights of visitors, editors, administrators and the owner on every new address. The identity that reads for visitors can read no customer, order or report and can write nothing. Texts and links are never used as HTML. Fixed targets for the language address. Repeated and simultaneous orders. Notices and agreements. Going back and simultaneous publishing. No key, private file or real person's data is in the change.

**Not looked at by the reviewer:** Appwrite, a deployed site, limits against very many visits, the new screens in a browser, and the quality of the texts.
