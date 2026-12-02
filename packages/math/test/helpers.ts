import { CANONICAL_CONFIG } from "@lucky-garage/domain";
import { compileModel, gridFromIds } from "../src/index.js";
import type { Grid, Model } from "../src/index.js";

export const model: Model = compileModel(CANONICAL_CONFIG);

/** Builds a grid from row-major symbol ids (3 rows of 5), which reads like the screen. */
export function rows(...lines: string[][]): Grid {
  return gridFromIds(
    model,
    [0, 1, 2, 3, 4].map((reel) => lines.map((row) => row[reel] ?? "")),
  );
}

export const idx = (id: string): number => {
  const i = model.indexOf.get(id as never);
  if (i === undefined) throw new Error(`unknown ${id}`);
  return i;
};

export const payline = (id: number) => {
  const line = model.paylines.find((l) => l.id === id);
  if (!line) throw new Error(`no payline ${id}`);
  return line;
};
