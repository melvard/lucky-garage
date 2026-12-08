/**
 * @packageDocumentation
 * Pure mathematical engine of the educational slot model. No DOM, no clock, no
 * ambient randomness: every outcome is a function of a validated configuration
 * and the values drawn from an injected `Rng`. See docs/MATHEMATICAL_MODEL.md.
 */
export { KIND_REGULAR, KIND_SCATTER, KIND_WILD, compileModel, totalBetCoins } from "./model.js";
export type { CompiledPayline, Model } from "./model.js";
export {
  gridFromIds,
  gridToIds,
  normalizeStop,
  stripWindow,
  symbolIdAt,
  windowAt,
} from "./window.js";
export type { Grid } from "./window.js";
export { evaluateLine, evaluateLines } from "./lines.js";
export type { LineWin, Position } from "./lines.js";
export {
  evaluateGrid,
  evaluateScatter,
  evaluateSpin,
  multiplierFor,
  wildPositions,
} from "./spin.js";
export type { ScatterResult, SpinEvaluation, SpinResult } from "./spin.js";
export { FeatureStateError, applyFreeSpin, startFreeSpins } from "./feature.js";
export type { FreeSpinStep, FreeSpinsPhase, FreeSpinsState, RetriggerOutcome } from "./feature.js";
export { drawStops, playRound } from "./round.js";
export type { FreeSpinRecord, RoundOutcome } from "./round.js";
export { SequenceRng, Xoshiro128StarStar, splitMix32, uniformInt } from "./rng.js";
export type { Rng, RngState } from "./rng.js";
export {
  ONE_R,
  ZERO_R,
  add,
  compare,
  div,
  equals,
  mul,
  rational,
  sub,
  sum,
  toFractionString,
  toNumber,
} from "./rational.js";
export type { Rational } from "./rational.js";
export {
  combinationCount,
  stopProbability,
  stopVectorProbability,
  symbolCounts,
  symbolProbability,
} from "./probability.js";
export * from "./analysis/index.js";
export { MC_Z_LIMIT, buildMathReport, renderMathReportMarkdown, volatilityBand } from "./report.js";
export type { MathReport, MathReportInput } from "./report.js";
