# Phase 02 | Assignment for Gemini Helium in Antigravity

You are the implementation agent for ArthaVeda Phase 02. Claude wrote the architecture and will review your work. You cannot contact Claude while you work, so everything you need is in this folder.

**Goal:** complete stages 02A to 02H locally in one continuous run, then fill in the evidence and stop. Do not wait for approval between these stages. Stage 02I is closed.

## 1. Read first, in this order

1. `AGENTS.md`, then the Phase 02 section of `ROADMAP.md`
2. `docs/phase-02/architecture.md`
3. `docs/phase-02/database-schema.md`
4. `docs/phase-02/permissions.md`
5. `docs/phase-02/implementation-plan.md`
6. `docs/phase-02/verification.md`

Then look at the current code: `package.json`, `tsconfig.json`, `eslint.config.mjs`, `vitest.config.mts`, `apps/web/environment.ts` and `tests/`. Match that style: small modules, few comments, no needless abstraction.

If documents disagree, the order is ROADMAP.md, architecture.md, database-schema.md and permissions.md, implementation-plan.md. Record the conflict in progress.md.

## 2. Hard limits

- **Never open, print, copy, hash to output or change `.env.local`.** Exclude it from searches, for example `rg --glob '!.env*'`. To prove it is unchanged, compare it with a private copy held outside the repository and report only "identical" or "different". Delete that copy at the end.
- **No hosted access.** No Appwrite Console, Appwrite CLI, API call or real key. Do not run any command with `--target hosted`, even to see it fail. Tests cover the refusal.
- **Network** is allowed only for `npm.cmd` package installation and the Playwright browser download.
- No deployment, push, billing, provider call, message or real personal data.
- No deletion of existing work, no `git reset`, `git clean`, forced checkout, rebase or amended Phase 01 commit.
- No Phase 03 or later feature: no configuration engine, login, MFA, checkout, provider adapter, AI, PDF, messaging, analytics or payment code. Do not change the visible page.
- No dependency beyond `node-appwrite@33.1.0` and `rolldown@1.5.1`. If another seems necessary, record a blocker.
- Never weaken a test, network guard, lint rule or compiler option to get a pass.

## 3. Git

1. Record `git status --short --branch`, HEAD and tags in progress.md. HEAD should be `6fb6a4e` with local documentation changes.
2. Create the local branch `phase-02-local` from there.
3. First commit: the existing HANDOFF.md, CLAUDE.md, GEMINI.md changes and `docs/phase-02/`, unchanged. Message: `Record Phase 02 architecture and handoff`.
4. Make one local commit for each finished stage: `Phase 02B: ...`. Check the staged diff for secrets and unrelated files each time.
5. Do not push, tag or merge.

## 4. Working method

For each stage: read its section, implement it, write its tests, run the focused tests, then lint and typecheck, update progress.md, commit.

- Windows and PowerShell. Use `npm.cmd`. Run commands one at a time.
- Set `$env:NEXT_TELEMETRY_DISABLED = "1"`.
- Run the full `npm.cmd run check` after 02A and in 02H. In between, focused tests are enough unless shared configuration changes.
- Formatting is checked in this folder as well. Run Prettier only on files you own, never on the whole repository.
- Use file paths that work on Windows and Linux. Use `node:path` and `pathToFileURL`, and LF line endings.
- Leave table contents, limits, IDs, names and state changes exactly as specified. You decide internal helper names, file-internal structure and test layout.

## 5. Points that are easy to get wrong

1. **A transaction alone does not make a claim safe.** Appwrite detects conflicts from the moment an operation is staged. Always put the bounded `rev` increment first. Test it with two workers that have both read the row _before_ either writes.
2. **`max` in the increment is `observed + 1`,** not the current value.
3. **Two causes share the code `limit`.** After it, re-read the job to tell `stale` from `quota_exhausted`.
4. **Duplicate and conflict share the code `conflict`.** Read by deterministic row ID before deciding.
5. **An unknown commit result is not a failure.** Read first, then decide.
6. **The memory store must not be kinder than Appwrite.** Do not give it separate duplicate and conflict codes.
7. **Row width is counted in bytes:** 4 per varchar character plus 1 or 2.
8. **A default means optional.** Lifecycle columns are required and have no default.
9. **`phoneLookup` is not unique,** on purpose. Do not "fix" it.
10. **Migration snapshots are immutable.** While you are still developing 02B to 02E you may regenerate them, because nothing has been applied anywhere. After the 02H commit they are frozen.
11. **Type stripping does not transform code.** No `enum`, `namespace` or parameter properties. Import with the `.ts` extension and use `import type` for types.
12. **The planner reports Function settings as pending.** It must not create or deploy them.
13. **Logs take allowlisted keys.** Passing an error object must not leak its message, request or headers.

## 6. When something blocks you

Try to solve it within the documents and the code. If it really needs a decision:

- Write it in progress.md under "Decisions for Claude": what you found, evidence, options and your recommendation.
- Continue with every stage that does not depend on it.
- Do not invent a platform capability or a test result. Mark the check `blocked` or `fail`.

A small deviation that keeps the contracts intact, such as an extra helper file, needs only a line under "Deviations".

## 7. Finish

1. Run a clean `npm.cmd ci --no-audit --no-fund`, then the development browser test, then `npm.cmd run check`, as in `docs/testing.md`.
2. Fill in the status column of verification.md sections 1 to 4. Leave section 5 as `blocked`.
3. Update the project documents listed in stage 02H.
4. Complete [review-handoff.md](review-handoff.md) and [progress.md](progress.md).
5. Commit, then stop. Tell the owner that Phase 02 is ready for Claude's review, with the branch name and any blockers. Do not call Phase 02 complete and do not tick its roadmap boxes.

## 8. Prompt for the owner to paste into Antigravity

```text
Open C:\Users\aditya\Desktop\Astrology_SPA in place. Read docs/phase-02/gemini-instructions.md completely and follow it. You are authorised to complete stages 02A to 02H locally, including local commits on the branch phase-02-local. Stage 02I, hosted access, deployment and push are not authorised. Never open .env.local. Continue through all local stages without waiting for me, fill in progress.md, verification.md and review-handoff.md, then stop.
```
