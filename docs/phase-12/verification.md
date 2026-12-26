# Phase 12 | Verification

**Status, 26 December 2026: built and checked with made-up births and simulated answers.** A finished order now has its report as a PDF in English or Hindi: 9 to 13 pages, encrypted, private, and compared word by word with the saved report before anybody can open it. The program that makes it **ran on Appwrite's own Linux**. Nothing is published or deployed, and only AI has read the new texts. [Plan](implementation-plan.md) · [Security review](security-review.md)

## Roadmap items

| Item                          | Result                                                                                                                                                                                                                                                                     |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Pinned program and fonts      | Typst 0.7.0 for Node, a second program that reads the PDF back, and Noto fonts, with licences and checksums. The Linux package is built on any computer and runs on Appwrite                                                                                               |
| Page design                   | Own cover, contents with page numbers, chapters, numbered pages, chart and tables                                                                                                                                                                                          |
| Chart                         | **Drawn by us** from the saved report, not AstrologyAPI's picture: free, and always the same as the table. A change to the roadmap, approved with the plan                                                                                                                 |
| Report as data                | The report goes in as data and is never run as code. Names that look like Typst code are tested                                                                                                                                                                            |
| Long and difficult text       | Long names, joined letters, a missing letter, mixed scripts, page breaks and tables over several pages are tested. In the nine languages letters and layout are right, but **Bengali and Telugu cannot be read back exactly**, so they may not go out until that is solved |
| Time, memory and sizes        | [Measured on Appwrite](#on-appwrites-linux) and apart from that on this computer                                                                                                                                                                                           |
| Private storage               | One encrypted file for each report version, with size, pages, checksum and end date. A failed or half upload is noticed and repeated without a new calculation                                                                                                             |
| Exit check                    | Every page of six reports looked at, text read back, an unknown letter stops safely, a complete made-up report made on Appwrite Free                                                                                                                                       |

## The pages

Six made-up reports, three in each language, as pictures:

| Check                                          | Result                                                                                                                                                                                                                                |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| An agent that built nothing looked at each page | 37 English and 34 Hindi pages. No wrong or missing content. Every planet in all six charts stands where the table says. It named small flaws of the look                                                                             |
| It compared the text of the PDFs with the reports | All there, in the same order, nothing changed                                                                                                                                                                                        |
| What was improved afterwards                   | Two lines of Hindi letters touched in a full chart field, dates broke badly in the table of the five years, headings in "In short" stood too close, underlines cut through Hindi vowel signs. All 24 made-up reports were made again |
| New texts for page, emails-to-be and owner      | An agent read 55 English and 30 Hindi texts. No mistake. Four suggestions taken over                                                                                                                                                  |

**What stays:** the last page can hold only a few lines. A list can go on over a page. Periods with the same statement share one heading, so their order looks unusual. An A4 page is small on a phone, and the page says that reading there is easier.

**Copying Hindi out of the PDF** can repeat some joined letters, for example ड्डू. The page shows them right. Our comparison allows for it only in what the customer typed.

## On Appwrite's Linux

A third Function was refused, as expected (`additional_resource_not_allowed`). So the temporary Site from decision 6 ran the test, with a random secret, without keys or rights, and with made-up reports only. It was deleted in the same run.

|                                 | Appwrite (0.5 processor, 512 MB)                                                 |
| ------------------------------- | -------------------------------------------------------------------------------- |
| Package                         | 27.3 MB, accepted                                                                |
| Seven PDFs                      | **Byte for byte the same** as on this Windows computer                           |
| One PDF, made and read back     | 2.0 to 3.2 seconds                                                               |
| Two PDFs in one request         | 5.2 to 6.1 seconds, the first right after the start 6.1                          |
| First answer of a sleeping Site | 0.6 seconds, without a PDF. The first start after the upload logged 2.6 seconds |
| Highest memory of everything    | 162 MB of 512 MB                                                                 |
| Largest file                    | 0.31 MB, 12 pages                                                                |

**It took several tries.** The first calls reached Appwrite's preview address, which asks for a sign-in: we did not go around it and gave the Site its ordinary address. Then the server did not answer until it was started in Appwrite's standard way. Every Site was deleted and confirmed gone. **This proves program, package and limits. A deployed report engine is still a different thing:** that needs its own approval.

## Appwrite

Steps B1 to B8 of the plan on `arthaveda-dev`, with `scripts/pdf-hosted.ts`:

@@HOSTED@@

## Tests

@@TESTS@@

Every case the task named has a test: long names and texts, joined letters, a missing letter, mixed scripts, tables over several pages, page breaks, text like Typst code, a changed report, a missing font, a failed and a half upload, two workers at once, a PDF made again without a new call, a correction, a deleted and an expired order, and a stranger's download.

## What differs from the plan

- **The web server also needs the right to delete files.** A guest who cancels has the file deleted at once.
- "Make the PDF again" keeps a file that is still good. The security review showed why.
- The order form refuses a name with letters the fonts do not have. Otherwise the order would only stop after it was paid for.
- A delivery that fails for a long time waits for a person instead of ending the order.
- More traffic on Appwrite than the 50 MB we expected, because the test Site needed several uploads of 27 MB.

## Not proven

- That customers want a PDF, or how it looks in every program and on every printer.
- That the Hindi sounds natural. Only AI has read it.
- Anything with a deployed website or updated Functions. The two Functions on Appwrite are still the old ones.
- PDFs in the seven other languages. Bengali and Telugu fail our comparison today.
- The clean-up by date does not run by itself.
