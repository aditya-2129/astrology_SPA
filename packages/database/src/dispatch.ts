import { channel } from "node:diagnostics_channel";
import type { Logger } from "@arthaveda/core";
import type { RowStore } from "./store/port.ts";

export interface ReportDispatch {
  readonly store: RowStore;
  readonly mode: "simulated" | "appwrite";
  readonly wakeReports?: (() => Promise<void>) | undefined;
  readonly logger: Logger;
}

// A missed hint is recovered by the scheduled sweep. The transaction already succeeded.
export async function notifyReports(runtime: ReportDispatch): Promise<void> {
  if (runtime.mode === "simulated" && !runtime.wakeReports) {
    channel("arthaveda:report").publish(runtime.store);
    return;
  }
  if (!runtime.wakeReports) return;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      runtime.wakeReports(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("Dispatch timeout")), 1500);
      }),
    ]);
  } catch {
    runtime.logger.write({
      time: new Date().toISOString(),
      level: "warn",
      event: "wake.failed",
      code: "wake_failed",
    });
  } finally {
    clearTimeout(timer);
  }
}
