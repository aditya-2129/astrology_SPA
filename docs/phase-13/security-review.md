# Phase 13 | Security review

An independent AI agent that did not write the code reviewed the branch `phase-13/plan` on 26 December 2026. It changed nothing and did not open `.env.local`. It found **no high and no medium point, four low ones and two notes**. After the fixes it looked a second time: **everything is closed or accepted**, and the fixes brought no new low, medium or high point.

## Findings

| #   | Finding                                                                                                                                                                                                                                         | Weight | What was done                                                                                                                                                               |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | The drawing of the birth chart brought our whole core package into the browser files of the two admin pages for reports, with code for encryption. No key or name of a setting was in it, but the next server text could have gone along unseen | Low    | The words come as data now. A test follows every import of a browser file, and the build stops when it finds encryption code there. The test was tried with the old mistake |
| 2   | Pressing the language link while a recovery code is shown could lose the code, if the connection broke at that moment. The code is shown only once                                                                                              | Low    | No language link on that page                                                                                                                                               |
| 3   | The warning in the Hindi sign-in message was weaker than the English one. Whoever starts the sign-in chooses the language, not the person who gets the text                                                                                     | Low    | It says again "not signing in yourself? delete this", in Hindi and in English                                                                                               |
| 4   | Someone agrees in English, later cancels in Hindi: the note about the withdrawal names the Hindi notice, which that page does not show                                                                                                          | Low    | Accepted, [below](#accepted)                                                                                                                                                |
| 5   | The start page and unknown addresses had no protection against being framed. They show nothing personal                                                                                                                                         | Note   | Basic headers for every address                                                                                                                                             |
| 6   | The language address checks fewer things than our other addresses                                                                                                                                                                               | Note   | Accepted, [below](#accepted)                                                                                                                                                |

The second look added one note: the new test did not follow imports of a whole folder. It does now.

## Accepted

- **A withdrawal names the language of the page, not a notice that was shown.** The row of the agreement itself stays correct. The services for orders and accounts may write such rows but never read them. Reading them only to copy a name would cost more protection than it gives.
- **`POST /api/language` has no check of its own for the sender's address.** It takes only JSON, which another website cannot send without our permission, and refuses what the browser marks as foreign. The worst case is a page in the other language.
- **If the connection breaks right after a change of language,** the browser may load the page again. What was typed in the order form is then lost. Without a connection from the start, nothing happens and a message says so.

Still open from before: [Phase 11](../phase-11/security-review.md#open) and [Phase 12](../phase-12/security-review.md#open).

## Looked at and found sound

The agreement is tied to the version on the screen, a change of language asks again, unknown versions are refused, and a repeated order keeps its first notice. The language cookie holds two possible words and has no effect on a sign-in. Private pages keep their headers. Error pages show no cause, and missing and foreign orders look alike. No text is ever used as HTML. `/design` is missing in the built files. In the admin area only looks moved, no sign-in, session or right. The only new package is a test tool. No secret and no personal data in the changes.

**Not looked at by the reviewer:** Appwrite, real WhatsApp, a deployed site, and the quality of the Hindi.
