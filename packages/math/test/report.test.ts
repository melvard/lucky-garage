/**
 * Guards the committed exact report (docs/reports). The full recomputation
 * takes ~40 s and runs as `pnpm test:exact`; these checks are instant:
 *   - the report was generated from the current configuration (SHA-256);
 *   - its base and free expectations equal the analytical expectation exactly;
 *   - its headline figures meet the design targets.
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { canonicalConfigJson } from "@lucky-garage/domain";
import { describe, expect, it } from "vitest";
import { analyticExpectation, toFractionString } from "../src/index.js";
import { model } from "./helpers.js";

interface Exact {
  exact: string;
  approx: number;
}
interface Report {
  config: { sha256: string; id: string; version: number };
  base: { expectedWin: Exact; combinations: string };
  free: { expectedSpinWin: Exact };
  round: { rtp: Exact; hitFrequency: Exact; standardDeviation: number; volatility: string };
  monteCarlo: { exactWithin999: boolean };
}

const report = JSON.parse(
  readFileSync(
    join(import.meta.dirname, "../../../docs/reports/lucky-garage.canonical-v1.json"),
    "utf8",
  ),
) as Report;

describe("committed exact report", () => {
  it("was generated from the current canonical configuration", () => {
    const sha = createHash("sha256").update(JSON.stringify(canonicalConfigJson())).digest("hex");
    expect(report.config.sha256, "configuration changed: run `pnpm math:report`").toBe(sha);
  });

  it("matches the analytical expectations exactly", () => {
    expect(report.base.expectedWin.exact).toBe(
      toFractionString(analyticExpectation(model, "base").spin),
    );
    expect(report.free.expectedSpinWin.exact).toBe(
      toFractionString(analyticExpectation(model, "free").spin),
    );
    expect(report.base.combinations).toBe("60466176");
  });

  it("meets the design targets", () => {
    expect(report.round.rtp.approx).toBeGreaterThan(0.955);
    expect(report.round.rtp.approx).toBeLessThan(0.965);
    expect(report.round.hitFrequency.approx).toBeGreaterThanOrEqual(0.28);
    expect(report.round.hitFrequency.approx).toBeLessThanOrEqual(0.32);
    expect(report.round.volatility).toBe("medium");
    expect(report.monteCarlo.exactWithin999).toBe(true);
  });
});
