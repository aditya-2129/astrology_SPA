import { Client, ExecutionMethod, Functions } from "node-appwrite";
import { roundUpToNextMinuteIso } from "@arthaveda/core";
import { mapAppwriteError } from "./errors.ts";

export { roundUpToNextMinuteIso };

export interface ExecutionClient {
  wake(input: {
    readonly functionId: string;
    readonly action: "drain" | "sweep";
    readonly limit?: number;
    readonly scheduledAt?: string;
  }): Promise<void>;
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
