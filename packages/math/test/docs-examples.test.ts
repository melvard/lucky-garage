/**
 * Executes every ```json worked-example block in docs/MATHEMATICAL_MODEL.md
 * against the canonical model, so the documentation cannot drift from the
 * engine. Windows are written row-major (as seen on screen).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { evaluateGrid, evaluateSpin, gridToIds, windowAt } from "../src/index.js";
import type { SpinEvaluation } from "../src/index.js";
import { model, rows } from "./helpers.js";

interface Example {
  name: string;
  mode: "base" | "free";
  rows?: string[][];
  stops?: number[];
  expect: {
    rows?: string[][];
    lineWins: { paylineId: number; symbol: string; count: number; pay: number }[];
    scatter: { count: number; pay: number; freeSpinsAwarded: number };
    multiplier: number;
    totalWin: number;
  };
}

const doc = readFileSync(join(import.meta.dirname, "../../../docs/MATHEMATICAL_MODEL.md"), "utf8");
const examples = [...doc.matchAll(/```json worked-example\n([\s\S]*?)```/g)].map(
  (m) => JSON.parse(m[1] ?? "") as Example,
);

const toRows = (columns: readonly (readonly string[])[]): string[][] =>
  [0, 1, 2].map((row) => columns.map((column) => column[row] ?? ""));

describe("worked examples in docs/MATHEMATICAL_MODEL.md", () => {
  it("contains examples", () => {
    expect(examples.length).toBeGreaterThanOrEqual(7);
  });

  it.each(examples.map((e) => [e.name, e] as const))("%s", (_name, example) => {
    let result: SpinEvaluation;
    if (example.stops) {
      result = evaluateSpin(model, example.mode, example.stops);
      expect(toRows(gridToIds(model, windowAt(model, example.mode, example.stops)))).toEqual(
        example.expect.rows,
      );
    } else {
      const [top = [], middle = [], bottom = []] = example.rows ?? [];
      result = evaluateGrid(model, example.mode, rows(top, middle, bottom));
    }
    expect(
      result.lineWins.map(({ paylineId, symbol, count, pay }) => ({
        paylineId,
        symbol,
        count,
        pay,
      })),
    ).toEqual(example.expect.lineWins);
    expect({
      count: result.scatter.count,
      pay: result.scatter.pay,
      freeSpinsAwarded: result.scatter.freeSpinsAwarded,
    }).toEqual(example.expect.scatter);
    expect(result.multiplier).toBe(example.expect.multiplier);
    expect(result.totalWin).toBe(example.expect.totalWin);
  });
});
