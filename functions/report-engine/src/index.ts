import { createLogger, defaultClock, defaultIdSource } from "@arthaveda/core";
import { validateReportEnvironment } from "./environment.ts";
import { handleReportRequest, type FunctionRequest } from "./handler.ts";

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
    const key = context.req.headers?.["x-appwrite-key"];
    if (!key) {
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
    return context.res.json(
      {
        ok: false,
        requestId: `req_${defaultIdSource.randomHex(8)}`,
        counts: { claimed: 0, succeeded: 0, retried: 0, held: 0, failed: 0 },
        code: "gate_refused",
      },
      500,
    );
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
export { handleReportRequest } from "./handler.ts";
export { validateReportEnvironment } from "./environment.ts";
