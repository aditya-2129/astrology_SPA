import { Client, ExecutionMethod, Functions } from "node-appwrite";
import { mapAppwriteError } from "./errors.ts";

export interface ExecutionClient {
  wake(input: {
    readonly functionId: string;
    readonly action: "drain" | "sweep";
    readonly limit?: number;
    readonly scheduledAt?: string;
  }): Promise<void>;
}

/**
 * Rounds an ISO timestamp up to the next whole minute (Appwrite scheduledAt precision).
 */
export function roundUpToNextMinuteIso(iso: string): string {
  const ms = Date.parse(iso);
  const minuteMs = 60_000;
  const rounded = Math.ceil(ms / minuteMs) * minuteMs;
  const safe = rounded === ms ? ms + minuteMs : rounded;
  return new Date(safe).toISOString();
}

export function createAppwriteExecutionClient(config: {
  readonly endpoint: string;
  readonly projectId: string;
  readonly apiKey: string;
}): ExecutionClient {
  const client = new Client()
    .setEndpoint(config.endpoint)
    .setProject(config.projectId)
    .setKey(config.apiKey);
  const functions = new Functions(client);

  return {
    async wake(input): Promise<void> {
      try {
        await functions.createExecution({
          functionId: input.functionId,
          body: JSON.stringify({
            version: 1,
            action: input.action,
            limit: input.limit ?? 1,
          }),
          async: true,
          method: ExecutionMethod.POST,
          ...(input.scheduledAt ? { scheduledAt: input.scheduledAt } : {}),
        });
      } catch (err) {
        throw mapAppwriteError(err, "before_commit");
      }
    },
  };
}
