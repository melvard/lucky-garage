import type { ValidatedConfig } from "@lucky-garage/domain";
import type { StudioReport } from "./report.js";

/** Runs report requests on one worker; returns a `computeReport` function and a disposer. */
export function workerReporter(worker: Worker): {
  computeReport: (config: ValidatedConfig) => Promise<StudioReport>;
  dispose: () => void;
} {
  let next = 0;
  const pending = new Map<
    number,
    { resolve: (r: StudioReport) => void; reject: (e: Error) => void }
  >();
  const onMessage = (
    event: MessageEvent<{ id: number; report?: StudioReport; error?: string }>,
  ): void => {
    const { id, report, error } = event.data;
    const entry = pending.get(id);
    if (entry === undefined) return;
    pending.delete(id);
    if (report !== undefined) entry.resolve(report);
    else entry.reject(new Error(error ?? "Report failed"));
  };
  worker.addEventListener("message", onMessage);
  return {
    computeReport: (config) =>
      new Promise((resolve, reject) => {
        const id = ++next;
        pending.set(id, { resolve, reject });
        worker.postMessage({ id, config });
      }),
    dispose: () => {
      worker.removeEventListener("message", onMessage);
      worker.terminate();
      for (const entry of pending.values()) entry.reject(new Error("Studio closed"));
      pending.clear();
    },
  };
}

/** Starts the report worker (bundled by Vite from this module's URL). */
export function createReportWorker(): Worker {
  return new Worker(new URL("./report-worker.ts", import.meta.url), {
    type: "module",
    name: "studio-report",
  });
}
