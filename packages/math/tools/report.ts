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
  MC_Z_LIMIT,
  analyticExpectation,
  buildMathReport,
  renderMathReportMarkdown,
  compileModel,
  emptyAccumulator,
  equals,
  exactStatistics,
  mergeAccumulators,
  summarize,
  toFractionString,
  toNumber,
  zScore,
} from "../src/index.js";
import type { GameModeHistogram } from "./types.js";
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

  const report = buildMathReport({
    config,
    sha256: createHash("sha256").update(JSON.stringify(configJson)).digest("hex"),
    model,
    stats,
    base: histograms.base,
    monteCarlo: {
      summary: mc,
      seeds: `${MC_CHUNKS} streams, Xoshiro128** seeds 1000–${1000 + MC_CHUNKS - 1}`,
    },
  });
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
    writeFileSync(`${fileBase}.md`, renderMathReportMarkdown(report));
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

main().catch((error: unknown) => {
  log(error instanceof Error ? (error.stack ?? error.message) : String(error));
  process.exitCode = 1;
});
