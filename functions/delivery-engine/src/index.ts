import { createFieldCipher, createLogger, defaultClock, defaultIdSource } from "@arthaveda/core";
import { DATABASE_ID } from "@arthaveda/database";
import {
  createAppwriteExecutionClient,
  createAppwriteFileStoreFromConfig,
  createAppwriteRowStoreFromConfig,
} from "@arthaveda/database/appwrite";
import { validateDeliveryEnvironment } from "./environment.ts";
import { DELIVERY_FUNCTION_ID, handleDeliveryRequest, type FunctionRequest } from "./handler.ts";

export interface AppwriteFunctionContext {
  readonly req: FunctionRequest;
  readonly res: {
    json(body: unknown, status?: number): unknown;
  };
  readonly log: (message: string) => void;
}

export async function runDeliveryEngine(context: AppwriteFunctionContext) {
  const logger = createLogger(context.log);
  let env;
  try {
    env = validateDeliveryEnvironment(process.env);
  } catch {
    return context.res.json(
      {
        ok: false,
        requestId: `req_${defaultIdSource.randomHex(8)}`,
        counts: { claimed: 0, succeeded: 0, retried: 0, held: 0, failed: 0 },
        code: "invalid_env",
      },
      500,
    );
  }

  if (env.dataTarget === "appwrite") {
    const apiKey = context.req.headers?.["x-appwrite-key"];
    if (!apiKey) {
      return context.res.json(
        {
          ok: false,
          requestId: `req_${defaultIdSource.randomHex(8)}`,
          counts: { claimed: 0, succeeded: 0, retried: 0, held: 0, failed: 0 },
          code: "invalid_env",
        },
        500,
      );
    }
    const store = createAppwriteRowStoreFromConfig({
      endpoint: env.endpoint!,
      projectId: env.projectId!,
      apiKey,
      databaseId: DATABASE_ID,
    });
    const execClient = createAppwriteExecutionClient({
      endpoint: env.endpoint!,
      projectId: env.projectId!,
      apiKey,
    });
    const response = await handleDeliveryRequest(context.req, {
      store,
      clock: defaultClock,
      idSource: defaultIdSource,
      logger,
      files: createAppwriteFileStoreFromConfig({
        endpoint: env.endpoint!,
        projectId: env.projectId!,
        apiKey,
      }),
      ...(env.keys
        ? {
            keys: {
              cipher: createFieldCipher(env.keys.dataKeys),
              lookupKey: env.keys.lookupKey,
            },
          }
        : {}),
      wakeReportEngine: () =>
        execClient.wake({ functionId: "report-engine", action: "drain", limit: 10 }),
      scheduleRetry: (scheduledAt) =>
        execClient.wake({
          functionId: DELIVERY_FUNCTION_ID,
          action: "drain",
          limit: 1,
          scheduledAt,
        }),
    });
    return context.res.json(response.body, response.status);
  }

  const response = await handleDeliveryRequest(context.req, {
    store: null,
    clock: defaultClock,
    idSource: defaultIdSource,
    logger,
  });
  return context.res.json(response.body, response.status);
}

export default runDeliveryEngine;
export { handleDeliveryRequest } from "./handler.ts";
export { validateDeliveryEnvironment } from "./environment.ts";
