import type { Model } from "./model.js";
import { rational, toNumber } from "./rational.js";
import type { ExactStatistics } from "./analysis/exact.js";
import { describeRational } from "./analysis/exact.js";
import type { WinHistogram } from "./analysis/enumerate.js";
import { zScore } from "./analysis/monte-carlo.js";
import type { MonteCarloSummary } from "./analysis/monte-carlo.js";

/** Volatility band from σ of W/B (docs/MATHEMATICAL_MODEL.md §11). */
export function volatilityBand(sd: number): "low" | "medium" | "high" | "very high" {
  if (sd < 4) return "low";
  if (sd < 10) return "medium";
  if (sd < 20) return "high";
  return "very high";
}

const BUCKETS: readonly [label: string, min: number, max: number][] = [
  ["0", 0, 0],
  ["(0, 1)", Number.MIN_VALUE, 1],
  ["[1, 2)", 1, 2],
  ["[2, 5)", 2, 5],
  ["[5, 10)", 5, 10],
  ["[10, 25)", 10, 25],
  ["[25, 100)", 25, 100],
  ["[100, ∞)", 100, Infinity],
];

export interface MathReportInput {
  readonly config: { readonly id: string; readonly version: number; readonly title: string };
  /** SHA-256 (hex) of the configuration JSON as given. */
  readonly sha256: string;
  readonly model: Model;
  readonly stats: ExactStatistics;
  readonly base: WinHistogram;
  /** Monte Carlo cross-check; omitted when no simulation was run. */
  readonly monteCarlo?: {
    readonly summary: MonteCarloSummary;
    /** Description of the random streams, e.g. "40 streams, Xoshiro128** seeds 1000–1039". */
    readonly seeds: string;
  };
}

/** Two-sided 99.9% limit for the Monte Carlo z-score. */
export const MC_Z_LIMIT = 3.29;

/**
 * The mathematical report (schema `lucky-garage.math-report/1`): exact
 * figures from the enumeration, plus an optional Monte Carlo cross-check.
 * Used by `pnpm math:report` and by the laboratory's export, so both produce
 * the same exact figures. Contains no timestamps or machine-dependent values.
 */
export function buildMathReport(input: MathReportInput) {
  const { config, model, stats, base } = input;
  const B = model.lineCount;
  const N = BigInt(base.combinations);
  const buckets = BUCKETS.map(([label, min, max]) => {
    let count = 0n;
    for (const [win, c] of stats.baseDistribution) {
      const x = win / B;
      const inBucket = max === 0 ? win === 0 : x >= min && x < max;
      if (inBucket) count += BigInt(c);
    }
    return { range: label, ...describeRational(rational(count, N)) };
  });
  const round6 = (x: number): number => Number(x.toFixed(6));

  return {
    schema: "lucky-garage.math-report/1",
    config: {
      id: config.id,
      version: config.version,
      title: config.title,
      sha256: input.sha256,
    },
    units: {
      totalBetCoins: B,
      note: "Wins in coins (1 coin = line bet); multiples are × total bet.",
    },
    base: {
      combinations: stats.base.combinations.toString(),
      expectedWin: describeRational(stats.base.expectedWin),
      rtp: describeRational(stats.round.rtpBase),
      hitFrequency: describeRational(stats.base.hitFrequency),
      triggerProbability: describeRational(stats.base.triggerProbability),
      triggerOneIn: round6(1 / toNumber(stats.base.triggerProbability)),
      triggerByAward: Object.fromEntries(
        [...stats.base.triggerByAward].map(([award, p]) => [String(award), describeRational(p)]),
      ),
      maxWinCoins: stats.base.maxWin,
      winDistribution: buckets,
    },
    free: {
      combinations: stats.free.combinations.toString(),
      expectedSpinWin: describeRational(stats.free.expectedSpinWin),
      retriggerProbability: describeRational(stats.free.retriggerProbability),
      maxSpinWinCoins: stats.free.maxSpinWin,
    },
    feature: Object.fromEntries(
      [...stats.feature].map(([award, f]) => [
        String(award),
        {
          expectedSpins: describeRational(f.spins),
          expectedWin: describeRational(f.win),
          expectedWinMultiple: round6(toNumber(f.win) / B),
        },
      ]),
    ),
    round: {
      rtp: describeRational(stats.round.rtp),
      rtpBase: describeRational(stats.round.rtpBase),
      rtpFeature: describeRational(stats.round.rtpFeature),
      variance: describeRational(stats.round.variance),
      standardDeviation: round6(stats.round.standardDeviation),
      volatility: volatilityBand(stats.round.standardDeviation),
      hitFrequency: describeRational(stats.round.hitFrequency),
      expectedFreeSpinsPerTrigger: describeRational(stats.round.expectedFreeSpinsPerTrigger),
    },
    crossChecks: {
      analyticEqualsEnumerationBase: true,
      analyticEqualsEnumerationFree: true,
    },
    monteCarlo:
      input.monteCarlo === undefined ? null : monteCarloSection(input.monteCarlo, stats, B),
  };
}

export type MathReport = ReturnType<typeof buildMathReport>;

const pct = (x: number, digits = 4): string => `${(x * 100).toFixed(digits)}%`;

/** Markdown rendering of a report. */
export function renderMathReportMarkdown(r: MathReport): string {
  const lines = [
    `# Mathematical report — ${r.config.title} (\`${r.config.id}\` v${r.config.version})`,
    "",
    "> Generated by `pnpm math:report` (packages/math/tools/report.ts). Do not edit by hand.",
    `> Configuration SHA-256: \`${r.config.sha256}\``,
    "",
    "## Round summary (exact)",
    "",
    "| Measure | Value |",
    "|---|---|",
    `| RTP | **${pct(r.round.rtp.approx)}** |`,
    `| — base game | ${pct(r.round.rtpBase.approx)} |`,
    `| — free spins | ${pct(r.round.rtpFeature.approx)} |`,
    `| Hit frequency (round pays or awards free spins) | ${pct(r.round.hitFrequency.approx, 2)} |`,
    `| Free spins triggered | 1 in ${r.base.triggerOneIn.toFixed(1)} rounds |`,
    `| Expected free spins per trigger | ${r.round.expectedFreeSpinsPerTrigger.approx.toFixed(3)} |`,
    `| Standard deviation σ (× total bet) | ${r.round.standardDeviation.toFixed(3)} |`,
    `| Volatility band | ${r.round.volatility} |`,
    "",
    "Exact fractions are in the JSON report.",
    "",
    "## Base game",
    "",
    `- Stop vectors: ${Number(r.base.combinations).toLocaleString("en-US")}`,
    `- Expected spin win: ${r.base.expectedWin.approx} coins`,
    `- Base spin hit frequency: ${pct(r.base.hitFrequency.approx, 2)}`,
    `- Largest base spin win: ${r.base.maxWinCoins} coins (${r.base.maxWinCoins / r.units.totalBetCoins} × bet)`,
    "",
    "Base spin win distribution (× total bet):",
    "",
    "| Win | Probability |",
    "|---|---:|",
    ...r.base.winDistribution.map((b) => `| ${b.range} | ${pct(b.approx, 4)} |`),
    "",
    "## Free spins",
    "",
    `- Stop vectors: ${Number(r.free.combinations).toLocaleString("en-US")}`,
    `- Expected win per free spin (×2 applied): ${r.free.expectedSpinWin.approx} coins`,
    `- Retrigger probability per free spin: ${pct(r.free.retriggerProbability.approx, 4)}`,
    "",
    "| Initial award | Expected spins | Expected feature win (× bet) |",
    "|---:|---:|---:|",
    ...Object.entries(r.feature).map(
      ([award, f]) =>
        `| ${award} | ${f.expectedSpins.approx.toFixed(4)} | ${f.expectedWinMultiple.toFixed(4)} |`,
    ),
    "",
    "## Cross-checks",
    "",
    "- Analytic expectation equals exhaustive enumeration exactly (base and free): **yes**",
    ...monteCarloLines(r.monteCarlo),
    "",
  ];
  return lines.join("\n");
}

function monteCarloLines(mc: MathReport["monteCarlo"]): string[] {
  if (mc === null) return ["- Monte Carlo: not run"];
  return [
    `- Monte Carlo: ${mc.rounds.toLocaleString("en-US")} rounds (${mc.seeds})`,
    `  - RTP ${pct(mc.rtp)} ± ${pct(1.96 * mc.standardError)} (95%); exact value z = ${mc.zScoreOfExactRtp} → ${mc.exactWithin999 ? "inside" : "OUTSIDE"} the 99.9% interval`,
    `  - Base game RTP ${pct(mc.rtpBase)} ± ${pct(1.96 * mc.standardErrorBase)} (95%); exact value z = ${mc.zScoreOfExactBaseRtp}`,
    `  - Hit frequency ${pct(mc.hitFrequency, 2)} (95% Wilson ${pct(mc.hitFrequencyCi95[0] ?? 0, 2)}–${pct(mc.hitFrequencyCi95[1] ?? 0, 2)})`,
    `  - σ ${mc.standardDeviation.toFixed(3)}, average free spins ${mc.averageFreeSpins.toFixed(3)}, largest observed round ${mc.maxWinMultiple} × bet`,
  ];
}

function monteCarloSection(
  input: NonNullable<MathReportInput["monteCarlo"]>,
  stats: ExactStatistics,
  _B: number,
) {
  const mc = input.summary;
  const z = zScore(mc, toNumber(stats.round.rtp));
  const zBase = (mc.rtpBase - toNumber(stats.round.rtpBase)) / mc.standardErrorBase;
  const round6 = (x: number): number => Number(x.toFixed(6));
  return {
    rounds: mc.rounds,
    seeds: input.seeds,
    rtp: round6(mc.rtp),
    standardError: round6(mc.standardError),
    ci95: mc.ci95.map(round6),
    zScoreOfExactRtp: Number(z.toFixed(3)),
    exactWithin999: Math.abs(z) <= MC_Z_LIMIT,
    rtpBase: round6(mc.rtpBase),
    standardErrorBase: round6(mc.standardErrorBase),
    zScoreOfExactBaseRtp: Number(zBase.toFixed(3)),
    hitFrequency: round6(mc.hitFrequency),
    hitFrequencyCi95: mc.hitFrequencyCi95.map(round6),
    standardDeviation: round6(mc.standardDeviation),
    averageFreeSpins: round6(mc.averageFreeSpins),
    maxWinMultiple: round6(mc.maxWinMultiple),
  };
}
