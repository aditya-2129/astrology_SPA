# ArthaVeda

Phase 01 is a local Next.js App Router shell. The root page shows a synthetic-data notice. No account, database, service credentials or hosted setup is needed.

Use Node.js 24.15.0 or newer within 24.x and npm 11.x. From the repository root in PowerShell run

```powershell
$env:NEXT_TELEMETRY_DISABLED = "1"
npm.cmd ci --no-audit --no-fund
npm.cmd exec -- playwright install --only-shell chromium
npm.cmd run dev
```

Open [the local site](http://127.0.0.1:3000). Stop it with Ctrl+C before running `npm.cmd run check`. See [development](docs/development.md), [environment](docs/environment.md), [testing](docs/testing.md), [architecture](docs/architecture.md) and [folder ownership](docs/folder-structure.md).

[ROADMAP.md](ROADMAP.md) records verified milestones and approval gates. [HANDOFF.md](HANDOFF.md) preserves the original planning context.
