/**
 * Golden test for the laboratory, the M8 criterion: its exact figures equal the
 * committed M2 report (docs/reports/lucky-garage.canonical-v1.json) exactly.
 *
 * It enumerates the whole canonical configuration, so it is CPU-heavy (about
 * 30 s alone on a laptop, several minutes under coverage on a shared CI runner).
 * `pnpm test` runs it; CI runs it on its own in the "Exact mathematical report"
 * job (`pnpm test:golden`) and leaves it out of the coverage run.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { canonicalConfigJson } from "@lucky-garage/domain";
import type { ConfigSnapshot, ConfigVersionSummary } from "@lucky-garage/domain";
import { toNumber } from "@lucky-garage/math";
import { describe, expect, it } from "vitest";
import { LabModel, inProcessWorker } from "../src/index.js";
import type { LabService } from "../src/index.js";

const reportPath = join(
  import.meta.dirname,
  "../../../docs/reports/lucky-garage.canonical-v1.json",
);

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
