# ArthaVeda

[![Local checks](https://github.com/aditya-2129/astrology_SPA/actions/workflows/check.yml/badge.svg?branch=main)](https://github.com/aditya-2129/astrology_SPA/actions/workflows/check.yml)

ArthaVeda is a mobile-first website, in development, for selling personalised astrology reports and traditional remedy guides in India. The first planned product is a Dhan Yog report, in English and Hindi. Customers will order as guests, without an account, and receive the report on WhatsApp or as a private download.

**It is not live.** There is no public site and no payment, and nobody can place a real order. Everything here runs on made-up data. What exists today is the foundation: the database design, a configuration engine, a secure admin area, a guest order form, optional customer sign-in, a calculation engine that runs on simulated answers, an engine that turns its results into statements, and complete saved reports that customers read on a private page or download as a PDF.

## Status

| Phase | What it covers                                    | State                                                        |
| ----- | ------------------------------------------------- | ------------------------------------------------------------ |
| 01    | Project setup                                     | Done                                                         |
| 02    | Appwrite database, storage, team and Functions    | Done, checked on the development project                     |
| 03    | Configuration with review, publish and rollback   | Done, checked on the development project                     |
| 04    | Admin sign-in, roles, audit log and dashboard     | Done, checked on the development project ¹                   |
| 05    | Guest checkout and private order pages            | Done with made-up data, checked on the development project ² |
| 06    | Customer sign-in with a WhatsApp message          | Done with made-up messages. Real WhatsApp is not tested ³    |
| 07    | AstrologyAPI connection, budgets, saved answers   | Built with simulated answers, checked once with real ones ⁴  |
| 08    | Birth towns, clock history, calculation engine    | Done with simulated answers, checked on the project ⁵        |
| 09    | Rules, texts and statements in English and Hindi  | Built with test content. Checked by AI only, not published ⁶ |
| 10    | Free AI: a workshop to check our own texts        | Built and tried with free requests. Off for reports ⁷        |
| 11    | The complete Dhan Yog report, saved and reviewed  | Done with made-up data. Not published ⁸                      |
| 12    | The report as a private PDF                       | Done with made-up data. Not deployed ⁹                       |
| 13    | One look for the website, in English and Hindi    | Done with made-up data. Hindi read by AI only ¹⁰             |
| 14    | Start page, report pages, rules, and editing them | Done with made-up data. All texts are drafts ¹¹              |
| 15–21 | Ordering in full, delivery and more               | Not started. Each needs approval                             |
| 22    | Payments                                          | Locked                                                       |

¹ One follow-up reading of hosting usage is still due. See [owner actions](docs/owner-actions.md).

² Not ready for real customers. The privacy notice is a draft, no lasting encryption keys exist, and the clean-up of old details does not run by itself. See [what is not done](docs/phase-05/verification.md#not-done).

³ No real message was ever sent and Meta is not set up. See [what is not done](docs/phase-06/verification.md#not-done).

⁴ AstrologyAPI's terms do not clearly allow our own branded reports, so a written answer is needed before any sale. See [what is not done](docs/phase-07/verification.md#not-done).

⁵ Seven made-up births were compared with real answers in two small paid tests, and all fit. The owner then had [one real report](docs/phase-08/verification.md#one-real-report-for-the-owner) made by hand, which showed two gaps, now fixed. Real calls stay locked in the product. Correcting an order's birth details needs a developer until the admin screens exist. See [what is not done](docs/phase-08/verification.md#not-done).

⁶ The rules and texts come from classical Sanskrit verses. AI wrote them and other AI agents checked them. **No astrologer or translator has read them**, and nothing is published. The owner approved them on the word of AI, without reading them. The first set was too small for a paid report, so a [second set](docs/second-set/verification.md) followed. Whether a report is now worth a price is still open. See [what is not done](docs/phase-09/verification.md#not-done).

⁷ Customer reports use approved texts only, never AI writing. In the comparison no AI version was clearly better, and one Hindi chapter was misleading. AI is good at finding mistakes in our texts. See [the results](docs/phase-10/verification.md).

⁸ Tested with simulated answers only. The owner approved the texts and one sample in each language [on the word of AI](docs/phase-11/verification.md#who-approved-the-texts). The price is not set, and nothing is published or deployed. See [what is not proven](docs/phase-11/verification.md#not-proven).

⁹ The program that makes the PDF ran on Appwrite's own Linux in a temporary test, with the same result as here. The two Functions there are not updated. Bengali, Telugu, Punjabi and Tamil do not pass our check yet. See [what is not proven](docs/phase-12/verification.md#not-proven).

¹⁰ Tested on this computer and on GitHub, in one browser type. No person has read the new Hindi, and both notices are drafts. See [what is not proven](docs/phase-13/verification.md#not-proven).

¹¹ Tested on this computer, on GitHub and with the development database on Appwrite, not on a public address. AI wrote the texts, no lawyer has read the rules, and there is no price. The program refuses to publish for real customers. See [what is not proven](docs/phase-14/verification.md#not-proven).

The [roadmap](ROADMAP.md) holds every checklist, exit check and piece of evidence.

### What works today

- **Admin area** at `/admin`: overview, settings, releases, content, reports, feature controls, languages, providers, members, activity and account pages. It works at phone and desktop widths.
- **Sign-in** with email, password and an authenticator app, plus one-use recovery codes. Six roles are enforced on the server.
- **One look, two languages**: the customer pages share a logo, header, footer and parts, and visitors switch between English and Hindi on every page where nothing would be lost. Fonts and icons are our own files.
- **Guest checkout**: a person orders for themselves or for family without an account, code or required email. A private page shows the order in the same browser, where they can cancel it and delete their details. It is off by default.
- **Customer sign-in**, optional and off by default: the customer sends us a WhatsApp message with a one-time code. A recovery code protects the account when a number changes hands. Guest orders can be added one by one.
- **Configuration engine**: settings are drafted, reviewed, published and rolled back, and an order keeps the settings it was made with.
- **Birth town and time**: the customer chooses the town from a list with district and state. We work out the clock time of that day ourselves, including India's wartime clocks. A rough time keeps only what is certain, and without a time no report is offered.
- **Database definitions** for all 33 planned tables. Migrations `0001` to `0013` create the 28 needed so far.
- **Calculation engine**: opens the encrypted birth details of an order, compares every answer with our own astronomy, and turns it into one common format with a list of what is left out. It uses 14 AstrologyAPI operations with strict checks of every answer, a cost estimate, and spending limits that stop a request before it is sent. A request with an unknown result is never repeated by itself. It runs on simulated answers only and is off by default. A small live test with a made-up birth confirmed the form of the real answers.
- **Interpretation engine**: 167 rules, each from a named verse, pick approved texts in English or Hindi. Every statement can be traced back to its verse and to the saved answer. A missing or uncertain finding never becomes a statement. A typical report has about 16 statements. Opposite results of one planet about the same matter cancel, as the source says. All rules and texts are approved on the word of AI: no person has checked them, and nothing is published. The owner reads, approves, publishes and withdraws texts in the admin area. Every release is marked as a test and cannot reach a real customer.
- **Complete reports**: 13 chapters with a summary, sources and the chart values behind every statement. A report is encrypted and saved in one step with its order, and only then the order moves on. Where our checks are unsure, a person reads it first and approves it, keeps it back or makes a new version, without new calculations. The customer reads it on the private order page or in the account.
- **PDF**: every finished report also becomes an A4 PDF of 9 to 13 pages with contents, chart and tables, in English or Hindi. It is read back and compared with the saved report, then stored encrypted. Customers download it from the order page or the account. The owner can open it, and have a lost one made again.
- **Product definitions**: the order form, the calculation plan, the chapters of a report and the look of its PDF are versions in the database. An order keeps the ones it was placed with.
- **Two Functions**, for making and delivering reports. They run on made-up orders only, and delivering means opening the private page: no message is sent.

The home page is a placeholder. No astrology, AI, WhatsApp, email or payment service is connected.

## Get started

You need **Node.js 24.15.0** or newer within 24.x, and **npm 11.x**. You do not need an account, a database or any key.

The commands are for PowerShell on Windows. On macOS or Linux, use `npm` instead of `npm.cmd`, and `export NEXT_TELEMETRY_DISABLED=1` for the setting.

```powershell
git clone https://github.com/aditya-2129/astrology_SPA.git
cd astrology_SPA
$env:NEXT_TELEMETRY_DISABLED = "1"
npm.cmd ci --no-audit --no-fund
npm.cmd exec -- playwright install --only-shell chromium
npm.cmd run dev
```

Open <http://127.0.0.1:3000>. Press Ctrl+C to stop.

### Try the admin area

The admin area is closed by default. This opens it with made-up accounts, on your computer only. Stop `npm.cmd run dev` first.

```powershell
node scripts/admin-sim-dev.ts
```

In a second window, get a made-up email, password and current code:

```powershell
node scripts/admin-sim-code.ts owner --sign-in
```

Then open <http://127.0.0.1:3000/admin>. Run the second command again whenever you need a new code. To see another role, replace `owner` with `administrator`, `content`, `support`, `reviewer` or `analyst`. Changes last until you stop the server.

### Try a guest order

With the same `admin-sim-dev.ts` server running, open <http://127.0.0.1:3000/order/syn-dhan-yog>. Use made-up details only. Orders disappear when you stop the server.

### Try customer sign-in

Open <http://127.0.0.1:3000/sign-in> on the same server and enter the made-up number `9000000001`. The page shows a text with a code. In a second window, play the WhatsApp message:

```powershell
node scripts/whatsapp-sim.ts --from 9000000001 --text "PUT THE CODE HERE"
```

Nothing reaches WhatsApp. The page then goes on by itself.

### Try the configuration engine

```powershell
npm.cmd run config:demo
```

It publishes, changes and rolls back a setting in memory.

## Commands

Run them from the repository root.

| Command                           | What it does                                                                 |
| --------------------------------- | ---------------------------------------------------------------------------- |
| `npm.cmd run dev`                 | Starts the site for development                                              |
| `npm.cmd run build`, then `start` | Builds the site, then serves that build                                      |
| `npm.cmd run lint`                | Checks code rules and formatting                                             |
| `npm.cmd run typecheck`           | Checks types                                                                 |
| `npm.cmd test`                    | Runs unit and integration tests                                              |
| `npm.cmd run test:e2e`            | Runs browser tests. Build first                                              |
| `npm.cmd run check`               | Runs every check: the ones above, the database plan, packaging and the build |
| `npm.cmd run infra:plan`          | Shows the database plan against a mock                                       |
| `npm.cmd run infra:apply:mock`    | Applies it to a mock state file under `dist/`                                |
| `npm.cmd run functions:package`   | Packages the two Functions                                                   |

Stop the development server before you build or run `check`. The tests use no real service and need no key. They use ports 3187 and 3188. [Testing](docs/testing.md) has the details.

GitHub Actions runs the same checks on every push and pull request.

## How it fits together

```mermaid
flowchart LR
  Browser --> Web["apps/web<br/>pages and thin endpoints"]
  Web --> Admin["packages/admin<br/>sign-in, roles, services"]
  Web --> Checkout["packages/checkout<br/>guest orders, encryption"]
  Web --> Accounts["packages/accounts<br/>customer sign-in, sessions"]
  Accounts --> Checkout
  Accounts --> DB
  Checkout --> DB
  Admin --> DB["packages/database<br/>access rules and storage"]
  Functions["functions/*<br/>report and delivery workers"] --> DB
  Functions --> Astrology["packages/astrology<br/>calculations, budgets"]
  Astrology --> DB
  Infra["infrastructure/appwrite<br/>migrations and operator commands"] --> DB
  DB --> Store[("In memory, or Appwrite")]
```

| Folder                                               | Contents                                                                                           |
| ---------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| [`apps/web`](apps/web)                               | Next.js site: placeholder start page, order form, order page, sign-in, admin screens and endpoints |
| [`packages/core`](packages/core)                     | Shared rules: configuration, roles, audit codes, retries, redaction                                |
| [`packages/database`](packages/database)             | Table definitions, access rules, repositories and Appwrite adapters                                |
| [`packages/admin`](packages/admin)                   | Admin server logic and the made-up account simulator                                               |
| [`packages/checkout`](packages/checkout)             | Guest order server logic, encryption and private order access                                      |
| [`packages/accounts`](packages/accounts)             | Customer sign-in, sessions, recovery and the made-up WhatsApp simulator                            |
| [`packages/astrology`](packages/astrology)           | Allowed AstrologyAPI operations, answer checks, budgets and simulated answers                      |
| [`infrastructure/appwrite`](infrastructure/appwrite) | Migrations and the operator command line                                                           |
| [`functions`](functions)                             | Report and delivery Functions                                                                      |
| [`content`](content)                                 | Starting configuration, rules, texts and report definition, with no secrets                        |
| [`scripts`](scripts)                                 | Demo, simulator, packaging and hosted check tools                                                  |
| [`tests`](tests)                                     | Unit, integration, build and browser tests                                                         |

It is one npm workspace with one lockfile. Main tools: Next.js 16, React 19, TypeScript 6, Tailwind CSS 4, Appwrite, Vitest and Playwright.

## Security and privacy

- A password alone opens nothing in the admin area. Every page and endpoint checks the session, the second step and the role again.
- Keys stay on the server. The build check fails if it finds a test secret, a made-up account or the Appwrite server SDK in browser files.
- The audit log accepts only listed codes. It refuses emails, phone numbers and free text.
- Attempts are limited, and sign-in refuses if the limits cannot be read.
- Names, contacts, birth details and reports are encrypted before they are saved. Checkout never searches by phone number, so a typed number reveals nothing.
- An order opens only in the browser that placed it. The secret is never in the web address.
- A phone number alone never opens an existing account. It also takes a remembered browser or the recovery code.
- Birth details go to AstrologyAPI only as the eight values a chart needs, never a name, number or order. For now nothing is sent at all.
- Keep `.env.local` private. Git ignores it, and local work does not need it. [`.env.example`](.env.example) lists the setting names.
- Never commit customer data, birth details, reports or provider answers.

Found a security problem? Do not put the details in a public issue. Contact the repository owner privately.

Known risks are in the security reviews for the [admin area](docs/phase-04/security-review.md), [guest checkout](docs/phase-05/security-review.md#open), [customer sign-in](docs/phase-06/security-review.md#open), [calculation calls](docs/phase-07/security-review.md#open), the [calculation engine](docs/phase-08/security-review.md#open) and [saved reports](docs/phase-11/security-review.md#open).

## Hosted project

There is one Appwrite project, for development only, on the Free plan. Nothing in the setup above touches it. Commands that change it need the owner's approval, a separate key and a confirmed plan, and they refuse to run in tests or CI.

Admin sign-in is switched off there while it is not in use. The [hosted plan](docs/phase-04/hosted-verification-plan.md#part-7--close-down) explains how the owner opens it again.

## Documents

| To                                 | Read                                                                                                                                 |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| See the plan and the evidence      | [Roadmap](ROADMAP.md)                                                                                                                |
| Continue the work in a new session | [Handoff](HANDOFF.md) and [working rules](AGENTS.md)                                                                                 |
| See what the owner has to do       | [Owner actions](docs/owner-actions.md)                                                                                               |
| Develop, test and configure        | [Development](docs/development.md), [testing](docs/testing.md), [environment](docs/environment.md)                                   |
| Understand the design              | [Architecture](docs/architecture.md), [folders](docs/folder-structure.md)                                                            |
| Work on the database               | [Schema](docs/phase-02/database-schema.md), [permissions](docs/phase-02/permissions.md)                                              |
| Work on configuration              | [Design](docs/phase-03/design.md), [verification](docs/phase-03/verification.md)                                                     |
| Work on the admin area             | [API](docs/phase-04/admin-api.md), [screens](docs/phase-04/design.md), [results](docs/phase-04/verification.md)                      |
| Work on guest checkout             | [Plan](docs/phase-05/implementation-plan.md), [wording](docs/phase-05/design.md), [results](docs/phase-05/verification.md)           |
| Work on customer sign-in           | [Plan](docs/phase-06/implementation-plan.md), [wording](docs/phase-06/design.md), [results](docs/phase-06/verification.md)           |
| Work on calculations               | [Plan](docs/phase-07/implementation-plan.md), [operations](docs/phase-07/coverage.md), [results](docs/phase-07/verification.md)      |
| Work on towns, clocks and results  | [Plan](docs/phase-08/implementation-plan.md), [results](docs/phase-08/verification.md), [security](docs/phase-08/security-review.md) |
| Work on the report                 | [Plan](docs/phase-11/implementation-plan.md), [results](docs/phase-11/verification.md), [security](docs/phase-11/security-review.md) |
| See what the audit found           | [Audit of 25 December 2026](docs/audit-2026-12-25.md)                                                                                |
| Recover admin access               | [Recovery guide](docs/phase-04/recovery.md)                                                                                          |

## Contributing

Work follows the roadmap one phase at a time, and each phase needs the owner's approval before it starts. Read the [working rules](AGENTS.md) first, use a branch and a pull request, and run `npm.cmd run check` before you ask for a review.

## Licence

No licence has been chosen, so no permission to reuse this code is given. The bundled Noto Sans font has [its own licence](apps/web/public/licenses/noto-sans.txt). The town list in `packages/places` is a shortened copy of data from [GeoNames](https://www.geonames.org/), under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Reference positions in the tests come from [NASA/JPL Horizons](https://ssd.jpl.nasa.gov/horizons/).
