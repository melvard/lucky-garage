import type { Brand } from "../brand.js";
import { GameConfigSchema, MatchCountSchema } from "./schema.js";
import type { GameConfig, MatchCount, SymbolId } from "./schema.js";

/**
 * Configuration validation: structural (Zod schema) followed by semantic
 * cross-field rules. Every issue carries a stable `code` so the studio can
 * attach documentation and the tests can assert on exact rules.
 */

export type IssueSeverity = "error" | "warning";

export interface ValidationIssue {
  /** Stable identifier, e.g. `payline.duplicate-pattern`. */
  readonly code: string;
  readonly severity: IssueSeverity;
  /** Location in the config, e.g. `["paylines", 3, "rows"]`. */
  readonly path: readonly (string | number)[];
  readonly message: string;
}

/**
 * A configuration that passed every error-level rule. Only this type is
 * accepted by the math engine, so unvalidated input cannot reach it.
 */
export type ValidatedConfig = Brand<GameConfig, "ValidatedConfig">;

export type ValidationResult =
  | {
      readonly ok: true;
      readonly config: ValidatedConfig;
      readonly issues: readonly ValidationIssue[];
    }
  | { readonly ok: false; readonly issues: readonly ValidationIssue[] };

/** Validates untrusted input (e.g. imported JSON). Never throws. */
export function validateConfig(input: unknown): ValidationResult {
  const parsed = GameConfigSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      issues: parsed.error.issues.map((issue) => ({
        code: `schema.${issue.code}`,
        severity: "error",
        path: issue.path.map((p) => (typeof p === "number" ? p : String(p))),
        message: issue.message,
      })),
    };
  }
  const issues = semanticIssues(parsed.data);
  return issues.some((i) => i.severity === "error")
    ? { ok: false, issues }
    : { ok: true, config: parsed.data as ValidatedConfig, issues };
}

/** Validates and throws with a readable report on failure. For trusted, bundled configs. */
export function assertValidConfig(input: unknown): ValidatedConfig {
  const result = validateConfig(input);
  if (!result.ok) {
    const report = result.issues
      .filter((i) => i.severity === "error")
      .map((i) => `  ${i.code} at ${i.path.join(".") || "(root)"}: ${i.message}`)
      .join("\n");
    throw new Error(`Invalid game configuration:\n${report}`);
  }
  return result.config;
}

const MATCH_COUNTS = MatchCountSchema.options;

/** Cross-field rules. Assumes the input already satisfies the schema. */
export function semanticIssues(config: GameConfig): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const add = (
    severity: IssueSeverity,
    code: string,
    path: (string | number)[],
    message: string,
  ): void => {
    issues.push({ code, severity, path, message });
  };

  // ── Symbols ──────────────────────────────────────────────────────────────
  const kinds = new Map<SymbolId, GameConfig["symbols"][number]["kind"]>();
  config.symbols.forEach((symbol, i) => {
    if (kinds.has(symbol.id)) {
      add(
        "error",
        "symbol.duplicate-id",
        ["symbols", i, "id"],
        `Duplicate symbol id "${symbol.id}".`,
      );
    }
    kinds.set(symbol.id, symbol.kind);
  });
  const wilds = config.symbols.filter((s) => s.kind === "wild");
  const scatters = config.symbols.filter((s) => s.kind === "scatter");
  if (wilds.length !== 1) {
    add(
      "error",
      "symbol.wild-count",
      ["symbols"],
      `Exactly one wild symbol is required, found ${wilds.length}.`,
    );
  }
  if (scatters.length !== 1) {
    add(
      "error",
      "symbol.scatter-count",
      ["symbols"],
      `Exactly one scatter symbol is required, found ${scatters.length}.`,
    );
  }
  if (!config.symbols.some((s) => s.kind === "regular")) {
    add("error", "symbol.no-regular", ["symbols"], "At least one regular symbol is required.");
  }
  const scatterId = scatters[0]?.id;

  // ── Reel strips ──────────────────────────────────────────────────────────
  for (const mode of ["base", "free"] as const) {
    config.reelSets[mode].forEach((strip, reel) => {
      strip.forEach((id, position) => {
        if (!kinds.has(id)) {
          add(
            "error",
            "reel.unknown-symbol",
            ["reelSets", mode, reel, position],
            `Reel ${reel + 1} position ${position} uses unknown symbol "${id}".`,
          );
        }
      });
      if (scatterId !== undefined) {
        const gap = minCircularGap(strip, scatterId);
        if (gap !== null && gap < config.grid.rows) {
          add(
            "error",
            "reel.scatter-spacing",
            ["reelSets", mode, reel],
            `Scatters on ${mode} reel ${reel + 1} are ${gap} positions apart; at least ${config.grid.rows} is required so a reel shows at most one scatter.`,
          );
        }
      }
    });
  }

  // ── Paylines ─────────────────────────────────────────────────────────────
  const lineIds = new Map<number, number>();
  const patterns = new Map<string, number>();
  config.paylines.forEach((line, i) => {
    const previousId = lineIds.get(line.id);
    if (previousId !== undefined) {
      add(
        "error",
        "payline.duplicate-id",
        ["paylines", i, "id"],
        `Payline id ${line.id} is already used by entry ${previousId}.`,
      );
    } else {
      lineIds.set(line.id, i);
    }
    const key = line.rows.join(",");
    const previousPattern = patterns.get(key);
    if (previousPattern !== undefined) {
      add(
        "error",
        "payline.duplicate-pattern",
        ["paylines", i, "rows"],
        `Payline ${line.id} has the same pattern [${key}] as entry ${previousPattern}.`,
      );
    } else {
      patterns.set(key, i);
    }
  });

  // ── Paytable ─────────────────────────────────────────────────────────────
  for (const [id, entry] of Object.entries(config.paytable.lines)) {
    const kind = kinds.get(id as SymbolId);
    if (kind === undefined) {
      add(
        "error",
        "paytable.unknown-symbol",
        ["paytable", "lines", id],
        `Paytable lists unknown symbol "${id}".`,
      );
    } else if (kind === "scatter") {
      add(
        "error",
        "paytable.scatter-on-line",
        ["paytable", "lines", id],
        "Scatter symbols pay through paytable.scatter, not on paylines.",
      );
    }
    checkMonotonic(entry, ["paytable", "lines", id], add);
  }
  config.symbols.forEach((symbol, i) => {
    if (symbol.kind === "regular" && !hasAnyPay(config.paytable.lines[symbol.id])) {
      add(
        "warning",
        "paytable.never-pays",
        ["symbols", i],
        `Regular symbol "${symbol.id}" has no line pays.`,
      );
    }
  });
  checkMonotonic(config.paytable.scatter, ["paytable", "scatter"], add);

  // ── Free spins ───────────────────────────────────────────────────────────
  const fs = config.features.freeSpins;
  for (const count of MATCH_COUNTS) {
    const n = Number(count);
    if (n >= fs.triggerCount && n <= config.grid.reels && fs.awards[count] === undefined) {
      add(
        "error",
        "feature.award-missing",
        ["features", "freeSpins", "awards", count],
        `${n} scatters trigger free spins but no award is defined for ${n}.`,
      );
    }
    if (n < fs.triggerCount && fs.awards[count] !== undefined) {
      add(
        "warning",
        "feature.award-unused",
        ["features", "freeSpins", "awards", count],
        `Award for ${n} scatters is below the trigger count (${fs.triggerCount}) and is never used.`,
      );
    }
  }
  if (scatterId !== undefined) {
    for (const mode of ["base", "free"] as const) {
      const reelsWithScatter = config.reelSets[mode].filter((strip) =>
        strip.includes(scatterId),
      ).length;
      if (reelsWithScatter < fs.triggerCount) {
        add(
          "warning",
          mode === "base" ? "feature.unreachable" : "feature.no-retrigger",
          ["reelSets", mode],
          `Only ${reelsWithScatter} ${mode} reels contain the scatter; ${fs.triggerCount} are needed to ${
            mode === "base" ? "trigger" : "retrigger"
          } free spins.`,
        );
      }
    }
  }

  // ── Stake ────────────────────────────────────────────────────────────────
  const { coinValues, defaultCoinValue } = config.stake;
  for (let i = 1; i < coinValues.length; i += 1) {
    const prev = coinValues[i - 1] ?? 0;
    const cur = coinValues[i] ?? 0;
    if (cur <= prev) {
      add(
        "error",
        "stake.not-ascending",
        ["stake", "coinValues", i],
        "Coin values must be strictly ascending.",
      );
    }
  }
  if (!coinValues.includes(defaultCoinValue)) {
    add(
      "error",
      "stake.default-missing",
      ["stake", "defaultCoinValue"],
      `Default coin value ${defaultCoinValue} is not one of the selectable coin values.`,
    );
  }

  return issues;
}

/** Smallest circular distance between two occurrences of `id`, or null if it occurs at most once. */
export function minCircularGap(strip: readonly SymbolId[], id: SymbolId): number | null {
  const positions = strip.flatMap((s, i) => (s === id ? [i] : []));
  if (positions.length < 2) return null;
  let min = Infinity;
  positions.forEach((p, i) => {
    const next = positions[(i + 1) % positions.length] ?? p;
    const gap = (next - p + strip.length) % strip.length;
    min = Math.min(min, gap);
  });
  return min;
}

function hasAnyPay(entry: Partial<Record<MatchCount, number>> | undefined): boolean {
  return entry !== undefined && Object.values(entry).some((v) => v > 0);
}

function checkMonotonic(
  entry: Partial<Record<MatchCount, number>>,
  path: (string | number)[],
  add: (severity: IssueSeverity, code: string, path: (string | number)[], message: string) => void,
): void {
  let previous: { count: number; pay: number } | null = null;
  for (const count of MATCH_COUNTS) {
    const pay = entry[count];
    if (pay === undefined) continue;
    const n = Number(count);
    if (previous !== null && pay < previous.pay) {
      add(
        "warning",
        "paytable.non-monotonic",
        [...path, count],
        `${n} of a kind pays ${pay}, less than ${previous.count} of a kind (${previous.pay}).`,
      );
    }
    previous = { count: n, pay };
  }
}
