/**
 * Reproducible reel-strip builder (development tool).
 *
 *   pnpm --filter @lucky-garage/math build-strips [--spec <file>] [--config <file>]
 *
 * Reads symbol counts per reel from a spec and arranges each strip with a
 * seeded Fisher–Yates shuffle, retrying until the arrangement satisfies:
 *   - no two identical neighbours (circularly);
 *   - each spaced symbol (scatter, wild) at least `minSpacing` positions apart.
 * The strips are written into the configuration JSON, which is then validated.
 *
 * This tool arranges counts a designer chose; it does not search for counts
 * (ADR-0008: no automated optimisation of the model).
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { validateConfig } from "@lucky-garage/domain";
import { Xoshiro128StarStar } from "../src/index.js";
import type { Rng } from "../src/index.js";

const here = dirname(fileURLToPath(import.meta.url));
const { values: args } = parseArgs({
  options: {
    spec: { type: "string", default: join(here, "strip-spec.canonical-v1.json") },
    config: { type: "string", default: join(here, "../../domain/src/config/canonical.v1.json") },
  },
});

interface Spec {
  seed: number;
  minSpacing: Record<string, number>;
  base: Record<string, number>[];
  free: Record<string, number>[];
}

export function arrangeStrip(
  counts: Record<string, number>,
  minSpacing: Record<string, number>,
  rng: Rng,
): string[] {
  const bag = Object.entries(counts).flatMap(([id, n]) => Array.from({ length: n }, () => id));
  for (let attempt = 0; attempt < 1_000_000; attempt += 1) {
    for (let i = bag.length - 1; i > 0; i -= 1) {
      const j = rng.nextInt(i + 1);
      [bag[i], bag[j]] = [bag[j] as string, bag[i] as string];
    }
    if (satisfies(bag, minSpacing)) return [...bag];
  }
  throw new Error(`No valid arrangement found for ${JSON.stringify(counts)}`);
}

function satisfies(strip: readonly string[], minSpacing: Record<string, number>): boolean {
  const n = strip.length;
  for (let i = 0; i < n; i += 1) if (strip[i] === strip[(i + 1) % n]) return false;
  for (const [id, spacing] of Object.entries(minSpacing)) {
    const positions = strip.flatMap((s, i) => (s === id ? [i] : []));
    if (positions.length < 2) continue;
    for (let i = 0; i < positions.length; i += 1) {
      const gap = ((positions[(i + 1) % positions.length] ?? 0) - (positions[i] ?? 0) + n) % n;
      if (gap < spacing) return false;
    }
  }
  return true;
}

/** JSON with one strip / payline per line, matching the committed formatting. */
export function formatConfig(config: unknown): string {
  let out = JSON.stringify(config, null, 2);
  out = out.replace(
    /\[\n\s+("[a-z-]+",\n\s+)+"[a-z-]+"\n\s+\]/g,
    (m) => `[${m.slice(1, -1).trim().split(/,\s*/).join(", ")}]`,
  );
  out = out.replace(
    /\[\n\s+(\d+,\n\s+)+\d+\n\s+\]/g,
    (m) => `[${m.slice(1, -1).trim().split(/,\s*/).join(", ")}]`,
  );
  return `${out}\n`;
}

const spec = JSON.parse(readFileSync(args.spec, "utf8")) as Spec;
const config = JSON.parse(readFileSync(args.config, "utf8")) as Record<string, unknown>;
const rng = Xoshiro128StarStar.fromSeed(spec.seed);
config["reelSets"] = {
  base: spec.base.map((counts) => arrangeStrip(counts, spec.minSpacing, rng)),
  free: spec.free.map((counts) => arrangeStrip(counts, spec.minSpacing, rng)),
};
const result = validateConfig(config);
for (const issue of result.issues)
  process.stderr.write(`${issue.severity}: ${issue.code} ${issue.message}\n`);
if (!result.ok) {
  process.exitCode = 1;
} else {
  writeFileSync(args.config, formatConfig(config));
  process.stderr.write(
    `Wrote strips (${spec.base.map((r) => Object.values(r).reduce((a, b) => a + b, 0)).join("/")} base, ${spec.free.map((r) => Object.values(r).reduce((a, b) => a + b, 0)).join("/")} free) to ${args.config}\n`,
  );
}
