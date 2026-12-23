# ArthaVeda

Phase 01 established the local Next.js App Router shell. Phase 02 stages 02A–02H add local Appwrite schema definitions, mock migrations, reliability contracts, Function scaffolds and packaging, and a gated adapter awaiting review (Stage 02I remains closed). Phase 03 adds a local [configuration engine](docs/phase-03/design.md); try it with `npm.cmd run config:demo`. No account, live database, service credentials or hosted setup is needed locally.

Use Node.js 24.15.0 or newer within 24.x and npm 11.x. From the repository root in PowerShell run

```powershell
$env:NEXT_TELEMETRY_DISABLED = "1"
npm.cmd ci --no-audit --no-fund
npm.cmd exec -- playwright install --only-shell chromium
npm.cmd run dev
```

Open [the local site](http://127.0.0.1:3000). Stop it with Ctrl+C before running `npm.cmd run check`. See [development](docs/development.md), [environment](docs/environment.md), [testing](docs/testing.md), [architecture](docs/architecture.md) and [folder ownership](docs/folder-structure.md).

[ROADMAP.md](ROADMAP.md) records verified milestones and approval gates. [HANDOFF.md](HANDOFF.md) preserves the original planning context.
