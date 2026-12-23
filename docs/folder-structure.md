# Folder ownership

Run npm commands from the repository root. The workspace resolves dependencies through one package-lock.json. Keep framework configuration beside its consumer and shared compiler settings at the root.

| Location | Owner and purpose |
|---|---|
| apps/web | Next.js routes, UI, local fonts and web runtime configuration. Only the development shell is in scope initially. |
| packages/core | Shared error types, canonical JSON, digests, deterministic row IDs, state transitions, retry policy, clock, redaction, allowlisted logging, and the configuration registry and resolution rules (`src/config`). |
| packages/database | Typed schema definitions for all 30 tables, validator, RowStore/AdminPort interfaces, memory stores, access matrix, repositories, synthetic fixtures, and `./appwrite` SDK adapter subpath. |
| infrastructure/appwrite | Immutable migration snapshots (`0001`–`0006`), planner, ledger, apply/verify/generate/seed CLI, mock configuration seeding, bucket/team/function specs, and hosted gate + append-only adapter. |
| functions/report-engine | Synthetic report-engine Function scaffold, environment validation, and checkpointed handler. |
| functions/delivery-engine | Synthetic delivery-engine Function scaffold, environment validation, and handler. |
| content | Non-secret configuration seed (`configuration/seed.json`). |
| scripts | Reusable operational commands (`package-functions.ts`) and the offline `config-demo.ts`. |
| tests | Vitest cases, Node network guards, production output checks and Playwright smoke tests. |
| docs | Setup, architecture, developer workflow, Phase 02 and 03 design/evidence and validation guidance. |
| .github/workflows | Repeatable CI checks with no provider credentials. |
| ROADMAP.md | Authorised scope, milestones, logical database design and evidence. |
| AGENTS.md | Standing instructions for future coding sessions. |

## Reserved boundaries

Create these paths when they have real consumers. A reserved path is not a working feature.

| Location | Future responsibility |
|---|---|
| packages/shared | Narrowly shared helpers when needed across future packages |
| packages/astrology, packages/interpretation | Approved provider operations, normalisation and evidence |
| packages/ai, packages/reports, packages/pdf | Free writing providers, generic chapter assembly and Typst assets |
| packages/delivery, packages/analytics | Messaging adapters, consent and operational measurement |
| content (beyond configuration seeds) | Reviewed knowledge, prompts, remedies and translations |

Import stable workspace interfaces. Never import a web route from a worker or pull a server adapter into a client component. Keep product differences in published configuration. A new supported product should need no new route or package.
