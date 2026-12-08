import { LIMITS } from "@lucky-garage/domain";
import type { ValidationIssue } from "@lucky-garage/domain";

/**
 * Metadata for every editable parameter: type, allowed range, explanation and
 * the parameters it interacts with. The editors render fields from it and
 * attach validation issues to fields by path prefix. Ranges come from the
 * domain `LIMITS`, the same bounds the schema enforces (ADR-0008).
 */

export type Section =
  "general" | "symbols" | "reels" | "paylines" | "paytable" | "freeSpins" | "stake";

export const SECTIONS: readonly { readonly id: Section; readonly label: string }[] = [
  { id: "general", label: "General" },
  { id: "symbols", label: "Symbols" },
  { id: "reels", label: "Reel strips" },
  { id: "paylines", label: "Paylines" },
  { id: "paytable", label: "Paytable" },
  { id: "freeSpins", label: "Free spins" },
  { id: "stake", label: "Stake" },
];

export type ParamType =
  "integer" | "boolean" | "text" | "enum" | "symbol-list" | "row-pattern" | "pay-table";

export interface Range {
  readonly min: number;
  readonly max: number;
}

export interface ParamMeta {
  readonly id: string;
  readonly section: Section;
  readonly label: string;
  readonly type: ParamType;
  /** Value range (integers) or length range (lists). */
  readonly range?: Range;
  readonly unit?: string;
  readonly explanation: string;
  /** Other parameters whose meaning or validity depends on this one. */
  readonly dependsOn: readonly string[];
  /** Config path this parameter edits; issues under it belong to it. */
  readonly path: readonly (string | number)[];
  /** Shown but not editable in the studio. */
  readonly readOnly?: boolean;
}

const p = (meta: ParamMeta): ParamMeta => meta;

export const PARAMS: readonly ParamMeta[] = [
  p({
    id: "general.id",
    section: "general",
    label: "Configuration id",
    type: "text",
    range: { min: 3, max: 64 },
    explanation: "Lowercase identifier of the game model; shown in reports and round history.",
    dependsOn: [],
    path: ["id"],
  }),
  p({
    id: "general.version",
    section: "general",
    label: "Version number",
    type: "integer",
    range: { min: 1, max: 1_000_000 },
    explanation:
      "A label for people. Versions are identified by the SHA-256 of their content, so two different configurations never share an identity even with the same number.",
    dependsOn: [],
    path: ["version"],
  }),
  p({
    id: "general.title",
    section: "general",
    label: "Title",
    type: "text",
    range: { min: 1, max: 60 },
    explanation: "Display name of the configuration.",
    dependsOn: [],
    path: ["title"],
  }),
  p({
    id: "general.description",
    section: "general",
    label: "Description",
    type: "text",
    range: { min: 0, max: 2000 },
    explanation: "What this configuration changes and why.",
    dependsOn: [],
    path: ["description"],
  }),
  p({
    id: "symbols.set",
    section: "symbols",
    label: "Symbol set",
    type: "enum",
    range: LIMITS.symbols,
    explanation:
      "Ids and kinds are fixed: every symbol needs artwork, and the rules need exactly one wild and one scatter. Names, tiers and descriptions can be edited.",
    dependsOn: ["reels.base", "reels.free", "paytable.lines"],
    path: ["symbols"],
    readOnly: true,
  }),
  p({
    id: "reels.base",
    section: "reels",
    label: "Base game strips",
    type: "symbol-list",
    range: LIMITS.stripLength,
    unit: "positions",
    explanation:
      "Each reel stops uniformly on one of its positions and shows that position and the next two. A symbol's probability on a reel is its count divided by the strip length.",
    dependsOn: ["symbols.set", "freeSpins.triggerCount"],
    path: ["reelSets", "base"],
  }),
  p({
    id: "reels.free",
    section: "reels",
    label: "Free-spin strips",
    type: "symbol-list",
    range: LIMITS.stripLength,
    unit: "positions",
    explanation:
      "Used for every free spin. Scatters here retrigger the feature, up to the retrigger cap.",
    dependsOn: ["symbols.set", "freeSpins.maxRetriggers"],
    path: ["reelSets", "free"],
  }),
  p({
    id: "paylines.lines",
    section: "paylines",
    label: "Paylines",
    type: "row-pattern",
    range: LIMITS.paylines,
    unit: "lines",
    explanation:
      "Each line names the row it crosses on each reel. Every line costs one coin, so the number of lines is the total bet in coins; wins are counted left to right.",
    dependsOn: ["paytable.lines", "paytable.scatter", "stake.coinValues"],
    path: ["paylines"],
  }),
  p({
    id: "paytable.lines",
    section: "paytable",
    label: "Line pays",
    type: "pay-table",
    range: LIMITS.linePay,
    unit: "× line bet",
    explanation:
      "Pay for n of a kind from the leftmost reel, as multiples of the line bet (one coin). Wilds substitute for regular symbols. Only the highest win per line counts.",
    dependsOn: ["symbols.set", "paylines.lines"],
    path: ["paytable", "lines"],
  }),
  p({
    id: "paytable.scatter",
    section: "paytable",
    label: "Scatter pays",
    type: "pay-table",
    range: LIMITS.scatterPay,
    unit: "× total bet",
    explanation:
      "Pay for n scatters anywhere in the window, as multiples of the total bet. Scatter pays are added to line wins.",
    dependsOn: ["freeSpins.triggerCount"],
    path: ["paytable", "scatter"],
  }),
  p({
    id: "freeSpins.triggerCount",
    section: "freeSpins",
    label: "Scatters to trigger",
    type: "integer",
    range: { min: 2, max: LIMITS.reels },
    explanation: "Minimum number of scatters that awards free spins.",
    dependsOn: ["freeSpins.awards", "reels.base"],
    path: ["features", "freeSpins", "triggerCount"],
  }),
  p({
    id: "freeSpins.awards",
    section: "freeSpins",
    label: "Free spins awarded",
    type: "pay-table",
    range: LIMITS.freeSpinsAward,
    unit: "spins",
    explanation:
      "Free spins awarded by scatter count. Every count from the trigger count up needs an award.",
    dependsOn: ["freeSpins.triggerCount"],
    path: ["features", "freeSpins", "awards"],
  }),
  p({
    id: "freeSpins.multiplier",
    section: "freeSpins",
    label: "Win multiplier",
    type: "integer",
    range: LIMITS.multiplier,
    unit: "×",
    explanation: "Applied to every win during free spins, line and scatter pays alike.",
    dependsOn: [],
    path: ["features", "freeSpins", "multiplier"],
  }),
  p({
    id: "freeSpins.maxRetriggers",
    section: "freeSpins",
    label: "Retrigger cap",
    type: "integer",
    range: LIMITS.maxRetriggers,
    explanation:
      "How many times one feature can be extended. The cap makes the feature a finite Markov chain, so its expectation is exact.",
    dependsOn: ["reels.free"],
    path: ["features", "freeSpins", "maxRetriggers"],
  }),
  p({
    id: "freeSpins.stickyWilds",
    section: "freeSpins",
    label: "Sticky wilds",
    type: "boolean",
    explanation:
      "Wilds that land during free spins stay in place until the feature ends. Free spins then depend on each other, so the feature's RTP is estimated by simulation (with a 95% confidence interval) instead of computed exactly. Wild-heavy free reels can push RTP far above 100%.",
    dependsOn: ["reels.free", "freeSpins.multiplier"],
    path: ["features", "freeSpins", "stickyWilds"],
  }),
  p({
    id: "stake.coinValues",
    section: "stake",
    label: "Coin values",
    type: "integer",
    range: LIMITS.coinValue,
    unit: "minor units",
    explanation: `Selectable line bets, strictly ascending, ${LIMITS.coinValues.min}–${LIMITS.coinValues.max} values. Total bet = coin value × number of paylines.`,
    dependsOn: ["stake.defaultCoinValue", "paylines.lines"],
    path: ["stake", "coinValues"],
  }),
  p({
    id: "stake.defaultCoinValue",
    section: "stake",
    label: "Default coin value",
    type: "integer",
    range: LIMITS.coinValue,
    unit: "minor units",
    explanation: "Coin value selected when a session starts; must be one of the coin values.",
    dependsOn: ["stake.coinValues"],
    path: ["stake", "defaultCoinValue"],
  }),
  p({
    id: "stake.creditDecimals",
    section: "stake",
    label: "Credit decimals",
    type: "integer",
    range: LIMITS.creditDecimals,
    explanation:
      "How minor units are shown: with 2, a coin value of 5 is shown as 0.05 credits. Display only.",
    dependsOn: [],
    path: ["stake", "creditDecimals"],
  }),
];

export const paramById = (id: string): ParamMeta | undefined => PARAMS.find((m) => m.id === id);

export const paramsIn = (section: Section): ParamMeta[] =>
  PARAMS.filter((m) => m.section === section);

const startsWith = (path: readonly (string | number)[], prefix: readonly (string | number)[]) =>
  prefix.length <= path.length && prefix.every((part, i) => path[i] === part);

/** Issues located at or below `prefix`. */
export function issuesAt(
  issues: readonly ValidationIssue[],
  prefix: readonly (string | number)[],
): ValidationIssue[] {
  return issues.filter((issue) => startsWith(issue.path, prefix));
}

/** The most specific parameter an issue belongs to, if any. */
export function paramForIssue(issue: ValidationIssue): ParamMeta | undefined {
  let best: ParamMeta | undefined;
  for (const meta of PARAMS) {
    if (
      startsWith(issue.path, meta.path) &&
      (best === undefined || meta.path.length > best.path.length)
    )
      best = meta;
  }
  return best;
}

/** Section an issue belongs to (issues without a parameter go to "general"). */
export function sectionForIssue(issue: ValidationIssue): Section {
  const meta = paramForIssue(issue);
  if (meta !== undefined) return meta.section;
  const head = issue.path[0];
  if (head === "symbols") return "symbols";
  if (head === "reelSets") return "reels";
  return "general";
}

/** Clamps a number into a parameter range (inputs never leave the bounds). */
export function clamp(value: number, range: Range): number {
  if (!Number.isFinite(value)) return range.min;
  return Math.min(range.max, Math.max(range.min, Math.round(value)));
}
