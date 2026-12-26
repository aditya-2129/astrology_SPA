/** Loaded by the local Node runner only. Subscribe in the process that owns the simulator. */
import { channel } from "node:diagnostics_channel";
import { createLogger, defaultClock } from "@arthaveda/core";
import { simulatedPersonalKeys, type SimulatedState } from "@arthaveda/database";
import { handleReportRequest } from "@arthaveda/report-engine";
import { handleDeliveryRequest } from "@arthaveda/delivery-engine";
import { createSimulatedSender } from "@arthaveda/astrology";
import { createPdfMaker, SOURCE_PLACE } from "@arthaveda/pdf";

const logger = createLogger();
const request = (action: string) => ({
  method: "POST",
  body: JSON.stringify({ version: 1, action, limit: 10 }),
});

export function localWorkers({ store, files, seed }: SimulatedState) {
  const keys = simulatedPersonalKeys(seed);
  const common = { store, files, keys, clock: defaultClock, logger };
  let queue = Promise.resolve();
  function schedule(task: () => Promise<unknown>, at?: string) {
    const run = () => {
      queue = queue
        .then(async () => {
          await task();
        })
        .catch(() => {
          console.error("Local worker failed");
        });
    };
    if (at) setTimeout(run, Math.max(0, Date.parse(at) - Date.now())).unref();
    else setImmediate(run);
    return Promise.resolve();
  }
  const report = (): Promise<unknown> =>
    handleReportRequest(request("drain"), {
      ...common,
      calculation: { keys, sender: createSimulatedSender(), sleep: async () => undefined },
      pdf: { files, maker: createPdfMaker(SOURCE_PLACE) },
      scheduleRetry: (at) => schedule(report, at),
      wakeDeliveryEngine: () => schedule(() => delivery("drain")),
    });
  const delivery = (action: string): Promise<unknown> =>
    handleDeliveryRequest(request(action), {
      ...common,
      wakeReportEngine: () => schedule(report),
      scheduleRetry: (at) => schedule(() => delivery("drain"), at),
    });
  setInterval(() => schedule(() => delivery("sweep")), 3600000).unref();
  return () => schedule(report);
}

if (process.env.ARTHAVEDA_CHECKOUT === "simulated") {
  const workers = new WeakMap<object, () => Promise<void>>();
  channel("arthaveda:report").subscribe((store) => {
    const state = Reflect.get(globalThis, Symbol.for("arthaveda-simulated-state")) as
      SimulatedState | undefined;
    if (!state || state.store !== store) return;
    const run = workers.get(state.store) ?? localWorkers(state);
    workers.set(state.store, run);
    void run();
  });
}
