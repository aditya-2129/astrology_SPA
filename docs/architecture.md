# Application architecture

## Phase 01 boundary

The local application is a Next.js App Router development shell. Its job is to verify the toolchain, local assets and safe configuration. No product catalogue, customer data, live provider, worker or hosted resource is required to render it.

## Planned request flow

1. Appwrite Sites hosts the Next.js website. Short server routes validate input, select an immutable product configuration and create an order with a durable job. No sign-in is required to order.
2. The report Function claims a job, checks cost limits and resumes from its last successful stage. It retrieves approved AstrologyAPI operations, normalises evidence, applies reviewed content and optionally uses permitted free writing tools.
3. A validator checks factual references and chapter coverage. Only approved content flows into the Typst compiler. The report revision and private file reference are stored separately from order state.
4. The delivery Function handles authorised WhatsApp and requested Resend deliveries. It also handles recovery and cleanup. The guest download uses a limited, revocable capability. Retries must respect prior success and never bypass cost controls.
5. Admin changes are reviewed, published and versioned. Existing orders keep their original snapshots. Customer sign-in is mobile-only and conditional on safe verification. An unverified phone number never unlocks personal history.

## Ownership and failure modes

| Boundary | Invariant |
|---|---|
| Browser to web server | Only explicitly public information crosses into the client. Do not put profile identifiers or private URLs in analytics. |
| Web server to TablesDB | Keep the order and first job consistent. Use unique idempotency keys for retried submissions. |
| Workers to external providers | Check eligibility and budget first. Save results before advancing. Pause ambiguous billable retries for review. |
| Content to renderer | Render validated data with trusted templates. Never evaluate user-supplied instructions or arbitrary markup. |
| Storage to customer | Authorise each access. Record expiry and prevent access to unrelated orders. |

## Decision record

The [roadmap](../ROADMAP.md) owns the 30-table inventory, product requirements, phase gates and deployment constraints. Verify Appwrite quotas, provider terms, WhatsApp login feasibility and Linux rendering in their respective phases. These are pending checks.

The current web shell validates the synthetic-only mode during Next configuration. No environment object is passed to the page. See [environment ownership](environment.md) and [test boundaries](testing.md).

## Phase 02 local implementation boundary

Stages 02A–02H implemented local contracts under `packages/core`, `packages/database`, `infrastructure/appwrite`, `functions/report-engine`, and `functions/delivery-engine` (see [docs/phase-02/architecture.md](phase-02/architecture.md)). Schema definitions cover all 30 approved tables; immutable snapshots `0001`–`0005` cover the 7 Phase 02 tables, the `private-files` bucket, and the empty `arthaveda-admins` team. Stage 02I created these resources and deployed both Functions on `arthaveda-dev` for synthetic data only (see [verification record](phase-02/verification.md)). The web app (`apps/web`) does not import any database, infrastructure, or Appwrite SDK code directly. It reaches them only through `@arthaveda/admin` (Phase 04) and `@arthaveda/checkout` (Phase 05).

## Phase 03 configuration engine

Allowlisted keys, validators and precedence live in `packages/core/src/config`. `packages/database` holds the draft, review, publish, rollback and retire workflows, a revision-aware reader and pinned synthetic order creation. Migration `0006` adds `feature_flags`, `languages` and `service_providers` and is applied on `arthaveda-dev`. The Phase 04 admin area uses this code. The public page and the Functions do not yet. See [the design](phase-03/design.md).

## Phase 04 admin area (checked on `arthaveda-dev`, no public site)

- The browser talks only to our Next.js server at `/admin` and `/api/admin/*`. All server logic is in `packages/admin`; web routes and pages are thin.
- One sealed cookie holds the identity session. It never holds a role. Every page and endpoint asks the identity service again who the person is, whether MFA was passed and what the team membership says. Anything unexpected refuses.
- The second step accepts only an authenticator set up through this app, proven by our own record of that member.
- Configuration changes and their audit row are saved in one transaction. Migration `0007` adds `audit_logs` and is applied on `arthaveda-dev`.
- The identity service sits behind one interface with two versions: a simulator with made-up accounts for this computer, and an Appwrite adapter. The adapter's automated tests use a stub. It was also checked on `arthaveda-dev` through the local runner ([results](phase-04/verification.md#hosted-results)).
- Admin is closed unless its settings are complete. See the [plan](phase-04/implementation-plan.md), [API](phase-04/admin-api.md) and [verification](phase-04/verification.md).

## Phase 05 guest checkout (checked on `arthaveda-dev` with made-up data, not deployed)

- The browser talks only to our Next.js server: `/order/[slug]`, `/my-order/[ref]`, `/api/checkout/*` and `/api/orders/*`. All server logic is in `packages/checkout`. Admin and checkout never import each other.
- `start` puts a sealed secret in a protected cookie and saves nothing. The order's row IDs are derived from that secret, so a repeated submission finds the same order. Order, job, customer, birth profile, choices and access token are saved in one transaction.
- Every order gets its own new customer and birth-profile rows. Checkout has no way to search by number and cannot read those tables (`guest_checkout` in the access matrix).
- Names, contacts and birth details are encrypted per field (AES-256-GCM, bound to table, row and column). Digests are keyed.
- A guest can cancel and delete while the job is still `queued`. The date-based clean-up empties the same fields. Neither removes whole rows, and nothing runs the clean-up on a schedule yet.
- Migration `0008` adds `customers`, `birth_profiles` and `consents`. It is applied on `arthaveda-dev`. Automated tests use a stub for Appwrite mode. The endpoints' code was also checked there by a script, not through the built website ([results](phase-05/verification.md#appwrite-results)).
- Checkout is off unless its settings are complete. See the [plan](phase-05/implementation-plan.md), [wording](phase-05/design.md), [verification](phase-05/verification.md) and [security review](phase-05/security-review.md).

## Phase 06 customer accounts (checked with made-up data, not deployed)

- A customer signs in by sending us a WhatsApp message with a one-time code. We send nothing. All server logic is in `packages/accounts`, which uses `packages/checkout`. Neither admin nor accounts imports the other.
- Meta's call to `/api/webhooks/whatsapp` is accepted only with a correct signature over the raw body and for our own number. It can mark one waiting sign-in as verified and nothing else. It never signs anyone in.
- The browser that started then finishes. The session, the account change and the used code are saved in one transaction, guarded by the account's `rev`.
- **A number alone opens a new, empty account only.** An existing one also needs a remembered browser or the recovery code. Accounts are never searched by number.
- Sessions are our own rows, not Appwrite users. So public sign-up stays closed, the user limit stays 1, and the public website needs no key that could reach the owner account. This replaces the earlier plan of Appwrite sessions for customers.
- An older guest order is added one at a time, and only from a browser that can still open it. It keeps its own customer record and deletion date.
- Migration `0009` adds `signin_challenges`, `customer_access` and `account_orders`. The clean-up by date covers them too. Nothing runs it on a schedule yet.
- Sign-in is off unless its settings are complete. See the [plan](phase-06/implementation-plan.md), [screens and words](phase-06/design.md), [verification](phase-06/verification.md) and [security review](phase-06/security-review.md).

## Phase 07 astrology calculations (simulated answers only, not deployed)

- `packages/astrology` holds the only operations that exist for us, the checks of every answer, the call plan of a Dhan Yog report and the runner. Only the report engine and operator scripts may import it. A test and the build check keep it out of the website.
- A `calculate` stage runs in the report engine when a calculation is supplied. Without one, jobs run as before. The deployed Functions do not have it yet.
- Money is reserved before each request, in one transaction with a usage row and a note on the job. If the result of a request is unknown, the job waits for a person. It is never sent again by itself.
- Limits are ₹3 for a report, ₹50 for a day and ₹500 for a month. Settings can lower them or switch an operation off, never the other way round.
- Answers are encrypted, used again only inside the same order, and emptied together with the birth details.
- The connection that can really send is a separate entry, `@arthaveda/astrology/live`. Only the operator's live test uses it. It ran once, on 25 December 2026. The product has no setting for live use.
- Reading the birth details of an order came with Phase 08, below. See the [plan](phase-07/implementation-plan.md), [coverage](phase-07/coverage.md), [verification](phase-07/verification.md) and [security review](phase-07/security-review.md).

## Phase 08 calculation engine (simulated answers only, not deployed)

- `packages/places` holds the town list. Only checkout may import it, and it never reaches the browser. The browser sends a town ID. Place, coordinates and time offset are worked out on the server and sealed with the order.
- `packages/core` decides about time: the offset from Node's time zone data, clocks shown twice or never, weak records, and whether a rough time leaves the rising sign certain. The website and the engine use the same rules, and the engine checks the offset again.
- The engine opens the details through the identity `birth_reader`, which can read one birth profile by its ID and nothing else. The name is dropped at once. Without usable details the order waits for a person, and nothing is paid.
- Our own astronomy (`astronomy-engine`, used only in `packages/astrology/src/sky.ts`) checks every answer and decides what is certain within the margin. It never replaces a missing answer.
- The common result format is not saved by itself. It is rebuilt from the encrypted answers. The job notes versions, counts and a keyed digest.
- `correctBirthDetails` in `packages/database` corrects a waiting order: new revision, old details and answers emptied, all in one transaction. It has no screen yet.
- No new table, field, migration or key. See the [plan](phase-08/implementation-plan.md), [verification](phase-08/verification.md) and [security review](phase-08/security-review.md).

## Phase 09 interpretation engine (test content only, not deployed)

- `packages/core/src/content` holds the closed rule language, the wording checks and the format of a release. Rules and texts are plain data in `content/dhan-yog`, never code.
- `packages/interpretation` turns the common result format into chapters. Every test answers yes, no or unknown. A missing or uncertain finding gives "unknown", never a statement. It has no network, no clock and no database.
- Content goes: files, AI check, import, approval by the owner, release. The import can never approve. A changed word has another checksum, so it needs a new check and a new approval.
- A release is a complete copy with a checksum, in private rows of `settings` (`cnt_`). An order keeps its release (`{set, release, checksum}` in its snapshot). A withdrawn text is never used again, also not for a waiting order.
- **The lock for real customers:** the only mark a release can have is `test`, and the engine uses it for made-up orders only. Another mark needs a code change that the owner approves.
- The engine checks the content, the language and a certain rising sign before it reserves money. The job keeps versions, counts and a keyed digest. Since Phase 11 the finished report is saved, see below.
- The admin page `/admin/content` is for reading, approving, sending back, publishing, going back and withdrawing. Only the owner decides, with a fresh authenticator code. Words are changed in the files, not in the browser.
- Migration `0011` adds `interpretation_rules` and `knowledge_library`. See the [plan](phase-09/implementation-plan.md), [first content](phase-09/first-content.md), [verification](phase-09/verification.md) and [security review](phase-09/security-review.md).

## Phase 10 AI writing (a workshop only, never for an order)

- **Reports are made from approved texts only.** No AI provider takes part in an order. A test makes a complete report with all AI switched off, in both languages.
- `packages/writing` is a workshop for our own general texts: it builds prompts, reads answers and checks them. It imports only `packages/core`. Only the operator scripts `scripts/ai-writing*.ts` may import it. Tests and the build checks keep it out of the website and the Functions.
- A caller names texts by key and never hands in a sentence. The finished request is searched for dates, times, long numbers and contacts when it is built and again before it leaves.
- An answer is data from a stranger. Seven checks in plain code refuse a chapter when a word of a statement is added, left out or repeated. They cannot see the same words in another order, so an AI text never goes to a customer on their word alone.
- The connections that can really send are the separate entry `@arthaveda/writing/live`, used by `scripts/ai-writing.ts` only. The list of free models and the highest limits stand in code. `content/writing/settings.json` can only go lower.
- The approved list has 55 numbered places in the operator's home folder. A place is taken before its request leaves. Any sign of billing stops both providers until the owner decides.
- The admin area shows AI writing as "Off, fixed". The server refuses to turn it on (`fixed_off`), and no code acts on that switch.
- No new table, field, migration or key. The planned table `prompt_templates` is not created: prompts are versioned files in `content/writing/prompts`. See the [plan](phase-10/implementation-plan.md), [verification](phase-10/verification.md) and [security review](phase-10/security-review.md).

## Phase 14 Public pages from published settings (made-up data only, not deployed)

- **One page file for everything public:** `app/(public)/[[...path]]`. The address says the language: English at `/`, Hindi at `/hi`. Which pages exist is decided by the active release, not by code. Unknown addresses cause no reading of the database.
- **A release names pages by key, language, version and checksum** (second format, `schema: 2`). The words stand once in `page_content` and never change after they are handed in. The first format is still read, for old orders and for going back.
- **The next release is built from the active one plus the chosen changes.** Before, products were taken from their own rows, which could undo a return to an older release.
- **Visitors read from a copy in memory** (`site-reader.ts`): the head at most once a minute, pauses and switches every five minutes, the last good copy for a day. An identity of its own, `site_reader`, can read neither customers nor orders, and writes nothing.
- **What someone agrees to or pays is read live:** the notice and the price come from the database when the order form opens. The order carries the notice version and the price of the screen, and is refused if either has changed.
- **Checks before publishing** (`core/src/site/checks.ts`) have three levels: `stop`, `later` (stops real customers, not a test) and `note`. Every release is marked as a test. No code can mark one for real customers yet.
- **The owner alone** publishes policies, notices, contact details, prices and names of categories, and approves the words of every page. Administrators publish what is approved.
- **Preview** (`app/(preview)`) goes through the same code as the public page, needs an admin session, and is never stored or listed.
- **Search engines** need two locks to open: a release for real customers, and `ARTHAVEDA_SITE_SEARCH=open` on the server.
- **Samples** are files made from the made-up birth by `scripts/make-samples.ts`. A test makes them again and compares.
- Migration `0014` adds `product_categories` and `page_content`. It is applied on `arthaveda-dev`, where the drafts are published as a test. See the [plan](phase-14/implementation-plan.md), [verification](phase-14/verification.md) and [security review](phase-14/security-review.md).

## Phase 13 Look and language of the website (made-up data only, not deployed)

- **Two frames.** `app/(site)/layout.tsx` is for customers and sets the language of the page. `app/admin/layout.tsx` is for the admin area, which stays English and keeps its look.
- **One place for each thing:** colours and sizes in `globals.css`, words in `src/text`, shared parts in `components/ui`. Tests refuse a loose colour, a missing word and an import from the admin area.
- **Language:** the visitor chooses. `POST /api/language` saves `en` or `hi` in the cookie `av_lang`, for one year, and page code cannot read it. Anything else counts as English. What was typed stays when the language changes. A report keeps its own language inside a page of the other one.
- **Notices:** the order notice and the account notice have a version for each language. The page sends the version that was on the screen, the server accepts only a present one, and order or account keeps it. After a change of language the person has to tick again.
- **The page `/design`** has the file ending `.dev.tsx`. Next.js reads that ending only in development, so the built app does not contain it.
- **When someone cancels or deletes the account,** the note about it names the notice in the language of that page. These services may write such notes but never read them.
- **No link away while something would be lost:** the order form and the page with a recovery code have no menu.
- There is no migration and no change on Appwrite. See the [plan](phase-13/implementation-plan.md), [verification](phase-13/verification.md) and [security review](phase-13/security-review.md).

## Phase 12 PDF of a report (made-up data only, not deployed)

- **After the report, before the delivery.** An approved report gets its own job with one stage. It makes the PDF, reads it back, compares it with the saved report, and saves it encrypted. Only then the order goes on to the delivery, which opens the file once more. The job reads no answers and has no way to send a request, so it can never cost money.
- **A program of its own.** `packages/pdf` starts one short process for each PDF, with limits for time, memory, size and pages. Template, fonts and libraries are pinned by checksum. The report goes in as data, never as code. The same report always gives the same bytes.
- **`pdf_templates`** holds versions of the look. A product version names one, and an order keeps it.
- **One encrypted file for each report version** in the bucket `private-files`. Its ID follows from the report, so whoever tries again finds what is there. The file is saved first and the row names it afterwards; at the end the file goes first and then the row. Nobody can use a link to Appwrite: a download always goes through our server.
- **When it cannot be made,** the order waits for a person and never ends because of it. "Make the PDF again" replaces only a lost or damaged file.
- **Rights for the first deployment:** report engine `files.read` and `files.write`, delivery engine `files.read`, web server `files.read` and `files.write`. Update both Functions before the website. Only the report engine carries the PDF program (27 MB).
- Appwrite's SDK unpacks a JSON file while downloading it, and stops at one that is cut off. So `packages/database/src/appwrite/files.ts` asks for plain text. Only Appwrite's own answer "file not found" counts as missing.
- Migration `0013`. See the [plan](phase-12/implementation-plan.md), [verification](phase-12/verification.md) and [security review](phase-12/security-review.md).

## Phase 11 Dhan Yog report (test content and simulated answers only, not deployed)

- **Definitions:** `form_definitions`, `calculation_plans` and `report_definitions` hold versions with a checksum. A product version points to one of each, and an order keeps ID, version and checksum in its snapshot. Definitions contain no formulas and nothing that runs. The call plans themselves stay in code: a row can only lower a limit or switch a plan off.
- **One report, one encrypted field, one transaction.** `compose` in the report engine builds the report, runs all checks and reads its own result back. `finalise` then saves report, order and job together. The general "finish" of a job refuses report jobs, so no order can move on without a report.
- **Delivery looks again:** the present revision, the present birth details, the checksum, today's withdrawn texts, and everything the engine had found.
- **A person decides** where the checks are unsure, for every version after the first, and for all reports if the definition says so. A blocked report can never be approved.
- **A new version** uses saved answers and today's texts. The part that builds it has no way to send anything, so it cannot cost money. Only a correction of the birth details calculates again.
- **The summary counts signs** that are already in the report. It uses fixed sentences, no AI, and no number that is not in the report.
- `packages/core/src/report` owns the form of a saved report, its checks and the one view that customer and admin pages use. The view leaves out keys, rule names and empty chapters. The pages show plain text only.
- Reports end with the birth details: 180 days after the order closes, at the latest 210 days after ordering. After that day nobody can open them, also when the clean-up has not run.
- The admin area reads reports with `reviews.read` and decides with `reviews.decide` and a fresh code. Every opening is written down first.
- The settings `report.chapters` and `report.rules` are used by nothing now. They stay in the list so that older releases can be read.
- Migration `0012` adds `form_definitions`, `report_definitions`, `reports` and `report_reviews`. See the [plan](phase-11/implementation-plan.md), [verification](phase-11/verification.md) and [security review](phase-11/security-review.md).

## Phase 15 ordering and processing (local simulation)

The order page projects the published form into a bounded field model. Checkout binds a reviewed language, notice, price and definition pins to a sealed start cookie and a versioned request digest. A changed offer requires a fresh review. A confirmed replay returns the original grant without dispatching another job. Old agreements remain immutable.

Self-prefill requires an active session and a linked, retained, completed order with explicit reuse consent. The short-lived selector belongs to that session. Selection supplies editable input only. The new order revalidates the answers and needs fresh consent.

Order and first job share a commit. A best-effort wake follows confirmation. Workers own leases, durable checkpoints and ambiguous operation holds. The simulator uses shared memory, synthetic senders, a real Typst renderer and a periodic sweep. A restart loses simulator memory. Recovery tests reconstruct stores from captured snapshots.

A guest can exchange a private one-use reference for a separate read-only cookie. Both grants depend on the original token. Status projects job rows into safe stages. Report and download routes verify access independently. See [security review](phase-15/security-review.md).
