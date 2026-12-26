# Phase 13 | Website design system | Implementation plan

Written 26 December 2026, on the basis of commit `c2784ab`.

**Status: approved by the owner on 26 December 2026, with all five recommendations, and built.** What is built and proven stands in the [verification](verification.md), also [what differs](verification.md#what-differs-from-the-plan). A draft of the look exists on the owner's computer (`dist/phase-13-sample/`, not in Git).

**One approval covers:** building this on the computer with made-up data, the free downloads in [section 3](#3-parts-and-licences), and the merge once GitHub's checks pass and the security review has no open high or medium finding.

**It does not cover:** paid calls, AI requests to Gemini or Groq, any change on Appwrite, accepting terms, approving or publishing content or legal texts, prices, deployment, Phase 14 or later.

## 0. The answer in brief

- **The birth chart is the brand.** Its square with twelve houses is already on the cover of the PDF. It becomes the logo, and on the start page visitors can press a house and read what it stands for.
- **Same colours and fonts as the PDF:** plum, white, Noto Serif for English headings, Noto Sans for the rest.
- **The customer pages get a Hindi version.** Today only the report itself exists in Hindi. The order form, order page, sign-in and account are English only. This is the largest part of the phase.
- **One set of parts for all pages:** menu, footer, product card, buttons, form fields, messages, loading and error pages. They are shown on one page that exists only during development.
- **Not in this phase:** the start page, product pages and policy pages. Phase 14 builds them from these parts.
- **No step on Appwrite, and no cost.**

## 1. What I checked

Measured today on this computer, on the built pages at phone size.

| Question                               | Result                                                                                                          |
| -------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| How much does a page load?             | About 180 KB for the placeholder start page, 210 KB for sign-in. Scripts 138 and 165 KB, font 36 KB, style 7 KB |
| Do pages fit on 320 and 280 pixels?    | The start page, sign-in, and two error pages do                                                                 |
| Are buttons large enough for a thumb?  | On the same pages yes, all at least 44 pixels high                                                              |
| **What does a rupee sign cost?**       | **168 KB more.** The browser then loads a whole extra font for this one sign. No page shows a price yet         |
| How much does Hindi cost?              | 99 KB for the Hindi font                                                                                        |
| Are the draft's colours readable?      | Yes. Normal text 7.0 or more, where 4.5 is needed. Edges of fields 4.5, where 3 is needed                       |
| Can the chart be used without a mouse? | Yes, tried in the draft with touch size and keyboard                                                            |

| Found on the way                                                                                     | What the plan does                        |
| ---------------------------------------------------------------------------------------------------- | ----------------------------------------- |
| About 160 pieces of text on customer pages exist in English only. Many stand inside the page code    | [Section 6](#6-two-languages)             |
| Every page tells the browser "this is English", also around a Hindi report                           | [Section 6](#6-two-languages)             |
| Customer pages borrow their buttons and fields from the admin area                                   | Shared folder, [section 5](#5-the-parts)  |
| No logo, tab icon, menu, footer, loading page, error page or own "page not found"                    | [Section 5](#5-the-parts)                 |
| The PDF draws the birth chart. The report page shows only the table, although the same data is there | [Decision 4](#12-decisions-for-the-owner) |
| The program part `motion` is installed and used nowhere                                              | Remove it                                 |

**Not checked:** the reference shop AstroShubh. Its pages gave my reader no content. It is not needed, because our look has to be our own.

## 2. The draft

Open [`start.html`](../../dist/phase-13-sample/start.html) and [`order.html`](../../dist/phase-13-sample/order.html), or look at the pictures [phones](../../dist/phase-13-sample/phones.png) and [desktop](../../dist/phase-13-sample/desks.png). The files exist only on the owner's computer.

- The language link at the top switches between English and Hindi. A link at the foot switches between the two looks.
- **A, plum (recommended):** the top of the start page is plum with white lines, like the cover of the PDF. It is easier to remember.
- **B, white:** the same page on white. It is calmer, and closer to other sites.
- All words are drafts. The start page is a picture of where this leads. Phase 14 builds it.

## 3. Parts and licences

| Part                                                                                                                                | Use                                                                          | Licence | Cost |
| ----------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- | ------- | ---- |
| Noto Sans and Noto Serif, already in the project                                                                                    | Smaller web files made from them, kept in the repository with the licence    | OFL-1.1 | Free |
| [`@axe-core/playwright`](https://www.npmjs.com/package/@axe-core/playwright) 4.14.1 with `axe-core`, about 3.5 MB, **new download** | Finds accessibility mistakes in the browser tests. Never part of the website | MPL-2.0 | Free |
| `lucide-react`, already there                                                                                                       | Icons                                                                        | ISC     | Free |

- **The rupee sign gets a tiny font file of its own**, so a price does not load 168 KB.
- The logo is drawn by us from plain lines. No picture banks, no AI pictures, no photos of people.
- Nothing is loaded from other companies: no web fonts from outside, no trackers.

## 4. Colours, type and spacing

| Name | Value     | Use                                             | Contrast        |
| ---- | --------- | ----------------------------------------------- | --------------- |
| Ink  | `#1F1B22` | Text                                            | 17.0 on white   |
| Soft | `#57515C` | Second text                                     | 7.7 on white    |
| Plum | `#5B2A4E` | Logo, main button, links, top of the start page | 11.1 with white |
| Rani | `#F5E1EC` | What is chosen. **The one new colour**          | 13.6 with ink   |
| Mist | `#F6F4F7` | Quiet areas                                     | 7.0 with soft   |
| Edge | `#7A7480` | Edges of fields                                 | 4.5 on white    |

Green, amber, red and blue for messages stay as they are, always with an icon and words.

- **Headings:** Noto Serif in English. In Hindi Noto Sans, as in the PDF. **Text:** Noto Sans, 17 pixels on customer pages, at least 14 anywhere, fields at least 16. Hindi gets more room between lines.
- **Spacing:** 4, 8, 12, 16, 24, 32, 48, 64. **Corners:** 8 for controls, none for areas and cards. **No shadows and no colour gradients.**
- **Widths:** built for 360 pixels first. Changes at 640 and 960. Text never wider than about 75 letters.
- **Movement:** only as an answer to a press. None for people who switched movement off.
- **No dark version** in this phase.
- **The admin area keeps its look.** It gets the shared parts underneath, nothing more.

## 5. The parts

| Group      | Parts                                                                                                      |
| ---------- | ---------------------------------------------------------------------------------------------------------- |
| Frame      | Logo, tab icon, header, phone menu, language link, footer, "skip to content", test strip                   |
| Actions    | Buttons (main, second, danger, link), busy state                                                           |
| Forms      | Field, choice cards, tick box, date, town search, error under the field, list of all errors at the top     |
| Messages   | Notice, short message, question window                                                                     |
| Content    | Product card, price line, numbered steps, order progress, facts list, questions that open, the birth chart |
| In between | Loading, empty, error, page not found, no connection                                                       |

- Shared parts move to `apps/web/src/components/ui`. A test forbids customer pages to import from the admin folder.
- **Every colour and size comes from one place**, `globals.css`. A test refuses loose colour values in page code, apart from the QR code, which must be black and white.
- **The page `/design` shows every part** in both languages and in all states. It answers "not found" in the built app.
- The existing customer pages change over to the new parts: order form, order page, report, sign-in, account. **What they do stays the same.**
- The order page gets the progress line. It shows only states the server really knows, and no invented time.

## 6. Two languages

1. All words of the customer pages move into text files, one entry for each language. A missing Hindi entry stops the build.
2. **The visitor chooses** with the link at the top. A cookie `av_lang` remembers it. It holds only `en` or `hi`, so it says nothing about a person. Without a choice the site is English, also when the browser prefers Hindi: the link is there on every page.
3. Page language and report language are two things. The form suggests the page language for the report, and the customer can change it.
4. The page tells the browser its real language, and a report in the other language is marked as such. Screen readers then speak it correctly.
5. **Public pages get their own Hindi addresses** (`/hi/…`) in Phase 14, so that search engines find both. Private pages keep one address.
6. **The order notice is a legal text and stays a draft.** It gets a Hindi draft with its own version name, and an order keeps the version that the customer really saw. Lawyer and owner still have to approve both.
7. AI writes the Hindi, and a second agent that did not write it checks it against the English. **No person has read it.** It counts as "checked by AI" until the owner says more.
8. For the seven later languages the parts are tested with long and tall text only.

## 7. What an admin may change later

| Free to change                                | Only from a tested list          | Never without a new version of the code             |
| --------------------------------------------- | -------------------------------- | --------------------------------------------------- |
| Site name, notice at the top, contact details | Main colour: plum and three more | Fonts, sizes, spacing, corners, colours of messages |
| Pictures and words of a product (Phase 14)    | Look of the start page, A or B   | Order of the form, anything with program code       |

The three other colours are chosen in the build, and every one has to pass the same contrast checks. This phase **writes down these limits and builds the check** that refuses a bad colour. The switches in the admin area come with Phase 14, when public pages read published settings.

## 8. Limits for speed

| Page on a phone, first visit | Today      | Limit                                    |
| ---------------------------- | ---------- | ---------------------------------------- |
| Scripts, customer pages      | 165 KB     | 180 KB                                   |
| Fonts, English               | 36 KB      | 80 KB, with the serif and the rupee sign |
| Fonts, Hindi                 | 99 KB more | 110 KB more                              |
| Style                        | 7 KB       | 15 KB                                    |

A test fails when a limit is passed. Text is readable before the fonts arrive, and the page must not jump by more than 0.1 (Google's measure for this).

## 9. Threats

| Threat                                        | Answer                                                                                                     |
| --------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| The new look breaks ordering or sign-in       | All present browser tests must pass. Only wording and look may change in them                              |
| A private page leaks through menu or footer   | Same headers as today. No page sends an address or name to others. No links with order numbers in the menu |
| The language cookie is used to follow people  | Two possible values, checked on the server. Anything else counts as English                                |
| A changed colour or text carries program code | Only values from the list. Texts are shown as text, never as HTML                                          |
| `/design` reaches the public                  | It is missing in the built app. A test asks for it                                                         |
| Wrong Hindi in a consent or warning           | Second agent, own version of the notice, still a draft, owner and lawyer decide                            |
| The look promises too much                    | No ratings, customer numbers, countdowns or guarantees. "Price not decided" stays honest                   |

## 10. Tests

- **Every customer page and `/design`**, in both languages, at 280, 320, 360, 768 and 1280 pixels: no sideways scrolling, nothing cut off.
- **Zoom** to 200% and 400%, and text spacing made larger.
- **Accessibility check** with axe on every page: no violation of the rules for level AA (WCAG 2.2).
- **Keyboard only:** menu, language, form, windows and chart. The focus is always visible and never covered.
- **Touch:** every control at least 44 by 44 pixels.
- **Long text:** words twice as long, names of 80 letters, tall letters of Tamil and Telugu.
- **Slow and broken:** fonts blocked, style late, slow phone network, connection lost while ordering.
- **Contrast** of all colour pairs, calculated from `globals.css`. A bad colour must be refused.
- **Missing words:** a removed Hindi entry must stop the build.
- **By eye:** separate agents look at every page in English and in Hindi, phone and desktop, and compare it with this plan.
- All earlier tests, `npm.cmd run check`, and the browser tests in development mode.

## 11. Stages

| #   | Stage                                                              | Needs | Who                                               |
| --- | ------------------------------------------------------------------ | ----- | ------------------------------------------------- |
| 1   | Colours, fonts, logo, limits and their tests                       | -     | Main model                                        |
| 2   | Shared parts and `/design`                                         | 1     | Main model                                        |
| 3   | Texts out of the code, language choice, Hindi version, notice      | 1     | Main model. The Hindi is checked by another agent |
| 4   | Order form, order page, report, sign-in and account change over    | 2, 3  | Main model                                        |
| 5   | Loading, error, not found, no connection. Slow and narrow tests    | 4     | Main model                                        |
| 6   | At the same time: pages by eye in English, in Hindi, all new texts | 5     | Separate Sonnet agents that built nothing         |
| 7   | Independent security review, fixes, second look                    | 5     | Own-model agent that built nothing                |
| 8   | Full checks, notes, pull request, merge                            | 6, 7  | Main model                                        |

A local commit follows each stage. **To undo:** revert the merge. There is no data and no table to change back.

## 12. Decisions for the owner

| #   | Question                                                    | Recommendation                                                                                                                              |
| --- | ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Look A (plum) or B (white)?                                 | **A.** It matches the PDF and is easier to remember                                                                                         |
| 2   | Is the birth chart the logo?                                | **Yes.** It is ours, simple, and works in tiny sizes. A search for similar trademarks is still needed before launch, and I can't replace it |
| 3   | All customer pages in Hindi now?                            | **Yes.** The roadmap asks for both languages. Later it would mean touching every page twice                                                 |
| 4   | Draw the birth chart on the report page too, as in the PDF? | **Yes.** The data is there. It costs nothing                                                                                                |
| 5   | Dark version?                                               | **No**, later if customers ask                                                                                                              |

"Approve the plan" means these five recommendations.

## 13. Done when

| Roadmap item                                            | Proof                                                                     |
| ------------------------------------------------------- | ------------------------------------------------------------------------- |
| Brand, colours, type, icons, spacing, widths            | [4](#4-colours-type-and-spacing), `/design`, contrast test                |
| Shared parts                                            | [5](#5-the-parts), import test                                            |
| Local fonts, languages, labels, keyboard, less movement | [6](#6-two-languages), [10](#10-tests)                                    |
| Changeable brand values and limits written down         | [7](#7-what-an-admin-may-change-later), refused bad colour                |
| Touch, narrow screens, long text, slow loading          | [8](#8-limits-for-speed), [10](#10-tests)                                 |
| Exit check: both languages, contrast, keyboard, zoom    | Pages looked at by separate agents, and one set of pictures for the owner |

**What this phase cannot prove:** that customers like the look, that the Hindi sounds natural to them, how it runs on a real old phone, and whether the logo is free to use as a trademark.
