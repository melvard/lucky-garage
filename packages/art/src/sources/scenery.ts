import { C, circle, filterDefs, inked, path, r2, rect } from "./kit.js";

/**
 * Non-symbol art: the reel frame (a nine-slice panel), the paper-grain tile
 * and the two garage backgrounds. All original, all generated here.
 */

/** Nine-slice reel frame. The corners are FRAME_BORDER wide; edges stretch. */
export const FRAME_SIZE = 192;
export const FRAME_BORDER = 64;

function roundRectPath(x: number, y: number, w: number, h: number, rad: number): string {
  return `M${x + rad} ${y} H${x + w - rad} A${rad} ${rad} 0 0 1 ${x + w} ${y + rad} V${y + h - rad} A${rad} ${rad} 0 0 1 ${x + w - rad} ${y + h} H${x + rad} A${rad} ${rad} 0 0 1 ${x} ${y + h - rad} V${y + rad} A${rad} ${rad} 0 0 1 ${x + rad} ${y} Z`;
}

export function frameBody(): string {
  const s = FRAME_SIZE;
  // Rivets only in the corners: edges and centre are stretched by the nine-slice.
  const rivets = [
    [30, 30],
    [s - 30, 30],
    [30, s - 30],
    [s - 30, s - 30],
  ].map(([x, y]) => circle(x ?? 0, y ?? 0, 6, { fill: C.brass, width: 4 }));
  return [
    // outer plate with the window cut out (even-odd)
    path(
      `${roundRectPath(6, 6, s - 12, s - 12, 30)} ${roundRectPath(46, 46, s - 92, s - 92, 14)}`,
      {
        fill: C.teal,
        width: 8,
        extra: 'fill-rule="evenodd"',
      },
    ),
    // inner shadow band
    rect(14, 14, s - 28, s - 28, 24, { fill: "none", stroke: C.tealDark, width: 8 }),
    // window cut: transparent, the renderer draws the reel backing behind it
    // (a stretched paper texture in the centre slice would smear the grain)
    rect(46, 46, s - 92, s - 92, 14, { fill: "none", width: 8 }),
    // highlight on the top edge
    path(`M38 14 L${s - 38} 14`, { stroke: C.white, width: 5, extra: 'opacity="0.6"' }),
    ...rivets,
  ].join("");
}

export function frameSvg(scale = 1): string {
  const p = "frame-";
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${FRAME_SIZE * scale}" height="${FRAME_SIZE * scale}" viewBox="0 0 ${FRAME_SIZE} ${FRAME_SIZE}">${filterDefs(p, 31, 1.6)}${inked(p, frameBody())}</svg>`;
}

/** Seamless paper-grain tile (alpha noise in ink colour), overlaid at low alpha. */
export const GRAIN_SIZE = 256;

export function grainSvg(): string {
  const s = GRAIN_SIZE;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}" viewBox="0 0 ${s} ${s}">
<filter id="g" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB">
<feTurbulence type="fractalNoise" baseFrequency="0.5" numOctaves="2" seed="41" stitchTiles="stitch" result="t"/>
<feColorMatrix in="t" type="matrix" values="0 0 0 0 0.114 0 0 0 0 0.102 0 0 0 0 0.086 0 0 0 1.6 -0.62"/>
</filter>
<rect width="${s}" height="${s}" filter="url(#g)"/>
</svg>`;
}

export type Orientation = "landscape" | "portrait";
export const BACKGROUND_SIZE: Readonly<Record<Orientation, { width: number; height: number }>> = {
  landscape: { width: 1920, height: 1080 },
  portrait: { width: 1080, height: 1920 },
};

/**
 * Garage wall: sunburst rays from behind the reels, plank seams, a
 * checkered floor stripe and a few tool silhouettes on hooks. Rendered
 * at half resolution; it is a soft backdrop, and the grain tile adds the
 * fine texture at full resolution.
 */
export function backgroundSvg(orientation: Orientation, scale = 0.5): string {
  const { width: W, height: H } = BACKGROUND_SIZE[orientation];
  const cx = W / 2;
  const cy = orientation === "landscape" ? H * 0.47 : H * 0.36;
  const reach = Math.hypot(W, H);
  const rays: string[] = [];
  const n = 28;
  for (let i = 0; i < n; i += 2) {
    const a0 = (Math.PI * 2 * i) / n;
    const a1 = (Math.PI * 2 * (i + 1)) / n;
    rays.push(
      `M${r2(cx)} ${r2(cy)} L${r2(cx + Math.cos(a0) * reach)} ${r2(cy + Math.sin(a0) * reach)} L${r2(cx + Math.cos(a1) * reach)} ${r2(cy + Math.sin(a1) * reach)} Z`,
    );
  }
  const floorY = orientation === "landscape" ? H - 120 : H - 160;
  const checks: string[] = [];
  const sq = 40;
  for (let x = 0, i = 0; x < W; x += sq, i += 1) {
    checks.push(
      rect(x, floorY + (i % 2 === 0 ? 0 : sq), sq, sq, 0, {
        fill: C.ink,
        stroke: null,
        extra: 'opacity="0.75"',
      }),
    );
  }
  const planks: string[] = [];
  for (let y = 90; y < floorY; y += 150) {
    planks.push(
      path(`M0 ${y} L${W} ${y}`, { stroke: C.orangeDark, width: 4, extra: 'opacity="0.35"' }),
    );
  }
  const silhouettes = (x: number, y: number, flip: boolean): string => {
    const t = `translate(${x} ${y}) scale(${flip ? -1.4 : 1.4} 1.4)`;
    return `<g transform="${t}" opacity="0.16">${[
      circle(0, 0, 6, { fill: C.ink, stroke: null }),
      path("M0 6 L0 30", { width: 5 }),
      path("M-10 30 L10 30 L14 120 Q0 132 -14 120 Z", { fill: C.ink, stroke: null }),
      circle(60, 0, 6, { fill: C.ink, stroke: null }),
      path("M60 6 L60 26", { width: 5 }),
      path("M44 26 Q60 10 76 26 L70 34 L64 28 L64 130 L56 130 L56 28 L50 34 Z", {
        fill: C.ink,
        stroke: null,
      }),
    ].join("")}</g>`;
  };
  const sideX = orientation === "landscape" ? 60 : 70;
  const sideY = orientation === "landscape" ? 260 : 120;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W * scale}" height="${H * scale}" viewBox="0 0 ${W} ${H}">
<defs><radialGradient id="bgv" cx="0.5" cy="${r2(cy / H)}" r="0.75"><stop offset="0.35" stop-color="${C.ink}" stop-opacity="0"/><stop offset="1" stop-color="${C.ink}" stop-opacity="0.45"/></radialGradient></defs>
<rect width="${W}" height="${H}" fill="${C.orange}"/>
<path d="${rays.join(" ")}" fill="${C.mustard}" opacity="0.55"/>
${planks.join("")}
${silhouettes(sideX, sideY, false)}${silhouettes(W - sideX, sideY, true)}
<rect x="0" y="${floorY}" width="${W}" height="${H - floorY}" fill="${C.paperShade}"/>
${checks.join("")}
<path d="M0 ${floorY} L${W} ${floorY}" stroke="${C.ink}" stroke-width="8"/>
<rect width="${W}" height="${H}" fill="url(#bgv)"/>
</svg>`;
}
