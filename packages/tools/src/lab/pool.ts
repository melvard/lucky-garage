import { createLabHandler } from "./handler.js";
import type { FromWorker, LabResult, LabTask, ToWorker } from "./protocol.js";

/**
 * A fixed-size pool of laboratory workers for one run. Workers are created
 * for the run and terminated when it ends or is cancelled, so cancelling is
 * immediate and leaves nothing behind. Results arrive in completion order;
 * callers that need a deterministic order (convergence) reorder by task id.
 *
 * All heavy work happens in the workers; the page only dispatches tasks and
 * merges results, which keeps the UI responsive during long runs.
 */

/** The part of `Worker` the pool uses (lets tests substitute an in-process worker). */
export interface LabWorker {
  postMessage(message: ToWorker): void;
  addEventListener(type: "message", listener: (event: MessageEvent<FromWorker>) => void): void;
  removeEventListener(type: "message", listener: (event: MessageEvent<FromWorker>) => void): void;
  terminate(): void;
}

export class LabCancelled extends Error {
  constructor() {
    super("Cancelled");
    this.name = "LabCancelled";
  }
}

export interface PoolRun {
  /** Resolves when every task has a result; rejects on error or cancel. */
  readonly done: Promise<void>;
  cancel(): void;
}

export function runPool(options: {
  readonly createWorker: () => LabWorker;
  readonly size: number;
  readonly config: unknown;
  readonly tasks: readonly LabTask[];
  readonly onResult: (result: LabResult) => void;
}): PoolRun {
  const { tasks } = options;
  const size = Math.max(1, Math.min(options.size, tasks.length));
  const workers: LabWorker[] = [];
  let next = 0;
  let completed = 0;
  let finished = false;
  let cancel: () => void = () => undefined;

  const done = new Promise<void>((resolve, reject) => {
    const stop = (): void => {
      finished = true;
      for (const w of workers) w.terminate();
    };
    cancel = () => {
      if (finished) return;
      stop();
      reject(new LabCancelled());
    };
    if (tasks.length === 0) {
      finished = true;
      resolve();
      return;
    }
    for (let i = 0; i < size; i += 1) {
      const worker = options.createWorker();
      workers.push(worker);
      const feed = (): void => {
        const task = tasks[next];
        if (task === undefined) return;
        next += 1;
        worker.postMessage({ type: "task", task });
      };
      worker.addEventListener("message", (event) => {
        if (finished) return;
        const message = event.data;
        if (message.type === "ready") {
          feed();
        } else if (message.type === "error") {
          stop();
          reject(new Error(message.message));
        } else {
          completed += 1;
          options.onResult(message.result);
          if (completed === tasks.length) {
            stop();
            resolve();
          } else {
            feed();
          }
        }
      });
      worker.postMessage({ type: "init", config: options.config });
    }
  });
  return {
    done,
    cancel: () => {
      cancel();
    },
  };
}

/**
 * A worker that runs the handler on the page's thread, one task per
 * macrotask. For tests and environments without Web Workers.
 */
export function inProcessWorker(): LabWorker {
  const listeners = new Set<(event: MessageEvent<FromWorker>) => void>();
  let handle: ReturnType<typeof createLabHandler> | null = null;
  let terminated = false;
  const emit = (data: FromWorker): void => {
    setTimeout(() => {
      if (terminated) return;
      for (const l of listeners) l({ data } as MessageEvent<FromWorker>);
    }, 0);
  };
  return {
    postMessage: (message) => {
      setTimeout(() => {
        if (terminated) return;
        try {
          if (message.type === "init") {
            handle = createLabHandler(message.config);
            emit({ type: "ready" });
          } else if (handle !== null) {
            emit({ type: "result", result: handle(message.task).result });
          }
        } catch (error) {
          emit({
            type: "error",
            id: null,
            message: error instanceof Error ? error.message : String(error),
          });
        }
      }, 0);
    },
    addEventListener: (_type, listener) => {
      listeners.add(listener);
    },
    removeEventListener: (_type, listener) => {
      listeners.delete(listener);
    },
    terminate: () => {
      terminated = true;
      listeners.clear();
    },
  };
}

/** Starts a laboratory Web Worker (bundled by Vite from this module's URL). */
export function createLabWorker(): Worker {
  return new Worker(new URL("./lab-worker.ts", import.meta.url), { type: "module", name: "lab" });
}

/** Pool size: leave one core for the page and the game's service worker; at most 8. */
export function defaultPoolSize(): number {
  const cores = typeof navigator === "undefined" ? 2 : navigator.hardwareConcurrency || 2;
  return Math.max(1, Math.min(8, cores - 1));
}
