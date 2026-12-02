import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  CANONICAL_CONFIG,
  assertValidConfig,
  canonicalConfigJson,
  minCircularGap,
  validateConfig,
} from "../src/index.js";
import type { SymbolId, ValidationIssue } from "../src/index.js";

/** A mutable deep copy of the canonical JSON to break in each test. */
type Json = any; // eslint-disable-line @typescript-eslint/no-explicit-any -- deliberately malformed configs
const fresh = (): Json => canonicalConfigJson() as Json;

function issuesOf(input: unknown): ValidationIssue[] {
  return [...validateConfig(input).issues];
}
const codes = (input: unknown): string[] => issuesOf(input).map((i) => i.code);

describe("canonical configuration", () => {
  it("is valid with no errors and no warnings", () => {
    const result = validateConfig(canonicalConfigJson());
    expect(result.issues).toEqual([]);
    expect(result.ok).toBe(true);
  });

  it("is exported already validated", () => {
    expect(CANONICAL_CONFIG.id).toBe("lucky-garage.canonical");
    expect(CANONICAL_CONFIG.paylines).toHaveLength(20);
  });

  it("returns an independent copy for restore-default", () => {
    const a = fresh();
    a.title = "changed";
    expect((canonicalConfigJson() as Json).title).toBe("Lucky Garage");
  });
});

describe("structural (schema) validation", () => {
  it.each([
    ["missing field", (c: Json) => delete c.paytable],
    ["unknown field", (c: Json) => (c.extra = 1)],
    ["wrong reel count", (c: Json) => (c.grid.reels = 6)],
    ["four strips in a reel set", (c: Json) => c.reelSets.base.pop()],
    ["strip too short", (c: Json) => (c.reelSets.base[0] = ["car", "nut"])],
    ["payline row out of range", (c: Json) => (c.paylines[0].rows[2] = 3)],
    ["pay above limit", (c: Json) => (c.paytable.lines.car["5"] = 10_001)],
    ["negative pay", (c: Json) => (c.paytable.lines.car["3"] = -1)],
    ["fractional pay", (c: Json) => (c.paytable.lines.car["3"] = 1.5)],
    ["multiplier above limit", (c: Json) => (c.features.freeSpins.multiplier = 11)],
    ["invalid symbol id", (c: Json) => (c.symbols[0].id = "Car!")],
  ])("rejects %s", (_name, mutate) => {
    const config = fresh();
    mutate(config);
    const result = validateConfig(config);
    expect(result.ok).toBe(false);
    expect(result.issues.every((i) => i.code.startsWith("schema."))).toBe(true);
    expect(result.issues.length).toBeGreaterThan(0);
  });

  it("reports the location of a schema error", () => {
    const config = fresh();
    config.paylines[4].rows[1] = 7;
    expect(issuesOf(config)[0]?.path).toEqual(["paylines", 4, "rows", 1]);
  });

  it("never throws, whatever the input", () => {
    fc.assert(
      fc.property(fc.anything(), (input) => {
        expect(validateConfig(input).ok).toBe(false);
      }),
      { numRuns: 300 },
    );
  });
});

describe("semantic validation rules", () => {
  it.each<[string, string, (c: Json) => void]>([
    ["symbol.duplicate-id", "error", (c) => (c.symbols[1].id = "car")],
    ["symbol.wild-count", "error", (c) => (c.symbols[9].kind = "regular")],
    ["symbol.scatter-count", "error", (c) => (c.symbols[10].kind = "regular")],
    ["reel.unknown-symbol", "error", (c) => (c.reelSets.free[2][4] = "spanner")],
    ["payline.duplicate-id", "error", (c) => (c.paylines[1].id = 1)],
    ["payline.duplicate-pattern", "error", (c) => (c.paylines[1].rows = [1, 1, 1, 1, 1])],
    ["paytable.unknown-symbol", "error", (c) => (c.paytable.lines.spanner = { "3": 1 })],
    ["paytable.scatter-on-line", "error", (c) => (c.paytable.lines.scatter = { "3": 1 })],
    ["paytable.never-pays", "warning", (c) => delete c.paytable.lines.nut],
    ["paytable.non-monotonic", "warning", (c) => (c.paytable.lines.nut["5"] = 5)],
    ["feature.award-missing", "error", (c) => delete c.features.freeSpins.awards["4"]],
    ["feature.award-unused", "warning", (c) => (c.features.freeSpins.awards["2"] = 3)],
    ["stake.not-ascending", "error", (c) => (c.stake.coinValues = [1, 5, 2])],
    ["stake.default-missing", "error", (c) => (c.stake.defaultCoinValue = 3)],
  ])("%s (%s)", (code, severity, mutate) => {
    const config = fresh();
    mutate(config);
    const issue = issuesOf(config).find((i) => i.code === code);
    expect(issue, `expected ${code} in ${codes(config).join(", ")}`).toBeDefined();
    expect(issue?.severity).toBe(severity);
    expect(validateConfig(config).ok).toBe(severity !== "error");
  });

  it("reel.scatter-spacing: two scatters that could be visible together", () => {
    const config = fresh();
    const strip: string[] = config.reelSets.base[1];
    const at = strip.indexOf("scatter");
    strip[(at + 2) % strip.length] = "scatter";
    const issue = issuesOf(config).find((i) => i.code === "reel.scatter-spacing");
    expect(issue?.path).toEqual(["reelSets", "base", 1]);
  });

  it("feature.unreachable: scatter on fewer reels than the trigger count", () => {
    const config = fresh();
    for (const reel of [2, 3, 4]) {
      const strip: string[] = config.reelSets.base[reel];
      strip[strip.indexOf("scatter")] = "nut";
    }
    expect(codes(config)).toContain("feature.unreachable");
  });

  it("assertValidConfig throws a readable report", () => {
    const config = fresh();
    config.paylines[1].id = 1;
    expect(() => assertValidConfig(config)).toThrow(/payline\.duplicate-id at paylines\.1\.id/);
  });
});

describe("minCircularGap", () => {
  const s = (xs: string[]) => xs as SymbolId[];
  it.each([
    [s(["a", "b", "c"]), null],
    [s(["x", "a", "b", "c"]), null],
    [s(["x", "a", "x", "b", "c"]), 2],
    [s(["x", "a", "b", "c", "x"]), 1],
    [s(["a", "x", "b", "c", "d", "x", "e"]), 3],
  ])("%j → %s", (strip, expected) => {
    expect(minCircularGap(strip, "x" as SymbolId)).toBe(expected);
  });
});
