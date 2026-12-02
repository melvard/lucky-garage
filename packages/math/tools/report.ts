/**
 * Exact mathematical report for a game configuration.
 *
 *   pnpm math:report            compute and write docs/reports/<id>-v<version>.{json,md}
 *   pnpm test:exact             recompute and fail if the committed JSON differs
 *
 * Options: --config <path.json> (default: canonical), --rounds <n> (Monte Carlo,
 * default 100,000,000), --workers <n> (default: CPU count), --check.
 *
 * Steps:
 *   1. exhaustive enumeration of the base and free reel sets (worker threads);
 *   2. analytical expectation, which must equal the enumerated expectation exactly;
 *   3. exact round statistics (free spins via the Markov chain);
 *   4. Monte Carlo with fixed seeds, which must contain the exact RTP in its 99.9% interval.
 *
 * The output contains no timestamps or machine-dependent values, so a re-run
 * on any machine reproduces it byte for byte.
 */
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { availableParallelism } from "node:os";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { canonicalConfigJson, validateConfig } from "@lucky-garage/domain";
import {
  analyticExpectation,
  compileModel,
  describeRational,
  emptyAccumulator,
  equals,
  exactStatistics,
  mergeAccumulators,
  rational,
  summarize,
  toFractionString,
  toNumber,
  zScore,
} from "../src/index.js";
import type {
  ExactStatistics,
  GameModeHistogram,
  Model,
  MonteCarloSummary,
  WinHistogram,
} from "./types.js";
import { runPool } from "./tasks.js";
import type { Task } from "./tasks.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const { values: args } = parseArgs({
  options: {
    config: { type: "string" },
    rounds: { type: "string", default: "100000000" },
    workers: { type: "string", default: String(availableParallelism()) },
    check: { type: "boolean", default: false },
  },
});

const MC_CHUNKS = 40;
const MC_Z_LIMIT = 3.29; // two-sided 99.9%

const log = (message: string): void => {
  process.stderr.write(`${message}\n`);
};

async function main(): Promise<void> {
  const configJson: unknown = args.config
    ? JSON.parse(readFileSync(args.config, "utf8"))
    : canonicalConfigJson();
  const validation = validateConfig(configJson);
  if (!validation.ok) {
    throw new Error(
      `Invalid configuration:\n${validation.issues.map((i) => `  ${i.code}: ${i.message}`).join("\n")}`,
    );
  }
  const config = validation.config;
  const model = compileModel(config);
  const workers = Math.max(1, Number(args.workers));
  const rounds = Number(args.rounds);
  const workerUrl = new URL("./worker.ts", import.meta.url);

  // 1. Exhaustive enumeration.
  const started = performance.now();
  const tasks: Task[] = [];
  for (const mode of ["base", "free"] as const) {
    const length = model.strips[mode][0]?.length ?? 0;
    for (let s = 0; s < length; s += 1)
      tasks.push({ kind: "enumerate", id: tasks.length, mode, start: s, end: s + 1 });
  }
  const mcPerChunk = Math.ceil(rounds / MC_CHUNKS);
  for (let c = 0; c < MC_CHUNKS; c += 1) {
    tasks.push({ kind: "simulate", id: tasks.length, seed: 1000 + c, rounds: mcPerChunk });
  }
  log(`Running ${tasks.length} tasks on ${workers} worker threads…`);
  const results = await runPool(workerUrl, configJson, tasks, workers, (done, total) => {
    if (done % 10 === 0 || done === total) log(`  ${done}/${total}`);
  });
  log(`Done in ${((performance.now() - started) / 1000).toFixed(1)} s.`);

  const histograms: GameModeHistogram = { base: null, free: null };
  let acc = emptyAccumulator();
  for (const r of results) {
    if (r.kind === "enumerate") {
      const h = histograms[r.mode];
      if (h === null) {
        histograms[r.mode] = {
          mode: r.mode,
          maxWin: (r.counts[0]?.length ?? 1) - 1,
          counts: r.counts,
          combinations: r.combinations,
        };
      } else {
        h.counts.forEach((bucket, k) => {
          const other = r.counts[k] as Float64Array;
          for (let w = 0; w < bucket.length; w += 1) bucket[w] = (bucket[w] ?? 0) + (other[w] ?? 0);
        });
        h.combinations += r.combinations;
      }
    } else {
      acc = mergeAccumulators(acc, r.accumulator);
    }
  }
  if (histograms.base === null || histograms.free === null)
    throw new Error("Enumeration incomplete");

  // 2–3. Exact statistics and analytic cross-check.
  const stats = exactStatistics(model, histograms.base, histograms.free);
  const analyticBase = analyticExpectation(model, "base");
  const analyticFree = analyticExpectation(model, "free");
  const baseAgrees = equals(analyticBase.spin, stats.base.expectedWin);
  const freeAgrees = equals(analyticFree.spin, stats.free.expectedSpinWin);
  if (!baseAgrees || !freeAgrees) {
    throw new Error(
      `Analytic and enumerated expectations differ: base ${toFractionString(analyticBase.spin)} vs ${toFractionString(stats.base.expectedWin)}, free ${toFractionString(analyticFree.spin)} vs ${toFractionString(stats.free.expectedSpinWin)}`,
    );
  }

  // 4. Monte Carlo.
  const mc = summarize(acc, model.lineCount);
  const z = zScore(mc, toNumber(stats.round.rtp));
  const zBase = (mc.rtpBase - toNumber(stats.round.rtpBase)) / mc.standardErrorBase;

  const report = buildReport(config, configJson, model, stats, histograms.base, mc, z, zBase);
  const fileBase = join(root, "docs/reports", `${config.id}-v${config.version}`);
  const json = `${JSON.stringify(report, null, 2)}\n`;

  if (args.check) {
    const committed = readFileSync(`${fileBase}.json`, "utf8");
    if (committed !== json) {
      log(`✗ ${relative(root, fileBase)}.json is out of date. Run: pnpm math:report`);
      process.exitCode = 1;
      return;
    }
    log(`✓ ${relative(root, fileBase)}.json matches a fresh computation.`);
  } else {
    mkdirSync(dirname(fileBase), { recursive: true });
    writeFileSync(`${fileBase}.json`, json);
    writeFileSync(`${fileBase}.md`, renderMarkdown(report));
    log(`Wrote ${relative(root, fileBase)}.{json,md}`);
  }
  log(
    `RTP ${(toNumber(stats.round.rtp) * 100).toFixed(4)}% · hit ${(toNumber(stats.round.hitFrequency) * 100).toFixed(2)}% · σ ${stats.round.standardDeviation.toFixed(3)} · MC z = ${z.toFixed(2)} (base ${zBase.toFixed(2)})`,
  );
  if (Math.abs(z) > MC_Z_LIMIT || Math.abs(zBase) > MC_Z_LIMIT) {
    log(
      `✗ Monte Carlo estimate is outside the 99.9% interval of the exact RTP (|z| > ${MC_Z_LIMIT}).`,
    );
    process.exitCode = 1;
  }
}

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

function buildReport(
  config: { id: string; version: number; title: string },
  configJson: unknown,
  model: Model,
  stats: ExactStatistics,
  base: WinHistogram,
  mc: MonteCarloSummary,
  z: number,
  zBase: number,
) {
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
      sha256: createHash("sha256").update(JSON.stringify(configJson)).digest("hex"),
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
    monteCarlo: {
      rounds: mc.rounds,
      seeds: `${MC_CHUNKS} streams, Xoshiro128** seeds 1000–${1000 + MC_CHUNKS - 1}`,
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
    },
  };
}

type Report = ReturnType<typeof buildReport>;

const pct = (x: number, digits = 4): string => `${(x * 100).toFixed(digits)}%`;

function renderMarkdown(r: Report): string {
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
    `- Monte Carlo: ${r.monteCarlo.rounds.toLocaleString("en-US")} rounds (${r.monteCarlo.seeds})`,
    `  - RTP ${pct(r.monteCarlo.rtp)} ± ${pct(1.96 * r.monteCarlo.standardError)} (95%); exact value z = ${r.monteCarlo.zScoreOfExactRtp} → ${r.monteCarlo.exactWithin999 ? "inside" : "OUTSIDE"} the 99.9% interval`,
    `  - Base game RTP ${pct(r.monteCarlo.rtpBase)} ± ${pct(1.96 * r.monteCarlo.standardErrorBase)} (95%); exact value z = ${r.monteCarlo.zScoreOfExactBaseRtp}`,
    `  - Hit frequency ${pct(r.monteCarlo.hitFrequency, 2)} (95% Wilson ${pct(r.monteCarlo.hitFrequencyCi95[0] ?? 0, 2)}–${pct(r.monteCarlo.hitFrequencyCi95[1] ?? 0, 2)})`,
    `  - σ ${r.monteCarlo.standardDeviation.toFixed(3)}, average free spins ${r.monteCarlo.averageFreeSpins.toFixed(3)}, largest observed round ${r.monteCarlo.maxWinMultiple} × bet`,
    "",
  ];
  return lines.join("\n");
}

main().catch((error: unknown) => {
  log(error instanceof Error ? (error.stack ?? error.message) : String(error));
  process.exitCode = 1;
});
