import { assertValidConfig, canonicalConfigJson } from "@lucky-garage/domain";
import { compileModel } from "../src/index.js";
import type { Model } from "../src/index.js";

/**
 * A small configuration with the canonical rules and paytable but short
 * strips (10 positions per reel), so exhaustive enumeration takes
 * milliseconds: 10⁵ stop vectors per reel set.
 */
const BASE = [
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
const FREE = [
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
const rotate = <T>(xs: readonly T[], k: number): T[] => [...xs.slice(k), ...xs.slice(0, k)];

export function toyConfigJson(): Record<string, unknown> {
  const config = canonicalConfigJson() as Record<string, unknown>;
  config["id"] = "lucky-garage.toy";
  config["reelSets"] = {
    base: [0, 3, 7, 2, 5].map((k) => rotate(BASE, k)),
    free: [0, 2, 5, 1, 6].map((k) => rotate(FREE, k)),
  };
  return config;
}

export const toyModel: Model = compileModel(assertValidConfig(toyConfigJson()));
