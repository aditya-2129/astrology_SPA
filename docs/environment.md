# Environment ownership

The web workspace needs no required application variables in Phase 01. Leave the root .env.local untouched. A new clone works without it. [.env.example](../.env.example) shows the only optional application setting.

| Setting                 | Owner      | Behaviour                                                                                     |
| ----------------------- | ---------- | --------------------------------------------------------------------------------------------- |
| ARTHAVEDA_MODE          | Server     | Defaults to synthetic. Empty strings and all other modes fail validation.                     |
| PORT                    | Next CLI   | Local listening port. Playwright reserves 3187 and 3188.                                      |
| NEXT_TELEMETRY_DISABLED | Tooling    | Set to 1 for local checks and CI.                                                             |
| E2E_DEV                 | Playwright | Set to 1 for development smoke tests (one screen size at a time). Leave unset for production. |
| E2E_PROJECT             | Playwright | Optional: `mobile`, `desktop` or `hosted-local` runs only that part.                          |

[Next configuration](../apps/web/next.config.ts) resolves the repository file from apps/web. The [loader](../apps/web/environment.ts) parses it in memory with Node, selects only ARTHAVEDA_MODE and gives an explicit process setting precedence. It never copies file values to process.env or Next's client configuration. Unknown keys, provider credentials and legacy mock switches cannot enable integrations. Validation errors omit supplied values.

Keep environment files out of apps/web because Next also loads workspace files automatically. Never put secrets in NEXT_PUBLIC_ variables, client components, test fixtures or logs. No provider adapters exist. Each future runtime must define and validate its own approved settings before use. Keep private data, provider output and generated reports out of Git.

## Phase 02 infrastructure and Function variables

The root web shell still reads only `ARTHAVEDA_MODE`. The Phase 02 local tooling defines separate variable names for future approved runs:

- Infrastructure CLI (`infrastructure/appwrite/src/gate.ts`): `ARTHAVEDA_INFRA_ENDPOINT` (HTTPS under `cloud.appwrite.io`), `ARTHAVEDA_INFRA_PROJECT_ID`, `ARTHAVEDA_INFRA_API_KEY`, and `ARTHAVEDA_INFRA_ALLOW` (`read` or `apply`). Legacy `APPWRITE_*` names are ignored. Hosted access is refused when `CI` or `VITEST` is set.
- Function runtimes (`functions/*/src/environment.ts`): `ARTHAVEDA_MODE` (`synthetic`), `ARTHAVEDA_DATA_TARGET` (`none` by default, or `appwrite`), `APPWRITE_FUNCTION_API_ENDPOINT`, `APPWRITE_FUNCTION_PROJECT_ID`, and the per-execution `x-appwrite-key` header. Neither Function reads `.env` files.

## Phase 04 admin variables

Read from the process environment only, never from `.env.local` ([loader](../packages/admin/src/environment.ts)). `ARTHAVEDA_MODE` stays `synthetic`. Admin is closed unless the settings for one identity mode are complete and valid: `/admin` then shows that it is unavailable and every `/api/admin/*` route answers `503 admin_unavailable`. The public page is not affected.

| Setting                      | Used in   | Behaviour                                                                                                   |
| ---------------------------- | --------- | ----------------------------------------------------------------------------------------------------------- |
| `ARTHAVEDA_ADMIN_IDENTITY`   | Both      | `off` (default), `simulated` or `appwrite`. Any other value means off and logs a code.                      |
| `ARTHAVEDA_ADMIN_SECRET`     | Appwrite  | At least 32 random bytes, base64. The owner creates and enters it. Changing it signs everyone out.          |
| `ARTHAVEDA_ADMIN_ORIGIN`     | Appwrite  | The exact `https://` origin that may send changes, without a trailing slash.                                |
| `APPWRITE_SITE_API_ENDPOINT` | Appwrite  | Set by Appwrite Sites. The key is read from the `x-appwrite-key` header on each request.                    |
| `APPWRITE_SITE_PROJECT_ID`   | Appwrite  | Set by Appwrite Sites.                                                                                      |
| `ARTHAVEDA_ADMIN_SIM_SEED`   | Simulated | Any made-up text of 16 or more characters. Passwords and authenticator secrets are derived from it.         |
| `ARTHAVEDA_ADMIN_SIM_STATE`  | Simulated | A made-up state file under `dist/`, built with `node scripts/admin-sim-state.ts dist/admin-sim-state.json`. |

Simulated mode also refuses to start when any `APPWRITE_` or `ARTHAVEDA_INFRA_` variable has a value, when `ARTHAVEDA_DATA_TARGET` is not `none`, or when the request host is not `127.0.0.1` or `localhost`.

## Phase 05 checkout variables

Read from the process environment only, never from `.env.local` ([loader](../packages/checkout/src/environment.ts)). Checkout is off unless the settings for one mode are complete and valid: order pages then say that orders are paused and the endpoints answer `503 ordering_paused`. The rest of the site is not affected.

| Setting                                          | Used in   | Behaviour                                                                                                                 |
| ------------------------------------------------ | --------- | ------------------------------------------------------------------------------------------------------------------------- |
| `ARTHAVEDA_CHECKOUT`                             | Both      | `off` (default), `simulated` or `appwrite`. Any other value means off.                                                    |
| `ARTHAVEDA_DATA_KEY_V1`, `_V2`                   | Appwrite  | Encrypts personal data. 32 random bytes, base64. **If lost, the data can never be read again.** The newest version writes |
| `ARTHAVEDA_LOOKUP_KEY`                           | Appwrite  | Keyed digests of numbers and birth details. 32 random bytes, base64                                                       |
| `ARTHAVEDA_GUEST_SECRET`                         | Appwrite  | Cookies, access tokens and limits. 32 random bytes, base64. Changing it closes every guest's order page. Orders stay      |
| `ARTHAVEDA_CHECKOUT_ORIGIN`                      | Appwrite  | The exact `https://` origin that may send orders, without a trailing slash. Not secret                                    |
| `ARTHAVEDA_ADMIN_SIM_SEED`, `_STATE` (see above) | Simulated | Shared with the simulated admin area. Made-up keys are derived from the seed, so no real key is needed                    |

No two keys may be the same. `APPWRITE_SITE_API_ENDPOINT`, `APPWRITE_SITE_PROJECT_ID` and the `x-appwrite-key` header are used as in the admin area. Simulated mode has the same refusals. **None of these keys exist yet**: the owner creates them before any hosted use.

## Phase 06 account variables

Read from the process environment only, never from `.env.local` ([loader](../packages/accounts/src/environment.ts)). Customer sign-in is off unless every setting for one mode is complete and valid: `/sign-in` and `/account` then say that sign-in is not available, the endpoints answer `503 unavailable`, and the address for WhatsApp answers 404. Guest orders are not affected.

| Setting                                                        | Used in   | Behaviour                                                                                                              |
| -------------------------------------------------------------- | --------- | ---------------------------------------------------------------------------------------------------------------------- |
| `ARTHAVEDA_ACCOUNTS`                                           | Both      | `off` (default), `simulated` or `appwrite`. Any other value means off                                                  |
| The five checkout keys and the origin (see above)              | Appwrite  | Needed too, also while ordering is off                                                                                 |
| `ARTHAVEDA_ACCOUNT_SECRET`                                     | Appwrite  | 32 random bytes, base64. Changing it signs every customer out and ends remembered browsers and **every recovery code** |
| `ARTHAVEDA_WHATSAPP_APP_SECRET`                                | Appwrite  | From Meta. Proves that a message call is genuine                                                                       |
| `ARTHAVEDA_WHATSAPP_VERIFY_TOKEN`                              | Appwrite  | Made up by the owner, 32 or more letters and digits. Used once when Meta sets up the address                           |
| `ARTHAVEDA_WHATSAPP_PHONE_NUMBER_ID`, `_ACCOUNT_ID`, `_NUMBER` | Appwrite  | From Meta. Not secret. Calls for any other number are dropped                                                          |
| `ARTHAVEDA_ADMIN_SIM_SEED`, `_STATE` (see above)               | Simulated | Made-up keys and WhatsApp settings are derived from the seed                                                           |

No WhatsApp access token is needed, because nothing is sent. **None of these settings exist yet.**

## Phase 07 calculation variables

Read by the report Function only ([loader](../functions/report-engine/src/environment.ts)). The website never reads them.

| Setting                                         | Behaviour                                                                                                                                                                                                                                |
| ----------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ARTHAVEDA_ASTROLOGY`                           | `off` (default) or `simulated`. Any other value stops the Function. There is no value for live use                                                                                                                                       |
| `ARTHAVEDA_DATA_KEY_V1`, `ARTHAVEDA_LOOKUP_KEY` | Needed for `simulated`, to open the birth details of an order, and to encrypt and find saved answers. They must be the same two values as for checkout, or every order is held as `details_unreadable`. They must differ from each other |
| `ASTROLOGY_API_KEY`                             | Read only by the operator's live test (`scripts/astrology-live-check.ts`, and `astrology-live-more.ts`, which has not run), which needs the owner's separate approval for each run. The product and the Functions never read it          |

## Phase 10 AI keys

`GEMINI_API_KEY` and `GROQ_API_KEY` are read only by the operator's command `scripts/ai-writing.ts --live`, which needs a look at both accounts before it sends anything. The website and the Functions never read them. `GEMINI_MODEL` and `GEMINI_FALLBACK_MODEL` in `.env.local` are not used: the models stand in code and in `content/writing/settings.json`. Both accounts must stay without billing.

## Phase 15 local processing

The admin simulator sets `ARTHAVEDA_SIM_WORKERS=1` and preloads `scripts/simulated-workers.ts` for synthetic checkout. The flag selects draft bilingual notices and a synthetic priced offer. No hosted configuration or new secrets are needed. Keep the preload and the fixture flag out of deployed processes. Hosted profile reuse remains disabled.
