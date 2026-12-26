# Phase 12 | The report as a PDF | Implementation plan

Written 26 December 2026, on the basis of commit `941d726`.

**Status: approved by the owner on 26 December 2026, with all six recommendations, including the temporary test Site if the Function is refused.** The two samples are drafts from a trial.

**One approval covers:** building this on the computer with made-up births and simulated answers, the free downloads in [section 3](#3-parts-and-licences), the Appwrite development steps in [section 17](#17-appwrite-steps) with one temporary test Function, and the merge once GitHub's checks pass and the security review has no open high or medium finding.

**It does not cover:** paid calls of any kind, accepting terms, approving or publishing content, updating the two existing Functions, any other deployment, lasting keys, deleting existing data, sending reports, Phase 13 or later.

## 0. The answer in brief

- **It works, and it is free.** The planned renderer (Typst) made 24 made-up reports in English and Hindi without a lost word. A report has 9 to 13 pages and 125 to 305 KB.
- **The words are the saved report's words.** The PDF is made only from it. Afterwards a program reads the PDF again and compares every piece, in order. One difference stops the PDF.
- **It is made once, after the report is approved and before delivery.** A report that is held back never gets a PDF. An order is not finished without its PDF.
- **The file is encrypted by us**, with the same key as the saved report, and kept in the private store. It is deleted together with the report.
- **No new table field, key or paid service.** One planned table, `pdf_templates`, is created.
- **Still open: the proof on Appwrite itself.** The same Linux on this computer, with the same memory and processor limits, worked. Our plan allows two Functions and both are used, so the temporary test Function may be refused. [Section 4](#4-proof-on-appwrites-linux) has the way around it.

## 1. Samples

Both show the same invented person, birth and simulated calculation. **They were drafts.** The owner approved the [final look and words](verification.md#who-approved-look-and-words) after the build.

| File on the owner's computer, not in Git | Pages |   Size |
| ---------------------------------------- | ----: | -----: |
| `dist/phase-12-sample-en.pdf`            |    11 | 137 KB |
| `dist/phase-12-sample-hi.pdf`            |    11 | 284 KB |

All 254 pieces of text were found again in each, in the right order. A separate agent compared an earlier draft page by page with its data and found the chart, numbers, order and Hindi letters right. Its layout findings are corrected: an almost empty page, a table cut after one row, introductions parted from their first point, a warning in grey, and a cover that looked like a chart that had not loaded. I looked at the corrected pages myself. Another separate look follows in stage 7.

## 2. What was measured

26 December 2026, twelve made-up births in two languages and one extreme case.

| Measured                                   | This computer (Windows)   | Linux trial, 0.5 processor and 512 MB | Appwrite         |
| ------------------------------------------ | ------------------------- | ------------------------------------- | ---------------- |
| Make one PDF, English / Hindi              | about 30 / 60 ms          | 222 / 304 ms                          | **Not measured** |
| Start a separate program and make one      | 210 to 255 ms             | Not measured separately               | **Not measured** |
| Read it again                              | 70 to 135 ms              | about 600 ms                          | **Not measured** |
| Highest memory, making one PDF             | about 105 MB              | 105 MB                                | **Not measured** |
| Highest memory, reading it again           | about 101 MB              | 91 MB                                 | **Not measured** |
| 60 PDFs in one program, without clearing   | -                         | 343 MB, so one program per PDF        | -                |
| Extreme case: long names, words and tables | 13 to 14 pages, to 398 KB | Same                                  | **Not measured** |
| Package to upload, without our own code    | -                         | about 27 MB                           | **Not measured** |

**The Linux trial** used Alpine 3.23 and Node 24.24 with the Linux version of the renderer. Appwrite uses Alpine 3.23 with Node 24.13. The PDFs were the same as on Windows, byte for byte. It is not Appwrite's own image.

**Confirmed in the trial**

| Question                           | Result                                                                                                                   |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Same report, same PDF?             | Yes, also on another system, with the same renderer, template, fonts and date                                            |
| Are lost or changed words noticed? | Yes. 6,122 of 6,122 pieces found in 24 reports. One added mark, a changed table field and a swapped order were caught    |
| Text that looks like Typst code    | Stays plain text, because it goes in as data                                                                             |
| Files outside the work folder      | Refused. Files inside it can be read, so the folder stays empty                                                          |
| Packages from the internet         | **Typst downloads them by itself when a template asks.** No switch turns it off. A blocked connection does               |
| Fonts of the computer              | Typst also sees them, and no switch turns it off. We name our own fonts and check their checksums                        |
| A missing letter                   | The strict PDF type stops with an error. The normal type prints an empty box, so we use the strict one                   |
| A missing font                     | Only a warning, and a PDF without text. So **every warning counts as an error**                                          |
| Copying Hindi out of the PDF       | Right in Chrome's reader. **Garbled in Firefox's**, which ignores the helper text. Reading and printing are not affected |

## 3. Parts and licences

| Part                                                                                                                                                            | Version             | Licence    | Cost |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------- | ---------- | ---- |
| [`@myriaddreamin/typst-ts-node-compiler`](https://www.npmjs.com/package/@myriaddreamin/typst-ts-node-compiler), with its packages for Windows, Linux and Alpine | 0.7.0, Typst 0.14.2 | Apache-2.0 | Free |
| [`@hyzyla/pdfium`](https://www.npmjs.com/package/@hyzyla/pdfium), Chrome's PDF reader, to read the text again                                                   | 3.0.1               | MIT        | Free |
| [Noto Sans](https://github.com/notofonts/latin-greek-cyrillic) Regular and SemiBold                                                                             | 2.015               | OFL-1.1    | Free |
| [Noto Sans Devanagari](https://github.com/notofonts/devanagari) Regular and SemiBold                                                                            | 2.007               | OFL-1.1    | Free |
| [Noto Serif](https://github.com/notofonts/latin-greek-cyrillic) SemiBold, English headings                                                                      | 2.015               | OFL-1.1    | Free |
| [veraPDF](https://verapdf.org/), only on this computer, checks the rules for accessible PDFs                                                                    | Pinned in stage 1   | GPL or MPL | Free |

- Versions and checksums are pinned. The five fonts together are about 2.5 MB and are **kept in the repository with their licence**. The licence allows this, and a PDF may contain the fonts without further duty.
- **Why this Typst:** 0.7.0 is the newest finished version. 0.8.0 is a trial version and gained us nothing. Typst itself is still below version 1, so an update is a new, tested template version.
- **Alternatives:** the official Typst program is smaller and can switch off computer fonts, and it is the fallback if the package is too large. A browser as printer is about 77 MB and needs more memory. For the simple JavaScript PDF tools I found no proof that they join Hindi letters properly.
- **Hindi headings use the sans font.** With the serif one, some syllables were read back twice.

**All nine languages, only letters and layout.** I drew general sentences in each and looked at them. All looked right. English, Hindi, Marathi, Gujarati, Punjabi, Tamil and Kannada also read back exactly. **Bengali and Telugu did not**, because some joined letters come back in another order. Before they are offered, the check needs a solution. _(Later: a harder test also stopped Punjabi and Tamil, see [verification](verification.md#nine-languages).)_ The build repeats this as a test. The two extra font files per language (0.1 to 0.5 MB) join only when a language is offered.

## 4. Proof on Appwrite's Linux

**Facts.** The two Functions run Node 24 with 0.5 processor and 512 MB, the only size our plan allows. The Free plan has [2 Functions per project](https://appwrite.io/pricing), 2 GB storage, 5 GB traffic a month, 750,000 runs and 100 GB-hours. A Function called directly must answer in [30 seconds](https://appwrite.io/docs/products/functions/execute), one in the background within 15 minutes.

**Not documented:** the largest package Appwrite Cloud accepts. A self-hosted Appwrite allows 30 MB by default, and ours is about 27 MB.

| Order | Way                                                                                                                                                                 | Covered by this approval?                    |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| 1     | A temporary third Function `phase12-render-test`: no keys, no rights, no public access, only made-up data. It answers only with numbers and checksums. Then deleted | Yes                                          |
| 2     | If refused: a temporary Appwrite **Site** with the same test. It has a public address, so a random secret protects it, and it holds only made-up data               | **Only if the owner says yes to decision 6** |
| 3     | If both fail: the same test in Appwrite's public Linux image on GitHub, limited to 0.5 processor and 512 MB                                                         | Yes, but it is **not** the Appwrite proof    |

With way 3 alone, the roadmap line about Appwrite stays open and I say so. The two existing Functions are not touched in any case.

## 5. What a customer gets

I looked at public samples and sales pages, bought nothing and copied nothing.

| Seen                                                                                       | What we do                                             |
| ------------------------------------------------------------------------------------------ | ------------------------------------------------------ |
| AstroSage's sample has 122 pages, ClickAstro's wealth sample 22, others promise 30 to 500+ | 9 to 13 pages. We do not fill pages to look like more  |
| AstroSage's Hindi sample shows the North Indian diamond chart                              | The same traditional form, drawn by us                 |
| In AstroSage's sample the text cannot be copied sensibly                                   | Real text with structure, so screen readers can use it |
| A sample with advertising inside                                                           | None                                                   |

**The chart is drawn by us**, from the signs and houses in the saved report. AstrologyAPI's picture would cost ₹0.10 a report, could differ from our table, and would be foreign drawing code to clean. The roadmap line prefers provider pictures, so this is a change ([decision 3](#22-owner-decisions)). The North Indian form is used in both languages. That Hindi readers expect it is an assumption from what others show. A South Indian form belongs to the South Indian languages later.

**One small addition to the saved report:** it holds the name of each sign, but not its number, which the drawing needs. New reports get the number. An older report gets a PDF with the table and without the drawing.

## 6. Pages

| Part       | Design                                                                                                                                                                         |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Paper      | A4, upright, one column, margins 22 to 25 mm                                                                                                                                   |
| Cover      | ArthaVeda, a small ornament, title, one sentence, name, birth date, time and place. Test reports carry a warning box                                                           |
| Contents   | One page with links and page numbers, then "Before you read"                                                                                                                   |
| Chapters   | "In short", the chart and "Wealth combinations" start a new page. The others follow on. A heading never stands alone, and an introduction stays with its first point           |
| A point    | Mark, text, warning with a side line, then places in the chart and sources. It stays on one page unless it is very long                                                        |
| Tables     | Thin lines, header repeated on every page. Up to 12 rows stay together                                                                                                         |
| Chart      | Beside the table of planets, with one sentence on how to read it                                                                                                               |
| Head, foot | No header. The footer has the report name, "TEST" for made-up reports, and "3 / 11". No name of the person, because pages get lost                                             |
| Letters    | Text 13 pt, "In short" 12.5 pt, tables 11.5 pt, small print 10.5 to 11 pt, marks and footer 10 pt, numbers in the chart 9 pt. Hindi with wider lines. Left aligned, no hyphens |
| Colours    | Plum and dark grey on white, contrast 7.7 to 17 to 1. The usual minimum is 4.5                                                                                                 |

- **Phone:** one column, large letters, links and bookmarks. An A4 page is still small on a phone, so **the report page stays the best way to read there**, and the download text says so.
- **Black-and-white print:** a mark is filled, outlined or grey and always has its word. Nothing depends on colour.
- **Larger text and screen readers:** the PDF has headings, table headers, reading order, language and a description of the chart. A PDF cannot make its letters larger and wrap them, but the report page can. We say "made for screen readers" only after veraPDF passes and a person has listened to it. The listening stays open.

## 7. From the saved report to the PDF

1. The report engine opens the saved report and checks its checksum and state.
2. `reportView()`, the same function as for the web page, puts the words in order. Name and birth details come from the order's own birth record, as on the page today.
3. Our own check looks up every letter in the fonts. An unknown one stops here with a clear code.
4. A **separate program** makes the PDF. It gets the text as data and the template from our package, never Typst code from a report. It has an empty folder, no keys, no way to the internet, and limits for time and memory. If it hangs or crashes, the worker goes on.
5. Any warning is an error.
6. A second program reads the PDF again and compares pieces, order, marks, sources, warnings and page numbers. Only spaces and line breaks may differ, because a PDF does not store them reliably.
7. Then the file is encrypted and saved.

**For other products:** `pdf_templates` holds versions with colours, sizes, the list of fonts with checksums, and the name of a renderer from a closed list in the code. It can hold no Typst code. The product version names its template, and the order keeps it. A tiny second definition in the tests proves that no new renderer is needed. No second product is built.

## 8. When it is made

**After approval, before delivery.** Making it earlier would create files of reports that nobody may see. Making it at the download would be slow, and an error would hit the customer.

| Case                                    | What happens                                                                                       |
| --------------------------------------- | -------------------------------------------------------------------------------------------------- |
| Report approved, by rule or by a person | Order goes to `report_ready`, and a PDF job starts                                                 |
| PDF saved                               | In one step: report `rendered`, order `delivery_pending`, delivery job created                     |
| Report held back or blocked             | No PDF job                                                                                         |
| Report made again or birth corrected    | New version with its own check and PDF. The old file is never given out and goes with the clean-up |
| Taken back while the PDF is made        | The last step looks at the state again and saves nothing                                           |

The PDF job is a second job of the present kind with its own key and only one stage, `render`. So no field changes, and **no earlier stage and no call can run again**. It has no access to AstrologyAPI or AI at all, and the tests count zero calls.

**Is an order finished without its PDF? No.** Delivery checks the file as well. The customer sees "almost ready", as today for this state, and no technical words. The owner sees the reason and can press "Make the PDF again". Test orders that are already finished stay as they are, without a PDF.

## 9. Saving, and what happens when something breaks

A file and a row cannot be saved in one step. So the order is fixed: **file first, then the row.** The file has a fixed ID from report, version and kind.

| Case                                        | What happens                                                                                                                 |
| ------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Upload fails or the answer is lost          | Look for the fixed ID. Right size and checksum: use it. Missing: try again                                                   |
| File there, row not written                 | The repeated job finds the file, checks it and writes the row                                                                |
| Half-finished or damaged file               | Never used, because size and checksum differ. This job may delete exactly this ID and upload again                           |
| Two workers at once                         | One holds the job. Both would make the same content, the ID exists once, and only one can write the row                      |
| Repeated run                                | A saved PDF is checked and not made again                                                                                    |
| Missing letter                              | Stops with a code, waits for the owner. No empty box is ever sent. Where possible the order form refuses such a name earlier |
| Name too long                               | The form allows 80 letters. Long names wrap, and very long words may break                                                   |
| Too large, too many pages, too slow, memory | The program is stopped at the limit. After three tries the job waits for the owner                                           |
| Saved file is lost later                    | It is made again from the saved report, without a call. The words are the same                                               |

**Encrypted or only private?** I recommend both.

| Protection                                          | Helps against                                                                                                     | Does not help against                                |
| --------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| Private store, encrypted by Appwrite                | Strangers, stolen disks                                                                                           | Someone with the server key or access to the Console |
| **Our own encryption as well**, bound to the report | Those too, as long as they do not also have our customer data key. A file exchanged between two orders is noticed | Someone who has our server with its keys             |

The PDF holds a name and birth details, which are encrypted by us everywhere else. The price: a file is a third larger, and Appwrite's virus scan cannot look inside, but the PDF comes only from our own program. It uses the present key, so the known limit "one key opens everything" stays. The file is stored as `report.json`, which the store already allows.

## 10. Who may download it

- **Only:** the current version, approved, with a saved PDF, of a finished order that has not ended, and only for its own customer (order link or account).
- **Everybody else gets the same "not found"**: a stranger, a guessed number, an expired or deleted order, a report held back. This is decided again at every download.
- The owner can open it in the admin area with the right to read reports. Every opening is noted.
- The file goes through our server: `private, no-store`, no public link, no pass that could be forwarded. Before sending, checksum and encryption are checked.
- **On phone and desktop** it is a normal download link and not a script. File name: `ArthaVeda-Dhan-Yog-<order number>.pdf`. It is tested in the phone and desktop sizes of the test browsers. A real iPhone and Android phone stay an open check for the owner.
- A downloaded copy is with the customer. We cannot take it back, and the text beside the button says so.

**Never in the PDF, its file name or properties:** phone, email, coordinates, internal numbers, rule names, costs, supplier, keys. **Never in the file name or properties:** the person's name or birth details. The date in the properties is the day of the report. **Logs** hold only codes, pages, sizes and times. The tests search all of this.

## 11. How long it is kept

It ends with its report: 180 days after the order closes, at the latest 210 days after ordering. The end date itself closes the download, also when the clean-up has not run.

The clean-up deletes the file, confirms that it is gone and only then empties the row. If it stops in between, the next run goes on. It also compares the store with the rows. A file without a row that is older than one day is **reported, not deleted by itself**. As in Phase 11, the clean-up does not start by itself yet.

## 12. Limits

| Limit                          | Value           | Why                                                                                                   |
| ------------------------------ | --------------- | ----------------------------------------------------------------------------------------------------- |
| Size of a PDF                  | 3 MB            | Over 7 times the largest seen. Encrypted it stays below 5 MB, where uploads would be split into parts |
| Pages                          | 40              | About 3 times the longest seen                                                                        |
| Data for the renderer          | 1 MB            | Far above any report                                                                                  |
| Time for making / reading back | 60 / 60 seconds | About 200 times the time in the Linux trial. Checked again after the Appwrite test                    |
| Memory for each program        | 256 MB          | Over twice the highest measured. They run one after the other                                         |
| Tries                          | 3               | Then it waits for the owner                                                                           |

**Appwrite Free:** 1,000 Hindi reports need about 0.4 GB of 2 GB. A download takes about 0.4 MB of the 5 GB a month, so about 12,000 downloads if nothing else used traffic. If the website runs on Appwrite too, the same file leaves twice, and it is about 6,000.

## 13. New texts

The report's own words do not change. These are new, in both languages. AI writes them, a separate agent checks them, and the owner is asked after the build.

| Text                                                            | Why                                          |
| --------------------------------------------------------------- | -------------------------------------------- |
| Nine short names for planets, such as Ju and गु                  | They must fit in the chart                   |
| How to read the chart                                           | The table alone does not explain the drawing |
| Description of the chart                                        | For screen readers                           |
| Footer, normal and for tests                                    | A single printed page must be recognisable   |
| Download button, size, "easier to read on this page on a phone" | So the customer knows what they get          |
| "Keep the file safe, it contains your birth details"            | We cannot take a copy back                   |
| "The PDF cannot be loaded now, please try again"                | An honest message without technical words    |
| Reasons and buttons for the owner                               | To act on a failed PDF                       |

**Draft for the chart.** English: "House 1 is the upper middle field. The houses go on from there to the left (anticlockwise). The small number is the sign: 1 is Aries, 12 is Pisces. The letters are short for the planets in the table." Hindi: "पहला भाव ऊपर बीच का खाना है। वहाँ से भाव बाईं ओर, घड़ी की सुई की उलटी दिशा में चलते हैं। छोटी संख्या राशि की है: 1 यानी मेष, 12 यानी मीन। खानों में लिखे अक्षर तालिका के ग्रहों के छोटे नाम हैं।"

## 14. Threats

| Threat                                          | Protection and test                                                                                   |
| ----------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| A name or text runs as Typst code               | Data only, fixed template. Tested with hostile text                                                   |
| The renderer reads keys or files                | Separate program, empty environment and folder. Test: asking for a file or a key fails                |
| The renderer loads something from the internet  | Blocked connection, no package names in the template. Test: an import fails and nothing is downloaded |
| A manipulated package or font                   | Pinned versions and checksums, checked when building and when starting                                |
| A stranger guesses a link or file ID            | The order's link or account decides. The store has no public rights                                   |
| A file is exchanged for another order's         | Encryption bound to report and version, keyed checksum                                                |
| An old, held or expired version is given out    | State, version and date checked at every download and before delivery                                 |
| A PDF with wrong or missing words               | Read back and compared before saving                                                                  |
| Personal data in logs, names, properties        | Tests search for the made-up birth, name and words of the report                                      |
| The PDF runs something on the customer's device | No scripts, forms, attachments or outside links. Tested                                               |
| A huge report blocks the engine                 | Limits in section 12                                                                                  |
| Many downloads use up the monthly traffic       | Only customers with a finished order, and a limit per order and hour                                  |
| A file survives the deletion                    | File first, then row, and a list of leftovers                                                         |
| Test Function or Site stays online              | No keys, only made-up data, deleted in the same run and confirmed                                     |

## 15. Tables, rights and keys

- **Migration `0013`:** the table `pdf_templates`, designed in Phase 02. `reports` already has the fields for file, checksum, pages, size, quality and end date. No present field changes.
- **Rights later needed at the first deployment:** the report engine reads, writes and deletes files (`files.read`, `files.write`). The delivery engine opens each PDF before it goes out (`files.read`). The clean-up reads and deletes them. The web server reads them. **They are written into the deployment notes and not given now**, because the two Functions are not updated in this phase.
- **Keys:** none new. **Environment variables:** none new.
- **Package:** only the report engine gets renderer and fonts, about 27 MB instead of 0.2 MB. The delivery engine stays small, and the packing script keeps refusing these files there.

## 16. Tests

Each point the owner named gets at least one automatic test: long names and texts · joined letters · missing letter · mixed scripts · tables over several pages · page breaks · text like Typst code · broken or changed saved report · missing font · failed and half-finished upload · two workers at once · made again without a new call · correction · deleted and expired order · a stranger's download.

Also: all nine languages, letters and layout · the same report gives the same checksum on Windows and Linux · planted mistakes that the comparison must catch · every limit · clean-up that stops halfway · a tiny second template · download on phone and desktop sizes, with keyboard and in both languages.

At the end every page of six reports is looked at as a picture, by me and by an agent that built nothing. Then `npm.cmd run check` and the browser tests in development mode run once.

## 17. Appwrite steps

Only on `arthaveda-dev`, only after the local stages pass, with the `dev` key through `node --env-file=.env.local`. No value is shown. **One approval covers B1 to B8.**

| #   | Step                                                                                                                                                                                             | Changes                | Undo                                                            |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------- | --------------------------------------------------------------- |
| B1  | Read only: structure, row counts, Functions, files (0 today). Stop at any difference                                                                                                             | None                   | Not needed                                                      |
| B2  | Apply migration `0013`: one empty table and its line in the list. Run it again: no change                                                                                                        | 1 table                | It can stay empty. Deleting it needs a separate yes             |
| B3  | Create `phase12-render-test`, upload the test package, run it cold and warm with made-up reports. Measure time, memory, size and checksums. If refused: [section 4](#4-proof-on-appwrites-linux) | 1 temporary Function   | B4                                                              |
| B4  | Delete exactly this Function (or Site) with its package, and confirm that it is gone                                                                                                             | Test Function gone     | Cannot be undone. Only what B3 created                          |
| B5  | With made-up orders dated 2090 and throwaway keys: save, read back, broken upload, two workers, stranger, wrong checksum, correction, make again, clean-up                                       | Test rows and files    | B6                                                              |
| B6  | Delete exactly the rows and files that B5 noted                                                                                                                                                  | Test data gone         | Cannot be undone. Only what this run created                    |
| B7  | Compare all counts with B1. Without a key, reading and listing files must be refused                                                                                                             | None                   | Not needed                                                      |
| B8  | Import the PDF template and a report definition that names it, as **in review**. Nothing is published                                                                                            | Up to 2 rows that stay | Retire, or delete exactly these rows while no product uses them |

Activity entries stay. Expected use: under 3,000 reads, 2,500 writes, 50 MB of traffic and one GB-hour. **Not touched:** owner, sign-in, keys, the two Functions, active settings, existing orders and other rows.

## 18. Stages

| #   | Stage                                                                                  | After  | Who                                                 |
| --- | -------------------------------------------------------------------------------------- | ------ | --------------------------------------------------- |
| 1   | Pinned packages, fonts, new package `packages/pdf`, separate program, limits           | -      | Main model                                          |
| 2   | Template, chart, sign number, letter check, reading back                               | 1      | Main model                                          |
| 3   | `pdf_templates`, migration, versions in product and order                              | -      | Sonnet agent, beside stages 1 and 2, other files    |
| 4   | File store with fixed IDs, encryption, broken uploads, clean-up                        | 1      | Main model                                          |
| 5   | PDF job, states, delivery check, packing script                                        | 2 to 4 | Main model                                          |
| 6   | Download for customer and owner, texts                                                 | 4      | Main model for access, Sonnet agent for the screens |
| 7   | At the same time: pages as pictures in English · in Hindi · nine languages · new texts | 2, 6   | Separate Sonnet agents that built nothing           |
| 8   | Independent security review, fixes, second look                                        | 5, 6   | One agent on the main model                         |
| 9   | Appwrite B1 to B8, full checks, documents, pull request, merge                         | all    | Main model                                          |

A local commit follows each stage. No two agents write the same file, and only one full test run goes at a time.

## 19. Roadmap checklist

| Roadmap item                                                        | Where                                                                                | Proof                                                                |
| ------------------------------------------------------------------- | ------------------------------------------------------------------------------------ | -------------------------------------------------------------------- |
| Pinned compiler for Appwrite's Linux, licences, templates, fonts    | [3](#3-parts-and-licences), [4](#4-proof-on-appwrites-linux)                         | Package test, B3                                                     |
| Own page designs                                                    | [6](#6-pages)                                                                        | Page pictures                                                        |
| Provider chart pictures or own drawing                              | [5](#5-what-a-customer-gets). Own drawing, a change                                  | Every field of the chart compared with the table                     |
| Content as data, no files, no outside assets                        | [7](#7-from-the-saved-report-to-the-pdf), [14](#14-threats)                          | Hostile tests                                                        |
| Long names, joined letters, missing letters, tables, nine languages | [3](#3-parts-and-licences), [16](#16-tests)                                          | Tests. Bengali and Telugu may stay open                              |
| Time, memory, sizes, Appwrite apart from local                      | [2](#2-what-was-measured), [12](#12-limits)                                          | B3                                                                   |
| Private storage, version, size, pages, end date, broken upload      | [9](#9-saving-and-what-happens-when-something-breaks), [11](#11-how-long-it-is-kept) | Tests, B5                                                            |
| **Exit check**                                                      | Pages looked at, text read back, unsupported letter fails safely                     | Local tests. **The Appwrite part only with way 1 or 2 of section 4** |

## 20. Known and assumed

**Known, tried or read at the source:** everything in section 2, versions and licences, today's Free limits, the state of `arthaveda-dev` (2 Functions, no Site, no file).

**Assumed:** that Appwrite Cloud takes a package of 27 MB · that its speed is like the Linux trial · that a third Function is refused, or not · that Hindi readers expect the North Indian chart · that customers want a PDF beside the page.

**Cannot be done honestly now:** a promise that Hindi can be copied from every PDF program · a PDF whose letters grow on a phone · a proof on Appwrite, if neither the Function nor the Site is possible · taking back a downloaded copy.

## 21. Not in this phase

Phase 13 and later · sending by WhatsApp or email · payment, price, invoices · a second product · reports in the other seven languages · South Indian chart · updating or deploying the two Functions · AI writing for orders · real AstrologyAPI calls · approving or publishing · signing PDFs or protecting them with a password.

## 22. Owner decisions

| #   | Question                                                     | Recommendation                                                                       |
| --- | ------------------------------------------------------------ | ------------------------------------------------------------------------------------ |
| 1   | Do you like the look of the samples?                         | Use it as the direction. Fine points can still change, and you see the finished one  |
| 2   | Does an order count as finished without its PDF?             | No. It waits, and you see the reason                                                 |
| 3   | Our own chart drawing, North Indian, in both languages       | Yes. Free and always the same as the table                                           |
| 4   | Encrypt the file ourselves as well?                          | Yes. Like name, birth details and report                                             |
| 5   | Who can download it?                                         | The customer as long as the report is kept, and you with a note in the activity list |
| 6   | If Appwrite refuses a third Function: a temporary test Site? | Yes. Public address, but a secret, only made-up data, deleted in the same run        |
