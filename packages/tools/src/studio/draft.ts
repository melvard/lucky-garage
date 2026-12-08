import { LIMITS } from "@lucky-garage/domain";
import type { GameConfig, GameMode, MatchCount, SymbolDef, SymbolId } from "@lucky-garage/domain";
import { clamp } from "./params.js";

/**
 * Draft edits. A draft is a full configuration being edited; every edit is a
 * pure function returning a new draft, so the editors are simple and every
 * operation is unit-tested. Numeric edits are clamped to the parameter
 * bounds and list edits respect the length limits, so a draft always has the
 * shape the schema expects; cross-field problems (a missing award, scatters
 * too close) are allowed in a draft and reported by validation.
 */

export type Draft = GameConfig;

const clone = <T>(value: T): T => structuredClone(value);

/** A copy of `record` without `key` (avoids `delete` on dynamic keys). */
function without<K extends string, V>(
  record: Partial<Record<K, V>>,
  key: K,
): Partial<Record<K, V>> {
  return Object.fromEntries(Object.entries(record).filter(([k]) => k !== key)) as Partial<
    Record<K, V>
  >;
}

export type GeneralPatch = Partial<Pick<GameConfig, "id" | "version" | "title" | "description">>;

export function setGeneral(draft: Draft, patch: GeneralPatch): Draft {
  const next = clone(draft);
  if (patch.id !== undefined) next.id = patch.id.trim().toLowerCase().slice(0, 64);
  if (patch.version !== undefined) next.version = clamp(patch.version, { min: 1, max: 1_000_000 });
  if (patch.title !== undefined) next.title = patch.title.slice(0, 60);
  if (patch.description !== undefined) next.description = patch.description.slice(0, 2000);
  return next;
}

/** Name, tier and description are editable; id and kind are not (art and rules depend on them). */
export type SymbolPatch = Partial<Pick<SymbolDef, "name" | "tier" | "description">>;

export function setSymbol(draft: Draft, id: SymbolId, patch: SymbolPatch): Draft {
  const next = clone(draft);
  const symbol = next.symbols.find((s) => s.id === id);
  if (symbol === undefined) return draft;
  if (patch.name !== undefined) symbol.name = patch.name.slice(0, 40);
  if (patch.tier !== undefined) symbol.tier = patch.tier;
  if (patch.description !== undefined) symbol.description = patch.description.slice(0, 500);
  return next;
}

function strip(draft: Draft, mode: GameMode, reel: number): SymbolId[] | undefined {
  return draft.reelSets[mode][reel];
}

export function setStripCell(
  draft: Draft,
  mode: GameMode,
  reel: number,
  position: number,
  id: SymbolId,
): Draft {
  const next = clone(draft);
  const s = strip(next, mode, reel);
  if (s === undefined || position < 0 || position >= s.length) return draft;
  s[position] = id;
  return next;
}

/** Inserts `id` before `position` (position = length appends). No-op at the maximum length. */
export function insertStripCell(
  draft: Draft,
  mode: GameMode,
  reel: number,
  position: number,
  id: SymbolId,
): Draft {
  const next = clone(draft);
  const s = strip(next, mode, reel);
  if (s === undefined || s.length >= LIMITS.stripLength.max) return draft;
  if (position < 0 || position > s.length) return draft;
  s.splice(position, 0, id);
  return next;
}

/** Removes one position. No-op at the minimum length. */
export function removeStripCell(
  draft: Draft,
  mode: GameMode,
  reel: number,
  position: number,
): Draft {
  const next = clone(draft);
  const s = strip(next, mode, reel);
  if (s === undefined || s.length <= LIMITS.stripLength.min) return draft;
  if (position < 0 || position >= s.length) return draft;
  s.splice(position, 1);
  return next;
}

export function setPaylineRow(draft: Draft, index: number, reel: number, row: number): Draft {
  const next = clone(draft);
  const line = next.paylines[index];
  if (line === undefined || reel < 0 || reel >= LIMITS.reels) return draft;
  line.rows[reel] = clamp(row, { min: 0, max: LIMITS.rows - 1 });
  return next;
}

/** Adds a payline with the lowest free id; the pattern defaults to the first unused one. */
export function addPayline(draft: Draft): Draft {
  if (draft.paylines.length >= LIMITS.paylines.max) return draft;
  const next = clone(draft);
  const used = new Set(next.paylines.map((l) => l.id));
  let id = 1;
  while (used.has(id)) id += 1;
  const patterns = new Set(next.paylines.map((l) => l.rows.join(",")));
  const rows = firstUnusedPattern(patterns) ?? [1, 1, 1, 1, 1];
  next.paylines.push({ id, rows });
  return next;
}

function firstUnusedPattern(used: ReadonlySet<string>): number[] | null {
  const total = LIMITS.rows ** LIMITS.reels;
  for (let n = 0; n < total; n += 1) {
    const rows: number[] = [];
    let v = n;
    for (let r = 0; r < LIMITS.reels; r += 1) {
      rows.push(v % LIMITS.rows);
      v = Math.floor(v / LIMITS.rows);
    }
    if (!used.has(rows.join(","))) return rows;
  }
  return null;
}

export function removePayline(draft: Draft, index: number): Draft {
  if (draft.paylines.length <= LIMITS.paylines.min || draft.paylines[index] === undefined)
    return draft;
  const next = clone(draft);
  next.paylines.splice(index, 1);
  return next;
}

/** Sets a line pay; `null` removes the entry (pays nothing). */
export function setLinePay(
  draft: Draft,
  id: SymbolId,
  count: MatchCount,
  value: number | null,
): Draft {
  const next = clone(draft);
  const current = next.paytable.lines[id] ?? {};
  const entry =
    value === null
      ? without(current, count)
      : { ...current, [count]: clamp(value, LIMITS.linePay) };
  next.paytable.lines =
    Object.keys(entry).length === 0
      ? (without(next.paytable.lines, id) as typeof next.paytable.lines)
      : { ...next.paytable.lines, [id]: entry };
  return next;
}

export function setScatterPay(draft: Draft, count: MatchCount, value: number | null): Draft {
  const next = clone(draft);
  next.paytable.scatter =
    value === null
      ? without(next.paytable.scatter, count)
      : { ...next.paytable.scatter, [count]: clamp(value, LIMITS.scatterPay) };
  return next;
}

export type FreeSpinsPatch = Partial<{
  triggerCount: number;
  multiplier: number;
  maxRetriggers: number;
  stickyWilds: boolean;
}>;

export function setFreeSpins(draft: Draft, patch: FreeSpinsPatch): Draft {
  const next = clone(draft);
  const fs = next.features.freeSpins;
  if (patch.triggerCount !== undefined)
    fs.triggerCount = clamp(patch.triggerCount, { min: 2, max: LIMITS.reels });
  if (patch.multiplier !== undefined) fs.multiplier = clamp(patch.multiplier, LIMITS.multiplier);
  if (patch.maxRetriggers !== undefined)
    fs.maxRetriggers = clamp(patch.maxRetriggers, LIMITS.maxRetriggers);
  // Off is stored as absent, so turning it back off restores the original hash.
  if (patch.stickyWilds === true) fs.stickyWilds = true;
  else if (patch.stickyWilds === false) delete fs.stickyWilds;
  return next;
}

export function setAward(draft: Draft, count: MatchCount, value: number | null): Draft {
  const next = clone(draft);
  const awards = next.features.freeSpins.awards;
  next.features.freeSpins.awards =
    value === null
      ? without(awards, count)
      : { ...awards, [count]: clamp(value, LIMITS.freeSpinsAward) };
  return next;
}

export function setCoinValue(draft: Draft, index: number, value: number): Draft {
  const next = clone(draft);
  if (index < 0 || index >= next.stake.coinValues.length) return draft;
  next.stake.coinValues[index] = clamp(value, LIMITS.coinValue);
  return next;
}

export function addCoinValue(draft: Draft): Draft {
  if (draft.stake.coinValues.length >= LIMITS.coinValues.max) return draft;
  const next = clone(draft);
  const last = next.stake.coinValues[next.stake.coinValues.length - 1] ?? 0;
  next.stake.coinValues.push(clamp(last * 2, LIMITS.coinValue));
  return next;
}

export function removeCoinValue(draft: Draft, index: number): Draft {
  if (draft.stake.coinValues.length <= LIMITS.coinValues.min) return draft;
  if (index < 0 || index >= draft.stake.coinValues.length) return draft;
  const next = clone(draft);
  next.stake.coinValues.splice(index, 1);
  return next;
}

export type StakePatch = Partial<{ defaultCoinValue: number; creditDecimals: number }>;

export function setStake(draft: Draft, patch: StakePatch): Draft {
  const next = clone(draft);
  if (patch.defaultCoinValue !== undefined)
    next.stake.defaultCoinValue = clamp(patch.defaultCoinValue, LIMITS.coinValue);
  if (patch.creditDecimals !== undefined)
    next.stake.creditDecimals = clamp(patch.creditDecimals, LIMITS.creditDecimals);
  return next;
}
