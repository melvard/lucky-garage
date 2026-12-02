/**
 * Laboratory engine: worker pool (in-process workers here), exact run,
 * Monte Carlo convergence, cancellation and report export. The golden test
 * checks the M8 criterion: the laboratory's exact figures equal the committed
 * M2 report (docs/reports/lucky-garage.canonical-v1.json) exactly.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { CANONICAL_CONFIG, canonicalConfigJson } from "@lucky-garage/domain";
import type { ConfigSnapshot, ConfigVersionSummary, GameConfig } from "@lucky-garage/domain";
import {
  ROUND_WIN_BUCKETS,
  Xoshiro128StarStar,
  compileModel,
  emptyAccumulator,
  enumerateAll,
  equals,
  exactStatistics,
  mergeAccumulators,
  monteCarloTables,
  simulateRounds,
  toNumber,
} from "@lucky-garage/math";
import { describe, expect, it } from "vitest";
import {
  ConvergenceTracker,
  LabModel,
  MC_STREAMS,
  inProcessWorker,
  monteCarloTasks,
  runPool,
} from "../src/index.js";
import type { LabService } from "../src/index.js";

const reportPath = join(
  import.meta.dirname,
  "../../../docs/reports/lucky-garage.canonical-v1.json",
);

/** A small valid configuration (short strips) so exhaustive runs take milliseconds. */
function toyConfig(): GameConfig {
  const c = structuredClone(CANONICAL_CONFIG) as GameConfig;
  const rotate = <T>(xs: T[], k: number) => [...xs.slice(k), ...xs.slice(0, k)];
  const base = [
    "car",
    "plug",
    "nut",
    "wild",
    "tyre",
    "scatter",
    "gear",
    "oilcan",
    "wrench",
    "toolbox",
  ];
  const free = [
    "car",
    "wild",
    "piston",
    "scatter",
    "gear",
    "wild",
    "plug",
    "nut",
    "toolbox",
    "oilcan",
  ];
  c.id = "lucky-garage.toy";
  c.reelSets = {
    base: [0, 3, 7, 2, 5].map((k) => rotate(base, k)) as GameConfig["reelSets"]["base"],
    free: [0, 4, 1, 6, 3].map((k) => rotate(free, k)) as GameConfig["reelSets"]["free"],
  };
  return c;
}

function service(config: unknown): LabService {
  const summary: ConfigVersionSummary = {
    hash: "f".repeat(64),
    id: "x",
    version: 1,
    title: "x",
    savedAt: 0,
    source: "bundled",
    warnings: [],
  };
  const snapshot = { summary, config } as unknown as ConfigSnapshot;
  return {
    configList: () => Promise.resolve({ versions: [summary], activeHash: summary.hash }),
    configGet: () => Promise.resolve(snapshot),
  };
}

async function lab(config: unknown, poolSize = 3) {
  const model = new LabModel({ service: service(config), createWorker: inProcessWorker, poolSize });
  await model.load();
  for (let i = 0; i < 200 && model.state.analytic.status === "running"; i += 1)
    await new Promise((r) => setTimeout(r, 5));
  return model;
}

describe("worker pool", () => {
  it("runs every task once and reports results", async () => {
    const tasks = monteCarloTasks(4000);
    const seen: number[] = [];
    const run = runPool({
      createWorker: inProcessWorker,
      size: 4,
      config: toyConfig(),
      tasks,
      onResult: (r) => seen.push(r.id),
    });
    await run.done;
    expect(seen.sort((a, b) => a - b)).toEqual(tasks.map((t) => t.id));
  });

  it("rejects on cancel and on worker errors", async () => {
    const run = runPool({
      createWorker: inProcessWorker,
      size: 2,
      config: toyConfig(),
      tasks: monteCarloTasks(400_000),
      onResult: () => undefined,
    });
    run.cancel();
    await expect(run.done).rejects.toMatchObject({ name: "LabCancelled" });
    const bad = runPool({
      createWorker: inProcessWorker,
      size: 1,
      config: { nope: true },
      tasks: monteCarloTasks(1000),
      onResult: () => undefined,
    });
    await expect(bad.done).rejects.toThrow("invalid configuration");
  });
});

describe("laboratory model (toy configuration)", () => {
  it("runs the analytic pass automatically", async () => {
    const m = await lab(toyConfig());
    const a = m.state.analytic;
    expect(a.status).toBe("done");
    expect(a.result && equals(a.result.breakdown.rtp, a.result.round.rtp)).toBe(true);
    expect(a.result?.features.length).toBeGreaterThan(0);
    m.dispose();
  });

  it("exact run equals direct enumeration", async () => {
    const config = toyConfig();
    const m = await lab(config);
    await m.runExact();
    const e = m.state.exact;
    expect(e.status).toBe("done");
    expect(e.done).toBe(e.total);
    const model = compileModel(config as never);
    const direct = exactStatistics(model, enumerateAll(model, "base"), enumerateAll(model, "free"));
    expect(e.stats && equals(e.stats.round.rtp, direct.round.rtp)).toBe(true);
    expect(e.stats && equals(e.stats.round.variance, direct.round.variance)).toBe(true);
    expect(e.stats && equals(e.stats.round.hitFrequency, direct.round.hitFrequency)).toBe(true);
    m.dispose();
  });

  it("Monte Carlo converges deterministically and equals the seeded streams", async () => {
    const config = toyConfig();
    const a = await lab(config, 4);
    await a.runMonteCarlo(40_000);
    const b = await lab(config, 2);
    await b.runMonteCarlo(40_000);
    const s = a.state.monteCarlo;
    expect(s.status).toBe("done");
    expect(s.points).toHaveLength(MC_STREAMS);
    expect(s.points.map((p) => p.rounds)).toEqual(s.points.map((_, i) => (i + 1) * 1000));
    // Same seeds, different pool sizes and completion orders: identical curve.
    expect(b.state.monteCarlo.points).toEqual(s.points);
    // Equals the streams computed directly.
    const model = compileModel(config as never);
    const t = monteCarloTables(model);
    let acc = emptyAccumulator();
    for (let c = 0; c < MC_STREAMS; c += 1)
      acc = mergeAccumulators(
        acc,
        simulateRounds(model, t, Xoshiro128StarStar.fromSeed(1000 + c), 1000),
      );
    expect(s.accumulator).toEqual(acc);
    expect(s.accumulator?.winBuckets).toHaveLength(ROUND_WIN_BUCKETS.length);
    for (const p of s.points) expect(p.lo).toBeLessThanOrEqual(p.rtp);
    a.dispose();
    b.dispose();
  }, 30_000); // CPU-bound: about 2 s alone, slower while the whole suite runs in parallel

  it("cancels runs, and selecting a version cancels everything", async () => {
    const m = await lab(toyConfig());
    const running = m.runMonteCarlo(4_000_000);
    await new Promise((r) => setTimeout(r, 20));
    m.cancel("monteCarlo");
    await running;
    expect(m.state.monteCarlo.status).toBe("cancelled");
    const exact = m.runExact();
    await m.select(m.state.activeHash);
    await exact;
    expect(m.state.exact.status).toBe("idle");
    m.dispose();
  });

  it("exports a report only after the exact run; Monte Carlo is included when done", async () => {
    const m = await lab(toyConfig());
    expect(await m.report()).toBeNull();
    await m.runExact();
    const without = await m.report();
    expect(without?.report.monteCarlo).toBeNull();
    expect(without?.markdown).toContain("Monte Carlo: not run");
    await m.runMonteCarlo(40_000);
    const full = await m.report();
    expect(full?.report.monteCarlo?.rounds).toBe(40_000);
    expect(full?.json.endsWith("\n")).toBe(true);
    expect(m.zScore()).not.toBeNull();
    m.dispose();
  }, 30_000);
});

describe("golden: laboratory exact figures equal the committed M2 report", () => {
  it("matches every exact section of docs/reports/lucky-garage.canonical-v1.json", async () => {
    const committed = JSON.parse(readFileSync(reportPath, "utf8")) as Record<string, unknown>;
    const m = await lab(canonicalConfigJson(), 4);
    await m.runExact();
    expect(m.state.exact.status).toBe("done");
    const out = await m.report();
    expect(out).not.toBeNull();
    const report = JSON.parse(out?.json ?? "{}") as Record<string, unknown>;
    for (const key of [
      "schema",
      "config",
      "units",
      "base",
      "free",
      "feature",
      "round",
      "crossChecks",
    ]) {
      expect(report[key], key).toEqual(committed[key]);
    }
    expect(toNumber(m.state.exact.stats?.round.rtp ?? { num: 0n, den: 1n })).toBeCloseTo(
      0.961684,
      6,
    );
    m.dispose();
  }, 300_000);
});

describe("convergence tracker", () => {
  it("waits for streams in order", () => {
    const model = compileModel(toyConfig() as never);
    const t = monteCarloTables(model);
    const tracker = new ConvergenceTracker(model.lineCount);
    const acc = (seed: number) => simulateRounds(model, t, Xoshiro128StarStar.fromSeed(seed), 500);
    expect(tracker.add({ kind: "simulate", id: 1, accumulator: acc(1001) })).toBe(false);
    expect(tracker.points).toHaveLength(0);
    expect(tracker.add({ kind: "simulate", id: 0, accumulator: acc(1000) })).toBe(true);
    expect(tracker.points.map((p) => p.rounds)).toEqual([500, 1000]);
  });
});
