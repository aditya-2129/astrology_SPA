# Verification

Follow the [clean setup](../README.md). Use a free loopback port 3187. Stop other project servers before checks. In PowerShell run each command to completion and investigate failures before continuing.

```powershell
$env:NEXT_TELEMETRY_DISABLED = "1"
npm.cmd test -- tests/unit
npm.cmd test -- tests/integration
$env:E2E_DEV = "1"
npm.cmd run test:e2e
Remove-Item Env:E2E_DEV
npm.cmd run check
```

The aggregate command runs ESLint and Prettier (lint), Next type generation and both TypeScript projects (typecheck), Vitest (test), mock infrastructure planning (infra:plan), reproducible Function packaging (functions:package), a guarded production build and Playwright (test:e2e). For a production smoke test alone, build first and leave E2E_DEV unset. Playwright starts and stops its own root dev or start process and refuses to reuse another server.

- Vitest disables Vite environment-file loading, blocks fetch and TCP in test workers and uses synthetic fixtures. Configuration tests cover defaults, legacy switches, malformed values, temporary files and precedence.
- The test build and Playwright server preload tests/loopback.mjs to block external Node TCP connections and simulate an offline npm update check. This covers ordinary Node connections. It is not an OS firewall for native binaries or arbitrary subprocesses.
- tests/build.mjs checks static assets and generated HTML, RSC and body files for a synthetic private marker. Browser tests check the heading, synthetic notice, loaded font, overflow, page errors and marker exposure at mobile and desktop widths. They block off-origin requests and WebSockets and disable service workers.
- [.github/workflows/check.yml](../.github/workflows/check.yml) installs dependencies and Chromium on Linux and runs development smoke and aggregate checks without provider secrets. Local Windows passes do not establish a hosted CI result.

Before a checkpoint, inspect Git status, ignored paths and the staged diff. Compare the private environment file before and after without printing its contents or digest. Check the index and browser output for private values without logging matches. Preserve failures and limitations in [the roadmap](../ROADMAP.md).
