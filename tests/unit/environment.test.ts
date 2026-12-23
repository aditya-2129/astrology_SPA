import { expect, it } from "vitest";
import { validateEnvironment } from "../../apps/web/environment";

it("defaults to synthetic with no credentials", () => {
  expect(validateEnvironment({})).toEqual({ mode: "synthetic", liveServices: false });
});
it.each(["live", "", "synthetic "])("rejects invalid mode %j", (mode) => {
  expect(() => validateEnvironment({ ARTHAVEDA_MODE: mode })).toThrow(
    /^ARTHAVEDA_MODE must be synthetic$/,
  );
});
it("does not expose extra settings or honour legacy switches", () => {
  expect(
    validateEnvironment({ MOCK_ASTRO_API: "false", APPWRITE_API_KEY: "fixture-only" }),
  ).toEqual({ mode: "synthetic", liveServices: false });
});
