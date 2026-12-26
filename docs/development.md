# Local development

Use the private npm workspaces declared in the root `package.json` (`apps/web`, `packages/core`, `packages/database`, `packages/admin`, `packages/checkout`, `packages/accounts`, `packages/astrology`, `packages/interpretation`, `packages/writing`, `packages/places`, `infrastructure/appwrite`, `functions/report-engine`, `functions/delivery-engine`) and commit only the root `package-lock.json`. The verified Windows toolchain is Node 24.15.0 with npm 11.12.1. Supported ranges are in the root `package.json`. Follow the [setup steps](../README.md) after checkout. Installation needs public package and browser downloads.

- Run `npm.cmd run dev` from the root. Both development and production bind to 127.0.0.1. Set PORT to change the default port 3000.
- Stop the development process before `npm.cmd run build`. Use `npm.cmd run start` to inspect the resulting production build.
- Run [checks](testing.md) sequentially. Type generation and builds share Next output.
- Install web-only packages with `npm.cmd install -w @arthaveda/web --save-exact <package>`. Keep repository tooling at the root. Review the lockfile and peer ranges.

Strict compiler options live in tsconfig.base.json. The web project maps `@/*` to src. The root TypeScript project checks test and runner configuration. Leave generated next-env.d.ts, .next and compiler caches ignored.

Tailwind v4 uses PostCSS. components.json configures shadcn/ui aliases and Lucide icons. The cn helper merges classes. Lucide gives the icons. The fonts are Noto Sans and Noto Serif, served by us: `apps/web/src/fonts/fonts.css` names each file and the letters it is for. Three small files there are made by `python scripts/build-web-fonts.py` (needs fontTools). Keep the licences [Noto Sans](../apps/web/public/licenses/noto-sans.txt) and [Noto Serif](../apps/web/public/licenses/noto-serif.txt) in sync on upgrades. The site serves them at `/licenses/`.

**Look of the website.** Colours, sizes and spacing stand only in `apps/web/src/app/globals.css`. Shared parts are in `apps/web/src/components/ui`, and `http://127.0.0.1:3000/design` shows all of them while developing. The page is missing in the built app. **Words of the customer pages** stand only in `apps/web/src/text/en.ts` and `hi.ts`. A missing Hindi text stops the type check. A new sentence in English needs its Hindi in the same change. What an admin may change later is limited by `apps/web/src/lib/brand.ts` ([plan](phase-13/implementation-plan.md#7-what-an-admin-may-change-later)).

Run `npm.cmd run config:demo` to publish, change and roll back a setting on an in-memory store. `npm.cmd run infra:apply:mock`, `infra:seed:mock` and `infra:seed-config:mock` build a mock state file under dist/. Configuration workflows are library calls in `@arthaveda/database`. See [the Phase 03 design](phase-03/design.md).

**Public pages.** Their words are data, not code. The first drafts stand in `content/site/pages.en.json` and `pages.hi.json`, and the local simulator publishes them as a test. `node scripts/admin-sim-dev.ts` shows them at `/` and `/hi`, and the screens to change them at `/admin/pages`, `/admin/products` and `/admin/releases`. What a page may contain is described once, in `packages/core/src/site/pages.ts`: the check and the editor both follow it. After a change of the report texts, run `node scripts/make-samples.ts` and look at the pictures.

To try the order form with made-up details, run `node scripts/admin-sim-dev.ts` and open `/order/syn-dhan-yog`. Orders live in the server's memory and are gone when it stops. `node scripts/retention-preview.ts` shows what the clean-up would do to a local state file, and changes it only with `--apply`.

To see the rules and texts, run the same server, sign in to the admin area and open `/admin/content`. The first set waits there as "checked by AI", and decisions are gone when the server stops. `node scripts/trace-statements.ts --birth R1` prints the statements of a made-up birth with their rule, verse and findings. It reads only local files.
