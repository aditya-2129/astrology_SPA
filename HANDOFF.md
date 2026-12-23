# ArthaVeda | Antigravity handoff

**Phase 01 complete locally · Phase 02 verified on `arthaveda-dev` and closed · Phase 03 complete on `phase-03-local`, hosted checks passed except `check-user`**

See [Phase 03 progress](docs/phase-03/progress.md) and [verification](docs/phase-03/verification.md). Final corrections are at `039d9da`. Hosted commands were then added locally, with 378 unit and integration tests passing. Work is in the `.claude/worktrees/phase-03-review` worktree. Hosted gaps and approvals are in the [hosted plan](docs/phase-03/hosted-verification-plan.md). Phase 04 is not approved.

See the [Phase 02 closure record](docs/phase-02/progress.md) for the decision to retain `dev`. Earlier planning instructions in sections 4 onward are historical.

Open the existing Windows folder `C:\Users\aditya\Desktop\Astrology_SPA` in place. Use the local checkout. A fresh clone cannot recover the unpushed work. For Phase 02 review, start at [docs/phase-02/review-handoff.md](docs/phase-02/review-handoff.md). No previous agent or chat is needed.

## 1. Read first

1. Read [AGENTS.md](AGENTS.md) for operating rules and [ROADMAP.md](ROADMAP.md) in full for the approved checklists. Follow the user's latest scope, including any subsequent changes.
2. Read [architecture](docs/architecture.md) and [folder ownership](docs/folder-structure.md). These describe the target system. Verify the live tree before treating anything as implemented.
3. Inspect status including untracked files, branch, remotes, HEAD, diffs and ignore rules. Check for overlapping work before editing. Never discard existing local work to match the empty remote.
4. Read [development](docs/development.md), [environment](docs/environment.md) and [testing](docs/testing.md). When no phase is explicitly approved, restrict work to read-only orientation.

## 2. Verified local baseline

- On 23 December 2026, Phase 01 passed all nine checklist items. Local tag `phase-01-local` points to `6fb6a4e65e59f98b5c139cb1b2baff82e91748ac`. Its parent and the last observed origin/main tracking ref are `db28444c89c57ecc2f7a93700f9737da9e15f537`. No push or deployment occurred. Preserve subsequent local changes, including handoff edits.
- Node 24.15.0 and npm 11.12.1 on Windows. One root lockfile, strict TypeScript, Next.js App Router under apps/web, local fonts and a minimal synthetic shell. Inspect package.json and apps/web/package.json for pinned dependencies.
- Prior checks passed on Windows. Clean install, lint, formatting, both TypeScript projects, five unit and three integration cases, production build, two development and two production Chromium smoke cases. The private file comparison and output scans passed. See [evidence and warnings](ROADMAP.md#evidence-log) for ESLint deprecation and Windows optional dependency notes. Hosted CI and live providers remain unverified.
- Root .env.local is private and ignored. Never include it in model context, terminal output, patches or uploads. Use .env.example for configuration guidance. The server selects only synthetic mode. No provider credentials are needed for tests.

## 3. Primary orchestrator responsibilities

The main chat owns architectural consistency, scope, coordination, final integration, safety and evidence. The user wants independent execution within each approved phase and a stop between phases. Do not ask for routine implementation choices that are already covered.

- Use the available Antigravity model selected by the user. Delegate only when supported and useful. Retain one owner for integration, review and evidence. No model choice grants additional permissions.
- Prefer fresh context and one responsibility per worker. State the repo, scope, owned paths, exclusions and acceptance tests. Keep shared files, the lockfile, dependency installation, final checks and Git checkpoints under one owner's control at a time.
- Avoid overlapping edits, recursive delegation and competing Next.js processes. Reuse verified results. Inspect actual diffs, negative cases and evidence before accepting a worker's completion claim.
- Do not assume the original chat is available. Keep durable decisions, verification lessons, blockers and next actions in the repository. Never include secret values or private birth records in agent prompts, logs or documentation.

## 4. Next gate | Phase 02 remains closed

Until explicitly approved, report the baseline and stop. Do not scaffold again, install packages, run migrations or inspect hosted resources during orientation.

After explicit Phase 02 approval, use the exact [roadmap checklist](ROADMAP.md#phase-02--appwrite-infrastructure). Separate local planning and synthetic checks from hosted actions. Confirm the scope of permission before any live access or cloud change. Never repeat the previous reset. Preserve existing resources and credentials. Record blocked live checks separately. No spending, billing, real recipients, deployment, push or payment development is authorised by this handoff.

## 5. Product and commercial decisions

ArthaVeda is a mobile-first website for India selling individual personalised astrology reports and traditional remedy guides. [AstroShubh](https://astroshubh.com/) is the business reference. Its [Dhan Yog landing page](https://astroshubh.com/landing/DhanYog) illustrates the problem-specific offer. Create original text, visuals, layouts and report content. Do not copy competitor testimonials, ratings, accuracy percentages, delivery promises or marketing claims. Competitor prices observed earlier, such as ₹299 or ₹59, are reference points only. No ArthaVeda selling prices or domain purchase were approved.

- First product is Dhan Yog. Validate one complete product before expanding. No authentic purchased competitor report was inspected. Analyse a legitimately supplied reference later if available.
- Planned chapters cover the introduction, chart, wealth combinations, strengths and weaknesses, money retention, income, career and business, property and vehicles, Dasha periods, conditional five-year outlook, remedies, Vastu and summary. Never promise unsupported predictions, investment outcomes or guaranteed remedies.
- Later products include Shaadi Yog, Karz Mukti, Naukri Yog, Vyapar Yog, Career Growth, Business Growth, numerology and name correction, money flow and Vastu guides. Differentiate birth-based reports, name-based numerology and static remedies. Collect only the inputs each requires.
- English and Hindi first. Marathi, Gujarati, Punjabi, Bengali, Tamil, Telugu and Kannada follow after rendering and language review. Configure defaults and supported languages per release.
- No mobile app. Wallet, subscription products, live consultations and an astrologer marketplace are outside the approved build. Phase 22 alone covers future payment work and requires separate explicit authorisation.

## 6. Architecture and configuration

One repository and modular monolith. Next.js with TypeScript serves public pages, guest orders, optional customer dashboard, separate admin interface, short server APIs and verified incoming webhooks. Use Appwrite Sites and Appwrite Cloud Free. Keep all long processing out of synchronous website routes.

| Component | Decision |
|---|---|
| Data | One TablesDB database, proposed ID arthaveda. Private Storage bucket for generated reports and sensitive assets. Auth and Teams for identities and roles. |
| Worker 1 | Node.js report-engine Function. Claim jobs, validate evidence, write, render, upload privately and checkpoint progress. Package only required runtime assets. |
| Worker 2 | Node.js delivery-engine Function. Handle authorised delivery, receipts, retries, abandoned jobs, quotas and scheduled cleanup. |
| Content | Versioned repository seeds, published database revisions and private stored artefacts. Freeze all dependent versions, prices, language and profile inputs at order creation. |
| Security | Explicit server authorisation, least privilege, short-lived scoped access, sanitised audits, restricted operations and no arbitrary code in database configurations. |
| Reliability | Atomic order and initial job, unique idempotency keys, leases, checkpoints, bounded retries, review holds and duplicate delivery prevention. Never blindly repeat an uncertain paid operation. |

**No hardcoded business values.** An admin should be able to compose products from existing capabilities without deployment. Configure slugs, categories, prices, imagery, landing sections, forms, conditions, calculations, chapters, scoring, reviewed knowledge, remedies, writing instructions, quotas, approved model options, languages, font choices, template layouts, delivery settings, legal copy, support details and feature flags. Use draft, review, publish and rollback. Preserve historic releases. Code owns types, validation, state transitions, security, renderer and adapter allowlists, mandatory consent and hard spend limits. Credentials are environment secrets. New technical capabilities still require code.

Use generic landing/[slug] routing and a shared report engine. The later configuration-driven decision supersedes early suggestions to create product-specific route folders or hand-code individual report engines. See docs/folder-structure.md for workspace ownership.

## 7. Data model and ownership

The following is the agreed logical inventory. Exact columns, indexes, expiry policies and migrations belong in Phase 02. Use Appwrite system fields, typed indexed identifiers, validated JSON text for variable structures and private storage for large artefacts. Verify actual Free tier capacity. No numerical table ceiling was confirmed and 30 tables have not been deployed.

| Group | Tables | Key relationships and controls |
|---|---|---|
| Configuration (4) | settings, feature_flags, languages, service_providers | Scope settings, apply validated overrides, store provider references only and separate public values. |
| Catalogue (5) | product_categories, products, product_versions, form_definitions, page_content | Unique SKU and slug. Each published version pins form, calculation plan, definition, template, language options and price snapshot in minor units. |
| Customers (3) | customers, birth_profiles, consents | Optional auth identity, verified contacts, separate report subjects, family links, exact/approximate/unknown time, place, timezone, historical offset and dated consent decisions. |
| Provider operations (4) | astrology_endpoints, calculation_plans, calculation_cache, provider_usage | Operation allowlist, approved schemas, dependencies, freshness, source version, scoped input fingerprint, cache status, cost and sanitised errors. |
| Intelligence (5) | report_definitions, interpretation_rules, knowledge_library, prompt_templates, pdf_templates | Versioned chapters, evidence rules, reviewed multilingual content, prompts and template controls. |
| Operations (4) | orders, jobs, reports, report_reviews | Order snapshots, leases and checkpoints, revision and file references, review decisions. Critical failures block delivery. |
| Delivery (2) | deliveries, access_tokens | Track provider receipts, free eligibility, purpose-bound hashed tokens, expiry, use limits and revocation. |
| Administration (3) | attributions, usage_counters, audit_logs | Sanitised campaign attribution, usage reservations and audit summaries without customer data. |

Normal order flow is submitted → validated → queued → processing → report ready → delivery pending → completed. Include failure, cancellation and review states. Confirm ordering, retention, correction and deletion behaviour for unverified profiles, family records, cache, reports, files and historical access.

## 8. Customer and administrator journeys

- No mandatory login, verification code, email or password at checkout. Primary contact is WhatsApp. Disclose automatic provisional record creation. A guest gets access to their own current order only. Never expose, merge or overwrite data on the strength of a matching number.
- Customer registration and returning login use the same mobile-only flow. Google login, customer passwords, forced email and paid SMS OTPs were excluded. Explore a customer-sent WhatsApp verification message with a one-use browser-bound challenge, verified webhook, sender match, informed user confirmation, replay prevention and Appwrite custom session. **This method is unproven.** Validate policy and safety first. If blocked, keep guest checkout working and leave login disabled pending a decision.
- Account activation and guest-order claiming are separate. Require adequate evidence of prior ownership, especially with shared or reassigned numbers. Distinguish delivery references from login challenges. Support recovery, logout and changing numbers safely.
- Customer dashboard includes multiple saved family profiles, optional default profile, order history, downloads during retention, redelivery requests, privacy and deletion controls, help and support. Profile changes create new revisions.
- Admin owner uses email, password and authenticator MFA with recovery codes. Enforce least privilege server-side. Later roles cover administration, editorial work, support, report review and analytics. Add previews, provider management, job recovery, spending and audit controls.

## 9. External integrations and validation gates

| Integration | Decision and work remaining |
|---|---|
| [Appwrite](https://appwrite.io/pricing) | Existing project arthaveda-dev, ArthaVeda Dev, Singapore. Free only. Prior planning assumed 512 MB and 0.5 CPU at runtime, two Functions, one database and one bucket. Recheck all quotas, build limits, deployment packaging, inactive project behaviour, backups and region before relying on them. |
| [AstrologyAPI wallet](https://astrologyapi.com/developers/v1/guides/pay-as-you-go) | Wallet access token differs from subscription credentials. Confirm authentication without revealing values. Validate current [endpoint pricing](https://astrologyapi.com/credits-calculator), [commercial rights](https://astrologyapi.com/legal/terms-service), retention and permitted reuse. Prior ₹2.46 per report was illustrative. No authorised spend follows from wallet balance. |
| [Calculation reference](https://astrologyapi.com/developers/v1/guides/kundli-api-integration) | Prefer geo_details and timezone_with_dst, astro_details, planets/extended, horo_chart and chart images, Dasha, strengths, Ashtakavarga, Varshaphal, numerology and remedy operations where available. Confirm actual inputs, coverage, conventions and response accuracy per capability. Never silently assign a time or substitute tropical/annual results for Vedic transits. |
| [Gemini](https://ai.google.dev/gemini-api/terms) and [Groq](https://console.groq.com/docs/your-data) | Free only. Use generic, synthetic or sufficiently anonymous material on permitted services. Prefer reviewed content and local personalisation. Test Hindi and English samples before choosing actual models. Quota exhaustion means approved fallback or queue. No paid model switches. |
| [Typst](https://github.com/typst/typst) | Local Node compiler via @myriaddreamin/typst-ts-node-compiler, embedded licensed Noto fonts and sanitised SVG. Earlier Windows-only synthetic experiment rendered 22 pages, about 140 KB and 86 MB peak process memory. No production template or Linux benchmark exists. Preserve licences and validate all nine scripts. |
| [Meta WhatsApp](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing/) | Direct Cloud API. Customer sends the prefilled delivery request. Verify sender, current window, applicable message classification and available free allowance before sending a PDF with caption. Earlier plan assumed 1,000 eligible monthly service messages and a 950 internal cap. Recheck policy and account limits before enabling. No automatic chargeable messages. Provide human support and website download. |
| [Resend](https://resend.com/pricing) | Free optional copies from a verified domain. Prefer expiring protected download links. No marketing or paid overages. Failure cannot prevent primary delivery. |
| Analytics | Appwrite Analytics and Monitors, internal metrics, Google Analytics 4, browser Tag Manager, Meta Pixel and direct Conversions API with deduplication, Google Ads measurement, Search Console and Clarity. Consent first. Exclude personal data, private routes, form values, sensitive interests and download URLs. No session recording of private flows. |
| Hosting | Appwrite Sites and Domains selected. No domain purchase, advertising, new billing, live recipient contact or public release authorised. Keep mock and live environments separate. |

Earlier environment inventory found names ASTROLOGY_API_KEY, MOCK_ASTRO_API, GEMINI_API_KEY, GEMINI_MODEL, GEMINI_FALLBACK_MODEL, MOCK_AI_REPORT, APPWRITE_ENDPOINT, APPWRITE_PROJECT_ID and APPWRITE_API_KEY. Values are unverified. GROQ_API_KEY was absent. No missing provider credential blocks Phase 01. Keep real keys outside version control and never paste them into chat.

Later setup may require a Groq key, Meta business app and eligible phone number, WhatsApp sender and business IDs, signing secret, verify token and access token, Resend sending key, verified domain and DNS, analytics property/container IDs and a server-only CAPI token. Configure only in the relevant phase with authorisation.

## 10. Phase map and handoff discipline

[ROADMAP.md](ROADMAP.md) contains the individual acceptance tests. Keep the phase numbers stable.

| Phases | Sequence |
|---|---|
| 01–04 | Project initialisation → Appwrite infrastructure → configuration engine → admin authentication and dashboard foundation |
| 05–06 | Guest records and profiles → mobile-only verification and secure claims |
| 07–10 | Provider catalogue → normalised calculations → interpretation evidence → free AI writing |
| 11–12 | Dhan Yog content → Typst PDF, first complete product |
| 13–16 | Design system → catalogue and landing pages → ordering → customer dashboard |
| 17–19 | Automated delivery → full admin → consent-aware analytics and monitoring |
| 20–21 | Expand products one at a time → release readiness without payments |
| 22 | Locked. No gateway, payment dependencies or related implementation before explicit approval. |

At the end of each phase, identify what changed, what was actually exercised, what remains mocked, costs incurred, warnings and the local checkpoint. Keep live validation open when it has not been performed. Do not advance merely because the next checklist exists.

## New chat starter

```text
Open the existing ArthaVeda workspace in place. Read HANDOFF.md, AGENTS.md, ROADMAP.md, docs/architecture.md and docs/folder-structure.md completely, then read the development, environment and testing guides. Inspect local Git status including untracked files, diffs, the phase-01-local tag and actual implementation. Keep .env.local out of context. Summarise verified Phase 01 work, current local changes and the Phase 02 approval boundary. Read-only orientation only. No edits, installs, network calls, cloud changes, commits or push. Stop and wait for my explicit approval.
```
