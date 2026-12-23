# Environment ownership

The web workspace needs no required application variables in Phase 01. Leave the root .env.local untouched. A new clone works without it. [.env.example](../.env.example) shows the only optional application setting.

| Setting                 | Owner      | Behaviour                                                                 |
| ----------------------- | ---------- | ------------------------------------------------------------------------- |
| ARTHAVEDA_MODE          | Server     | Defaults to synthetic. Empty strings and all other modes fail validation. |
| PORT                    | Next CLI   | Local listening port. Playwright reserves 3187.                           |
| NEXT_TELEMETRY_DISABLED | Tooling    | Set to 1 for local checks and CI.                                         |
| E2E_DEV                 | Playwright | Set to 1 for development smoke tests. Leave unset for production.         |

[Next configuration](../apps/web/next.config.ts) resolves the repository file from apps/web. The [loader](../apps/web/environment.ts) parses it in memory with Node, selects only ARTHAVEDA_MODE and gives an explicit process setting precedence. It never copies file values to process.env or Next's client configuration. Unknown keys, provider credentials and legacy mock switches cannot enable integrations. Validation errors omit supplied values.

Keep environment files out of apps/web because Next also loads workspace files automatically. Never put secrets in NEXT_PUBLIC_ variables, client components, test fixtures or logs. No provider adapters exist. Each future runtime must define and validate its own approved settings before use. Keep private data, provider output and generated reports out of Git.
