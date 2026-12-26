import { existsSync } from "node:fs";
import { join } from "node:path";
import { createSimulatedSender } from "@arthaveda/astrology";
import { createFieldCipher, createLogger, defaultClock, defaultIdSource } from "@arthaveda/core";
import { DATABASE_ID } from "@arthaveda/database";
import { SOURCE_PLACE, createPdfMaker, type PdfPlace } from "@arthaveda/pdf";
import {
  createAppwriteExecutionClient,
  createAppwriteFileStoreFromConfig,
  createAppwriteRowStoreFromConfig,
} from "@arthaveda/database/appwrite";
import { validateReportEnvironment } from "./environment.ts";
import { handleReportRequest, REPORT_FUNCTION_ID, type FunctionRequest } from "./handler.ts";

export interface AppwriteFunctionContext {
  readonly req: FunctionRequest;
  readonly res: {
    json(body: unknown, status?: number): unknown;
  };
  readonly log: (message: string) => void;
}

/** In the package the program and its files lie beside this file. */
const pdfPlace = (): PdfPlace => {
  const assets = join(import.meta.dirname, "pdf");
  return existsSync(assets) ? { assets, program: join(assets, "program.mjs") } : SOURCE_PLACE;
};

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
      pdf: {
        maker: createPdfMaker(pdfPlace()),
        files: createAppwriteFileStoreFromConfig({
          endpoint: env.endpoint!,
          projectId: env.projectId!,
          apiKey,
        }),
      },
      ...(env.calculation
        ? {
            calculation: {
              sender: createSimulatedSender(),
              keys: {
                cipher: createFieldCipher(env.calculation.dataKeys),
                lookupKey: env.calculation.lookupKey,
              },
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
