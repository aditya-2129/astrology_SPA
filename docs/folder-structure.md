# Folder ownership

Run npm commands from the repository root. The workspace resolves dependencies through one package-lock.json. Keep framework configuration beside its consumer and shared compiler settings at the root.

| Location | Owner and purpose |
|---|---|
| apps/web | Next.js routes, UI, local fonts and web runtime configuration: the public development shell, the admin screens (`/admin`) the order screens (`/order`, `/my-order`), customer sign-in and account (`/sign-in`, `/account`) and thin endpoints (`/api/admin`, `/api/checkout`, `/api/orders`, `/api/signin`, `/api/account`, `/api/webhooks/whatsapp`). In `src`: `app/(site)` customer pages, `app/admin` admin pages, `components/ui` parts for both, `components/site` header, footer and language, `text` all words of the customer pages in English and Hindi, `fonts` our font files. Customer pages may not import from `components/admin`. Client files may import only `@arthaveda/admin/contract`, `@arthaveda/checkout/contract` and `@arthaveda/accounts/contract`. |
| packages/core | Shared error types, canonical JSON, digests, deterministic row IDs, state transitions, retry policy, clock, redaction, allowlisted logging, the configuration registry and resolution rules (`src/config`), admin roles, limits, audit codes and identity contracts (`src/admin`), field encryption, request checks, and customer rules for numbers, birth details, time offsets, limits and retention (`src/customers`). |
| packages/database | Typed schema definitions for all tables, validator, RowStore/AdminPort interfaces, memory stores, access matrix, repositories including the audit log, guest rows, attempt counters and retention, synthetic fixtures, and `./appwrite` SDK adapter subpath (rows and identity). |
| packages/admin | Admin server logic: guard, sessions, attempt limits, audited changes, endpoint table and the local identity simulator. |
| packages/checkout | Guest order server logic: settings, input rules, cookies, notice text, placing, viewing, cancelling and the endpoint table. Never imports `packages/admin`. |
| packages/accounts | Customer sign-in server logic: settings, WhatsApp message check, one-time codes, sessions, recovery, number change, adding older orders, notice text, QR code and the made-up WhatsApp simulator. Uses `packages/checkout`. Never imports `packages/admin`. |
| packages/places | The town list from GeoNames, searching it and writing a place name. Built by `scripts/build-towns.ts`. Used by checkout only. |
| packages/interpretation | From findings to statements: rule tests, conflicts, chapters and the trail back to each finding. Used by the report engine and scripts only. |
| packages/pdf | From a saved report to its PDF: template, fonts with their licence, a separate program for making and reading back, limits and the comparison. Used by the report engine and scripts only. |
| packages/writing | The workshop for general texts: prompts, answer format, seven checks, simulated answers, and the real Gemini and Groq connections as a separate entry. Used by `scripts/ai-writing*.ts` only, never by the product. |
| packages/astrology | AstrologyAPI on the server: allowed operations, input and answer checks, our own sky, the common result format, call plan and estimate, limits, runner, simulated answers, and the real connection as a separate entry for the live test only. |
| infrastructure/appwrite | Immutable migration snapshots (`0001`–`0013`), planner, ledger, apply/verify/generate/seed CLI, admin member commands, mock configuration seeding, bucket/team/function specs, and hosted gate + append-only adapter. |
| functions/report-engine | Synthetic report-engine Function scaffold, environment validation, checkpointed handler and the optional calculation stage. |
| functions/delivery-engine | Synthetic delivery-engine Function scaffold, environment validation, and handler. |
| content | Non-secret configuration seed (`configuration/seed.json`). Rules, texts and the record of their AI check for the first report (`dhan-yog/`). Prompts, settings and planted mistakes of the AI workshop (`writing/`). |
| scripts | Reusable operational commands (`package-functions.ts`), the offline `config-demo.ts` the local simulator (`admin-sim-*.ts`) and the clean-up preview for a local state file (`retention-preview.ts`) and the Appwrite checks of guest orders and customer accounts (`checkout-hosted*.ts`, `accounts-hosted*.ts`), of calculations (`astrology-hosted*.ts`) and birth details (`birth-hosted*.ts`), of PDFs (`pdf-hosted*.ts`), the package with the PDF program (`package-pdf.ts`), made-up PDFs (`made-up-pdf.ts`), all nine languages (`pdf-nine-languages.ts`), the builder of the town list (`build-towns.ts`), the comparison with NASA (`reference-sky.ts`), a second paid test that was never approved or run (`astrology-live-more*.ts`), the paid live test that needs its own approval (`astrology-live-check*.ts`, run once) and the made-up WhatsApp sender (`whatsapp-sim.ts`). |
| tests | Vitest cases, Node network guards, production output checks and Playwright browser tests. |
| docs | Setup, architecture, developer workflow, Phase 02 to 08 design/evidence and validation guidance. |
| .github/workflows | Repeatable CI checks with no provider credentials. |
| ROADMAP.md | Authorised scope, milestones, logical database design and evidence. |
| AGENTS.md | Standing instructions for future coding sessions. |

## Reserved boundaries

Create these paths when they have real consumers. A reserved path is not a working feature.

| Location | Future responsibility |
|---|---|
| packages/shared | Narrowly shared helpers when needed across future packages |
| packages/delivery, packages/analytics | Messaging adapters, consent and operational measurement |
| content (beyond configuration seeds) | Reviewed knowledge, prompts, remedies and translations |

Import stable workspace interfaces. Never import a web route from a worker or pull a server adapter into a client component. Keep product differences in published configuration. A new supported product should need no new route or package.

## Phase 15

- `packages/core/src/report/definitions.ts` owns the form schemas, supported conditions and calculation plan compatibility.
- `packages/checkout/src/services/` owns offer binding, submission, progress projection, transfer and access checks. `packages/accounts/src/services/profiles.ts` owns linked self-profile eligibility.
- `packages/database/src/dispatch.ts` handles post-commit notifications. `scripts/simulated-workers.ts` connects local stores to the existing two engines.
- `apps/web/src/components/checkout/` renders the order form, profile selector, progress and second-device exchange. The route handlers delegate to the service packages.
