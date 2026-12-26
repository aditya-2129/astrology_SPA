# Phase 15 | Handover to another assistant

Written on 26 December 2026, after Phase 14 was merged. It is for any assistant that takes over, whichever company it comes from. It adds what only the last chat knew. The rules in [AGENTS.md](../../AGENTS.md) and the state in [HANDOFF.md](../../HANDOFF.md) apply as well.

**Phase 15 is finished** and merged through [pull request 34](https://github.com/aditya-2129/astrology_SPA/pull/34) ([results](verification.md)). The rules under [The owner](#the-owner), [Never without a new yes](#never-without-a-new-yes) and [How to work here](#how-to-work-here) still apply. The table of what exists, the Appwrite state and the first message describe the time before Phase 15. The next gate stands in [HANDOFF.md](../../HANDOFF.md#4-next-gate--a-plan-for-phase-16).

## The owner

- Is a developer. Technical terms, file names and trade-offs are fine. Explain astrology terms, and keep it short.
- Decide routine technical questions yourself, and name the important choices with their reasons. Ask about money, legal questions, real customers, words, accounts, and anything that can't be undone. Give a recommendation with each question.
- Works in phases: plan, yes, build, independent check, pull request, merge, stop. A yes covers exactly what the plan says, once.
- Wants the truth about what was not tested. An approval "on the word of AI" is recorded as such, never as "read by a person".
- At the end of a phase, remind them of the open [owner actions](../owner-actions.md).

## Never without a new yes

- Real AstrologyAPI calls, requests to Gemini or Groq, or anything that costs money.
- Any change on Appwrite. That includes every script named `scripts/*-hosted.ts` with a flag that writes.
- Approving or publishing texts or definitions, setting a price, legal texts, opening orders, deployment, search engines.
- New downloads or packages, lasting keys, changes of the owner's account, contact with anyone outside.
- Merging, unless the approved plan of the phase includes it. Never push with force.

**Never at all:**

- Open, print, copy or send `.env.local`, or ask the owner for a password or key.
- Run `scripts/astrology-live-check.ts`, `scripts/astrology-live-more.ts` or `scripts/pdf-hosted.ts` again.
- Open, use, change, delete or send the owner's own report and the paid answers in `dist/`: everything named `my-real-report*` or `my-report.html`, and `astrology-live*`. Four tests read the paid answers by themselves. That is fine.
- Delete anything in `~/.arthaveda`. It stops paid and limited requests from being sent twice.
- Use the birth details of a real person. The repository is public.

## What Phase 15 already has

Much of the [checklist](../../ROADMAP.md) was built in Phases 05 to 14. Read the code before planning, and do not build it twice.

| Item                                      | There already                                                                                                                      | Still to look at                                                                                                                                                                  |
| ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Form                                      | Birth date, exact or rough time, town search, report language, WhatsApp number, optional email                                     | The page is still written in code. The published form definition only limits the kinds of time and the margins. Fields and conditions per product are missing                     |
| Checks on the server, signed-in customers | Strict checks, guest orders, optional accounts that can add older orders                                                           | Choosing a saved person for a new order. Family profiles themselves are planned for Phase 16, so the plan has to draw the line. The form already asks whether details may be kept |
| Frozen order                              | Version, texts, definitions, price and agreement are fixed. Order and job are saved together, and the same order is not made twice | Only what a form from settings adds                                                                                                                                               |
| Processing                                | Calculation, interpretation, checks, report and PDF with saved steps. AI writing is off, and stays off                             | One test that interrupts a complete guest order at every step                                                                                                                     |
| Progress, faults, holds                   | The order page shows waiting, stopped and ready orders                                                                             | Clear words for each case, looked at as a customer                                                                                                                                |
| Tracking and download without login       | Only in the browser that ordered                                                                                                   | **A private link or an order reference.** Left open since [Phase 05](../phase-05/implementation-plan.md), needed before Phase 15 or 17 ends                                       |
| Public live making of reports             | Closed. Orders need published definitions, and real calls are locked in code                                                       | Limits for town search and for opening pages ([Phase 05](../phase-05/security-review.md#open), [Phase 08](../phase-08/security-review.md#open))                                   |

This table is a starting point from the notes and a short look at the code. Check each line yourself.

**Also open for the plan:** what starts a waiting job on a deployed site, and how soon. The design is in [Phase 02](../phase-02/architecture.md): on the Free plan a Function can run by itself at most once an hour, and the parts wake each other in between. The two Functions do wake each other in the code, but I found no place where the website wakes one after an order. Both Functions on Appwrite are still from before Phase 12.

## State on `arthaveda-dev`

30 of 33 tables. The definitions of form, call plan, report and PDF are "in review", so no order is possible. The Phase 14 pages are published [as a test](../phase-14/verification.md#appwrite) together with one made-up second product. Leave all of it as it is.

## How to work here

- Windows, Node 24.15, `npm.cmd`. Look at `git status` first and keep everything you did not make.
- Before a server is started, check that no other one runs in this folder. Two Next.js servers in one folder disturb each other. Stop only programs you started.
- To see everything with made-up data: `node scripts/admin-sim-dev.ts`.
- All checks: `npm.cmd run check`. What each test covers: [testing](../testing.md).
- GitHub checks every pull request. Wait for the result, and look at the reason for each failure. Do not only repeat it.
- One agent that built nothing reviews security. Close every high and medium finding before the merge.
- Files that Git ignores are easy to forget. A PDF is always ignored, except the two samples.

## First message

The owner can paste this into a new chat that has this folder open:

```text
You take over ArthaVeda from another assistant. I am the owner and a developer. Be technical and concise, but explain astrology terms. Decide routine technical questions yourself and tell me the important trade-offs.

Read AGENTS.md, HANDOFF.md, docs/phase-15/handover.md, the Phase 15 part of ROADMAP.md, docs/architecture.md, docs/folder-structure.md, docs/testing.md and docs/owner-actions.md. Then look at the real code and at Git.

Your only job now: write the plan for Phase 15 in docs/phase-15/implementation-plan.md, on a new local branch. Use docs/phase-14/implementation-plan.md as the model. Say what already exists, what is missing, the steps, the tests, the risks, how to undo it, and which decisions are mine, each with your recommendation.

Do not build anything, install anything, change Appwrite, call AstrologyAPI, Gemini or Groq, push, merge or deploy. Never open .env.local, my own report or the paid answers in dist/. Never ask me for passwords or keys.

When the plan is ready, give me a short technical summary and wait for my yes.
```
