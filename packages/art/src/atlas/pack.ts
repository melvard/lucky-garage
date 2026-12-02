/**
 * Deterministic shelf packer. Items are placed in the order given (callers
 * pass a fixed order), left to right, wrapping to a new shelf when the row
 * would exceed `maxWidth`. Integer positions in 1x units, so every scale
 * (1x, 2x) lands on whole pixels.
 */

export interface PackItem {
  readonly id: string;
  readonly width: number;
  readonly height: number;
}

export interface PackedFrame {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export interface PackResult {
  readonly width: number;
  readonly height: number;
  readonly frames: Readonly<Record<string, PackedFrame>>;
}

export function pack(items: readonly PackItem[], maxWidth: number, padding: number): PackResult {
  const frames: Record<string, PackedFrame> = {};
  let x = padding;
  let y = padding;
  let shelf = 0;
  let width = 0;
  for (const item of items) {
    if (
      !Number.isInteger(item.width) ||
      !Number.isInteger(item.height) ||
      item.width <= 0 ||
      item.height <= 0
    ) {
      throw new Error(`Item "${item.id}" needs positive integer size`);
    }
    if (item.width + 2 * padding > maxWidth)
      throw new Error(`Item "${item.id}" wider than the atlas`);
    if (item.id in frames) throw new Error(`Duplicate item "${item.id}"`);
    if (x + item.width + padding > maxWidth) {
      x = padding;
      y += shelf + padding;
      shelf = 0;
    }
    frames[item.id] = { x, y, w: item.width, h: item.height };
    x += item.width + padding;
    shelf = Math.max(shelf, item.height);
    width = Math.max(width, x);
  }
  return { width, height: y + shelf + padding, frames };
}

/** True when no two frames overlap and all lie inside the atlas. */
export function framesAreDisjoint(result: PackResult): boolean {
  const list = Object.values(result.frames);
  for (const [i, a] of list.entries()) {
    if (a.x < 0 || a.y < 0 || a.x + a.w > result.width || a.y + a.h > result.height) return false;
    for (const b of list.slice(i + 1)) {
      if (a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h) return false;
    }
  }
  return true;
}
