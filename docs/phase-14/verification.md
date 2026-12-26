# Phase 14 | Verification

**Status, 26 December 2026: built and checked on this computer with made-up data.** The start page, report pages, sample, policies and help pages come from published settings, in English and Hindi, and can be changed, published and taken back in the admin area without a change of code. It also ran on `arthaveda-dev`, where the drafts are [published as a test](#appwrite). **Nothing is deployed.** All page texts are drafts by AI. No lawyer has read them, no person has read the Hindi, and there is no price. [Plan](implementation-plan.md) · [Security review](security-review.md) · [Draft texts](content-draft.md)

## Roadmap items

| Item                                                   | Result                                                                                                                                                       |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Start page, categories, lists, one page file           | Every public page, also a second product, goes through `app/(public)/[[...path]]`. Categories appear in menus from the second one on                         |
| Gallery, price, content, form, questions, sample       | From approved settings. **The form only in part:** the page says what is asked and leads to the present order form                                           |
| Real voices, true delivery promises, marked samples    | There are no customer voices and no place for them. Delivery is the private order page only. Samples are marked on the page and on every PDF page            |
| Contact, support, privacy, consent, delivery, policies | Written as drafts with their gaps in [brackets]. **Not finished legally**                                                                                    |
| Titles, preferred addresses, sitemap, rules            | Both languages point to each other. Everything stays closed for search engines until two locks are opened                                                    |
| Preview and checks before publishing                   | The preview uses the code of the public page. Checks look for missing languages, dead links, gaps, forbidden promises, missing price, form, report or sample |
| Exit check                                             | [Below](#the-exit-check). On this computer, and by the program's own parts [on `arthaveda-dev`](#appwrite)                                                   |

## The exit check

`tests/e2e/admin-pages.spec.ts` does it in the built app, on a phone and a desktop size, with four people: owner, administrator, editor, visitor.

1. The administrator creates a second product with its own address and a price.
2. The editor writes its page. It is not found at any public address, also not by someone signed in as an admin.
3. A sentence with a promise is refused. The corrected one is handed in, and its words are fixed.
4. The owner approves the words. Without the product the page is stopped. The administrator may not publish the price. The owner publishes both.
5. The visitor sees the page and price, in both languages.
6. A change is published and taken back. Then colour and top of the start page are published: the older page stays, as it should.
7. The product is paused and disappears at once. At the end everything is taken off again.

## What was repaired on the way

The plan named a mistake from Phase 03: after going back, the next publication brought the newer product version back by itself. The next release is now built from the active one. A test repeats the exact case.

## Pages

Every page was opened in both languages, at 280 to 1280 pixels, with letters twice as large, wider spacing, keyboard, axe (WCAG 2.2 AA) and all four colours, without JavaScript, and with a damaged or silent database.

Loaded on a first visit, on a phone. The sizes are what travels over the network:

| Page            | Scripts (limit 180 KB) | Style (15 KB) | Fonts, English (80 KB) | Fonts, Hindi (190 KB) | Pictures (250 KB) | Jump (0.1) |
| --------------- | ---------------------- | ------------- | ---------------------- | --------------------- | ----------------- | ---------- |
| Start page      | 147 KB                 | 8 KB          | 51 KB                  | 143 KB                | none              | under 0.04 |
| Dhan Yog report | 147 KB                 | 8 KB          | 51 KB                  | 143 KB                | at most 161 KB    | none       |
| Sample          | 147 KB                 | 8 KB          | 51 KB                  | 143 KB                | none              | none       |
| Privacy         | 147 KB                 | 8 KB          | 51 KB                  | 143 KB                | none              | under 0.01 |

## What the checkers found

Agents that had built nothing looked at all pages in English, at all pages in Hindi, and used the admin screens like a new person. The main model fixed and looked again.

| Found                                                                                             | Done                                                          |
| ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| With an administrator in the team, nobody could publish a price that the owner had entered        | The owner can, for prices and contact details only            |
| While a product was paused, the start page still led to it, and nothing else could be published   | Links to it disappear with it, and a pause stops nothing else |
| Typed words were lost with the browser's back button, and one press removed a part of a page      | The words come back. Removing and cancelling ask once more    |
| A price above the limit was accepted and refused much later without a reason                      | Refused where it is typed, with the limit                     |
| Messages such as "Draft saved" stood below the visible screen                                     | They stay in sight                                            |
| The check before publishing did not say which price or words change                               | It names product and price, and links to the words            |
| English changed and Hindi forgotten: nothing said so                                              | A warning before the approval                                 |
| Cards offered a report as if it could be ordered. Some sentences promised more than is true today | "You can't order yet", and more exact words                   |
| 18 points in the Hindi: stiff words, unclear buttons, one wrong meaning                           | Corrected. One in the account notice waits for the lawyer     |

**Left as it is, for Phase 18:** the history does not list what each release changed, colour and banner have no preview before publishing, and some screens show internal names such as `dhan_yog 1`.

## Tests

| Check, on this computer                                    | Result       |
| ---------------------------------------------------------- | ------------ |
| Lint, formatting, types                                    | Clean        |
| Unit and integration tests                                 | 1,906 passed |
| Browser tests of the built app, phone, desktop and sign-in | 192 passed   |
| Browser tests in development mode, phone and desktop       | 182 passed   |
| Plan for Appwrite, packages of both Functions, build       | Passed       |

These are the parts of `npm.cmd run check`, run side by side, and after them the development mode.

GitHub's first run failed: the two sample PDFs had stayed on this computer, because the repository ignores every PDF. Exactly these two are allowed now, and every other PDF is still kept out.

## Appwrite

The owner said yes to steps A1 to A5 of the [plan](implementation-plan.md#11-database-and-appwrite). They ran once on `arthaveda-dev` on 26 December 2026, with `scripts/site-hosted.ts`, in under five minutes. The same steps had passed before against the database in memory (`site-hosted-checks.test.ts`). With that test there are 1,907 unit and integration tests. One older test, the packing of the Functions, went over its limit of five seconds on this computer and has 30 now.

| Step | Result                                                                                                                                                                                                |
| ---- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A1   | As expected: only the two tables of migration `0014` were missing                                                                                                                                     |
| A2   | Both tables are added. A second run changed nothing. Strangers can neither read nor list them                                                                                                         |
| A3   | 14 pages in two languages, one category and two products, one of them made up                                                                                                                         |
| A4   | All 13 checks passed: hidden before publishing, every page open in both languages, gone after going back, there again, one page changed and taken back, and it stayed away after the next publication |
| A5   | The 28 addresses together needed 33 reads. Opened a second time they needed none for a short while                                                                                                    |

- **Nobody approved the words.** The pages are "in review", and the release is marked as a test with 111 open points. Form, call plan, report and PDF template are still "in review", so an order is refused.
- **Sizes:** the largest page has 4,104 characters, all saved versions together 60,118, and the release 13,796.
- **Speed, from this computer:** 2.4 seconds for the very first page of a new server process, mostly 0.2 to 0.3 seconds for the next ones and up to one second, then from memory.
- **What stays there:** release 13 with the test pages, 30 rows of pages (the second product's page has two versions), one category, two products, and the older releases. Other counts did not change. No order was placed.
- **To undo:** go back to activation 7, the last one without pages. The tables stay.
- **Not covered:** the pages were read through the website's own code with its own restricted rights, but not in a browser and not from a deployed site. The key was the `dev` key, not the narrow one that the website should get.

## What differs from the plan

- The owner alone also publishes names of categories, because nobody else has approved those words.
- A pause stands only in the product, not in the release. So a paused product comes back without another release.
- The order form sends the price of the screen. The plan only said that the present price is shown.
- If a new version of a page can't be read, its last good words stay for up to a day. Notices are never shown from such a copy.

## Not proven

- Anything at a public address: how fast the pages are there, how many reads real visits cost, and how often new server processes start.
- That visitors understand or like the pages, and that the Hindi sounds natural to them.
- That the policies are legally right. They are drafts with gaps.
- How the site runs on a real old phone, in Safari or in Firefox, or with a real screen reader.
- Very many visits at the same time.
