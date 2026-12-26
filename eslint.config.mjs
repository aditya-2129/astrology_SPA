import { defineConfig, globalIgnores } from "eslint/config";
import next from "eslint-config-next/core-web-vitals";
import ts from "eslint-config-next/typescript";

export default defineConfig([
  globalIgnores([
    "**/.next/**",
    "**/next-env.d.ts",
    "coverage/**",
    "test-results/**",
    "playwright-report/**",
    "tests/private/**",
    "**/private-test-data/**",
    "**/provider-responses/**",
    "**/generated/**",
    "**/dist/**",
    "packages/places/src/data/**",
  ]),
  ...next,
  ...ts,
  { settings: { next: { rootDir: "apps/web/" } } },
  {
    // Links between customer pages load the page anew on purpose: the server decides each time what
    // this browser may see, and nothing about a person is fetched before someone asks for it.
    files: ["apps/web/src/**"],
    ignores: ["apps/web/src/**/admin/**"],
    rules: { "@next/next/no-html-link-for-pages": "off" },
  },
]);
