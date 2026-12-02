/**
 * Worker thread for the math report tool. Receives the configuration once
 * (workerData), then answers enumeration and simulation tasks. Results are
 * transferred back without copying.
 */
import { parentPort, workerData } from "node:worker_threads";
import { validateConfig } from "@lucky-garage/domain";
import {
  Xoshiro128StarStar,
  buildTables,
  compileModel,
  emptyHistogram,
  enumerateRange,
  monteCarloTables,
  simulateRounds,
} from "../src/index.js";
import type { Task, TaskResult } from "./tasks.js";

const validation = validateConfig((workerData as { config: unknown }).config);
if (!validation.ok) throw new Error("Worker received an invalid configuration");
const model = compileModel(validation.config);
const tables = { base: buildTables(model, "base"), free: buildTables(model, "free") };
const mcTables = monteCarloTables(model);

parentPort?.on("message", (task: Task) => {
  let result: TaskResult;
  if (task.kind === "enumerate") {
    const t = tables[task.mode];
    const h = enumerateRange(t, task.start, task.end, emptyHistogram(t));
    result = {
      kind: "enumerate",
      id: task.id,
      mode: task.mode,
      combinations: h.combinations,
      counts: h.counts,
    };
    parentPort?.postMessage(
      result,
      h.counts.map((c) => c.buffer as ArrayBuffer),
    );
  } else {
    const acc = simulateRounds(
      model,
      mcTables,
      Xoshiro128StarStar.fromSeed(task.seed),
      task.rounds,
    );
    result = { kind: "simulate", id: task.id, accumulator: acc };
    parentPort?.postMessage(result);
  }
});
