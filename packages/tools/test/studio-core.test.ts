import fc from "fast-check";
import { CANONICAL_CONFIG, LIMITS, validateConfig } from "@lucky-garage/domain";
import type { GameConfig, SymbolId, ValidatedConfig } from "@lucky-garage/domain";
import { describe, expect, it } from "vitest";
import {
  PARAMS,
  SECTIONS,
  addCoinValue,
  addPayline,
  clamp,
  diffConfigs,
  exportConfig,
  formatDiff,
  importConfig,
  insertStripCell,
  issuesAt,
  occurrences,
  paramForIssue,
  removeCoinValue,
  removePayline,
  removeStripCell,
  reportNotes,
  sameConfig,
  scatterGap,
  sectionForIssue,
  setAward,
  setCoinValue,
  setFreeSpins,
  setGeneral,
  setLinePay,
  setPaylineRow,
  setScatterPay,
  setStake,
  setStripCell,
  setSymbol,
  stableJson,
  stripDiff,
  studioIssues,
  studioReport,
  windowAt,
} from "../src/index.js";

const base = (): GameConfig => structuredClone(CANONICAL_CONFIG);
const id = (s: string) => s as SymbolId;
const codes = (c: GameConfig) => validateConfig(c).issues.map((i) => i.code);

describe("parameter metadata", () => {
  it("covers every section, with ranges inside the domain limits", () => {
    for (const s of SECTIONS) expect(PARAMS.some((p) => p.section === s.id)).toBe(true);
    const ids = PARAMS.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const p of PARAMS) {
      expect(p.explanation.length).toBeGreaterThan(10);
      if (p.range) expect(p.range.min).toBeLessThanOrEqual(p.range.max);
      for (const dep of p.dependsOn) expect(ids).toContain(dep);
    }
  });

  it("attaches issues to the most specific parameter", () => {
    const c = setAward(base(), "3", null);
    const issue = validateConfig(c).issues.find((i) => i.code === "feature.award-missing");
    expect(issue).toBeDefined();
    if (!issue) return;
    expect(paramForIssue(issue)?.id).toBe("freeSpins.awards");
    expect(sectionForIssue(issue)).toBe("freeSpins");
    expect(issuesAt([issue], ["features"])).toHaveLength(1);
    expect(issuesAt([issue], ["stake"])).toHaveLength(0);
  });

  it("clamps into ranges and rejects non-finite input", () => {
    expect(clamp(5000, LIMITS.multiplier)).toBe(10);
    expect(clamp(-3, LIMITS.multiplier)).toBe(1);
    expect(clamp(2.6, LIMITS.multiplier)).toBe(3);
    expect(clamp(Number.NaN, LIMITS.multiplier)).toBe(1);
  });
});

describe("draft edits", () => {
  it("never mutate their input", () => {
    const c = base();
    const before = stableJson(c);
    setGeneral(c, { title: "X" });
    setStripCell(c, "base", 0, 0, id("wild"));
    addPayline(removePayline(c, 0));
    setLinePay(c, id("car"), "5", 1);
    setFreeSpins(c, { multiplier: 9 });
    setStake(c, { creditDecimals: 0 });
    expect(stableJson(c)).toBe(before);
  });

  it("keep every numeric edit within bounds (property)", () => {
    fc.assert(
      fc.property(fc.integer({ min: -1e9, max: 1e9 }), (v) => {
        const c = setFreeSpins(setLinePay(setScatterPay(base(), "3", v), id("car"), "5", v), {
          multiplier: v,
          maxRetriggers: v,
          triggerCount: v,
        });
        const fs = c.features.freeSpins;
        expect(fs.multiplier).toBeGreaterThanOrEqual(LIMITS.multiplier.min);
        expect(fs.multiplier).toBeLessThanOrEqual(LIMITS.multiplier.max);
        expect(fs.triggerCount).toBeGreaterThanOrEqual(2);
        expect(c.paytable.lines[id("car")]?.["5"]).toBeLessThanOrEqual(LIMITS.linePay.max);
        expect(c.paytable.scatter["3"]).toBeLessThanOrEqual(LIMITS.scatterPay.max);
        // Bounded edits never break the structure.
        expect(codes(c).filter((x) => x.startsWith("schema."))).toEqual([]);
      }),
      { numRuns: 200 },
    );
  });

  it("respect strip length limits", () => {
    let c = base();
    const len = c.reelSets.base[0]?.length ?? 0;
    c = insertStripCell(c, "base", 0, 0, id("nut"));
    expect(c.reelSets.base[0]?.[0]).toBe("nut");
    expect(c.reelSets.base[0]).toHaveLength(len + 1);
    c = removeStripCell(c, "base", 0, 0);
    expect(c.reelSets.base[0]).toHaveLength(len);
    // Shrink to the minimum, then removal is a no-op.
    for (let i = 0; i < 200; i += 1) c = removeStripCell(c, "free", 1, 0);
    expect(c.reelSets.free[1]).toHaveLength(LIMITS.stripLength.min);
    for (let i = 0; i < 200; i += 1) c = insertStripCell(c, "free", 1, 0, id("nut"));
    expect(c.reelSets.free[1]).toHaveLength(LIMITS.stripLength.max);
  });

  it("add paylines with a fresh id and an unused pattern, within limits", () => {
    let c = base();
    const n = c.paylines.length;
    c = addPayline(c);
    expect(c.paylines).toHaveLength(n + 1);
    expect(codes(c).filter((x) => x.startsWith("payline."))).toEqual([]);
    for (let i = 0; i < 100; i += 1) c = addPayline(c);
    expect(c.paylines).toHaveLength(LIMITS.paylines.max);
    for (let i = 0; i < 100; i += 1) c = removePayline(c, 0);
    expect(c.paylines).toHaveLength(LIMITS.paylines.min);
  });

  it("let validation report cross-field mistakes", () => {
    const first = base().paylines[0]?.rows ?? [];
    let c = base();
    first.forEach((row, reel) => {
      c = setPaylineRow(c, 1, reel, row);
    });
    expect(codes(c)).toContain("payline.duplicate-pattern");
    expect(codes(setStake(base(), { defaultCoinValue: 7 }))).toContain("stake.default-missing");
    expect(codes(setCoinValue(base(), 0, 100_000))).toContain("stake.not-ascending");
    expect(codes(setAward(base(), "4", null))).toContain("feature.award-missing");
  });

  it("edit symbol text but not ids or kinds", () => {
    const c = setSymbol(base(), id("car"), { name: "Roadster", tier: "low" });
    const car = c.symbols.find((s) => s.id === "car");
    expect(car?.name).toBe("Roadster");
    expect(car?.tier).toBe("low");
    expect(setSymbol(base(), id("nope"), { name: "x" })).toEqual(base());
  });

  it("add and remove coin values within limits", () => {
    let c = base();
    for (let i = 0; i < 20; i += 1) c = addCoinValue(c);
    expect(c.stake.coinValues).toHaveLength(LIMITS.coinValues.max);
    for (let i = 0; i < 20; i += 1) c = removeCoinValue(c, c.stake.coinValues.length - 1);
    expect(c.stake.coinValues).toHaveLength(LIMITS.coinValues.min);
  });

  it("remove a pay entry when its last count is cleared", () => {
    let c = base();
    for (const n of ["1", "2", "3", "4", "5"] as const) c = setLinePay(c, id("car"), n, null);
    expect(c.paytable.lines[id("car")]).toBeUndefined();
    expect(codes(c)).toContain("paytable.never-pays");
  });
});

describe("strip helpers", () => {
  it("count occurrences and shares", () => {
    const c = base();
    const strip = c.reelSets.base[0] ?? [];
    const occ = occurrences(c, strip);
    expect(occ.reduce((s, o) => s + o.count, 0)).toBe(strip.length);
    expect(occ.reduce((s, o) => s + o.share, 0)).toBeCloseTo(1, 12);
  });

  it("show a wrapping window", () => {
    const strip = ["a", "b", "c", "d"].map(id);
    expect(windowAt(strip, 3, 3)).toEqual(["d", "a", "b"]);
    expect(windowAt(strip, -1, 2)).toEqual(["d", "a"]);
  });

  it("measure scatter spacing", () => {
    const c = base();
    const gap = scatterGap(c, c.reelSets.base[0] ?? []);
    expect(gap === null || gap >= 3).toBe(true);
  });
});

describe("diff", () => {
  it("is empty for equal configurations", () => {
    expect(diffConfigs(base(), base())).toEqual([]);
    expect(formatDiff([])).toBe("No differences.");
  });

  it("describes one change per edit, in the right section", () => {
    let c = setGeneral(base(), { title: "Lucky Garage (high)" });
    c = setLinePay(c, id("car"), "5", 600);
    c = setFreeSpins(c, { multiplier: 3 });
    c = addPayline(c);
    const entries = diffConfigs(base(), c);
    expect(entries.map((e) => e.section).sort()).toEqual(
      ["freeSpins", "general", "paylines", "paytable"].sort(),
    );
    const text = formatDiff(entries);
    expect(text).toContain(
      '~ Title: "Lucky Garage" → "Lucky Garage (high)"'.replace("Lucky Garage", base().title),
    );
    expect(text).toContain("~ car × 5:");
    expect(text).toContain("~ Win multiplier:");
    expect(text).toMatch(/\+ Payline \d+: \[/);
  });

  it("reads an insertion in a strip as one insertion", () => {
    const a = ["a", "b", "c", "d", "e"];
    const b = ["a", "x", "b", "c", "d", "e"];
    expect(stripDiff("base", 0, a, b)).toEqual([
      { section: "reels", where: "Base reel 1, position 1", kind: "added", after: "x" },
    ]);
    expect(stripDiff("free", 2, a, ["a", "b", "z", "d", "e"])).toEqual([
      {
        section: "reels",
        where: "Free-spin reel 3, position 2",
        kind: "changed",
        before: "c",
        after: "z",
      },
    ]);
    expect(stripDiff("base", 0, a, ["b", "c", "d", "e"])).toEqual([
      { section: "reels", where: "Base reel 1, position 0", kind: "removed", before: "a" },
    ]);
  });

  it("strip diff transforms a into b (property)", () => {
    const sym = fc.constantFrom("a", "b", "c");
    fc.assert(
      fc.property(fc.array(sym, { maxLength: 30 }), fc.array(sym, { maxLength: 30 }), (a, b) => {
        const ops = stripDiff("base", 0, a, b);
        // Count check: insertions − removals = length difference.
        const added = ops.filter((o) => o.kind === "added").length;
        const removed = ops.filter((o) => o.kind === "removed").length;
        expect(added - removed).toBe(b.length - a.length);
        if (stableJson(a) === stableJson(b)) expect(ops).toEqual([]);
      }),
      { numRuns: 300 },
    );
  });
});

describe("import / export", () => {
  it("round-trips losslessly", () => {
    const c = setLinePay(addPayline(base()), id("gear"), "3", 7);
    const back = importConfig(exportConfig(c));
    expect(back.ok).toBe(true);
    if (back.ok) {
      expect(back.config).toEqual(c);
      expect(exportConfig(back.config)).toBe(exportConfig(c));
    }
  });

  it("refuses malformed JSON, wrong structure and oversized input", () => {
    const bad = importConfig("{ nope");
    expect(bad.ok).toBe(false);
    expect(bad.issues[0]?.code).toBe("import.json");
    const wrong = importConfig(JSON.stringify({ ...base(), extra: 1 }));
    expect(wrong.ok).toBe(false);
    expect(wrong.issues.some((i) => i.code.startsWith("schema."))).toBe(true);
    const big = importConfig(" ".repeat(1_000_001));
    expect(big.issues[0]?.code).toBe("import.too-large");
  });

  it("loads structurally valid configs with cross-field errors into the draft", () => {
    const result = importConfig(exportConfig(setAward(base(), "3", null)));
    expect(result.ok).toBe(true);
    expect(result.issues.map((i) => i.code)).toContain("feature.award-missing");
  });
});

describe("studio checks and report", () => {
  it("flags symbols without artwork", () => {
    const known = new Set(base().symbols.map((s) => s.id as string));
    expect(studioIssues(base(), known)).toEqual([]);
    known.delete("car");
    expect(studioIssues(base(), known).map((i) => i.code)).toEqual(["studio.symbol-without-art"]);
    expect(studioIssues(base(), null)).toEqual([]);
  });

  it("computes the exact RTP of the canonical configuration", () => {
    const r = studioReport(CANONICAL_CONFIG);
    expect(r.rtp.value).toBeGreaterThan(0.955);
    expect(r.rtp.value).toBeLessThan(0.965);
    expect(r.rtpBase + r.rtpFeature).toBeCloseTo(r.rtp.value, 12);
    expect(r.triggerEvery).toBeGreaterThan(1);
    expect(r.totalBetCoins).toBe(base().paylines.length);
    expect(reportNotes(r)).toEqual([]);
  });

  it("notes an unreachable feature without blocking", () => {
    const c = base();
    const scatter = c.symbols.find((s) => s.kind === "scatter")?.id;
    c.reelSets.base = c.reelSets.base.map((s) => s.map((x) => (x === scatter ? id("nut") : x)));
    const v = validateConfig(c);
    expect(v.ok).toBe(true);
    const r = studioReport(v.ok ? v.config : (c as ValidatedConfig));
    expect(r.triggerEvery).toBeNull();
    expect(reportNotes(r).join(" ")).toContain("cannot trigger");
  });

  it("compares configurations independent of key order", () => {
    const a = base();
    const b = JSON.parse(JSON.stringify(a, Object.keys(a).reverse())) as GameConfig;
    expect(sameConfig(a, { ...b, ...a })).toBe(true);
    expect(stableJson({ b: 1, a: [2, { d: 1, c: 2 }] })).toBe('{"a":[2,{"c":2,"d":1}],"b":1}');
  });
});

describe("sticky wilds option (ADR-0060)", () => {
  it("is a free-spins parameter, off by default", () => {
    const meta = PARAMS.find((p) => p.id === "freeSpins.stickyWilds");
    expect(meta).toMatchObject({ section: "freeSpins", type: "boolean" });
    expect(base().features.freeSpins.stickyWilds).toBeUndefined();
  });

  it("turns on, and turning it off again gives back the same configuration", () => {
    const on = setFreeSpins(base(), { stickyWilds: true });
    expect(on.features.freeSpins.stickyWilds).toBe(true);
    expect(validateConfig(on).ok).toBe(true);
    const off = setFreeSpins(on, { stickyWilds: false });
    expect("stickyWilds" in off.features.freeSpins).toBe(false);
    expect(sameConfig(off, base())).toBe(true);
  });

  it("shows up in the diff", () => {
    const entries = diffConfigs(base(), setFreeSpins(base(), { stickyWilds: true }));
    expect(formatDiff(entries)).toContain("Sticky wilds");
    expect(entries.map((e) => e.section)).toEqual(["freeSpins"]);
  });

  it("reports an estimated RTP with a confidence interval and no exact value", () => {
    const v = validateConfig(setFreeSpins(base(), { stickyWilds: true }));
    if (!v.ok) throw new Error("invalid");
    const r = studioReport(v.config);
    expect(r.rtp.exact).toBeNull();
    expect(r.estimate).toBeDefined();
    const [lo, hi] = r.estimate?.ci95 ?? [0, 0];
    expect(lo).toBeLessThan(r.rtp.value);
    expect(hi).toBeGreaterThan(r.rtp.value);
    // The base game is unchanged and exact.
    expect(r.rtpBase).toBeCloseTo(studioReport(CANONICAL_CONFIG).rtpBase, 12);
    expect(studioReport(CANONICAL_CONFIG).estimate).toBeUndefined();
  });
});
