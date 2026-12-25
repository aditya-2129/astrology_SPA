# ArthaVeda | Antigravity handoff

**Phases 01 to 03 are closed. Phase 04 is built and checked, locally and on `arthaveda-dev`. All of it is on `main`. One hosted check is open: the next-day reading of C15, usage and cost, on or after 25 December 2026. Phase 05 is built and checked with made-up data, locally and on `arthaveda-dev` ([pull request 5](https://github.com/aditya-2129/astrology_SPA/pull/5), [Appwrite results](docs/phase-05/verification.md#appwrite-results)). It is not deployed. Phase 06 is built and checked with made-up numbers and simulated WhatsApp messages, locally and on `arthaveda-dev` ([results](docs/phase-06/verification.md)). Real WhatsApp sign-in is open. Phase 07 is built and checked with simulated answers, locally and on `arthaveda-dev` ([results](docs/phase-07/verification.md)). An approved live test asked AstrologyAPI 19 times with a made-up birth, and all answers passed. Phase 08 is built and checked with made-up births and simulated answers, locally and on `arthaveda-dev` ([results](docs/phase-08/verification.md)). Phase 09 is built and checked with test content, locally and on `arthaveda-dev`, and merged through [pull request 13](https://github.com/aditya-2129/astrology_SPA/pull/13) ([results](docs/phase-09/verification.md)); only AI checked the content, and nothing is published. Phase 10 is built and was tried with 52 free AI requests ([results](docs/phase-10/verification.md)): reports use approved texts only, and AI writing is fixed to off. A second set of rules is built and checked by AI ([results](docs/second-set/verification.md)); the owner approved its texts on the word of AI, and nothing is published. The product itself makes no real calls.**

Work in the checkout of this repository that you were given. For records, see [Phase 09 verification](docs/phase-09/verification.md), [Phase 08 verification](docs/phase-08/verification.md), [Phase 07 verification](docs/phase-07/verification.md), [Phase 06 verification](docs/phase-06/verification.md), [Phase 05 verification](docs/phase-05/verification.md), [Phase 04 verification](docs/phase-04/verification.md), [Phase 03 verification](docs/phase-03/verification.md), the [Phase 02 progress record](docs/phase-02/progress.md) and the [roadmap evidence log](ROADMAP.md#evidence-log). No previous agent or chat is needed.

## 1. Read first

1. Read [AGENTS.md](AGENTS.md) for operating rules and [ROADMAP.md](ROADMAP.md) in full for the approved checklists. Follow the user's latest scope, including any subsequent changes.
2. Read [architecture](docs/architecture.md) and [folder ownership](docs/folder-structure.md). These describe the target system. Verify the live tree before treating anything as implemented.
3. Inspect status including untracked files, branch, remotes, HEAD, diffs and ignore rules. Check for overlapping work before editing. Never discard existing local work.
4. Read [development](docs/development.md), [environment](docs/environment.md) and [testing](docs/testing.md). When no phase is explicitly approved, restrict work to read-only orientation.

## 2. Current state

- Phase 01: the local project foundation. Node 24.15.0 and npm 11.12.1, one root lockfile, strict TypeScript and Next.js App Router under `apps/web` with a minimal synthetic shell.
- Phase 02: Appwrite infrastructure, verified on `arthaveda-dev` (hosted checks H-01 to H-14). Seven tables, private storage, an admin team and two Functions. The owner chose to retain the existing `dev` key.
- Phase 03: configuration engine. Migration `0006` added three tables, and hosted checks H3-01 to H3-07 passed. The Phase 04 admin area uses the engine; the public page and the Functions do not yet. Limits are listed in [verification](docs/phase-03/verification.md) and the [hosted plan](docs/phase-03/hosted-verification-plan.md).
- After closure, `restore-config` was changed to turn ordering back on only when the release is restored and the hosted check turned ordering off. A failed release restoration never turns it on, and H3-07 is then not run. [Tested locally only](docs/phase-03/verification.md#ordering-recovery-24-december-2026) with simulated services only, not against Appwrite.
- Phase 04: admin sign-in with MFA, roles, audit log and dashboard. Merged through [pull request 3](https://github.com/aditya-2129/astrology_SPA/pull/3). On `arthaveda-dev`, migration `0007` is applied and one owner exists with an authenticator. 20 of 21 hosted checks passed ([results](docs/phase-04/verification.md#hosted-results)). They found two defects, both fixed: replacing the authenticator, and signing out other devices. The close-down is done: no temporary key or user, every sign-in method off, user limit 1, no public site. Owner steps are in [owner actions](docs/owner-actions.md), open risks in the [security review](docs/phase-04/security-review.md#open). To try it locally: [admin API guide](docs/phase-04/admin-api.md#trying-it-by-hand-simulated-made-up-accounts).
- Before Phase 04, a read-only check of `arthaveda-dev` on 24 December 2026 found no users and email/password sign-in off.
- Phase 05: guest checkout without an account, isolated customer records, an order page for this browser only, cancel and delete, and a clean-up by date that is run by hand. The owner's eight decisions are in [the plan](docs/phase-05/implementation-plan.md#15-owner-decisions), open risks in the [security review](docs/phase-05/security-review.md#open). Migration `0008` is applied on `arthaveda-dev`; its three tables are empty.
- Phase 06: optional customer sign-in by sending us a WhatsApp message with a one-time code, our own sessions, recovery code, number change and adding older orders. Off by default. The owner approved the [plan](docs/phase-06/implementation-plan.md) as written. Open risks are in the [security review](docs/phase-06/security-review.md#open). Migration `0009` is applied on `arthaveda-dev`; its three tables are empty.
- Phase 07: 14 AstrologyAPI operations with strict answer checks, the call plan of a Dhan Yog report, spending limits, saved answers, and a calculation stage in the report engine. Off by default, simulated answers and a made-up birth only. The owner approved the [plan](docs/phase-07/implementation-plan.md) as written, and later the [live test](docs/phase-07/verification.md#live-test), which is finished. The provider's cost page shows ₹1.26 for it. Open: AstrologyAPI's written answer about selling reports. Which operations exist and their status: [coverage](docs/phase-07/coverage.md). Open risks are in the [security review](docs/phase-07/security-review.md#open). Migration `0010` is applied on `arthaveda-dev`; its four tables are empty.
- Phase 08: birth towns from our own list, historical time offsets, exact and rough times, the engine reading an order's encrypted birth details, our own astronomy as a check of every answer, one common result format with a list of what is left out, and corrections. The owner approved the [plan](docs/phase-08/implementation-plan.md) as recommended, without paid calls, then the second live test, which compared real answers for seven made-up births. Open risks are in the [security review](docs/phase-08/security-review.md#open). No migration.
- Phase 09: a closed rule language, 31 rules, 3 practices and the texts around them in English and Hindi, the engine from findings to statements, releases with a checksum, an order that keeps its release, and the page `/admin/content`. The owner approved the [plan](docs/phase-09/implementation-plan.md) with all recommendations and without publishing. Open risks are in the [security review](docs/phase-09/security-review.md#open). Migration `0011` is applied on `arthaveda-dev`, and the first set is there. All 55 texts are approved through the owner's account on the word of AI: the owner did not read them ([how](docs/phase-09/verification.md#who-checked-the-content)). Nothing is published. Never say that a person reviewed it. After changing a word: have it checked separately, record that with `scripts/record-content-checks.ts`, then import again. Appwrite drops connections when dozens of rows are read one by one at the same moment: read them with one list.
- Phase 10: `packages/writing`, a workshop that lets Gemini and Groq read our general texts, with seven checks, a list of 55 numbered requests and `scripts/ai-writing.ts`. No order, birth or customer reaches it. The owner approved the [plan](docs/phase-10/implementation-plan.md) as recommended. 52 requests are used. `gemini-3.8-flash` never answered and is closed. Gemini Helium (`gemini-helium`) replaced it on the owner's wish: good, but slow and often overloaded on the free tier. **The approval was for this list only:** do not delete `~/.arthaveda/ai-writing-phase-10`, and do not send more without a new approval. The next look at Google's spend page is due on or after 26 December 2026.
- Second set (between Phase 10 and 11): 136 more rules, so 167 in all, the table of money houses, chapter openings, shorter periods, and opposites that cancel. `INTERPRETATION_VERSION` was 2, and is 3 since the [audit](docs/audit-2026-12-25.md). The fixed table of all 144 places of house lords is in `packages/core/src/content/lord-places.ts`. `scripts/second-set-reading.ts` lets Groq compare English and Hindi, at most 40 requests ever: do not delete `~/.arthaveda/second-set-reading`. `content/writing/second-set-read.json` holds which words were read; `--results --live` names texts that changed since. `scripts/second-set-hosted.ts` was for the approved Appwrite run only. That run is done: 434 entries were added on `arthaveda-dev`, and the owner approved them on the word of AI without reading them ([how](docs/second-set/verification.md#who-approved-the-texts)). Nothing is published.
- [Audit of 25 December 2026](docs/audit-2026-12-25.md): 15 findings by another AI, checked one by one. The code and the notes are fixed. New words for four statements are approved on the word of AI and not published.
- Latest full local run: [audit](docs/audit-2026-12-25.md#test-runs).
- AstrologyAPI was used three times only: two small live tests, at most ₹1.86 and ₹2.30, and [one real report for the owner](docs/phase-08/verification.md#one-real-report-for-the-owner), at most ₹1.20. That report showed two gaps, fixed the same day: simulated answers never called a planet combust, and the town search missed common spellings. Gemini and Groq were used for 52 free test requests in Phase 10, with general texts and made-up findings, and Groq for 30 more in the second set, with general texts only. All came from operator scripts. No WhatsApp or email provider has been used or verified.
- Root `.env.local` is private and ignored. Never include it in model context, terminal output, patches or uploads. Use `.env.example` for configuration guidance. Tests need no provider credentials.

## 3. Primary orchestrator responsibilities

The main chat owns architectural consistency, scope, coordination, final integration, safety and evidence. The user wants independent execution within each approved phase and a stop between phases. Do not ask for routine implementation choices that are already covered.

- Use the available Antigravity model selected by the user. Delegate only when supported and useful. Retain one owner for integration, review and evidence. No model choice grants additional permissions.
- Prefer fresh context and one responsibility per worker. State the repo, scope, owned paths, exclusions and acceptance tests. Keep shared files, the lockfile, dependency installation, final checks and Git checkpoints under one owner's control at a time.
- Avoid overlapping edits, recursive delegation and competing Next.js processes. Reuse verified results. Inspect actual diffs, negative cases and evidence before accepting a worker's completion claim.
- Do not assume the original chat is available. Keep durable decisions, verification lessons, blockers and next actions in the repository. Never include secret values or private birth records in agent prompts, logs or documentation.

## 4. Next gate | Plan and approval for Phase 11

The owner approved Phase 10 for local work, up to 55 free AI requests and the merge. That work is finished. The second set of rules and texts was then approved with [its own plan](docs/second-set/implementation-plan.md) on 25 December 2026, and built ([results](docs/second-set/verification.md)). That approval covers its Appwrite steps S1 to S4, up to 40 Groq requests and the merge, and none of it again. The owner then approved all new and corrected texts on the word of AI. That yes covers those words only: any later version needs a new one. **Next: Phase 11 needs its own plan and approval.** AI writing for orders, publishing, deployment, lasting keys and Phase 11 each need a new approval.

The owner approved Phase 09 for local work, Appwrite steps A1 to A8 and a pull request, without publishing. Those steps are finished, and the approval does not cover running them again. Approving and publishing texts is the owner's own step in the admin area. A release for real customers, a second set of rules, deployment and lasting keys each need a new approval.

The owner approved Phase 08 for local work, its downloads, Appwrite steps A1 to A5 and a pull request. Those steps are finished, and the approval does not cover running them again. The owner then approved the second live test up to ₹3.00. It ran once on 25 December 2026: 23 requests, at most ₹2.30, all answers fit ([results](docs/phase-08/verification.md#second-live-test)). Never run `scripts/astrology-live-more.ts` again without a new approval of its exact amount. The owner then asked for [one real report](docs/phase-08/verification.md#one-real-report-for-the-owner) with their own birth details. It ran once, and that yes covers no further call and no other person. Its details and answers never go into this repository. Deployment and lasting keys each need a new approval.

The owner approved Phase 07 for local work, Appwrite steps A1 to A6 and a pull request, then the merge and one live test up to ₹3.00. Those steps are finished, and the approval does not cover running them again. Any further call to AstrologyAPI, a wallet top-up, contacting AstrologyAPI, deployment and lasting keys each need a new approval. Never run `scripts/astrology-live-check.ts` again, on any computer, without the owner's new yes to its exact amount. `LIVE_USE_APPROVED` in `packages/astrology/src/settings.ts` stays false until AstrologyAPI has answered in writing and the owner approves live use.

The owner approved Phase 06 for local work, Appwrite steps A1 to A6 and a pull request. Those steps are finished, and the approval does not cover running them again. Merging, setting up Meta or WhatsApp, real messages or numbers, lasting keys and Phase 07 each need a new approval.

The owner approved Phase 05 for local work with made-up data and local commits. The owner also approved pull request 5 and its merge, migration `0008` and the Phase 05 checks on `arthaveda-dev`, and allowed the `dev` key in `.env.local` for approved hosted steps: load it with `node --env-file=.env.local`, and never open the file or show a value. Deployment, creating lasting keys, and new kinds of hosted change each need a new approval.

The hosted approval for Phase 04 was for Parts 1 to 7 of the [hosted plan](docs/phase-04/hosted-verification-plan.md), and those are finished. It does not cover running them again. What is left there: the next-day reading of C15. Until the owner approves more, report the baseline and stop. Do not scaffold again, install packages, run migrations or change hosted resources during orientation.

After explicit approval of a phase, follow its [roadmap checklist](ROADMAP.md). Separate local work and synthetic checks from hosted actions. Confirm the scope of permission before any live access or cloud change. Never repeat the earlier reset of the hosted project. Preserve existing resources and credentials. Record blocked live checks separately. No spending, billing, real recipients, deployment, push or payment development is authorised by this handoff.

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

The following is the agreed logical inventory. Columns, indexes and migrations are defined in `packages/database` and `infrastructure/appwrite/migrations`, and are applied phase by phase. Use Appwrite system fields, typed indexed identifiers, validated JSON text for variable structures and private storage for large artefacts. Verify actual Free tier capacity. No numerical table ceiling was confirmed. Phase 06 added three tables to the customer group: signin_challenges, customer_access and account_orders. Phase 07 added the provider group. Twenty-one of the 33 tables are deployed on `arthaveda-dev`.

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
- Customer registration and returning login use the same mobile-only flow. Google login, customer passwords, forced email and paid SMS OTPs were excluded. Explore a customer-sent WhatsApp verification message with a one-use browser-bound challenge, verified webhook, sender match, informed user confirmation, replay prevention and Appwrite custom session. **Built in Phase 06 with our own sessions instead of Appwrite ones, and proven with simulated messages only.** If blocked, keep guest checkout working and leave login disabled pending a decision.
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

Earlier environment inventory found names ASTROLOGY_API_KEY, MOCK_ASTRO_API, GEMINI_API_KEY, GEMINI_MODEL, GEMINI_FALLBACK_MODEL, MOCK_AI_REPORT, APPWRITE_ENDPOINT, APPWRITE_PROJECT_ID and APPWRITE_API_KEY. Values are unverified. GROQ_API_KEY was absent then and is present since Phase 10. Keep real keys outside version control and never paste them into chat.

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
Read HANDOFF.md, AGENTS.md, ROADMAP.md, docs/architecture.md and docs/folder-structure.md completely, then read the development, environment and testing guides. Inspect local Git status including untracked files, diffs and actual implementation. Keep .env.local out of context. Summarise what the finished phases and the second set of rules delivered, current local changes, all open items and the next gate. Read-only orientation only. No edits, installs, network calls, cloud changes, commits or push. Stop and wait for my explicit approval.
```

## History

Kept for reference. These notes describe earlier points in time, not the current state.

- 23 December 2026: Phase 01 passed all nine checklist items at commit `6fb6a4e65e59f98b5c139cb1b2baff82e91748ac`. Clean install, lint, formatting, both TypeScript projects, unit and integration cases, production build and Chromium smoke cases passed on Windows. See [evidence and warnings](ROADMAP.md#evidence-log).
- 23 December 2026: Phase 02 was built locally, reviewed ([review handoff](docs/phase-02/review-handoff.md)) and closed after its hosted checks.
- 23 and 24 December 2026: Phase 03 was built, reviewed, checked on `arthaveda-dev`, merged into `main` and closed. Final review corrections are at `039d9da`.
