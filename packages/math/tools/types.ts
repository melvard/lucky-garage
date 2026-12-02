import type { WinHistogram } from "../src/index.js";

export type { ExactStatistics, Model, MonteCarloSummary, WinHistogram } from "../src/index.js";

/** Histograms being assembled from worker results. */
export interface GameModeHistogram {
  base: WinHistogram | null;
  free: WinHistogram | null;
}
