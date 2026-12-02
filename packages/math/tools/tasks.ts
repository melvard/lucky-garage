import type { GameMode } from "@lucky-garage/domain";
import type { MonteCarloAccumulator } from "../src/index.js";

export type Task =
  | { kind: "enumerate"; id: number; mode: GameMode; start: number; end: number }
  | { kind: "simulate"; id: number; seed: number; rounds: number };

export type TaskResult =
  | { kind: "enumerate"; id: number; mode: GameMode; combinations: number; counts: Float64Array[] }
  | { kind: "simulate"; id: number; accumulator: MonteCarloAccumulator };

/** Runs tasks on a fixed pool of worker threads; resolves results in task order. */
export async function runPool(
  workerUrl: URL,
  config: unknown,
  tasks: readonly Task[],
  size: number,
  onProgress?: (done: number, total: number) => void,
): Promise<TaskResult[]> {
  const { Worker } = await import("node:worker_threads");
  const results = new Array<TaskResult>(tasks.length);
  let next = 0;
  let done = 0;
  const workers = Array.from(
    { length: Math.min(size, tasks.length) },
    () => new Worker(workerUrl, { workerData: { config } }),
  );
  try {
    await Promise.all(
      workers.map(
        (worker) =>
          new Promise<void>((resolve, reject) => {
            const feed = (): void => {
              const task = tasks[next];
              if (task === undefined) {
                resolve();
                return;
              }
              next += 1;
              worker.postMessage(task);
            };
            worker.on("message", (result: TaskResult) => {
              results[result.id] = result;
              done += 1;
              onProgress?.(done, tasks.length);
              feed();
            });
            worker.on("error", reject);
            feed();
          }),
      ),
    );
  } finally {
    await Promise.all(workers.map((w) => w.terminate()));
  }
  return results;
}
