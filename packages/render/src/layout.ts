/**
 * Responsive layout as pure functions. The scene is laid out in a fixed
 * logical space (1920×1080 landscape or 1080×1920 portrait) and scaled
 * uniformly to fit the container, letterboxed and centred.
 */

export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export type Orientation = "landscape" | "portrait";

export interface Layout {
  readonly orientation: Orientation;
  /** Logical size of the scene. */
  readonly width: number;
  readonly height: number;
  /** Uniform scale from logical to CSS pixels, and the centring offset in CSS pixels. */
  readonly scale: number;
  readonly offsetX: number;
  readonly offsetY: number;
  readonly title: Rect;
  readonly reels: Rect;
  readonly cell: { readonly width: number; readonly height: number };
  readonly banner: Rect;
  readonly hud: Rect;
  /** Mascot placement: feet position and scale (rig units → logical). */
  readonly mascot: { readonly x: number; readonly y: number; readonly scale: number };
}

export const LOGICAL = {
  landscape: { width: 1920, height: 1080 },
  portrait: { width: 1080, height: 1920 },
} as const;

const REELS = 5;
const ROWS = 3;

export function orientationFor(viewWidth: number, viewHeight: number): Orientation {
  return viewHeight > viewWidth ? "portrait" : "landscape";
}

export function computeLayout(viewWidth: number, viewHeight: number): Layout {
  const width = Math.max(1, viewWidth);
  const height = Math.max(1, viewHeight);
  const orientation = orientationFor(width, height);
  const logical = LOGICAL[orientation];
  const scale = Math.min(width / logical.width, height / logical.height);
  const offsetX = (width - logical.width * scale) / 2;
  const offsetY = (height - logical.height * scale) / 2;

  if (orientation === "landscape") {
    const cell = { width: 250, height: 220 };
    const reels = centred(logical.width, 166, cell.width * REELS, cell.height * ROWS);
    return {
      orientation,
      width: logical.width,
      height: logical.height,
      scale,
      offsetX,
      offsetY,
      title: { x: 0, y: 6, width: logical.width, height: 130 },
      reels,
      cell,
      banner: { x: reels.x, y: reels.y + reels.height / 2 - 120, width: reels.width, height: 240 },
      hud: { x: 160, y: 880, width: logical.width - 320, height: 180 },
      // In the left gutter beside the reels, standing on the HUD line.
      mascot: { x: 178, y: 868, scale: 1 },
    };
  }
  const cell = { width: 200, height: 200 };
  const reels = centred(logical.width, 420, cell.width * REELS, cell.height * ROWS);
  return {
    orientation,
    width: logical.width,
    height: logical.height,
    scale,
    offsetX,
    offsetY,
    title: { x: 0, y: 120, width: logical.width, height: 200 },
    reels,
    cell,
    banner: { x: reels.x, y: reels.y + reels.height / 2 - 120, width: reels.width, height: 240 },
    hud: { x: 40, y: 1180, width: logical.width - 80, height: 640 },
    // HUD's left column, below the balance and left of the spin button.
    mascot: { x: 190, y: 1800, scale: 0.62 },
  };
}

function centred(totalWidth: number, y: number, width: number, height: number): Rect {
  return { x: (totalWidth - width) / 2, y, width, height };
}

/** Centre of the cell at (reel, row) in logical coordinates. */
export function cellCentre(layout: Layout, reel: number, row: number): { x: number; y: number } {
  return {
    x: layout.reels.x + (reel + 0.5) * layout.cell.width,
    y: layout.reels.y + (row + 0.5) * layout.cell.height,
  };
}

/** Converts a point in CSS pixels of the canvas to logical coordinates. */
export function toLogical(layout: Layout, x: number, y: number): { x: number; y: number } {
  return { x: (x - layout.offsetX) / layout.scale, y: (y - layout.offsetY) / layout.scale };
}
