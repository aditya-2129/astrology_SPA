import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";

type Environment = Record<string, string | undefined>;

export function validateEnvironment(input: Environment) {
  const mode = input.ARTHAVEDA_MODE ?? "synthetic";
  if (mode !== "synthetic") throw new Error("ARTHAVEDA_MODE must be synthetic");
  return { mode, liveServices: false } as const;
}

export function loadEnvironment(file: string, env: Environment) {
  let local: Environment = {};
  try {
    local = parseEnv(readFileSync(file, "utf8"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
      throw new Error("Cannot load root environment file");
    }
  }
  // Never populate process.env or forward the entire file to Next.
  return validateEnvironment({ ARTHAVEDA_MODE: env.ARTHAVEDA_MODE ?? local.ARTHAVEDA_MODE });
}
