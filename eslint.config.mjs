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
]);
