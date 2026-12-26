# ArthaVeda | Development roadmap

**Status** Phase 01 verified locally on 23 December 2026. Phase 02 closed on 23 December 2026 with all 14 hosted checks passed. The owner chose to retain the existing `dev` key. No separate temporary migration key was identified. Phase 03 completed and verified locally on synthetic data on 23 December 2026; hosted checks on `arthaveda-dev` passed and the phase is closed. Phase 04 built and checked locally and on `arthaveda-dev` on 24 December 2026, and merged through [pull request 3](https://github.com/aditya-2129/astrology_SPA/pull/3); one check outside this checklist is open (C15, the next-day reading of usage and cost; no charge on 24 December). Phase 05 built and checked with made-up data on 24 December 2026, locally and on `arthaveda-dev`, and merged through [pull request 5](https://github.com/aditya-2129/astrology_SPA/pull/5). Phase 06 built and checked with made-up numbers and simulated WhatsApp messages on 24 December 2026, locally and on `arthaveda-dev`; real WhatsApp sign-in is not tested. Phase 09 built and checked with test content on 25 December 2026, locally and on `arthaveda-dev`, and merged through [pull request 13](https://github.com/aditya-2129/astrology_SPA/pull/13); its content was checked by AI only and is not published. Phase 13 built and checked with made-up data on 26 December 2026. Phase 14 built and checked with made-up data on 26 December 2026, locally and on `arthaveda-dev`; its drafts are published there as a test only. Phases 15–21 remain planned. Phase 22 is locked until explicit approval. Phase 08 built and checked with simulated answers, locally and on `arthaveda-dev`, on 25 December 2026. The second live test (at most ₹2.30) fit for all seven births. Phase 09 built, checked and merged on 25 December 2026 with test content that only AI has read; its texts are approved on `arthaveda-dev`, and nothing is published. Phase 10 built and tried with free AI requests on 25 December 2026; reports use approved texts only. Phase 11 built and checked with simulated answers on 26 December 2026, locally and on `arthaveda-dev`; the owner approved the texts and one sample in each language on the word of AI, and nothing is published. Phase 12 built and checked with simulated answers on 26 December 2026: every report also becomes an encrypted PDF, and the program ran on Appwrite's Linux in a temporary test.

**Phase 02 step 7** Keep `dev` and the local `APPWRITE_API_KEY` entry intact. Their association could not be verified. No key was revoked. The owner’s decision supersedes earlier cleanup instructions for these credentials.

This is the working checklist for the website rebuild. An unchecked item is work still to do. Creating this file does not authorise development, spending, live customer messaging or publication.

## How to use this plan

- Work in numerical order. Where an external dependency is unavailable, exercise the interface with synthetic fixtures, record the blocker and keep the live check open. Continue independent work.
- For each phase, record the date, changed paths, checks run, actual results, unresolved risks and local commit in the evidence log. Check off only verified work. Never count a mock response as a successful live integration.
- Run focused tests first, then affected integration tests, lint, type checking, the suite and production build as applicable. Run checks sequentially using npm.cmd on Windows. Document warnings and baseline failures.
- Inspect the diff for secrets, personal data and unintended changes before each Git checkpoint. Preserve unrelated work. Keep deployment and external publication separate from local commits.
- If a plan limit, price or policy changes, record the impact and revise the affected design before enabling the service. Never silently upgrade a plan or switch to a paid fallback.

## Decisions to preserve

| Area | Decision |
|---|---|
| Scope | Mobile-first website only. AstroShubh is a business reference. Create original content, branding and layouts. |
| Repository | One npm workspace, Next.js and TypeScript modular monolith. Existing GitHub repository aditya-2129/astrology_SPA. |
| UI | Tailwind CSS, shadcn/ui, Lucide React and locally served Google Fonts. |
| Infrastructure | Appwrite Cloud Free, existing arthaveda-dev project. Sites for web and short API routes, TablesDB, Auth, Teams, private Storage, Analytics, Monitors and Domains. |
| Workers | Two Node.js Functions. Report engine handles calculation through PDF. Delivery engine handles messaging, retries, expired job recovery and cleanup. |
| Configuration | Admin-managed business values, forms, chapters, prices, prompts, quotas, language options and layouts. Version published configurations. Code enforces security, type checks, allowed operations and spend ceilings. |
| Astrology | AstrologyAPI wallet for location, historical time zones, charts, periods, strengths, interpretations and remedies wherever verified. Reuse eligible results. Never guess absent facts. |
| Writing | Approved interpretation library, Gemini Free and Groq Free only. No paid AI fallback. Keep private birth data out of free AI prompts. |
| Documents | Typst Node compiler, embedded Noto fonts and SVG. Verify Linux deployment. Local prototype results do not establish cloud compatibility. |
| Languages | English and Hindi first. Then Marathi, Gujarati, Punjabi, Bengali, Tamil, Telugu and Kannada. Enable each only after review. |
| Identity | Guest ordering, automatic provisional record, optional mobile-only account access, no customer password or required email. Separate admin login with MFA. |
| Delivery | Customer-initiated Meta WhatsApp Cloud API first, private website download always available during retention, Resend Free only on request. |
| Analytics | First-party operational records, Appwrite Analytics, GA4, web GTM, Meta Pixel and CAPI, Google Ads tracking, Clarity and Search Console. No advertising spend. |
| Cost | Free plans only. AstrologyAPI usage and domain registration can cost money. Obtain explicit approval before consuming credits or incurring charges. |
| Payments | No gateway, payment dependencies, transactions, billing setup or purchase tracking before Phase 22 is explicitly unlocked. |

## Repository map

| Path | Responsibility |
|---|---|
| apps/web | Public pages, dynamic landing routes, guest ordering, account area, admin, short server endpoints and incoming webhooks |
| functions/report-engine | Durable generation steps and checkpoints |
| functions/delivery-engine | Delivery, retries, recovery and scheduled cleanup |
| packages/core, packages/database, packages/shared | Contracts, validation, repositories, permissions and shared utilities |
| packages/astrology, packages/interpretation, packages/ai | Provider adapters, verified findings, language generation and safeguards |
| packages/reports, packages/pdf | Generic configuration-driven assembly, rendering and quality checks |
| packages/delivery, packages/analytics | Provider integrations, tracking and consent controls |
| content | Versioned seed data, original knowledge, translations, prompts, remedies and product defaults |
| infrastructure/appwrite, scripts, tests, docs, .github | Schema, migrations, validation, fixtures, documentation and CI |

Create modules when needed. Products are records and versioned definitions, never separate hardcoded routes or report engines.

## Database inventory

One proposed TablesDB database named `arthaveda`. Preserve the 30 logical tables below. Apply migrations incrementally, with no destructive reset. Confirm the live project limits before relying on this design.

| Group | Tables | Count |
|---|---|---:|
| Configuration | settings, feature_flags, languages, service_providers | 4 |
| Catalogue | product_categories, products, product_versions, form_definitions, page_content | 5 |
| Customers | customers, birth_profiles, consents | 3 |
| Astrology and usage | astrology_endpoints, calculation_plans, calculation_cache, provider_usage | 4 |
| Report content | report_definitions, interpretation_rules, knowledge_library, prompt_templates, pdf_templates | 5 |
| Operations | orders, jobs, reports, report_reviews | 4 |
| Delivery | deliveries, access_tokens | 2 |
| Measurement | attributions, usage_counters, audit_logs | 3 |
| **Total** | | **30** |

Use indexed typed columns for lookup and lifecycle fields, schema-validated JSON text for flexible definitions and private files for large artefacts. Keep credentials outside the database. Document ownership, deletion, revision and retention rules per table.

## Milestone index

| Phases | Outcome |
|---|---|
| 01–04 | Working foundation and protected admin controls |
| 05–06 | Guest profiles and verified customer access |
| 07–10 | Evidence-backed report content and free writing |
| 11–12 | First complete Dhan Yog PDF |
| 13–16 | Customer website and account dashboard |
| 17–19 | Delivery, operational controls and analytics |
| 20 | Additional products validated individually |
| 21 | Release readiness without payments |
| 22 | Deferred payment work |

## Phase 01 — Project initialisation

- [x] Inspect the workspace and existing remote history. Connect to the clean main branch without a force push or overwriting .env.local.
- [x] Protect local environment files, build outputs, generated PDFs, provider responses and private test data before staging any files.
- [x] Record the supported Node.js and npm versions. Configure one lockfile, strict TypeScript and explicit workspace boundaries.
- [x] Scaffold Next.js App Router under apps/web. Install the agreed UI dependencies and configure local fonts.
- [x] Write AGENTS.md and link this roadmap. Document setup, checks, environment ownership and mock-mode behaviour.
- [x] Create a placeholder-only .env.example and validate required variables per runtime. Keep server secrets out of browser bundles.
- [x] Set up lint, type checks, unit tests, integration tests, browser smoke tests and CI without live credentials.
- [x] Default development to synthetic fixtures and disabled outbound services. Reject live calls in the test suite.

- [x] **Exit check** A clean install, development smoke test and production build pass. Inspect tracked paths and client output for secrets. Verify .env.local stayed unchanged.

## Phase 02 — Appwrite infrastructure

- [x] Inspect arthaveda-dev, its region, plan, existing permissions and current resource limits without changing credentials.
- [x] Specify the 30 tables with column types, defaults, optionality, indexes, relationships by ID, ownership and retention. Record phased migration order.
- [x] Build repeatable migration and seed commands with dry-run output, schema drift detection and rollback notes. Apply only tables needed at each phase.
- [x] Enforce unique product slugs, SKUs, order numbers, job keys, token hashes and scoped version identifiers.
- [x] Configure one private bucket, restricted database permissions and admin Teams. Check server access separately from customer permissions.
- [x] Package both Node.js Functions with required workspace dependencies only. Keep Typst binaries and fonts out of the delivery worker.
- [x] Define job leases, retry scheduling, failure states and idempotency. Commit order and initial job atomically within plan limits.
- [x] Document Sites build settings, runtime environment separation and a recovery procedure before changing hosted resources.

- [x] **Exit check** Run migrations twice against the intended development target. Confirm the second run is a no-op, anonymous reads fail, and both workers can process synthetic jobs.

## Phase 03 — Configuration engine

- [x] Seed settings, flags, language options and non-secret provider configuration with validated defaults.
- [x] Define the order of precedence for global, product and published version overrides. Expose only explicitly public settings.
- [x] Create draft, review, publish, rollback and retirement flows. Freeze all dependent version references at publication.
- [x] Validate configurable currencies, limits, retries, language fallbacks, chapter order and delivery rules.
- [x] Allow only registered adapters, renderers and rule operators. Reject executable configuration and unknown secret references.
- [x] Cache published settings with revision-aware invalidation. Prevent drafts from appearing publicly.
- [x] Enforce non-overridable privacy and spending restrictions even if an administrator enters unsafe settings.

- [x] **Exit check** Change a business setting and roll it back without redeploying. Verify invalid configurations are rejected and existing orders retain their original settings.

**Phase 03 scope note** Ticked on local evidence ([verification](docs/phase-03/verification.md)). Migration `0006` and the hosted checks were later run on `arthaveda-dev`; all passed, including the signed-in user check. No web route or Function uses the engine.

## Phase 04 — Admin authentication and dashboard foundation

- [x] Provision the first owner securely through Appwrite Auth and Teams. Disable public administrator registration.
- [x] Require email, password and authenticator MFA. Document recovery codes, session expiry, revocation and owner recovery.
- [x] Define server-enforced capabilities for owner, administrator, content, support, review and analyst roles.
- [x] Build protected admin navigation, overview, settings, provider, language and feature controls.
- [x] Record redacted audit entries for sign-in events, permission changes and configuration publication.
- [x] Add safeguards against repeated failed attempts and unauthorised changes.

- [x] **Exit check** Test owner access, incomplete MFA, expired sessions, guest access, direct API requests and a restricted role. Verify audit logs contain no secrets.

## Phase 05 — Guest checkout and provisional profiles

**Proven with made-up data, locally and on `arthaveda-dev` ([evidence](docs/phase-05/verification.md)).** Not deployed. The notice text is a draft, and reports and cached results have a rule only, because their tables come later.

- [x] Accept orders without login, OTP, password or email. Explain automatic record creation and data use before submission.
- [x] Normalise mobile numbers with country codes. Separate the buyer from the birth profile subject.
- [x] Create an unverified provisional record and order-specific profile snapshot. Never reveal or overwrite an existing profile based on a typed number.
- [x] Record delivery permission, optional email choice, profile-saving choice and applicable notice version separately.
- [x] Issue narrow, revocable guest access to the current order. Keep tokens out of logs, analytics and public referrers.
- [x] Prevent duplicate submissions on retries or double taps. Keep unverified orders isolated until ownership is established.
- [x] Define retention and deletion for incomplete orders, provisional records, reports and cached results.

- [x] **Exit check** Complete guest orders for self and family. Repeat with an existing number and confirm no prior names, profiles or orders appear.

## Phase 06 — Mobile-only customer authentication

**Proven with made-up numbers and simulated WhatsApp messages, locally and on `arthaveda-dev` ([evidence](docs/phase-06/verification.md)). Live sign-off is open:** no real message was ever received and Meta is not set up. Sign-in is off by default.

- [ ] Verify Meta permits the proposed inbound WhatsApp verification flow and confirm actual costs. (Allowed and free by the official pages of December 2026. Not confirmed with a real account.) Do not assume outbound OTPs are free.
- [x] Prototype on test identities using the minimum webhook infrastructure needed here. Reserve real report delivery for Phase 17.
- [x] Use one mobile-number entry for login and account activation. Avoid revealing whether the number exists.
- [x] Create short-lived, random, single-use challenges bound to the initiating browser, intended number and login purpose.
- [x] Verify webhook authenticity, sender and freshness. Require informed confirmation and protect against forwarded or unsolicited challenges.
- [x] Create the session only after verification. (Our own session instead of an Appwrite one, approved with [the plan](docs/phase-06/implementation-plan.md).) Protect session cookies and support logout, expiry and revocation.
- [x] Require separate evidence for historical guest orders where ownership is uncertain. Cover shared numbers, reassignment, recovery and number changes.
- [x] If policy, safety or free operation cannot be confirmed, disable customer login and retain guest ordering. Record the unresolved decision.

- [ ] **Exit check** Verify genuine login on mobile and desktop plus wrong-sender, replay, expired challenge, wrong-browser and account-takeover cases. Keep live sign-off open if only mocks pass. (All cases pass with simulated messages. Genuine login is open.)

## Phase 07 — AstrologyAPI catalogue and integration

- [x] Check current wallet authentication, terms for branded reports and reuse of provider output. Record permission gaps before commercial launch.
- [x] Inventory relevant calculations, chart images, interpretations, remedies, numerology, language support and known gaps using official documentation.
- [x] For each operation record input and output schemas, dependencies, cost, time sensitivity, required birth inputs and provider version.
- [x] Create a typed server-only adapter, synthetic responses, schema checks and error mapping. Keep unverified operations disabled.
- [x] Design per-product call plans and a preflight cost estimate. Avoid paid requests on every location keystroke.
- [x] Obtain approval for a bounded live validation budget before spending credits. Compare actual response structures and charges with estimates.
- [x] Implement scoped caching, usage accounting, timeouts and bounded retries. Avoid blindly retrying ambiguous billable responses.

- [x] **Exit check** Publish an endpoint coverage matrix with documented, mocked and live-verified status. Demonstrate that disabled operations and exhausted budgets stop before a request.

**Status, 25 December 2026:** built, and all 14 operations answered as expected in the approved [live test](docs/phase-07/verification.md#live-test) with one made-up birth. The provider's cost page shows [₹1.26](docs/phase-07/verification.md#real-charge), less than the ₹1.66 to ₹1.86 we counted, because four answered calls are missing there. The terms do not clearly allow selling reports, so the product makes no real calls.

## Phase 08 — Calculation engine

- [x] Resolve ambiguous birthplaces through explicit selection. Preserve coordinates, historical timezone offset and local birth date and time.
- [x] Define exact, approximate and unknown time paths. Omit unsupported calculations or pause for review instead of inventing a time.
- [x] Normalise provider chart IDs, house systems, ayanamsha, node conventions, planetary positions, signs and Nakshatras.
- [x] Map verified divisional charts, Dasha periods, strengths, Ashtakavarga, annual results, Doshas and remedies where supported.
- [x] Verify Vedic transit coverage separately. Do not substitute annual charts or tropical results for missing Vedic transit calculations.
- [x] Attach source identifiers, calculation date and adapter version to each finding. Validate ranges, chronology and completeness.
- [x] Reuse only compatible cached results. Invalidate on corrected inputs, settings, provider revisions or time-window expiry.

- [x] **Exit check** Compare synthetic fixtures and approved reference cases covering midnight, boundary dates, historical offsets, ambiguous towns and missing time. Show exactly which outputs are omitted.

**Status, 25 December 2026:** built and checked with simulated answers, on this computer and on `arthaveda-dev` ([results](docs/phase-08/verification.md)). Not supported, and named as left out in every result: annual charts, Doshas, remedies and transits. The approved [second live test](docs/phase-08/verification.md#second-live-test) (23 requests, at most ₹2.30) compared real answers for seven made-up births, including wartime, a leap day and three births abroad. All fit, within 0.002 degrees. **Live use stays locked:** five reference cases and real customers' births were never compared. [One real report for the owner](docs/phase-08/verification.md#one-real-report-for-the-owner) (12 requests, at most ₹1.20) fitted too. It showed two gaps, both fixed: simulated answers never called a planet combust, and the town search missed common spellings. Correcting an order needs a developer until Phase 18.

## Phase 09 — Interpretation and knowledge engine

- [x] Prefer verified provider interpretations and remedies where reuse is permitted. Map product questions to their supporting evidence.
- [x] Record gaps requiring reviewed editorial content or approved combinations of findings. Never create unsupported facts to fill space.
- [x] Implement restricted rule operators, conditions, precedence, exclusions and conflict handling.
- [x] Store citations to internal evidence, review status, language and content release for each approved interpretation.
- [x] Prepare a terminology glossary and remedy review process. Reject guaranteed outcomes, pressure tactics and unsafe financial claims.
- [x] Define how missing or conflicting evidence changes chapter eligibility and when human review is mandatory.

- [x] **Exit check** Trace sample statements back to source fields. Test contradictory inputs, unpublished content, missing data and blocked recommendations.

**Status, 25 December 2026:** built and checked with made-up births, simulated answers and test content, on this computer and on `arthaveda-dev` ([results](docs/phase-09/verification.md)). Provider texts are not used, because AstrologyAPI has not said that we may. All 141 rules and texts were written by AI and checked by other AI agents. **No astrologer, translator or other person has read them.** On 25 December 2026 all of them were approved on `arthaveda-dev` through the owner's account, on the word of AI: the owner did not read them ([how](docs/phase-09/verification.md#who-checked-the-content)). Nothing is published, and a release for real customers is not possible yet. The first set was too small for a paid report.

**Second set, 25 December 2026:** 136 more rules with texts, between Phase 10 and Phase 11 ([plan](docs/second-set/implementation-plan.md), [results](docs/second-set/verification.md)). A typical made-up report now has about 16 statements instead of 3. Written and checked by AI only. **Approved on the word of AI, not published.**

## Phase 10 — Free AI writing

**Built and tried with free requests on 25 December 2026** ([verification](docs/phase-10/verification.md)). Customer reports use approved texts only; AI helps to check our general texts. The comparison covers two models in full and two samples of Gemini Helium, which replaced `gemini-3.8-flash` on the owner's wish. Signs of billing and broken answers were tested with stand-ins only. **Open:** the rest of Helium's part, and one later look at Google's spend page.

- [x] Check available Gemini and Groq models, current free quotas and data handling terms. Disable paid fallbacks.
- [x] Use Gemini Free only for permitted generic, synthetic or sufficiently anonymous material. Keep names, contacts and identifying chart data out of prompts.
- [x] Build a reusable approved content library and separate model adapters. Make model choice and prompt versions configurable.
- [x] Define structured chapter output, permitted evidence references, required language and validation rules.
- [x] Compare Hindi and English samples on identical synthetic findings for relevance, clarity, consistency, repetition and factual fidelity.
- [x] Validate dates, chart references, recommendations and unsupported claims independently of the writer.
- [x] Track quotas, reject excessive requests and handle invalid JSON, timeouts and unavailable providers through approved content or a paused job.

- [x] **Exit check** Demonstrate two language samples, blocked fabricated facts, redacted prompts and a complete zero-paid-AI fallback test.

## Phase 11 — Dhan Yog report definition

**Built and checked on 26 December 2026 with made-up births and simulated answers** ([verification](docs/phase-11/verification.md), [security review](docs/phase-11/security-review.md)). No competitor report was available, so the first item rests on public pages only. Vastu is left out, because it depends on the home and not on the birth. Dates of events are not promised, only months of periods. The owner approved the new texts and one sample in each language on 26 December 2026, [on the word of AI](docs/phase-11/verification.md#who-approved-the-texts). Nothing is published.

- [x] Review any legitimately obtained reference reports. Document what is observed versus inferred. Design original copy and sections.
- [x] Configure product, form, calculation plan, evidence requirements, interpretation release, chapter order and supported languages through the generic engine.
- [x] Specify introduction, chart overview, wealth combinations, strengths and weaknesses, money retention and income chapters.
- [x] Specify career and business, property and vehicles, Dasha periods, five-year outlook, remedies, Vastu and summary chapters.
- [x] Map every chapter to provider operations or approved content. Mark unsupported timelines explicitly and revise the product promise before publishing.
- [x] Generate English and Hindi fixtures for exact, approximate and unknown times. Review differences across distinct birth profiles.
- [x] Save versioned report JSON, evidence references, cost breakdown and review decision. Block delivery on critical failures.

- [x] **Exit check** Approve one complete evidence-linked sample in each launch language. Confirm regeneration preserves the order snapshot and does not repeat valid paid calculations.

## Phase 12 — Typst PDF rendering

**Built and checked on 26 December 2026 with made-up births and simulated answers** ([verification](docs/phase-12/verification.md), [security review](docs/phase-12/security-review.md)). The chart is our own drawing instead of the provider's picture: free, and always the same as our table. The owner approved this change with the [plan](docs/phase-12/implementation-plan.md). All nine languages were tested with long names, joined letters, mixed scripts and tables over several pages. English, Hindi, Marathi, Gujarati and Kannada are right and read back exactly. **Bengali, Telugu, Punjabi and Tamil do not pass our comparison yet**, and long Tamil words overlap in narrow columns ([results](docs/phase-12/verification.md#nine-languages)). Phase 20 has to solve that before such a language is offered. The Appwrite render ran in a temporary Site, because a third Function was refused. The two Functions are not updated.

- [x] Package the pinned Typst Node compiler for the actual Appwrite Linux runtime. Include font licences, templates and selected Noto fonts.
- [x] Define original page designs, covers, contents, headings, chapter layouts, numbering, margins, headers and footers.
- [x] Prefer verified provider chart SVGs after sanitisation. Use validated chart data for custom vector diagrams and tables. *Changed with the owner's approval: only our own drawing from validated chart data.*
- [x] Render structured content as data, never executable markup. Restrict file access and external asset loading.
- [x] Test long names, complex conjuncts, missing glyphs, mixed scripts, overflow, page breaks and multi-page tables in all nine target languages. *Tested in all nine. Five pass, four stay blocked until Phase 20.*
- [x] Measure cold and warm runtime, peak memory, output size and deployment size against current Free limits. Record cloud results separately from local results.
- [x] Store PDFs privately with revision, size, page count, retention and quality metadata. Recover from failed upload without repeating previous stages.

- [x] **Exit check** Inspect rendered pages visually and verify text extraction. Demonstrate safe failure on unsupported fonts and a complete synthetic Appwrite Free render before production sign-off.

## Phase 13 — Website design system

**Built and checked on 26 December 2026 with made-up data** ([plan](docs/phase-13/implementation-plan.md), [verification](docs/phase-13/verification.md), [security review](docs/phase-13/security-review.md)). It was tested only on this computer and on GitHub, with Chromium. **No person has read the new Hindi**, and the order and account notices are drafts in both languages. A real old phone, other browsers and a real screen reader were not tried. The start page is still a placeholder: Phase 14 builds it.

- [x] Define original brand assets, colours, typography, icons, spacing and responsive breakpoints.
- [x] Build shared components for navigation, product cards, buttons, forms, dialogs, alerts, loading states and errors.
- [x] Use local fonts, language-aware layouts and accessible labels. Support keyboard navigation, visible focus and reduced motion.
- [x] Document editable branding tokens and safe constraints on admin customisation. *The limits are written down and checked in code. The switch in the admin area belongs to Phase 14.*
- [x] Check mobile touch targets, narrow screens, long translated text and slow-loading assets.

- [x] **Exit check** Review representative mobile and desktop screens in both launch languages. Check contrast, keyboard use, zoom and horizontal overflow.

## Phase 14 — Homepage and configurable product pages

**Built and checked on 26 December 2026 with made-up data** ([plan](docs/phase-14/implementation-plan.md), [verification](docs/phase-14/verification.md), [security review](docs/phase-14/security-review.md)). It was tested on this computer, on GitHub and [on `arthaveda-dev`](docs/phase-14/verification.md#appwrite), where the drafts are published as a test. All page texts are drafts by AI. **No lawyer has read the rules**, no person has read the Hindi, and there is no price.

- [x] Build homepage, categories, product listings and one dynamic landing route using published product slugs.
- [x] Render product-specific galleries, pricing, content blocks, forms, FAQs and sample downloads from approved configuration. *The page says what the form asks and leads to the present form. A form built from settings belongs to Phase 15.*
- [x] Use only genuine authorised testimonials and accurate delivery promises. Keep synthetic samples clearly identified and free of private information.
- [x] Create contact, support, privacy, consent, delivery and other applicable policy pages. *As drafts with marked gaps. They are not finished legally.*
- [x] Configure metadata, canonical URLs, sitemap and indexing rules. Keep private, admin and draft pages out of search.
- [x] Add preview and publication checks for broken links, missing translations, unpublished assets and unsupported products.

- [x] **Exit check** Publish and roll back a sample product in development without code edits. Confirm drafts are hidden and a second configured slug works through the same route. *Shown locally and on `arthaveda-dev`.*

## Phase 15 — Ordering and report processing

Local synthetic verification only. See [results and remaining gates](docs/phase-15/verification.md).

- [x] Render conditional fields, birth-time options, location suggestions, language selection, primary WhatsApp and optional email.
- [x] Validate inputs on the server. Allow signed-in users to select an authorised profile while preserving guest checkout.
- [x] Freeze the selected product version, submitted inputs, language and consent. Commit order and job together with duplicate prevention.
- [x] Process validation, calculation, interpretation, writing, review, rendering and storage using resumable checkpoints.
- [x] Show clear progress, retryable failures, review holds and ready status. Avoid exposing provider errors or private identifiers.
- [x] Provide secure tracking and download access without login. Keep external calls disabled during synthetic ordering tests.
- [x] Keep public live generation restricted until abuse controls, cost caps and launch authorisation are in place.

- [x] **Exit check** Run a complete guest order to private PDF with no email, account or payment. Interrupt a job, resume it and confirm one report revision and no duplicate provider calls.

## Phase 16 — Customer dashboard

- [ ] Provide the mobile-only account entry point only after Phase 06 passes. Preserve the guest path independently.
- [ ] Display authorised profiles, linked order history, recent reports, availability and pending jobs.
- [ ] Support adding, editing, selecting, deleting and setting default family profiles with appropriate consent.
- [ ] Use new profile revisions for future orders without changing past reports. Never expose a relative’s information across accounts.
- [ ] Provide secure report viewing, downloads, redelivery requests and optional email controls subject to channel readiness.
- [ ] Add privacy settings, profile deletion, account recovery, support and session controls.
- [ ] Handle expired reports, no previous orders and inaccessible historical claims without revealing other customers.

- [ ] **Exit check** Test two unrelated accounts and a guest. Verify each can access only its own permitted data, including direct download and redelivery requests.

## Phase 17 — WhatsApp, website and optional email delivery

- [ ] Verify current Meta policy, remaining allowances, business number eligibility and supported document delivery workflow.
- [ ] Show a customer-initiated WhatsApp action with a one-time delivery reference. Keep login challenges separate from delivery authorisation.
- [ ] Validate incoming webhook signatures, match the sender to the order and reject duplicate or stale callbacks.
- [ ] Verify an eligible service window and reserve free capacity before sending a single document and caption. Stop at the configured safety limit.
- [ ] Record accepted, delivered and failed states separately. Handle duplicate, delayed and out-of-order receipt events.
- [ ] Configure Resend Free with a verified sending domain and authenticated DNS. Send only on explicit request, using a protected link by default.
- [ ] Keep secure website access available if messaging fails. Never send a paid template, automatically enable billing or require email.
- [ ] Use simulated webhooks first. Send real test messages only to approved recipients with explicit permission.

- [ ] **Exit check** Test wrong recipients, exhausted allowances, expired windows, email opt-out, bounces and retries. Verify one delivery per request and successful download when both providers are unavailable.

## Phase 18 — Complete admin dashboard

- [ ] Build product, category, form, landing page and language management with preview, validation, publishing and rollback.
- [ ] Expose verified operation selection, calculation dependencies, cost estimates and product compatibility checks.
- [ ] Create chapter, knowledge, remedy, prompt and template editors using approved configuration types.
- [ ] Provide restricted order lookup, profile support, report preview, review decisions, regeneration and delivery history.
- [ ] Show job failures, provider usage, estimated and actual costs, quota warnings and available recovery actions.
- [ ] Audit sensitive actions, restrict role access and require confirmation for destructive changes or credit-consuming operations.
- [ ] Validate dependency integrity before retiring any configuration used by an existing order.
- [ ] Left by Phase 14: list what each release changed, preview colour and banner before publishing, upload pictures, show names instead of internal codes.

- [ ] **Exit check** Create a new test product using existing capabilities entirely through admin. Confirm its version is reproducible and a restricted user cannot publish it.

## Phase 19 — Analytics and monitoring

- [ ] Define a consent-aware event dictionary for public traffic, product views, form milestones, orders, report generation and delivery.
- [ ] Use internal records for operational truth. Store approved attribution fields only. Remove personal data, private URLs and sensitive product interests.
- [ ] Configure Appwrite Analytics selectively and monitor event consumption. Keep operational counters independent of analytics availability.
- [ ] Prepare GA4 and web GTM, Search Console and Google Ads tracking without activating campaigns or purchase events.
- [ ] Configure consent-gated Meta Pixel and server-side CAPI with matching event IDs. Inspect automatic collection before enabling.
- [ ] Restrict Clarity to approved public marketing content. Exclude forms, account, report, order and admin pages.
- [ ] Set up Appwrite Monitors and admin alerts for service failures, queue age, storage, API spend, delivery and free quotas.

- [ ] **Exit check** Inspect network payloads with tracking declined and accepted using synthetic data. Verify deduplication, zero private-data leakage and uninterrupted ordering during an analytics outage.

## Phase 20 — Product expansion

- [ ] For each product below, specify claims, required inputs, verified operations, cost ceiling, evidence, copy, translations, template and delivery rules.
- [ ] Validate a synthetic order, review the PDF and verify fallback behaviour before enabling each product. Keep unsupported products unpublished.
- [ ] 01. Shaadi Yog Report
- [ ] 02. Karz Mukti Remedy
- [ ] 03. Naukri Yog Report
- [ ] 04. Vyapar Yog Report
- [ ] 05. Career Growth Remedy
- [ ] 06. Business Growth Report
- [ ] 07. Name Analysis and Correction
- [ ] 08. Money Flow Remedies
- [ ] 09. Home Vastu
- [ ] 10. Business Vastu
- [ ] 11. Other universal remedies, each with an individual release record
- [ ] Use minimal inputs for static remedies. Verify they incur no unnecessary astrology calls.
- [ ] Before offering Bengali, Telugu, Punjabi or Tamil, make their PDFs pass the comparison, and give long Tamil words room in the tables ([Phase 12](docs/phase-12/verification.md#nine-languages)).
- [ ] Expand languages individually after native-language review and PDF checks. Recheck existing products after shared changes.

- [ ] **Exit check** Record a release checklist and reviewed sample for every enabled product and language. Verify catalogue controls, no duplicated engines and no regressions in Dhan Yog.

## Phase 21 — Production readiness without payments

- [ ] Run the full suite, production build, supported browser checks and mobile accessibility review. Document remaining warnings.
- [ ] Verify permissions, customer isolation, recovery, guest access, webhook validation, secrets, token expiry and private file access.
- [ ] Test deletion and retention across birth profiles, caches, generated content, PDFs, logs and third-party integrations.
- [ ] Simulate concurrent orders, worker interruption, stale leases, duplicate requests, provider outages and quota exhaustion.
- [ ] Measure Free plan headroom with realistic synthetic loads. Recheck commercial permissions, usage limits, privacy notices and data handling.
- [ ] Prepare encrypted backups and test restoration in an isolated environment. Document rollback, incident handling and support contacts.
- [ ] Confirm domain ownership, HTTPS, DNS and production environment separation. Do not purchase a domain or enable paid services automatically.
- [ ] Before a release can be marked for real customers: refuse every order without a decided price, and open search engines only with the owner's yes ([why](docs/phase-14/security-review.md#accepted)).
- [ ] Review launch readiness with the owner. Deploy publicly only after authorisation, then verify core flows and rollback readiness.

- [ ] **Exit check** Produce a release record with evidence, unresolved blockers, rollback steps and explicit sign-off. Do not claim production readiness for untested integrations. Payments remain disabled.

## Phase 22 — Payments — locked

- [ ] Wait for explicit user approval to begin payment development. Approval of the roadmap does not unlock this phase.
- [ ] After approval only, define a separate scope, provider choice, financial controls, test plan and release checklist before implementation.

- [ ] **Lock check** Until explicitly unlocked, verify no payment SDKs, routes, credentials, billing actions or purchase events have been introduced.

## Evidence log

Add one row per verification run. Link to sanitised evidence only. Record live blockers separately from local passes.

| Phase | Date | Paths and checks | Result and outstanding issues | Commit |
|---|---|---|---|---|
| 01 | 2026-12-23 | Root workspace and lockfile, apps/web, tests, .github/workflows/check.yml, README.md, docs and ignore rules. Windows Node 24.15.0, npm 11.12.1. | Clean ci (401 packages), dev browser 2/2 and aggregate check passed. ESLint, Prettier, route types, both TS projects, 5 unit and 3 integration tests, production build and start browser 2/2 passed. | Local tag `phase-01-local` on the child of db28444 |
| 02 | 2026-12-23 | Phase 02 local implementation, awaiting review. Workspaces (`packages/core`, `packages/database`, `infrastructure/appwrite`, `functions/*`), `scripts/package-functions.ts`, migrations `0001`–`0005`, tests and docs. | Local stages 02A–02H passed offline checks; Stage 02I had not started at this checkpoint. See [docs/phase-02/review-handoff.md](docs/phase-02/review-handoff.md). No roadmap box ticked. | Branch `phase-02-local` (awaiting review) |
| 02 | 2026-12-23 | [Hosted evidence](docs/phase-02/verification.md), [progress](docs/phase-02/progress.md), Functions and infrastructure. | H-01 through H-14 passed. Repeat apply made zero changes, anonymous access refused, three synthetic orders completed. Only seven tables provisioned. Step 7 resolved by owner decision to retain `dev`. | `a9cc608` and `b0db9d8` |
| 02 | 2026-12-23 | Sequential unit, integration, development browser and aggregate checks per [testing](docs/testing.md). | 54 unit and 73 integration tests passed. Development browser, lint, types, mock plan, packaging, guarded build and production browser passed. Module type and colour warnings. | Local verification on `phase-02-local` |
| 03 | 2026-12-23 | `packages/core/src/config`, configuration repositories, `0006`, `content/configuration`, tests. Sequential unit, integration, development browser and aggregate checks. [Evidence](docs/phase-03/verification.md). | Local pass: 193 tests, lint, types, mock plan, packaging, build and browser checks. In-process publish and rollback kept earlier orders unchanged. Hosted verification pending. Dependencies were copied into the worktree, so no clean install. | `b3a919d` to `c9a3648` on `phase-03-local` |
| 03 | 2026-12-23 | [Review corrections](docs/phase-03/verification.md), configuration engine, seed comparison, synthetic orders and regression tests. | Clean install passed with unchanged lockfile. 109 unit and 127 integration tests passed. Development and production browser checks passed 2/2 each. Aggregate, mock infrastructure and rollback demo passed. ESLint deprecation, module type and colour warnings. Hosted verification pending. | `58b1328` |
| 03 | 2026-12-23 | [Final corrections](docs/phase-03/verification.md): release metadata, seed preflight, activation records and historical source pins. | Clean install passed. 160 unit and 206 integration tests, development and production browser checks, aggregate, mock infrastructure and rollback demo passed. Two Antigravity reviews; the last four small fixes not re-reviewed. Hosted verification pending. | `039d9da` |
| 03 | 2026-12-23 | [Hosted tooling](docs/phase-03/verification.md): configuration seed, publish, check and restore commands, and access probes for the new tables. | Local only: 378 tests, aggregate and browser checks passed. One Antigravity review; its fixes not re-reviewed. No hosted command run. | See `git log` |
| 03 | 2026-12-24 | [Hosted checks](docs/phase-03/verification.md) H3-01 to H3-07 on `arthaveda-dev`. | All passed except `check-user`, not run. Charges not checked. | See `git log` |
| 03 | 2026-12-24 | [Closure](docs/phase-03/verification.md): signed-in user check, charge check, merge and push to `main`. | H-07 passed; no charges shown. Phase 03 closed. | See `git log` |
| 03 | 2026-12-24 | [Ordering recovery correction](docs/phase-03/verification.md#ordering-recovery-24-december-2026): a failed release restoration never turns ordering on, including in H3-07. `check-config.ts` and `hosted-config.test.ts`. | Simulated services only, not run against Appwrite. New tests failed against the previous rule. `npm.cmd run check` exit 0: 419 tests in 42 files and 2 production browser tests. A separate tester passed it. | See `git log` |
| 04 | 2026-12-24 | [Local build and review](docs/phase-04/verification.md): `packages/admin`, admin screens and endpoints, `0007`, member commands. [Security review](docs/phase-04/security-review.md). | Local only, made-up accounts and simulated services: 663 tests in 62 files, lint, types, mock plan, packaging, build and production browser checks (25 passed, 1 skipped), after the fix for QA finding Q1, which passed QA retest. Development browser checks passed 25, 1 skipped, before that fix. **Hosted verification not done, waiting for owner approval ([proposal](docs/phase-04/hosted-verification-plan.md)). Phase 04 is not complete.** Four boxes are ticked as **proven locally only**, not on Appwrite: "Define server-enforced capabilities", "Build protected admin navigation", "Record redacted audit entries" and "Add safeguards against repeated failed attempts". The first-owner box, the MFA box and the exit check stay unticked until hosted verification. | Uncommitted |
| 04 | 2026-12-24 | [Hosted results and final local run](docs/phase-04/verification.md#hosted-results). Fixes in `packages/database/src/appwrite/identity.ts` and `packages/admin`. Supersedes the row above. | `arthaveda-dev`: 20 of 21 checks passed, C15 (usage and cost): no charge on 24 December, next-day reading due. Two defects found and fixed, C11 (sign out other devices) and C20 (replace authenticator). Close-down verified. Exit check proven by C3 to C6, C12, C14 and C17. Final local run on Node 24.15.0: 724 tests in 64 files, 32 production and 26 development browser tests, lint, types, mock plan, packaging and build all passed. | [pull request 3](https://github.com/aditya-2129/astrology_SPA/pull/3) |
| 04 | 2026-12-24 | Revision 2: [security check](docs/phase-04/security-review.md#second-check-revision-1), [recovery guide](docs/phase-04/recovery.md), [hosted proposal](docs/phase-04/hosted-verification-plan.md). `npm.cmd run check`. Earlier the same day, approved read-only [inspection](docs/phase-04/verification.md#part-a-hosted-read-only-24-december-2026) of `arthaveda-dev`. | Local: exit 0, 710 tests in 64 files, 32 browser tests. One defect fixed (revived session). Hosted: nothing changed; email code and phone sign-in are on and there is no user limit. Revision 3 [local QA](docs/phase-04/verification.md) repeated all 710 tests and 32 browser tests successfully. Five additional offline checks passed. Hosted verification after Part A remains pending. No box newly ticked. | Uncommitted |
| 05 | 2026-12-24 | [Local build](docs/phase-05/verification.md): `packages/checkout`, order screens and endpoints, `0008`, customer rules, retention, `scripts/retention-preview.ts`. [Independent review](docs/phase-05/security-review.md). `npm.cmd run check`. | Local only, made-up data: exit 0, 817 tests in 72 files, 46 production browser tests, lint, types, mock plan, packaging and build. Ten review findings from two rounds fixed. **Open:** hosted checks, legal text, scheduled clean-up. | [pull request 5](https://github.com/aditya-2129/astrology_SPA/pull/5) |
| 05 | 2026-12-24 | [Appwrite checks](docs/phase-05/verification.md#appwrite-results) K1 to K10: migration `0008`, `scripts/checkout-hosted.ts`. | Three runs passed 10 of 10 after two faults in the check were corrected. One defect fixed: repeated reads of settings. Test rows removed. Not deployed, no real browser against Appwrite. | See `git log` |
| 06 | 2026-12-24 | [Final local run and Appwrite checks](docs/phase-06/verification.md): `packages/accounts`, sign-in and account screens, migration `0009`, `scripts/accounts-hosted.ts`. | 914 unit and integration tests, 60 browser tests and 11 of 11 Appwrite checks passed. The first Appwrite run stopped after its checks without printing results; the second counts. Independent review: ten findings, nine fixed, one accepted. Test rows removed. Open: real WhatsApp messages. Not deployed. | See `git log` |
| 07 | 2026-12-25 | [Final local run and Appwrite checks](docs/phase-07/verification.md): `packages/astrology`, provider repositories, migration `0010`, the calculation stage, `scripts/astrology-hosted.ts`. [Independent review](docs/phase-07/security-review.md). | Simulated answers only: 1,111 unit and integration, 60 production and 54 development browser tests, and 6 of 6 Appwrite checks passed. Twenty review findings fixed, none high. Test rows removed. **Open at that time:** no call to AstrologyAPI was made, its terms need a written answer, not deployed. | See `git log` |
| 07 | 2026-12-25 | [Live test](docs/phase-07/verification.md#live-test) of AstrologyAPI, approved up to ₹3.00: `scripts/astrology-live-check.ts`, once, one made-up birth. | 19 requests, at most ₹1.86 at list prices. All 14 operations passed our checks. Chart rules fixed to the one they use. The cost page shows ₹1.26. **Open:** written answer about selling reports, other births. | See `git log` |
| 08 | 2026-12-25 | [Final local run, reference cases and Appwrite checks](docs/phase-08/verification.md): `packages/places`, `packages/astrology`, `packages/core/src/customers`, corrections in `packages/database`, the order form, `scripts/birth-hosted.ts`. [Independent review](docs/phase-08/security-review.md). | Simulated answers only: 1,255 unit and integration, 62 production and 56 development browser tests, and 9 of 9 Appwrite checks passed. At most 6.1 arcseconds from NASA. Eleven review findings fixed, none high. Test rows removed. **Open:** real answers for other births, AstrologyAPI's written answer, not deployed. | See `git log` |
| 08 | 2026-12-25 | [Second live test](docs/phase-08/verification.md#second-live-test) of AstrologyAPI, approved up to ₹3.00: `scripts/astrology-live-more.ts`, once, seven made-up births. | 23 requests, at most ₹2.30 at list prices. All answers passed our checks: planets within 0.002 degrees of our sky, offsets the same, the full R5 report in the common format. **Open:** the wallet's figure, other births, written answer about selling reports. | See `git log` |
| 09 | 2026-12-25 | [Final local run, traced statements and Appwrite checks](docs/phase-09/verification.md): `packages/interpretation`, `packages/core/src/content`, `content/dhan-yog`, content repositories, migration `0011`, `/admin/content`, `scripts/content-hosted.ts`. [Independent review](docs/phase-09/security-review.md). [Pull request 13](https://github.com/aditya-2129/astrology_SPA/pull/13). | Test content and simulated answers only: 1,467 unit and integration, 64 production and 58 development browser tests, and 10 of 10 Appwrite checks passed. Nine of ten review findings fixed, none high, one low accepted. Test rows removed. **Open:** AI alone wrote and checked the content, all 55 texts were approved on the word of AI and not read by the owner, nothing is published, the set is too small for a paid report, not deployed. | See `git log` |
| 10 | 2026-12-25 | [Verification](docs/phase-10/verification.md): `packages/writing`, `content/writing`, `scripts/ai-writing*.ts`, AI writing fixed to off in the admin area. [Independent review](docs/phase-10/security-review.md). | General texts and made-up findings only: 1,552 unit and integration, 66 production and 60 development browser tests passed. 52 of at most 55 free requests sent, 38 answered, no charge shown. Two models found 8 of 8 planted mistakes. All 17 review findings fixed, none high. **Open:** the rest of Gemini Helium's part, a later look at Google's spend page, and a person who reads the Hindi. | See `git log` |
| Second set | 2026-12-25 | `content/dhan-yog`, `packages/core/src/content`, `packages/interpretation`, `/admin/content`, `scripts/second-set-*.ts`, tests. Full local check, four rounds of text checks, 30 free Groq requests, security review, steps S1 to S4 on `arthaveda-dev`. [Evidence](docs/second-set/verification.md). | Local pass: 1,578 tests and 66 browser tests of the built app. Hosted pass. Texts read by AI only, approved on the word of AI, not published. | [Pull request 17](https://github.com/aditya-2129/astrology_SPA/pull/17) |
| 08 | 2026-12-25 | [One real report for the owner](docs/phase-08/verification.md#one-real-report-for-the-owner) with AstrologyAPI, asked for in the chat, by a tool for this one run. | 12 requests, at most ₹1.20 at list prices. All answers passed our checks. Not an order, and nothing personal is in Git. It showed two gaps, in the town search and in simulated answers, both fixed with tests. **Open:** the wallet's figure. | See `git log` |
| 11 | 2026-12-26 | [Verification](docs/phase-11/verification.md): `packages/core/src/report`, report engine, `packages/database/src/repositories/{definitions,reports}.ts`, customer and admin report pages, `content/dhan-yog`, migration `0012`, `scripts/report-hosted.ts`. [Independent review](docs/phase-11/security-review.md). | 1,700 unit and integration tests, 84 browser tests, 8 of 8 Appwrite checks after four runs, 72 orders from 12 made-up births, 18 free Groq requests. The security review has no open high or medium finding. Simulated answers only. The owner approved 38 new and 68 changed texts and one sample in each language on the word of AI. Nothing is published. | See `git log` |
| 12 | 2026-12-26 | [Verification](docs/phase-12/verification.md): `packages/pdf`, `functions/report-engine/src/pdf.ts`, private files, customer and admin downloads, migration `0013`, `scripts/pdf-*.ts`. [Independent review](docs/phase-12/security-review.md). | 1,781 unit and integration tests, 86 browser tests of the built app, 7 of 7 Appwrite checks at the second try, the same 7 PDFs byte for byte on Appwrite's Linux as here. No paid or AI calls. The security review has no open high or medium finding. The owner approved look and words, and nothing is published. **Open:** no known person has read the Hindi, template still in review on Appwrite, four later languages, Functions not updated. | See `git log` |
| 13 | 2026-12-26 | [Verification](docs/phase-13/verification.md): `apps/web/src/app/globals.css`, `components/ui`, `components/site`, `src/text`, `tests/e2e/site.spec.ts`. [Independent review](docs/phase-13/security-review.md). | 1,805 unit and integration tests, 108 browser tests of the built app, 100 in development mode. The security review found no high or medium point. Nothing changed on Appwrite. **Open:** no known person has read the Hindi, both notices are drafts, no trademark search. | See `git log` |
| 14 | 2026-12-26 | [Verification](docs/phase-14/verification.md): `packages/core/src/site`, `packages/database/src/repositories/{pages,catalogue,site-reader}.ts`, public pages, admin screens, `content/site`, migration `0014`, `scripts/site-hosted.ts`. [Independent review](docs/phase-14/security-review.md). | 1,907 unit and integration tests, 192 browser tests of the built app, 182 in development mode, 13 of 13 Appwrite checks. The security review has no open high or medium finding; the last three small fixes were tested, not reviewed again. The drafts are published on `arthaveda-dev` as a test. **Open:** page texts not approved, nobody but AI has read the Hindi or the policies, no price, nothing deployed. | See `git log` |
| 15 | 2026-12-26 | [Verification](docs/phase-15/verification.md), [review](docs/phase-15/security-review.md). Checkout, accounts, dispatch, browser and restart tests. | Local pass. 1,947 tests passed, four private checks skipped. 192 browser tests of the built app, 182 in development mode and 6 worker tests passed on GitHub for the final commit of [pull request 34](https://github.com/aditya-2129/astrology_SPA/pull/34), and again on `main`. A second review found no blocking fault. **Open:** hosted checks, no known person has read the Hindi, screen reader, legal and live gates. | See `git log` |

### Phase 01 verification notes

- [Test procedure](docs/testing.md) used Chromium at 360 × 800 and 1280 × 800. Verified the shell, local font, page errors, overflow and outbound traffic guards. A blocked Next npm update probe was handled offline before the final clean run. The build marker was absent from 18 static files and 12 generated page payloads.
- Reviewed the Git index and ignored paths, lockfile sources and client output. No credential matches. The existing non-secret project identifier appears in planning documents. Root .env.local stayed ignored and byte-identical. No cloud or provider operations, credit usage, deployment or push.
- npm warns that ESLint 9.39.5 is deprecated. The installed React lint plugin declares compatibility through 9. Review before upgrading. npm ls labels @img/sharp-wasm32, @emnapi/runtime and tslib extraneous on Windows despite their optional lockfile entries. Earlier Playwright colour-variable warnings cleared on the final run.
- CI is configured but has not run on GitHub. No live verification or hosted changes. The checkout was compared with the local origin/main tracking ref. See the subsequent [Phase 02 approvals](docs/phase-02/progress.md).
