import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  analyticRound,
  compileModel,
  enumerateAll,
  equals,
  exactStatistics,
  toFractionString,
} from "../src/index.js";
import { assertValidConfig } from "@lucky-garage/domain";
import { model } from "./helpers.js";
import { toyConfigJson, toyModel } from "./toy.js";

describe("analyticRound (Wald's identity over the feature chain)", () => {
  it("equals the exhaustive enumeration exactly on the toy model", () => {
    const exact = exactStatistics(
      toyModel,
      enumerateAll(toyModel, "base"),
      enumerateAll(toyModel, "free"),
    );
    const a = analyticRound(toyModel);
    expect(equals(a.rtp, exact.round.rtp)).toBe(true);
    expect(equals(a.rtpBase, exact.round.rtpBase)).toBe(true);
    expect(equals(a.rtpFeature, exact.round.rtpFeature)).toBe(true);
    expect(equals(a.triggerProbability, exact.base.triggerProbability)).toBe(true);
    expect(equals(a.expectedFreeSpinsPerTrigger, exact.round.expectedFreeSpinsPerTrigger)).toBe(
      true,
    );
  });

  it("equals the committed exact report for the canonical configuration", () => {
    const report = JSON.parse(
      readFileSync(
        join(import.meta.dirname, "../../../docs/reports/lucky-garage.canonical-v1.json"),
        "utf8",
      ),
    ) as { round: { rtp: { exact: string } } };
    expect(toFractionString(analyticRound(model).rtp)).toBe(report.round.rtp.exact);
  });

  it("handles a configuration whose base game cannot trigger the feature", () => {
    const json = toyConfigJson() as { reelSets: { base: string[][] } };
    json.reelSets.base = json.reelSets.base.map((strip) =>
      strip.map((id) => (id === "scatter" ? "nut" : id)),
    );
    const a = analyticRound(compileModel(assertValidConfig(json)));
    expect(a.triggerProbability.num).toBe(0n);
    expect(a.rtpFeature.num).toBe(0n);
    expect(a.expectedFreeSpinsPerTrigger.num).toBe(0n);
  });

  it("is fast enough to run on every edit", () => {
    const t = performance.now();
    analyticRound(model);
    expect(performance.now() - t).toBeLessThan(2000);
  });
});
