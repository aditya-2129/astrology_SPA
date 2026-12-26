# Phase 14 | Start page, product pages and policy pages | Implementation plan

Written 26 December 2026, on the basis of commit `97cfa73`.

**Status: approved by the owner on 26 December 2026, with all six recommendations of section 14.** It is built and checked with made-up data ([verification](verification.md), [security review](security-review.md)). The owner then also allowed the steps of [section 11](#11-database-and-appwrite), and they are [done](verification.md#appwrite). All page texts are drafts and stand in [their own file](content-draft.md). A draft of two pages exists on the owner's computer (`dist/phase-14-sample/`, not in Git).

**One approval covers:** building this on the computer with made-up data, the recommendations in [section 14](#14-decisions-for-the-owner), and the merge once GitHub's checks pass and the security review has no open high or medium finding. Nothing new is downloaded or installed.

**It does not cover:** any change on Appwrite (the steps in [section 11](#11-database-and-appwrite) need their own yes), approving or publishing texts, legal texts, a price, opening orders, deployment, being found by search engines, paid calls, AI requests, accepting terms, Phase 15 or later.

## 0. The answer in brief

- **Visitors get a real website:** a start page, a list of reports, the Dhan Yog page, a readable sample, questions and answers, contact, and the policy pages. All of it in English and Hindi, each with its own address.
- **One page design serves every product.** A second report gets its page in the admin area, without new program code.
- **You change pages in the admin area:** write a draft, look at it as a visitor would, let the program check it, publish, and go back with one press if something is wrong.
- **Drafts can't leak.** Visitors only ever get what the active release names.
- **Nothing pretends.** No price until you set one, no order button without a price, no delivery time until it is measured, no ratings, no customer voices, no countdown.
- **No page can be found by a search engine** before you decide so in Phase 21.
- **I found a real mistake in the present release system** and Phase 14 repairs it first ([section 1](#1-what-i-checked)).
- **The policy texts can't be finished by us.** They need facts from you and a lawyer ([section 8](#8-facts-that-only-you-or-a-lawyer-can-give)).
- **Orders stay closed for real customers.** The program accepts only releases marked as a test. Lifting that is a separate step in Phase 21, with its own yes.
- **The database needs one migration**, `0014`, with two new tables. Running it on Appwrite needs a separate yes. **No cost.**

## 1. What I checked

Checked today in the code and with small tests in memory, using made-up data. Appwrite was not touched.

| Question                                                    | Result                                                                                                                                                                                                                     |
| ----------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Does going back to an older release stay in force?**      | **No, this is a mistake.** Publish version 2 of a product, go back to version 1, then publish any other small change: version 2 is live again. The next release is built from the product row, not from the active release |
| Can a release simply get new settings?                      | No. A release without a registered setting is refused, so new settings would make all older releases unreadable, and with them the orders that point to them                                                               |
| Can contact details be an ordinary setting?                 | No. The check for texts refuses everything that looks like an email address or a phone number. That is right for other settings, so contact details need their own check                                                   |
| How large is a release today?                               | About 8,500 characters. The limit is 256,000. Whole page texts would not fit for long, so a release names pages and does not contain them                                                                                  |
| How many database reads does the public settings view need? | 22 for a new server process, 20 for each page after that. Too many for public pages: Appwrite Free allows 500,000 reads a month                                                                                            |
| Does a category table or a page table exist?                | Both are designed in Phase 02. Neither is created                                                                                                                                                                          |
| Can pages be prepared when the website is built?            | No. The key for Appwrite arrives with each visit. Pages are made on request, from a copy in memory                                                                                                                         |
| May an admin create a product today?                        | No. There is no screen, and the right for it (`catalogue.manage`) is written down but used nowhere                                                                                                                         |

**Notes that were wrong.** `HANDOFF.md` said that 27 tables exist on `arthaveda-dev`. The migrations up to `0013` create 28. The roadmap still listed Phase 13 as planned. Both are corrected together with this plan. Smaller ones, corrected during Phase 14: the table in the database design counts `prompt_templates`, which was never created, and `docs/folder-structure.md` speaks of 30 tables.

**Not confirmed:** the present limits of Appwrite Free (the numbers are from our notes of Phase 02) and the exact wording of Indian law. I found only descriptions by others, no official text that I could read.

## 2. The draft

Open [`start-en.html`](../../dist/phase-14-sample/start-en.html), or look at the pictures: start page on [phones](../../dist/phase-14-sample/phones-start.png) and [desktop](../../dist/phase-14-sample/desks-start.png), Dhan Yog on [phones](../../dist/phase-14-sample/phones-dhan-yog.png) and [desktop](../../dist/phase-14-sample/desks-dhan-yog.png), and [without and with a price](../../dist/phase-14-sample/price.png). The files exist only on the owner's computer.

- It uses the real logo, colours, fonts and parts of Phase 13. The pictures of the report are pages of our made-up sample.
- Most links lead nowhere yet. The language link and the way from the start page to the Dhan Yog page work.
- **Without a price** the page says "Not decided yet" and "You can't order yet", and has no order button. **The ₹299 in the last picture is an example and marked as one.**
- I made one layout. A second one would not have been a real choice.

## 3. Pages and addresses

| Page                  | English                    | Hindi                         |
| --------------------- | -------------------------- | ----------------------------- |
| Start                 | `/`                        | `/hi`                         |
| All reports           | `/reports`                 | `/hi/reports`                 |
| One report            | `/reports/dhan-yog`        | `/hi/reports/dhan-yog`        |
| Its sample            | `/reports/dhan-yog/sample` | `/hi/reports/dhan-yog/sample` |
| A category            | `/topics/[name]`           | `/hi/topics/[name]`           |
| Questions             | `/questions`               | `/hi/questions`               |
| Contact and support   | `/contact`                 | `/hi/contact`                 |
| How you get it        | `/delivery`                | `/hi/delivery`                |
| Privacy, your consent | `/privacy`, `/consent`     | `/hi/privacy`, `/hi/consent`  |
| Refunds, terms        | `/refunds`, `/terms`       | `/hi/refunds`, `/hi/terms`    |
| How reports are made  | `/how-reports-are-made`    | `/hi/how-reports-are-made`    |

- **One page file serves every report.** The last part of the address picks the product. An unknown, paused or unpublished name answers "page not found".
- `HANDOFF.md` suggested `landing/[slug]`. I chose `/reports/…` because customers see the address and understand it.
- The Hindi address keeps the English words. Such links are easy to type and survive being shared in WhatsApp.
- **On public pages the address decides the language.** Nobody is sent to another language automatically. The link "हिन्दी" or "English" leads to the same page in the other language.
- Links from a public page to the order form, account or sign-in pass through one small address that sets the language cookie, so a Hindi reader continues in Hindi. It accepts only fixed targets. Nobody can use it to send visitors to another website.
- **Categories:** with one report a menu of categories looks empty. A category appears in menus and lists only when at least two categories have a report. The pages work before that.
- The name in an address can't change after its first publication. Changing it later needs a forwarding rule, and that is not part of this phase.

## 4. What stands where

| In published settings and pages, you can change it                                                | In the code, fixed                                                         |
| ------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| Texts, order of sections, questions, choice of pictures, title and description for search engines | Which kinds of section exist, and how they look                            |
| Product: name, category, price, versions of form, calculation, report and PDF                     | Which kinds of product can be made. Today only `birth_report`              |
| Contact details, note at the top (now in both languages), main colour, look of the start page     | Fonts, sizes, spacing, menus of order and account, buttons, error messages |
| Order notice and account notice, each version kept                                                | The words "Not decided yet", "Made up", "Draft" and the mark of a test     |
| Paused products, orders on or off (exists already)                                                | The rule that a disclaimer stands beside the offer                         |

**A page is a list of sections**, each of a known kind with a few text fields: top area, steps, chapters, facts, example from the sample, questions, text, disclaimer, reports, pictures, contact. There is no field for HTML, scripts, styles or outside addresses. Prices are never typed into a text. They come from the product. A link is picked from the pages that exist. **There is no section for ratings or customer voices.** If you ever have real ones with permission, that is a separate decision.

A report page always contains name, price line, disclaimer, sample, what is inside, what it does not tell, what we need, and how it is delivered. It also holds the product's name in both languages. Today the order form calls every product "Birth report", and it will use this name instead. The program refuses to publish a report page without one of these parts. "What we need" is compared with the published form, so the page can't promise something the form does not allow.

**Limits:** 20 sections a page, 40 questions, 24,000 characters for each page and language, 200 pages in one release. Every kind of field has its own shorter limit.

**Colour and picture switches.** Phase 13 left these to us. You choose one of the four tested main colours, and the plum or white look of the start page. Any other value is refused. Both, and the note at the top in two languages, are new settings. The old note setting stays readable for old releases. Pictures come from a list in the program: birth chart drawings and pages of the made-up sample. Each needs a description in both languages. **A second product without new code** works when it uses a report that exists: the sample and pictures belong to the report, not to the product. A completely new report needs its own sample, and that file comes with the program. Uploading own pictures needs checks for size, hidden data and rights, so I would leave it for [Phase 18](#14-decisions-for-the-owner).

## 5. Write, look, publish, go back

It works like the settings and report texts you already have. The same releases, roles and activity log are used.

1. **Write.** An editor changes a page in a simple form, English and Hindi side by side. The published page stays as it is.
2. **Look.** "Preview" opens the draft inside the admin area, with the customer look and the strip "Preview, not published". It needs an admin sign-in, is never kept by browsers and is never found by search engines.
3. **Check.** The program lists everything in [section 9](#9-checks-before-publishing) with the place where it is wrong.
4. **Approve, then publish.** You approve the words of each page. That alone shows nothing to visitors. Publishing makes a release that names the approved pages. Both languages go live together, in one step, or neither does. Visitors see it after about a minute.
5. **Go back.** Choose an earlier release. Pages, products, prices and colours go back together. The checks run first. Only what would really harm stops you: a damaged page or a retired product. The rest is shown as a warning, so an emergency is not blocked.

| Who            | May do                                                                                                                                                  |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Content role   | Write drafts of pages, look at previews                                                                                                                 |
| Administrator  | The same, create products and categories, publish ordinary pages that you have approved, go back to a release. Names of categories are published by you |
| **Owner only** | Approve texts. Publish policy pages, notices, contact details and prices                                                                                |
| Other roles    | Nothing new                                                                                                                                             |

Going back to a release with other policy texts, notices, contact details or prices is also for the owner only. Today administrators may publish everything, so the program compares the new release with the active one and looks for these four things, both when publishing and when going back. Every step is written to the activity log: who, when, which page and version, and the reason. The log holds no page texts.

**Repair of the mistake.** The next release will be built from the active release plus the chosen changes, for products, pages and categories alike. The product row moves along in the same step. A test repeats the case from section 1.

**One step, at most 100 changes.** Appwrite allows no more in one transaction, and today 40 settings already use 98. So publishing changes no page row at all: the approved versions exist before, and the release only names them. Only the rows of changed products are added. The program counts first and refuses a release that is too large with a clear message, never half of it.

An emergency pause stays in force, also after going back.

**Releases get a second format** that knows pages, categories, and address, name and category of a product. A release in the first format is checked against the settings of that time, so existing orders and going back keep working. A release from before Phase 14 has no pages and no notices. Going back to it would empty the website and stop orders and new accounts, so only the owner can do it, after a clear warning.

**Product screens.** Without a way to create a product, the exit check of this phase is impossible. Phase 14 gets plain screens for products, versions and categories. The comfortable dashboard remains Phase 18.

**Rights inside the program.** The identity behind the admin area can't write products today, and the ones behind ordering, sign-in and cancelling can't read pages. Each gets exactly the missing right. For notices that is reading by ID only.

**Notices.** The order notice and account notice move into the page table word for word, with the same version names and checksums, so every past agreement still points to the right text. The old files stay as proof for the test. The website asks for the published notice at every order. **If there is none, no order and no new account is possible.** A notice that an order refers to can never be deleted.

## 6. How visitors' pages read the settings

| Situation                                 | What happens                                                                                                                                                             |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Normal visit                              | The page comes from a copy in the server's memory. At most once a minute one read asks whether there is a newer release                                                  |
| New release                               | It is loaded and checked against its checksum. Only then does it replace the copy. Pages are fetched when somebody first asks                                            |
| Product paused, or orders switched off    | Checked every 5 minutes for the pages. **The order form asks every time**, so nobody can order something paused, and it will show the present price. Today it shows none |
| Appwrite does not answer                  | The last good copy is shown for up to 24 hours. Ordering shows its present message                                                                                       |
| Appwrite does not answer, and no copy yet | "This page could not be shown" with "Try again", and an error code, so that search engines come back later                                                               |
| A page in a release is damaged            | The last good copy stays. Without one, the same error page. Never half a page                                                                                            |

- **A separate read-only identity** for public pages can read settings, switches, languages, products, categories and pages. It can't read customers, orders or reports, and it can't write.
- It fetches a page only by the ID that the active release names. It has no search for pages, so it can't find a draft even by mistake.
- **Many visits don't cost more reads.** One busy server process needs at most about 43,000 reads a month for the minute check and about 26,000 for the 5 minute check. Each start of a new process costs around 25. Appwrite Sites may start many of them, so this is measured before launch. This also answers point O3 of the Phase 05 security review for the new pages.
- Pages work without scripts. Only the birth chart to press and the phone menu need them, and without scripts the menu shows as a plain list.
- Public pages get their own outer frame that takes the language from the address. The present one takes it from the cookie, which would be wrong for `/hi`.
- No new cookies apart from the language cookie, no measuring of visitors, nothing loaded from other companies.

## 7. Content and the sample

[All drafts, English and Hindi](content-draft.md): start page, Dhan Yog, questions, contact and support, delivery, privacy, consent, cancelling and refunds, terms, and how reports are made.

- **Health, money and law:** the disclaimer stands beside the offer in normal text size, not in the footer only. The pages say openly that AI wrote the texts and no astrologer has read them.
- **Pages get their own list of forbidden claims.** The one for reports does not fit: it stops 35 lines of our own honest drafts, for example "no astrologer", "lawyer" and "ज़रूरी". The new list refuses guarantees, "100%", "accurate prediction", "astrologer checked", cures, promises of wealth, hurry ("only today") and praise by customers, in both languages. Fixed sentences such as the disclaimer are exceptions, word for word. Every draft has to pass in a test. A list can't understand meaning, so a second agent reads every text as well.
- **AI writes the Hindi, and another agent checks it against the English.** It counts as "checked by AI" until a person has read it.

**What we offer has to be complete.** The Dhan Yog page names the content of all 13 chapters, some of them joined.

**The sample report** is made by the same program as a real one, from a made-up birth (21 December 1995) and a simulated calculation.

- Visitors can read it on the page and download the PDF, 145 KB in English and 298 KB in Hindi.
- "The calculation is made up. This is a test report, not a real birth chart." stands on its cover, and a shorter mark on every page. The website says it above the sample too.
- It is stored in the repository, never taken from an order. A test makes it again from the made-up birth and compares it.
- If the report texts change, the check before publishing says that the sample is old.
- Showing it publicly also publishes the report texts in it. That needs your yes at launch, like all texts.

## 8. Facts that only you or a lawyer can give

I invented none of these. In the drafts they are [gaps in brackets].

| Fact                                                                                              | Who              | Needed for                 |
| ------------------------------------------------------------------------------------------------- | ---------------- | -------------------------- |
| Legal name and form of the business, postal address                                               | You, tax adviser | Contact, privacy, notices  |
| Support email and phone, with hours                                                               | You              | Contact, notices           |
| Grievance officer: name, job title, contact, and whether 48 hours and one month apply             | You, lawyer      | Contact                    |
| Final price, taxes, invoice, registration number                                                  | You, tax adviser | Product page, terms        |
| Refunds, wrong birth details, cancelling after work has started                                   | You, lawyer      | Refunds, terms             |
| Periods of 180 days, 12 months, 3 years, 24 months and 30 days                                    | Lawyer           | Privacy, notices           |
| Storage outside India, which services receive what                                                | Lawyer, then you | Privacy, notices           |
| Whether Hindi and English are enough for the notice, how to complain to the Data Protection Board | Lawyer           | Privacy, consent, notices  |
| Liability, law and court                                                                          | Lawyer           | Terms                      |
| Whether AstrologyAPI allows selling reports                                                       | AstrologyAPI     | Real orders, not the pages |

**One fact is ours:** the texts promise to delete details after a fixed time, but the clean-up by date does not run by itself yet. Until it does, those texts must not be published for real customers. The check before publishing keeps the periods as gaps until then. Starting it belongs to the deployment, not to this phase.

**What I read about the law, from descriptions by others only:** online sellers in India have to show their name, address and customer contact and name a grievance officer, who confirms a complaint within 48 hours and answers within a month ([rules of 2020](https://taxguru.in/wp-content/uploads/2020/07/Consumer-Protection-E-Commerce-Rules-2020.pdf), [a law firm's summary](https://www.lkslaw.com/insights/news/e-commerce-consumer-protection-e-commerce-rules-2020-notified)). The duties for privacy notices start around 13 May 2027 ([overview](https://www.dsci.in/files/content/knowledge-centre/2025/Insight-Brief-on-DPDP-Rules.pdf)). Rules against misleading design have existed since 2023. **This is not legal advice, and a lawyer has to check it.**

## 9. Checks before publishing

Each check names the page, the language and the section. A red one stops publishing.

| Check                | Stops publishing when                                                                                                                            |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| Broken links         | A link leads to a page, product or sample that is not in the release. This includes a page that others still link to and that would disappear    |
| Missing translations | A page, section, question, picture description, category name or search title exists in one language only, or the two have a different structure |
| Unpublished pictures | A picture is not in the list, its file is missing, or a description is empty                                                                     |
| Unsupported products | The kind can't be made, or form, calculation, report, PDF or report texts are not published, or a language of the report is missing              |
| Price                | It is above the limit, or a real release opens orders without a price. A crossed-out old price is always refused                                 |
| Claims               | A word from the forbidden list is found                                                                                                          |
| Gaps                 | Text in [brackets] or a missing contact detail is found                                                                                          |
| Notices and policies | One of them is missing, or a notice in use would disappear                                                                                       |
| Old sample           | Only a warning: the report texts have changed since the sample was made                                                                          |
| Size and address     | A limit is passed, or two pages want the same address                                                                                            |

**Test releases.** We need to try pages while gaps, price and approvals are missing. As in Phase 09, every release carries a mark, and **the program knows only the mark "test"**. A mark for real customers does not exist yet. Adding it is a change of the program in Phase 21, with your separate yes. All checks are built and tested now, and that mark will make them strict.

| In a test release                                            | Still refused in a test                                       |
| ------------------------------------------------------------ | ------------------------------------------------------------- |
| Gaps in [brackets], no price, texts not approved yet         | Forbidden claims, broken links, a missing language or picture |
| A product whose definitions are "in review" may be **shown** | The same product can't be **ordered**. That rule stays        |
| A strip on every page says that it is a test                 | Being found by search engines                                 |

## 10. Search engines

- Every page gets its own title, description, preferred address (canonical), and links to its other language in both directions. English is the default for all other languages.
- `/sitemap.xml` lists only published public pages in both languages. The sample is left out, because a made-up report should not be a search result.
- **Two locks must both be open before anything can be found:** the release is not a test, and the server has a public address set and is switched to "open". Both are closed by default. Until then every page says "do not list", and the sitemap is empty.
- `/robots.txt` lets search engines read the pages, because they can only obey "do not list" on a page they may open. It is no protection. Private pages are protected by their own access checks.
- Admin, preview, order, account, sign-in and report pages keep "do not list" for ever and never appear in the sitemap. A test compares the list of all addresses in the program with the allowed public ones, so a new page can't be forgotten.
- No star ratings or reviews in the hidden data for search engines.

## 11. Database and Appwrite

**A migration is needed: `0014`, with two tables**, as designed in Phase 02. That makes 30 of the 33 planned tables.

- `product_categories`: address, names in both languages, order, status.
- `page_content`: page, language, version, sections, checksum, status, kind of page, product.
- An approved version never changes. In the table its status is called `published`, but visitors see it only when the active release names it. Nothing existing is altered or deleted.

Phase 14 is built and tested with the program's own test database. **These steps on `arthaveda-dev` need a separate yes**, and I would ask for them when the rest is finished:

| #   | Step                                                                                                                                                     | Undo                                    |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------- |
| A1  | Look only: count tables, compare with migration `0013`                                                                                                   | Not needed                              |
| A2  | Run migration `0014` with the dev key                                                                                                                    | Empty tables stay. They are not deleted |
| A3  | Bring in the page drafts, both notices, one category and one made-up second product, all as drafts                                                       | Mark them as retired                    |
| A4  | Publish them there as a **test**, open them, go back, publish again. Your definitions stay "in review", so the product can be seen there and not ordered | Go back to the release from before      |
| A5  | Count reads and measure how large pages and releases get                                                                                                 | Not needed                              |

If A4 turns out to need an approval that you want to leave open, it stops there and I ask. Lasting keys and deployment are not part of this.

## 12. Threats

| Threat                                              | Answer                                                                                                                               |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| A draft becomes visible                             | Pages are read only by the ID in the active release. Preview needs an admin. Tests ask for drafts at every public address            |
| A stolen editor account changes policies or contact | Owner only. Everything is logged, and going back is one step                                                                         |
| Program code hidden in a text or link               | Known fields only, shown as text. Links are chosen from a list                                                                       |
| Visitors are sent to a false website                | The language address accepts fixed targets only. It is not opened in advance by the browser, and it changes nothing but the language |
| Someone opens pages thousands of times              | Pages come from memory. Unknown addresses cause no read. The hosting itself still needs limits before launch                         |
| Damaged or mixed releases                           | Checksum for release and page. Old copy until the new one is complete                                                                |
| An old copy shows a wrong price or a paused product | The order form always asks live and shows the present price before the order                                                         |
| A made-up sample is taken for real                  | Marked on the page, on the cover and on every PDF page, and not found by search engines                                              |
| A real person's data gets into a sample or picture  | The list is fixed in the repository and is made from the made-up birth. A test makes it again                                        |
| Someone agrees to the wrong notice                  | Same version names and checksums. The order keeps the version that was shown. Without a published notice there is no order           |
| Private pages in search engines                     | Two locks, headers, sitemap from published pages only, and the test over all addresses                                               |
| Misleading design                                   | No hurry, no hidden costs, no boxes ticked in advance, no invented voices. Word list and a second reader                             |

An agent that built nothing reviews security before the merge.

## 13. Tests, limits and stages

**Tests**

- The exit check from start to end: publish a made-up second product, open it at its own address through the same page file, change it, publish, go back, and publish something else. The old version must stay. No code is changed in between.
- Drafts, retired pages, other languages and paused products at every public address, also while signed in as an admin.
- Every check of [section 9](#9-checks-before-publishing), each with a page that breaks it.
- Old releases: orders that point to them still open, and a report can still be made.
- Appwrite slow, silent, wrong checksum, back again after an hour.
- Going back while a product is paused: it stays paused. Going back to a release from before Phase 14.
- A release with 100 changes, one with 101, and a connection lost in the middle: all or nothing.
- Every role tries every new action, also by calling the server directly.
- Every page in both languages at 280, 320, 360, 768 and 1280 pixels, zoom to 400%, keyboard, axe, without scripts, all four colours, both looks.
- Language links lead back and forth on every page. Canonical address, sitemap and "do not list" in all four positions of the two locks.
- All earlier tests and `npm.cmd run check`. Before the merge also on GitHub.

**Limits for a first visit on a phone:** scripts 180 KB, fonts 80 KB for English and 110 KB more for Hindi, style 15 KB, as in Phase 13. Pictures at most 250 KB for one page, loaded only when they are near. Text is readable before pictures arrive.

**Stages**, with a local commit after each

| #   | Stage                                                                               | Needs | Who                                         |
| --- | ----------------------------------------------------------------------------------- | ----- | ------------------------------------------- |
| 1   | Repair of going back, second release format, new settings, migration `0014` (local) | -     | Main model                                  |
| 2   | Page format, checks before publishing, rights, activity log                         | 1     | Main model                                  |
| 3   | Reading for visitors: copy in memory, read-only identity, failure cases             | 1, 2  | Main model                                  |
| 4   | Public pages, addresses, languages, menu and footer, sample                         | 3     | Main model                                  |
| 5   | Admin: pages, preview, products, categories, colour and look                        | 2     | Main model                                  |
| 6   | Notices move, texts are brought in, search engines                                  | 4, 5  | Main model. Hindi and claims: another agent |
| 7   | At the same time: all pages by eye in English and in Hindi, admin screens           | 6     | Separate Sonnet agents that built nothing   |
| 8   | Independent security review, fixes, second look                                     | 6     | Own-model agent that built nothing          |
| 9   | Full checks, notes, pull request, merge                                             | 7, 8  | Main model                                  |
| 10  | Steps A1 to A5 on Appwrite                                                          | 9     | Only after your separate yes                |

**To undo:** revert the merge. Migration `0014` only adds tables, so an earlier version of the program is not disturbed by them. After real publishing in the second format, an earlier version could not read the new releases. So before step A4 is undone in code, we go back to a release in the first format.

## 14. Decisions for the owner

| #   | Question                                                                            | Recommendation                                                                                                                  |
| --- | ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Start page and Dhan Yog page as in the draft?                                       | **Yes.** The words stay drafts. You can change any of them later in the admin area                                              |
| 2   | Say openly beside the offer that AI wrote the texts and no astrologer checked them? | **Yes.** It is true, and it may cost some sales. Hiding it would be found out later, and trust would be gone                    |
| 3   | May everybody read the whole sample report?                                         | **Yes**, on the page and as a PDF. It is the most honest way to show what one gets. The price is that others can read our texts |
| 4   | Own pictures by upload now?                                                         | **No, in Phase 18.** The drawings and sample pages are enough for the first report                                              |
| 5   | Who may publish policies, notices, contact and prices?                              | **Only you.** Administrators may publish ordinary pages that you have approved                                                  |
| 6   | May real orders open before price, missing facts and automatic clean-up exist?      | **No.** The program refuses it                                                                                                  |

"Approve the plan" means these six recommendations. **You need not decide now:** the price, the company question and the legal texts. They are needed before real customers, not for building.

## 15. What is left for later

| Phase | What                                                                                                                                                 |
| ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| 15    | The order form itself with questions from the published form definition, and the whole way from order to finished report. Phase 14 only leads there  |
| 16    | The customer's own area: family profiles, past orders, privacy settings                                                                              |
| 17    | Sending by WhatsApp and email. Until then the pages say that neither is available                                                                    |
| 18    | The comfortable admin area for products, forms and languages, and uploading pictures                                                                 |
| 21    | The mark for real customers, automatic clean-up, real address, deployment, opening for search engines, real contact details and approved legal texts |

## 16. Done when

| Roadmap item                                                                          | Proof                                                                                                                                                                                                                              |
| ------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Start page, categories, lists, one page file for all products                         | [3](#3-pages-and-addresses), two made-up products through the same file                                                                                                                                                            |
| Gallery, price, content, form, questions, sample from approved settings               | [4](#4-what-stands-where), [6](#6-how-visitors-pages-read-the-settings), pages change without code. **Forms only in part:** the page shows what the form asks and leads to the present one. A form built from settings is Phase 15 |
| Only real voices and true delivery promises, marked samples                           | [7](#7-content-and-the-sample), no section for voices, word list                                                                                                                                                                   |
| Contact, support, privacy, consent, delivery, other policies                          | [Drafts](content-draft.md), shown with their gaps in a test, **not finished legally**                                                                                                                                              |
| Titles, preferred addresses, sitemap, rules                                           | [10](#10-search-engines), test over all addresses                                                                                                                                                                                  |
| Preview and checks before publishing                                                  | [5](#5-write-look-publish-go-back), [9](#9-checks-before-publishing), one failing page for each check                                                                                                                              |
| Colour and picture switches left by Phase 13                                          | [4](#4-what-stands-where), refused bad values                                                                                                                                                                                      |
| **Exit check:** publish and go back without code, drafts hidden, second address works | First test in [13](#13-tests-limits-and-stages), locally. "In development" on Appwrite is proven only by step A4                                                                                                                   |

**What this phase cannot prove:** that visitors understand or like the pages, that the Hindi sounds natural to them, that the policies are legally right, how often Appwrite Sites starts new processes, and how a real old phone copes.
