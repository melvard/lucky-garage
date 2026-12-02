import { validateConfig } from "@lucky-garage/domain";
import {
  Xoshiro128StarStar,
  analyticFreeSpinClasses,
  analyticRound,
  buildTables,
  compileModel,
  emptyHistogram,
  enumerateRange,
  exactStatistics,
  featureDistribution,
  rtpBreakdown,
  simulateRounds,
} from "@lucky-garage/math";
import type { MonteCarloTables } from "@lucky-garage/math";
import type { LabResult, LabTask } from "./protocol.js";

/**
 * The work a laboratory worker does, as a plain function so it runs the same
 * in a Web Worker and in-process in tests. Pure math: no DOM.
 */
export function createLabHandler(config: unknown): (task: LabTask) => {
  result: LabResult;
  transfer: ArrayBuffer[];
} {
  const validation = validateConfig(config);
  if (!validation.ok) throw new Error("Laboratory received an invalid configuration");
  const model = compileModel(validation.config);
  let tables: MonteCarloTables | null = null;
  const fast = (): MonteCarloTables =>
    (tables ??= { base: buildTables(model, "base"), free: buildTables(model, "free") });

  return (task) => {
    switch (task.kind) {
      case "enumerate": {
        const t = fast()[task.mode];
        const h = enumerateRange(t, task.start, task.end, emptyHistogram(t));
        return {
          result: {
            kind: "enumerate",
            id: task.id,
            mode: task.mode,
            combinations: h.combinations,
            counts: h.counts,
          },
          transfer: h.counts.map((c) => c.buffer as ArrayBuffer),
        };
      }
      case "simulate": {
        const accumulator = simulateRounds(
          model,
          fast(),
          Xoshiro128StarStar.fromSeed(task.seed),
          task.rounds,
        );
        return { result: { kind: "simulate", id: task.id, accumulator }, transfer: [] };
      }
      case "finalize": {
        const stats = exactStatistics(model, task.base, task.free);
        return { result: { kind: "finalize", id: task.id, stats }, transfer: [] };
      }
      case "analytic": {
        const round = analyticRound(model);
        const classes = analyticFreeSpinClasses(model);
        const awards = [
          ...new Set(
            Object.values(model.freeSpins.awards).filter(
              (a): a is number => typeof a === "number" && a > 0,
            ),
          ),
        ].sort((a, b) => a - b);
        return {
          result: {
            kind: "analytic",
            id: task.id,
            result: {
              round,
              breakdown: rtpBreakdown(model),
              classes,
              features: awards.map((award) => ({
                award,
                distribution: featureDistribution(classes, model.freeSpins.maxRetriggers, award),
              })),
            },
          },
          transfer: [],
        };
      }
    }
  };
}
