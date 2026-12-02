import type { GameMode } from "@lucky-garage/domain";
import type {
  AnalyticRound,
  ExactStatistics,
  WinHistogram,
  FeatureDistribution,
  MonteCarloAccumulator,
  RtpBreakdown,
  SpinClass,
} from "@lucky-garage/math";

/**
 * Messages between the laboratory and its workers. Each worker receives the
 * configuration once (`init`), then tasks. Enumeration results carry typed
 * arrays that are transferred, not copied. Rationals (bigint) and Maps are
 * structured-cloneable.
 */
export type LabTask =
  | {
      readonly kind: "enumerate";
      readonly id: number;
      readonly mode: GameMode;
      readonly start: number;
      readonly end: number;
    }
  | {
      readonly kind: "simulate";
      readonly id: number;
      readonly seed: number;
      readonly rounds: number;
    }
  | { readonly kind: "analytic"; readonly id: number }
  | {
      readonly kind: "finalize";
      readonly id: number;
      readonly base: WinHistogram;
      readonly free: WinHistogram;
    };

export interface AnalyticResult {
  readonly round: AnalyticRound;
  readonly breakdown: RtpBreakdown;
  readonly classes: readonly SpinClass[];
  /** Feature length distribution per initial award. */
  readonly features: readonly {
    readonly award: number;
    readonly distribution: FeatureDistribution;
  }[];
}

export type LabResult =
  | {
      readonly kind: "enumerate";
      readonly id: number;
      readonly mode: GameMode;
      readonly combinations: number;
      readonly counts: Float64Array[];
    }
  | { readonly kind: "simulate"; readonly id: number; readonly accumulator: MonteCarloAccumulator }
  | { readonly kind: "analytic"; readonly id: number; readonly result: AnalyticResult }
  | { readonly kind: "finalize"; readonly id: number; readonly stats: ExactStatistics };

export type ToWorker =
  | { readonly type: "init"; readonly config: unknown }
  | { readonly type: "task"; readonly task: LabTask };

export type FromWorker =
  | { readonly type: "ready" }
  | { readonly type: "result"; readonly result: LabResult }
  | { readonly type: "error"; readonly id: number | null; readonly message: string };
