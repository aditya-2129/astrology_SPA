# Verification

Follow the [clean setup](../README.md). Use the free loopback ports 3187 (phone) and 3188 (desktop). Each has its own server, because there is one made-up owner per server. Stop other project servers before checks. In PowerShell run each command to completion and investigate failures before continuing.

```powershell
$env:NEXT_TELEMETRY_DISABLED = "1"
npm.cmd test -- tests/unit
npm.cmd test -- tests/integration
$env:E2E_DEV = "1"
npm.cmd run test:e2e
$env:E2E_PROJECT = "desktop"
npm.cmd run test:e2e
Remove-Item Env:E2E_DEV, Env:E2E_PROJECT
npm.cmd run check
```

The aggregate command runs ESLint and Prettier (lint), Next type generation and both TypeScript projects (typecheck), Vitest (test), mock infrastructure planning (infra:plan), reproducible Function packaging (functions:package), a guarded production build and Playwright (test:e2e). For a production smoke test alone, build first and leave E2E_DEV unset. Development mode runs one screen size at a time, the phone unless E2E_PROJECT says otherwise. The hosted-local part runs the local hosted sign-in tool against a stand-in for Appwrite, on the production build only. Playwright starts and stops its own root dev or start process and refuses to reuse another server.

- Vitest disables Vite environment-file loading, blocks fetch and TCP in test workers and uses synthetic fixtures. Configuration tests cover defaults, legacy switches, malformed values, temporary files and precedence.
- The test build and Playwright server preload tests/loopback.mjs to block external Node TCP connections and simulate an offline npm update check. This covers ordinary Node connections. It is not an OS firewall for native binaries or arbitrary subprocesses.
- tests/build.mjs checks static assets and generated HTML, RSC and body files for a synthetic private marker. Browser tests check the heading, synthetic notice, loaded font, overflow, page errors and marker exposure at mobile and desktop widths. They block off-origin requests and WebSockets and disable service workers.
- Admin tests use made-up accounts with a random seed for each browser run, and an in-memory identity service and database. Automated tests use a stub for the Appwrite adapter. The [hosted checks](phase-04/verification.md#hosted-results) were done by hand. tests/build.mjs also fails if browser files contain the simulator marker, a made-up email or the server SDK. The browser tests keep attempt limits for the whole run, so a repeated sign-in in a new test can hit them. See [Phase 04 verification](phase-04/verification.md).
- Checkout tests use made-up people and fixture numbers that are never contacted. The browser server counts orders from one address for the whole run, so `tests/e2e/checkout.spec.ts` must place fewer than ten. tests/build.mjs also looks for the simulated checkout marker. See [Phase 05 verification](phase-05/verification.md).
- Account tests play WhatsApp themselves: they sign Meta-shaped calls with a made-up key and send them to the local server. Nothing can reach WhatsApp. Sign-ins from one address are counted for the whole browser run, so `tests/e2e/accounts.spec.ts` must start fewer than 20. See [Phase 06 verification](phase-06/verification.md).
- Calculation tests use made-up births and simulated answers, and a stand-in for the network where the real connection is tested. `astrology-runner.test.ts` makes the database fail at every step of a report. The table in [coverage](phase-07/coverage.md) must match the code: after a change run `UPDATE_COVERAGE=1 npx vitest run tests/unit/astrology-coverage.test.ts`. No test or check starts `scripts/astrology-live-check.ts` or `scripts/astrology-live-more.ts` with a key. See [Phase 07 verification](phase-07/verification.md).
- Tests of the calculation engine use the made-up births in `tests/fixtures/reference-births.json`, with positions from NASA/JPL Horizons. Four tests, in two groups, read the paid answers in `dist/`. Each group is skipped where its file is missing, as on GitHub. See [Phase 08 verification](phase-08/verification.md).
- Content tests use the real first rules and texts from `content/dhan-yog`, with made-up births. After any change of a word `content-files.test.ts` fails until the new words were checked and `scripts/record-content-checks.ts` recorded it. `node scripts/trace-statements.ts --birth R1` prints every statement of a made-up report back to its rule, verse, finding and saved answer. See [Phase 09 verification](phase-09/verification.md).
- AI writing tests use simulated answers and stand-ins for the network. `node scripts/ai-writing.ts` works through the whole list with made-up answers. With `--live` it sends real requests from an approved list that can be used only once, so never run that as a test. See [Phase 10 verification](phase-10/verification.md).
- The second set has the same kind of tool: `node scripts/second-set-reading.ts` uses made-up answers, and `--results --live` only reads the saved ones and names texts that changed since. Never run it with `--live` alone as a test, and never run `scripts/second-set-hosted.ts` as one: it changes the development database. See [second set](second-set/verification.md).
- Report tests make whole reports from made-up births: `reports.test.ts` follows one from the worker to its deletion, `report-checks.test.ts` breaks it in every way the checks must find, `report-access.test.ts` covers customers and the admin area, and `report-view.test.ts` compares the page with the saved report for 72 orders. `tests/e2e/admin-reports.spec.ts` runs before `admin-screens.spec.ts`, which replaces the owner's authenticator. Never run `scripts/report-hosted.ts` as a test: it changes the development database. See [Phase 11 verification](phase-11/verification.md).
- PDF tests run the real program: `pdf-pages.test.ts` breaks the pages and the comparison, `pdf-order.test.ts` follows an order through every fault, `pdf-download.test.ts` covers customers, the owner and strangers, and `pdf-package.test.ts` packs the Linux version. `node scripts/made-up-pdf.ts <folder>` writes 24 made-up reports to look at. After any change of `packages/pdf/assets/typst-report-1.typ` its checksum in `packages/pdf/src/make.ts` has to follow. Never run `scripts/pdf-hosted.ts` as a test: it changes the development project. See [Phase 12 verification](phase-12/verification.md).
- Tests of the look: `design.test.ts` calculates the contrast of all colours from `globals.css` and refuses loose colours, `page-text.test.ts` compares the words of both languages, `page-language.test.ts` covers the cookie. `tests/e2e/site.spec.ts` opens every customer page in both languages at 280 to 1280 pixels, with letters twice as large, wider spacing, keyboard, blocked fonts, a lost connection and axe, and saves pictures in `generated/qa/frontend`. In the built app it also measures how much is loaded on a slow network. It starts four sign-ins and places no order. See [Phase 13 verification](phase-13/verification.md).
- Tests of the public pages: `site-release.test.ts` covers publishing, going back and every check, `site-reader.test.ts` the copy in memory and a database that is silent or damaged, `public-site.test.ts` every address, `notices.test.ts` agreements and prices that change while someone orders, `admin-site.test.ts` and `admin-preview.test.ts` the rights. `tests/e2e/public.spec.ts` looks at every page in both languages and all four colours, `admin-pages.spec.ts` follows a second product from its creation to its end. It signs in the owner, so it runs before `admin-screens.spec.ts`. `site-hosted-checks.test.ts` runs the Appwrite steps against the database in memory. Never run `scripts/site-hosted.ts` as a test: it changes the development database. See [Phase 14 verification](phase-14/verification.md).
- [.github/workflows/check.yml](../.github/workflows/check.yml) runs on Linux without provider secrets, once for each change of a pull request and once for what lands on `main`. A branch without a pull request is not checked. Six jobs run side by side: `code` (lint, types, Vitest, infrastructure plan, Function packaging) and five browser jobs (development mode and the built app, each on a phone and a desktop size, and the local hosted sign-in). The two development jobs also run the Phase 15 worker exercise below. The last job, `check`, passes only when all of them did. `workflow.test.ts` fails when a part of `npm run check` is missing there. A newer commit stops the run of the older one. Local Windows passes do not establish a hosted CI result.

Before a checkpoint, inspect Git status, ignored paths and the staged diff. Compare the private environment file before and after without printing its contents or digest. Check the index and browser output for private values without logging matches. Preserve failures and limitations in [the roadmap](../ROADMAP.md).

## Phase 15 worker exercise

Run in a clean isolated checkout without private material. In a fresh PowerShell session run the following sequentially after the normal suite. Each invocation creates its own state. The normal suite leaves processing off so queued-order tests can exercise cancellation. The exercise covers an order to its PDF in both languages, a second device, and a saved profile that is chosen, edited and cleared by a sign-out in another tab. GitHub runs it in both development jobs.

```powershell
$env:E2E_DEV = "1"
$env:E2E_PROCESS_ORDERS = "1"
npm.cmd run test:e2e -- processing.spec.ts
$env:E2E_PROJECT = "desktop"
npm.cmd run test:e2e -- processing.spec.ts
Remove-Item Env:E2E_DEV, Env:E2E_PROJECT, Env:E2E_PROCESS_ORDERS
```

See [verification](phase-15/verification.md) for the interruption model and limits.
