# Phase 13 | Verification

**Status, 26 December 2026: built and checked on this computer with made-up data.** All customer pages have one look and exist in English and Hindi. Ordering, sign-in, account, report and PDF download do the same as before. Nothing is published or deployed, and nothing changed on Appwrite. **No person has read the new Hindi, as far as we know**, and both notices are drafts. [Plan](implementation-plan.md) · [Security review](security-review.md)

## Roadmap items

| Item                                       | Result                                                                                                                                                                        |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Brand, colours, type, icons, spacing       | Look A, plum. The birth chart is the logo and the tab icon. All values stand in `globals.css`                                                                                 |
| Shared parts                               | Header, phone menu, footer, buttons, fields, choice cards, messages, dialogs, progress, steps, product card, price line, chart, loading and error pages. `/design` shows them |
| Local fonts, languages, keyboard, movement | Own font files only. Every word of the customer pages in two languages. Skip link, menu, form and chart work by keyboard. No movement for people who switched it off          |
| What an admin may change                   | Four tested main colours. The check refuses any other. The switch in the admin area comes with Phase 14                                                                       |
| Touch, narrow screens, long text, slow     | [Below](#tests-of-the-look)                                                                                                                                                   |
| Exit check                                 | Every page looked at in both languages, on phone and desktop, by two agents that built nothing and by the main model                                                          |

## Tests of the look

`tests/e2e/site.spec.ts` opens the start page, order form, form with errors, check page, order, waiting and stopped orders, both reports, every step of sign-in, the account and its dialogs, the missing page and, while developing, `/design`.

| Check                                                   | Result                                                                                          |
| ------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| 280, 320, 360, 640, 768 and 1280 pixels, both languages | Nothing scrolls sideways or is cut off. 640 and 320 are also a computer screen at 200% and 400% |
| Letters twice as large, and wider spacing (WCAG 1.4.12) | Nothing cut off                                                                                 |
| axe, rules of WCAG 2.2 level AA                         | No violation. Contrast also for the three spare colours                                         |
| Touch                                                   | Every control at least 44 by 44 pixels. Links inside a sentence are as tall as their line       |
| Fonts blocked, no JavaScript                            | Pages stay readable. A report needs no JavaScript. Form pages say that they need it             |
| Connection lost while ordering                          | A line at the top says so, and what was typed stays                                             |
| Language changed while ordering                         | What was typed stays. The agreement has to be ticked again                                      |
| `/design` in the built app                              | Not found                                                                                       |
| A page that fails                                       | Tried once by hand in Hindi: the error page shows, without the cause                            |

Loaded on a first visit in the built app, on a slow phone network:

| Page           | Scripts (limit 180 KB) | Style (15 KB) | Fonts, English page (80 KB) | Fonts, Hindi page (190 KB) | Jump (0.1)   |
| -------------- | ---------------------- | ------------- | --------------------------- | -------------------------- | ------------ |
| Order form     | 175 KB                 | 8 KB          | 53 KB                       | 147 KB                     | under 0.01   |
| Sign-in        | 173 KB                 | 8 KB          | 53 KB                       | 147 KB                     | at most 0.05 |
| A Hindi report | 163 KB                 | 8 KB          | 152 KB, for its Hindi       | 147 KB                     | at most 0.03 |

## What the checkers found

Three agents that had built nothing: one looked at the English pages, one at the Hindi pages, and one compared all new Hindi with the English. The first two had 223 pictures of parts of pages, phone and desktop, and left out only later parts of a report in the other language. After the fixes, the language checker read the changed words again. The changed pages were looked at again by the main model only.

| Found                                                                                                | Done                                                             |
| ---------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| The table of money houses was wider than a phone, and only sideways scrolling showed the last column | Fits at 360 pixels                                               |
| Two stopped order pages had no way on                                                                | A link to the start page                                         |
| "पहुँच हटाएँ" (remove access) is hard to understand                                                     | New words. The first new words sounded like cancelling, so again |
| The warning in the Hindi sign-in message read like a statement                                       | New words, in Hindi and English                                  |
| "भूल जाएँ" (forget the browser) reads as if the person should forget something                         | "याद न रखें"                                                       |
| Smaller points of wording in both languages, one in the draft of the Hindi order notice              | About 20 texts improved                                          |

Our own tests found more: a Hindi sign-in message too long for a QR code, one Hindi word in the header that loaded the whole Hindi font for English visitors, a language link too narrow for a thumb, and a button whose spoken name differed from its text.

**Left as it is:** the report has its own approved words, so remarks about them were not acted on. "Ended sign-ins are emptied" in the English account notice is unclear, but the text is older than this phase and waits for the lawyer. Some Hindi words are written without the dot (आखिरी, खर्च), like the approved report texts.

## Tests

| Check, on this computer                                    | Result       |
| ---------------------------------------------------------- | ------------ |
| Lint, formatting, types                                    | Clean        |
| Unit and integration tests                                 | 1,805 passed |
| Browser tests of the built app, phone, desktop and sign-in | 108 passed   |
| Browser tests in development mode, phone and desktop       | 100 passed   |
| Plan for Appwrite, packages of both Functions, build       | Passed       |

These are the parts of `npm.cmd run check`, and after it the development mode. All earlier browser tests still pass. Changed in them: a few expected words, one order that is now placed in Hindi, and the number of cookies it leaves. The admin area passes its tests unchanged.

GitHub's checks of the pull request passed. Its repeat run on `main` after the merge failed once, in an admin test on the phone size: the sign-in codes changed at the half-minute, just between two tries of the test. The server was right to refuse them. The test now makes one more try with the newest code.

## What differs from the plan

- The Hindi sign-in message is shorter than the English one and ends with a warning in both languages. A QR code has little room for Hindi letters.
- The order form has a language link but no menu, and the page with a recovery code has neither. A press there would lose something.
- The browser tests place their one Hindi order in `checkout.spec.ts`, because the site allows ten orders an hour from one address.
- Simple protection against framing now covers all pages, not only private ones.

## Who approved words and notice

On 26 December 2026 the owner approved the plan with the look and the merge. The finished pages were shown as pictures before the merge. On the same day, after the merge, the owner wrote in the chat: "I approve the words on the customer pages".

- **What it covers:** the words of the customer pages in English and Hindi as merged in `c48adcb`, in `apps/web/src/text`. Later words need a new yes.
- **What it does not cover:** the order notice and the account notice. Both stay drafts in both languages until a lawyer has read them and the owner approves them. It publishes nothing either.
- **What the owner had:** pictures of most pages in both languages, and the running site on their computer. Rare messages, such as those for errors, were not shown one by one.
- **What it does not say:** that a person has read the Hindi. As far as we know, only AI has checked it.

## Not proven

- That customers like the look, and that the Hindi sounds natural to them. A person still has to read it.
- How the site runs on a real old phone, in Safari or in Firefox. The tests use Chromium only.
- How screen readers speak the pages. Only the rules were checked, not a real one.
- That the logo is free to use as a trademark.
- Anything on Appwrite or a public address: this phase was tested only on this computer and on GitHub.
