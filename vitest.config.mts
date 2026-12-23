import { defineConfig } from "vitest/config";

export default defineConfig({
  envDir: false,
  test: {
    include: ["tests/{unit,integration}/**/*.test.ts"],
    setupFiles: ["./tests/offline.ts"],
    fileParallelism: false,
  },
});
