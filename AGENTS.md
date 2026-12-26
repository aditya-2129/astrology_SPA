# Development in ArthaVeda

Read [HANDOFF.md](HANDOFF.md) for the present state and [ROADMAP.md](ROADMAP.md) before implementation. What must never be opened, run or deleted stands in the [handover](docs/phase-15/handover.md#never-without-a-new-yes). Work only on the authorised phase. An unchecked task, a configured key or an available provider does not authorise a live call. Stop at the phase boundary and report unresolved checks.

## Work deliberately

- Check Git status and relevant diffs first. Preserve unrelated changes, including deletions. Resolve overlapping edits before writing.
- Start from the relevant symbol, route or test. Follow imports when evidence is missing. Keep coupled work together. Delegate independent work only where useful and allowed by the host. Discover available models before delegating, choose the least costly reliable option, give each worker one responsibility and verify the integrated result.
- Prefer targeted changes and existing tooling. Keep one root npm lockfile. Use npm.cmd on Windows. Run checks sequentially and avoid concurrent processes writing the same Next.js build directory.
- Keep [architecture](docs/architecture.md), [folder ownership](docs/folder-structure.md) and [environment guidance](docs/environment.md) aligned with the code. Never represent a planned capability as deployed.

## Product boundaries

- Build a mobile-first website only. Use a shared, configuration-driven engine and published product versions. Do not hardcode commercial values, fork report engines per product or duplicate product routes. Keep security invariants, supported adapters and validation in code.
- Preserve guest ordering without sign-in or OTP. Create isolated provisional customer records. Customer accounts are optional, mobile-only and passwordless. Never grant access to past reports from an entered phone number alone. Verify ownership. Keep admin access separate with MFA.
- WhatsApp is the primary delivery channel. Validate customer-initiated login and delivery separately. Retain private website downloads and optional email. Never make customer email compulsory.
- Prefer verified AstrologyAPI findings, track evidence, validate responses and reuse eligible results. Never guess birth time, invent astrology, use AI for planetary calculations or silently replace missing data. Block critical failures from delivery.
- Use reviewed interpretations and free Gemini or Groq within permitted data handling. Use Typst for documents. Keep paid AI, paid OTPs, paid messaging fallbacks and automatic upgrades disabled.
- Use Appwrite Free with two Functions. No mobile app, purchase events, payment SDKs or payment development before explicit Phase 22 approval.

## Privacy and verification

- Keep .env.local private. Never print secrets, put them in public variables or commit private reports, provider responses, customer records or real birth data. Use synthetic fixtures and mock providers by default. Tests must not depend on credentials or live services.
- Respect existing permissions. Obtain explicit approval before spending credits, upgrading plans, enabling billing, contacting real recipients, pushing or deploying. Do not reset hosted resources as part of setup.
- Follow [testing](docs/testing.md). Review failures for regressions and baseline issues. Fix in-scope failures and rerun affected checks. Check staged paths and browser assets for accidental disclosures.
- Update only verified checklist items. Record paths, evidence, warnings and gaps in the roadmap. Keep local checkpoints separate from external publication. Never invent results or claim live verification from a mock.
