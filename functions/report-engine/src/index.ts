import { createSimulatedSender } from "@arthaveda/astrology";
import { createFieldCipher, createLogger, defaultClock, defaultIdSource } from "@arthaveda/core";
import { DATABASE_ID } from "@arthaveda/database";
import {
  createAppwriteExecutionClient,
  createAppwriteRowStoreFromConfig,
} from "@arthaveda/database/appwrite";
import { validateReportEnvironment } from "./environment.ts";
import { handleReportRequest, REPORT_FUNCTION_ID, type FunctionRequest } from "./handler.ts";

/** Belongs to nobody. Reading a customer's birth profile is Phase 08. */
const MADE_UP_BIRTH = {
  year: 1990,
  month: 5,
  day: 10,
  hour: 19,
  minute: 55,
  latitude: 19.07,
  longitude: 72.88,
  timezone: 5.5,
};

export interface AppwriteFunctionContext {
  readonly req: FunctionRequest;
  readonly res: {
    json(body: unknown, status?: number): unknown;
  };
  readonly log: (message: string) => void;
}

export async function runReportEngine(context: AppwriteFunctionContext) {
  const logger = createLogger(context.log);
  let env;
  try {
    env = validateReportEnvironment(process.env);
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
    const response = await handleReportRequest(context.req, {
      store,
      clock: defaultClock,
      idSource: defaultIdSource,
      logger,
      ...(env.calculation
        ? {
            calculation: {
              sender: createSimulatedSender(),
              keys: {
                cipher: createFieldCipher(env.calculation.dataKeys),
                lookupKey: env.calculation.lookupKey,
              },
              birthFor: () => MADE_UP_BIRTH,
            },
          }
        : {}),
      wakeDeliveryEngine: () =>
        execClient.wake({ functionId: "delivery-engine", action: "drain", limit: 1 }),
      scheduleRetry: (scheduledAt) =>
        execClient.wake({
          functionId: REPORT_FUNCTION_ID,
          action: "drain",
          limit: 1,
          scheduledAt,
        }),
    });
    return context.res.json(response.body, response.status);
  }

  const response = await handleReportRequest(context.req, {
    store: null,
    clock: defaultClock,
    idSource: defaultIdSource,
    logger,
  });
  return context.res.json(response.body, response.status);
}

export default runReportEngine;
export { handleReportRequest, type ReportHandlerDeps } from "./handler.ts";
export { validateReportEnvironment } from "./environment.ts";
