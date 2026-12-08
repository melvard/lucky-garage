import { MatchCountSchema } from "@lucky-garage/domain";
import type { GameConfig, GameMode, MatchCount } from "@lucky-garage/domain";
import type { Section } from "./params.js";

/**
 * Human-readable difference between two configurations, grouped by studio
 * section. Reel strips are compared as sequences (longest common
 * subsequence), so inserting one symbol reads as one insertion rather than a
 * change at every later position.
 */

export type ChangeKind = "added" | "removed" | "changed";

export interface DiffEntry {
  readonly section: Section;
  /** Where, for people: "Base reel 2, position 14". */
  readonly where: string;
  readonly kind: ChangeKind;
  readonly before?: string;
  readonly after?: string;
}

const COUNTS: readonly MatchCount[] = MatchCountSchema.options;
const show = (v: unknown): string => (typeof v === "string" ? `"${v}"` : String(v));

export function diffConfigs(a: GameConfig, b: GameConfig): DiffEntry[] {
  const out: DiffEntry[] = [];
  const change = (section: Section, where: string, before: unknown, after: unknown): void => {
    if (before === after) return;
    if (before === undefined) out.push({ section, where, kind: "added", after: show(after) });
    else if (after === undefined)
      out.push({ section, where, kind: "removed", before: show(before) });
    else out.push({ section, where, kind: "changed", before: show(before), after: show(after) });
  };

  // General
  change("general", "Id", a.id, b.id);
  change("general", "Version number", a.version, b.version);
  change("general", "Title", a.title, b.title);
  change("general", "Description", a.description, b.description);

  // Symbols, matched by id
  const bSymbols = new Map(b.symbols.map((s) => [s.id, s]));
  for (const s of a.symbols) {
    const t = bSymbols.get(s.id);
    if (t === undefined) {
      out.push({ section: "symbols", where: `Symbol ${s.id}`, kind: "removed", before: s.name });
      continue;
    }
    change("symbols", `Symbol ${s.id}: name`, s.name, t.name);
    change("symbols", `Symbol ${s.id}: kind`, s.kind, t.kind);
    change("symbols", `Symbol ${s.id}: tier`, s.tier, t.tier);
    change("symbols", `Symbol ${s.id}: description`, s.description, t.description);
  }
  const aIds = new Set(a.symbols.map((s) => s.id));
  for (const t of b.symbols) {
    if (!aIds.has(t.id))
      out.push({ section: "symbols", where: `Symbol ${t.id}`, kind: "added", after: t.name });
  }

  // Reel strips
  for (const mode of ["base", "free"] as const) {
    const reels = Math.max(a.reelSets[mode].length, b.reelSets[mode].length);
    for (let r = 0; r < reels; r += 1) {
      out.push(...stripDiff(mode, r, a.reelSets[mode][r] ?? [], b.reelSets[mode][r] ?? []));
    }
  }

  // Paylines, matched by id
  const bLines = new Map(b.paylines.map((l) => [l.id, l]));
  for (const line of a.paylines) {
    const other = bLines.get(line.id);
    const before = `[${line.rows.join(", ")}]`;
    if (other === undefined) {
      out.push({ section: "paylines", where: `Payline ${line.id}`, kind: "removed", before });
    } else {
      change("paylines", `Payline ${line.id}`, before, `[${other.rows.join(", ")}]`);
    }
  }
  const aLines = new Set(a.paylines.map((l) => l.id));
  for (const line of b.paylines) {
    if (!aLines.has(line.id))
      out.push({
        section: "paylines",
        where: `Payline ${line.id}`,
        kind: "added",
        after: `[${line.rows.join(", ")}]`,
      });
  }

  // Paytable
  const ids = [...new Set([...Object.keys(a.paytable.lines), ...Object.keys(b.paytable.lines)])];
  for (const id of ids) {
    const x = a.paytable.lines[id as keyof typeof a.paytable.lines];
    const y = b.paytable.lines[id as keyof typeof b.paytable.lines];
    for (const n of COUNTS) change("paytable", `${id} × ${n}`, x?.[n], y?.[n]);
  }
  for (const n of COUNTS) {
    change("paytable", `Scatter × ${n}`, a.paytable.scatter[n], b.paytable.scatter[n]);
  }

  // Free spins
  const fa = a.features.freeSpins;
  const fb = b.features.freeSpins;
  change("freeSpins", "Scatters to trigger", fa.triggerCount, fb.triggerCount);
  for (const n of COUNTS)
    change("freeSpins", `Award for ${n} scatters`, fa.awards[n], fb.awards[n]);
  change("freeSpins", "Win multiplier", fa.multiplier, fb.multiplier);
  change("freeSpins", "Retrigger cap", fa.maxRetriggers, fb.maxRetriggers);
  change(
    "freeSpins",
    "Sticky wilds",
    fa.stickyWilds === true ? "on" : "off",
    fb.stickyWilds === true ? "on" : "off",
  );

  // Stake
  change("stake", "Coin values", a.stake.coinValues.join(", "), b.stake.coinValues.join(", "));
  change("stake", "Default coin value", a.stake.defaultCoinValue, b.stake.defaultCoinValue);
  change("stake", "Credit decimals", a.stake.creditDecimals, b.stake.creditDecimals);
  return out;
}

/** Sequence diff of one strip: insertions, removals and in-place replacements. */
export function stripDiff(
  mode: GameMode,
  reel: number,
  a: readonly string[],
  b: readonly string[],
): DiffEntry[] {
  const label = `${mode === "base" ? "Base" : "Free-spin"} reel ${reel + 1}`;
  // LCS table (strips are at most 120 long: ≤ 14 400 cells).
  const n = a.length;
  const m = b.length;
  const L: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i -= 1) {
    const row = L[i] as number[];
    const below = L[i + 1] as number[];
    for (let j = m - 1; j >= 0; j -= 1) {
      row[j] =
        a[i] === b[j]
          ? (below[j + 1] as number) + 1
          : Math.max(below[j] as number, row[j + 1] as number);
    }
  }
  // Walk the table; pair adjacent removal+insertion into a replacement.
  type Op = { t: "del"; i: number } | { t: "ins"; j: number };
  const ops: Op[] = [];
  let i = 0;
  let j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && a[i] === b[j]) {
      i += 1;
      j += 1;
    } else if (j < m && (i === n || (L[i]?.[j + 1] ?? 0) >= (L[i + 1]?.[j] ?? 0))) {
      ops.push({ t: "ins", j });
      j += 1;
    } else {
      ops.push({ t: "del", i });
      i += 1;
    }
  }
  const out: DiffEntry[] = [];
  for (let k = 0; k < ops.length; k += 1) {
    const op = ops[k] as Op;
    const nextOp = ops[k + 1];
    if (op.t === "del" && nextOp?.t === "ins") {
      out.push({
        section: "reels",
        where: `${label}, position ${nextOp.j}`,
        kind: "changed",
        before: String(a[op.i]),
        after: String(b[nextOp.j]),
      });
      k += 1;
    } else if (op.t === "ins" && nextOp?.t === "del") {
      out.push({
        section: "reels",
        where: `${label}, position ${op.j}`,
        kind: "changed",
        before: String(a[nextOp.i]),
        after: String(b[op.j]),
      });
      k += 1;
    } else if (op.t === "ins") {
      out.push({
        section: "reels",
        where: `${label}, position ${op.j}`,
        kind: "added",
        after: String(b[op.j]),
      });
    } else {
      out.push({
        section: "reels",
        where: `${label}, position ${op.i}`,
        kind: "removed",
        before: String(a[op.i]),
      });
    }
  }
  return out;
}

/** Plain-text rendering, one line per change. */
export function formatDiff(entries: readonly DiffEntry[]): string {
  if (entries.length === 0) return "No differences.";
  return entries
    .map((e) => {
      switch (e.kind) {
        case "added":
          return `+ ${e.where}: ${e.after ?? ""}`;
        case "removed":
          return `- ${e.where}: ${e.before ?? ""}`;
        case "changed":
          return `~ ${e.where}: ${e.before ?? ""} → ${e.after ?? ""}`;
      }
    })
    .join("\n");
}
