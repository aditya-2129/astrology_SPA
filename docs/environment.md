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

## Phase 02 infrastructure and Function variables

The root web shell still reads only `ARTHAVEDA_MODE`. The Phase 02 local tooling defines separate variable names for future approved runs:

- Infrastructure CLI (`infrastructure/appwrite/src/gate.ts`): `ARTHAVEDA_INFRA_ENDPOINT` (HTTPS under `cloud.appwrite.io`), `ARTHAVEDA_INFRA_PROJECT_ID`, `ARTHAVEDA_INFRA_API_KEY`, and `ARTHAVEDA_INFRA_ALLOW` (`read` or `apply`). Legacy `APPWRITE_*` names are ignored. Hosted access is refused when `CI` or `VITEST` is set.
- Function runtimes (`functions/*/src/environment.ts`): `ARTHAVEDA_MODE` (`synthetic`), `ARTHAVEDA_DATA_TARGET` (`none` by default, or `appwrite`), `APPWRITE_FUNCTION_API_ENDPOINT`, `APPWRITE_FUNCTION_PROJECT_ID`, and the per-execution `x-appwrite-key` header. Neither Function reads `.env` files.
