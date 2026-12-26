# Phase 12 | Verification

**Status, 26 December 2026: built and checked with made-up births and simulated answers.** A finished order now has its report as a PDF in English or Hindi: 9 to 13 pages, encrypted, private, and compared word by word with the saved report before anybody can open it. The program that makes it **ran on Appwrite's own Linux**. Nothing is published or deployed. The owner [approved look and words](#who-approved-look-and-words). [Plan](implementation-plan.md) · [Security review](security-review.md)

## Roadmap items

| Item                     | Result                                                                                                                                                                                                              |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Pinned program and fonts | Typst 0.7.0 for Node, a second program that reads the PDF back, and Noto fonts, with licences and checksums. The Linux package is built on any computer and runs on Appwrite                                        |
| Page design              | Own cover, contents with page numbers, chapters, numbered pages, chart and tables                                                                                                                                   |
| Chart                    | **Drawn by us** from the saved report, not AstrologyAPI's picture: free, and always the same as the table. A change to the roadmap, approved with the plan                                                          |
| Report as data           | The report goes in as data and is never run as code. Names that look like Typst code are tested                                                                                                                     |
| Long and difficult text  | Long names, joined letters, a missing letter, mixed scripts, page breaks and tables over several pages are tested. [Nine languages](#nine-languages): five pass completely, **four do not pass our comparison yet** |
| Time, memory and sizes   | [Measured on Appwrite](#on-appwrites-linux) and apart from that on this computer                                                                                                                                    |
| Private storage          | One encrypted file for each report version, with size, pages, checksum and end date. A failed or half upload is noticed and repeated without a new calculation                                                      |
| Exit check               | Every page of six reports looked at, text read back, an unknown letter stops safely, a complete made-up report made on Appwrite Free                                                                                |

## The pages

Six made-up reports, three in each language, as pictures:

| Check                                             | Result                                                                                                                                                                                                                               |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| An agent that built nothing looked at each page   | 37 English and 34 Hindi pages. No wrong or missing content. Every planet in all six charts stands where the table says. It named small flaws of the look                                                                             |
| It compared the text of the PDFs with the reports | All there, in the same order, nothing changed                                                                                                                                                                                        |
| What was improved afterwards                      | Two lines of Hindi letters touched in a full chart field, dates broke badly in the table of the five years, headings in "In short" stood too close, underlines cut through Hindi vowel signs. All 24 made-up reports were made again |
| New texts on the pages and in the admin area      | An agent read 55 English and 30 Hindi texts. No mistake. Four suggestions taken over                                                                                                                                                 |

**What stays:** the last page can hold only a few lines. A list can go on over a page. Periods with the same statement share one heading, so their order looks unusual. An A4 page is small on a phone, and the page says that reading there is easier.

**Copying Hindi out of the PDF** can repeat some joined letters, for example ड्डू. The page shows them right. Our comparison allows for it only in what the customer typed.

## Nine languages

`node scripts/pdf-nine-languages.ts` makes the real pages in each language, with a long name, joined letters, English beside the other script, and a table of 60 rows over several pages. The sentences are simple ones by AI, read by nobody.

| Language                                   | Look                                                            | Read back                                           |
| ------------------------------------------ | --------------------------------------------------------------- | --------------------------------------------------- |
| English, Hindi, Marathi, Gujarati, Kannada | Right                                                           | Exactly                                             |
| Punjabi                                    | Right                                                           | **Differs** at the foot of a page                   |
| Tamil                                      | **Long words overlap** in the narrow columns of the chart table | **Differs** there                                   |
| Bengali, Telugu                            | Right                                                           | **Differs.** Some joined letters change their order |

Only English and Hindi are offered. A PDF that differs stops before anybody gets it. The first trial for the plan was easier, and there Punjabi and Tamil had passed. Fixing these four belongs to the phase that offers them.

## On Appwrite's Linux

A third Function was refused, as expected (`additional_resource_not_allowed`). So the temporary Site from decision 6 ran the test, with a random secret, without keys or rights, and with made-up reports only. It was deleted in the same run.

|                                 | Appwrite (0.5 processor, 512 MB)                                                |
| ------------------------------- | ------------------------------------------------------------------------------- |
| Package                         | 27.3 MB, accepted                                                               |
| Seven PDFs                      | **Byte for byte the same** as on this Windows computer                          |
| One PDF, made and read back     | 2.0 to 3.2 seconds                                                              |
| Two PDFs in one request         | 5.2 to 6.1 seconds, the first right after the start 6.1                         |
| First answer of a sleeping Site | 0.6 seconds, without a PDF. The first start after the upload logged 2.6 seconds |
| Highest memory of everything    | 162 MB of 512 MB                                                                |
| Largest file                    | 0.31 MB, 12 pages                                                               |

**It took several tries.** The first calls reached Appwrite's preview address, which asks for a sign-in: we did not go around it and gave the Site its ordinary address. Then the server did not answer until it was started in Appwrite's standard way. Every Site was deleted and confirmed gone. **This proves program, package and limits. A deployed report engine is still a different thing:** that needs its own approval.

## Appwrite

Steps B1 to B8 of the plan on `arthaveda-dev`, with `scripts/pdf-hosted.ts`:

| Step   | Result                                                                                                                                                                                                                                                                                           |
| ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| B1     | As expected: two Functions, no Site, no file, only the new table missing                                                                                                                                                                                                                         |
| B2     | The table `pdf_templates` is added. A second run changed nothing                                                                                                                                                                                                                                 |
| B3, B4 | [Measured above](#on-appwrites-linux) in a temporary Site. Function and Site are gone, the two existing Functions unchanged                                                                                                                                                                      |
| B5     | **All 7 checks passed:** saved encrypted and read back whole, a half upload replaced, two workers with one PDF, a wrong checksum and a foreign file held back, a correction with a new PDF, a lost PDF made again without a call, and the clean-up. A stranger could not read, list or add files |
| B6, B7 | The 9 files and 1,539 rows of the run are removed. Every count was the same as before                                                                                                                                                                                                            |
| B8     | The PDF template is added as **in review**. That is one row and not two: the product version names it, so the report definition stayed as it was. **Nothing is published**                                                                                                                       |

**The first run failed in 6 of 7 checks, and that was a real mistake of ours.** Appwrite's SDK unpacks a JSON file while downloading it, so our program got something else than the bytes it expected. No local test could show that, because our stand-in gave bytes. It was fixed before the second run. A later security look found that a cut-off file could still stop our program, so files are now read as plain text. This last version was proven on Appwrite with four made-up files, whole and broken, which are deleted. The 7 checks were not repeated with it. All 1,525 rows and 7 files of the first run are removed as well.

Together about 4,600 reads, 2,100 writes and 3,000 deletions of test rows, more than the 3,000 reads and 2,500 writes we expected for one run. The test Site was uploaded seven times, about 190 MB. An order with its PDF takes about 45 seconds there, most of it for the report itself. To undo B8: retire it, or delete exactly this row while nothing uses it.

## Tests

| Check, on this computer                                    | Result       |
| ---------------------------------------------------------- | ------------ |
| Lint, formatting, types                                    | Clean        |
| Unit and integration tests                                 | 1,781 passed |
| Browser tests of the built app, phone, desktop and sign-in | 86 passed    |
| Browser tests in development mode, phone and desktop       | 80 passed    |
| Plan for Appwrite, packages of both Functions, build       | Passed       |

These are the parts of `npm.cmd run check`, run beside each other instead of in a row.

Every case the task named has a test: long names and texts, joined letters, a missing letter, mixed scripts, tables over several pages, page breaks, text like Typst code, a changed report, a missing font, a failed and a half upload, two workers at once, a PDF made again without a new call, a correction, a deleted and an expired order, and a stranger's download.

## Who approved look and words

On 26 December 2026 the owner got the two final samples, one in each language, and answered in the chat: "Approve both", look and words, nothing gets published.

- **What it covers:** the template `typst-report-1` with the checksum `da551efb…`, and the new words that came with the PDF. A later version needs a new yes.
- **What the owner had:** the samples. The few new words outside the PDF, such as those beside the download button and for the owner, were named in the plan but not shown one by one.
- **What it does not say:** the owner did not say that a person has read the Hindi. As far as we know, only AI has checked it.
- **On Appwrite nothing changed.** The template there is still "in review". Approving it there needs the owner's sign-in, so it comes with the publishing, after a new yes.

## What differs from the plan

- **The web server also needs the right to delete files.** A guest who cancels has the file deleted at once.
- "Make the PDF again" keeps a file that is still good. The security review showed why.
- The order form refuses a name with letters the fonts do not have. Otherwise the order would only stop after it was paid for.
- A delivery that fails for a long time waits for a person instead of ending the order.
- More traffic on Appwrite than the 50 MB we expected, because the test Site needed seven uploads of 27 MB.

## Not proven

- That customers want a PDF, or how it looks in every program and on every printer.
- That the Hindi sounds natural. Only AI has read it.
- Anything with a deployed website or updated Functions. The two Functions on Appwrite are still the old ones.
- PDFs in the seven other languages. Four of them fail our comparison today.
- The clean-up by date does not run by itself.
