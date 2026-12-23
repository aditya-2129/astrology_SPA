# Folder ownership

Run npm commands from the repository root. The workspace resolves dependencies through one package-lock.json. Keep framework configuration beside its consumer and shared compiler settings at the root.

| Location | Owner and purpose |
|---|---|
| apps/web | Next.js routes, UI, local fonts and web runtime configuration. Only the development shell is in scope initially. |
| tests | Vitest cases, Node network guards, production output checks and Playwright smoke tests. |
| docs | Setup, architecture, developer workflow and validation guidance. |
| .github/workflows | Repeatable CI checks with no provider credentials. |
| ROADMAP.md | Authorised scope, milestones, logical database design and evidence. |
| AGENTS.md | Standing instructions for future coding sessions. |

## Reserved boundaries

Create these paths when they have real consumers. A reserved path is not a working feature.

| Location | Future responsibility |
|---|---|
| functions/report-engine | Job processing, checkpoints, rendering and private uploads |
| functions/delivery-engine | Channel eligibility, dispatch, retries, job recovery and cleanup |
| packages/core, packages/shared | Domain contracts, validation and narrowly shared helpers |
| packages/database | Appwrite repositories, storage and typed queries |
| packages/astrology, packages/interpretation | Approved provider operations, normalisation and evidence |
| packages/ai, packages/reports, packages/pdf | Free writing providers, generic chapter assembly and Typst assets |
| packages/delivery, packages/analytics | Messaging adapters, consent and operational measurement |
| content | Reviewed original seeds, knowledge, prompts, remedies and translations |
| infrastructure/appwrite | Migrations, ownership, permissions and indexes |
| scripts | Reusable operational commands when required |

Import stable workspace interfaces. Never import a web route from a worker or pull a server adapter into a client component. Keep product differences in published configuration. A new supported product should need no new route or package.
