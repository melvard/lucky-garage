/**
 * @packageDocumentation
 * Exact and statistical analysis of the model (docs/MATHEMATICAL_MODEL.md §11).
 */
export { buildTables, evaluateFast, lineWinOf, maxSpinWin } from "./tables.js";
export type { FastTables } from "./tables.js";
export {
  classMoments,
  emptyHistogram,
  enumerateAll,
  enumerateRange,
  mergeHistograms,
  winDistribution,
  winningCombinations,
} from "./enumerate.js";
export type { ClassMoments, WinHistogram } from "./enumerate.js";
export { analyticExpectation } from "./analytic.js";
export type { AnalyticExpectation } from "./analytic.js";
export { featureMoments } from "./feature-chain.js";
export type { FeatureMoments, SpinClass } from "./feature-chain.js";
export { describeRational, exactStatistics, freeSpinClasses } from "./exact.js";
export type { ExactStatistics } from "./exact.js";
export {
  emptyAccumulator,
  mergeAccumulators,
  monteCarloTables,
  simulateRounds,
  summarize,
  wilson,
  zScore,
} from "./monte-carlo.js";
export type { MonteCarloAccumulator, MonteCarloSummary, MonteCarloTables } from "./monte-carlo.js";
export { analyticRound } from "./analytic-round.js";
export type { AnalyticRound } from "./analytic-round.js";
