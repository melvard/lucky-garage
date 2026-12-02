/**
 * Drawing kit for the Lucky Garage art style: 1930s rubber-hose cartoon,
 * thick ink outlines, flat print colours, cel shading, pie-cut eyes, a slight
 * hand-drawn wobble and paper grain. Everything is plain SVG built from
 * strings, so it renders identically with resvg at build time.
 *
 * Every function takes the id prefix `p` of the item being drawn, so filter
 * and gradient ids stay unique when many items share one atlas document.
 */

export const C = {
  ink: "#1d1a16",
  paper: "#f4ead5",
  paperShade: "#e3d3b0",
  white: "#fffaf0",
  red: "#c8402f",
  redDark: "#8f2a1f",
  orange: "#e0892f",
  orangeDark: "#a85d1c",
  mustard: "#e6b83a",
  mustardDark: "#b38720",
  teal: "#3f8f86",
  tealDark: "#2a625c",
  blue: "#3c6e9e",
  blueDark: "#264b6e",
  olive: "#7d8b3a",
  oliveDark: "#556024",
  purple: "#7a4a8c",
  purpleDark: "#52305f",
  steel: "#a3adb5",
  steelDark: "#66717a",
  brass: "#c99a3b",
  brassDark: "#8e6a22",
  rubber: "#34302c",
  rubberDark: "#1f1c19",
  pink: "#e98b7c",
  skin: "#f1c79b",
  skinDark: "#d39d6e",
  brown: "#7a4b2a",
  brownDark: "#4e2f1a",
} as const;

export const INK_WIDTH = 7;

/** Rounds coordinates so the generated SVG text is stable and compact. */
export const r2 = (n: number): number => Math.round(n * 100) / 100;

export interface ShapeStyle {
  readonly fill?: string;
  readonly stroke?: string | null;
  readonly width?: number;
  readonly extra?: string;
}

export function attrs({
  fill = "none",
  stroke = C.ink,
  width = INK_WIDTH,
  extra = "",
}: ShapeStyle): string {
  const s =
    stroke === null
      ? ""
      : ` stroke="${stroke}" stroke-width="${width}" stroke-linejoin="round" stroke-linecap="round"`;
  return `fill="${fill}"${s}${extra ? ` ${extra}` : ""}`;
}

export const path = (d: string, style: ShapeStyle = {}): string =>
  `<path d="${d}" ${attrs(style)}/>`;
export const circle = (cx: number, cy: number, rad: number, style: ShapeStyle = {}): string =>
  `<circle cx="${r2(cx)}" cy="${r2(cy)}" r="${r2(rad)}" ${attrs(style)}/>`;
export const ellipse = (
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  style: ShapeStyle = {},
): string =>
  `<ellipse cx="${r2(cx)}" cy="${r2(cy)}" rx="${r2(rx)}" ry="${r2(ry)}" ${attrs(style)}/>`;
export const rect = (
  x: number,
  y: number,
  w: number,
  h: number,
  rad: number,
  style: ShapeStyle = {},
): string =>
  `<rect x="${r2(x)}" y="${r2(y)}" width="${r2(w)}" height="${r2(h)}" rx="${r2(rad)}" ${attrs(style)}/>`;
export const polygon = (
  points: readonly (readonly [number, number])[],
  style: ShapeStyle = {},
): string =>
  `<polygon points="${points.map(([x, y]) => `${r2(x)},${r2(y)}`).join(" ")}" ${attrs(style)}/>`;
export const polyline = (
  points: readonly (readonly [number, number])[],
  style: ShapeStyle = {},
): string =>
  `<polyline points="${points.map(([x, y]) => `${r2(x)},${r2(y)}`).join(" ")}" ${attrs(style)}/>`;

/** A highlight stroke (light, no ink), the classic print "shine". */
export const shine = (d: string, width = 6, opacity = 0.75): string =>
  path(d, { stroke: C.white, width, extra: `opacity="${opacity}"` });

/** Ground shadow ellipse under a symbol. */
export const groundShadow = (cx: number, cy: number, rx: number, ry = 12): string =>
  ellipse(cx, cy, rx, ry, { fill: C.ink, stroke: null, extra: 'opacity="0.16"' });

/**
 * Pie-cut eye: white oval with ink outline, black pupil with a wedge cut out.
 * `look` shifts the pupil, in fractions of the eye radius.
 */
export function pieEye(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  look: readonly [number, number] = [0.15, 0.1],
): string {
  const px = cx + look[0] * rx;
  const py = cy + look[1] * ry;
  const prx = rx * 0.58;
  const pry = ry * 0.68;
  const wedge = `M${r2(px)} ${r2(py)} L${r2(px + prx * 0.35)} ${r2(py - pry * 1.05)} L${r2(px + prx * 1.05)} ${r2(py - pry * 0.45)} Z`;
  return [
    ellipse(cx, cy, rx, ry, { fill: C.white, width: 5 }),
    ellipse(px, py, prx, pry, { fill: C.ink, stroke: null }),
    path(wedge, { fill: C.white, stroke: null }),
  ].join("");
}

/** A wide cartoon grin from (x1, y) to (x2, y) with depth `d`. */
export function grin(x1: number, x2: number, y: number, d: number, tongue = true): string {
  const mid = (x1 + x2) / 2;
  const mouth = `M${r2(x1)} ${r2(y)} Q${r2(mid)} ${r2(y + d * 2)} ${r2(x2)} ${r2(y)} Q${r2(mid)} ${r2(y + d * 0.6)} ${r2(x1)} ${r2(y)} Z`;
  const t = tongue
    ? ellipse(mid + (x2 - x1) * 0.08, y + d * 0.95, (x2 - x1) * 0.16, d * 0.32, {
        fill: C.pink,
        stroke: null,
      })
    : "";
  return `<g>${path(mouth, { fill: C.redDark, width: 5 })}${t}${path(`M${r2(x1 - 4)} ${r2(y - 3)} Q${r2(x1)} ${r2(y + 4)} ${r2(x1 + 6)} ${r2(y + 1)}`, { width: 4 })}${path(`M${r2(x2 + 4)} ${r2(y - 3)} Q${r2(x2)} ${r2(y + 4)} ${r2(x2 - 6)} ${r2(y + 1)}`, { width: 4 })}</g>`;
}

/** Starburst behind special symbols. */
export function burst(
  cx: number,
  cy: number,
  inner: number,
  outer: number,
  rays: number,
  fill: string,
  rotate = 0,
): string {
  const pts: [number, number][] = [];
  for (let i = 0; i < rays * 2; i += 1) {
    const a = (Math.PI * i) / rays + (rotate * Math.PI) / 180;
    const rad = i % 2 === 0 ? outer : inner;
    pts.push([cx + Math.cos(a) * rad, cy + Math.sin(a) * rad]);
  }
  return polygon(pts, { fill, width: 5 });
}

/**
 * Filters shared by every item: wobble (hand-drawn lines) and grain (sparse
 * ink speckle, the print texture). The grain is kept sparse on purpose: a
 * dense per-pixel grain tripled the PNG size (2x atlas 1.9 MiB vs 0.7 MiB).
 */
export function filterDefs(p: string, seed: number, wobble = 3.2): string {
  return `<defs>
<filter id="${p}wob" x="-8%" y="-8%" width="116%" height="116%" color-interpolation-filters="sRGB">
<feTurbulence type="fractalNoise" baseFrequency="0.03" numOctaves="2" seed="${seed}" result="n"/>
<feDisplacementMap in="SourceGraphic" in2="n" scale="${wobble}" xChannelSelector="R" yChannelSelector="G"/>
</filter>
<filter id="${p}grain" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB">
<feTurbulence type="fractalNoise" baseFrequency="0.75" numOctaves="1" seed="${seed + 7}" result="t"/>
<feColorMatrix in="t" type="matrix" values="0 0 0 0 0.11 0 0 0 0 0.10 0 0 0 0 0.09 0 0 0 1.4 -0.9" result="g"/>
<feComposite in="g" in2="SourceAlpha" operator="in" result="gi"/>
<feMerge><feMergeNode in="SourceGraphic"/><feMergeNode in="gi"/></feMerge>
</filter>
</defs>`;
}

/** Wraps a drawing in the wobble and grain filters. */
export const inked = (p: string, body: string): string =>
  `<g filter="url(#${p}grain)"><g filter="url(#${p}wob)">${body}</g></g>`;

/** Points of a regular polygon (e.g. a hex nut), starting at `rotate` degrees. */
export function regular(
  cx: number,
  cy: number,
  rad: number,
  sides: number,
  rotate = 0,
): [number, number][] {
  return Array.from({ length: sides }, (_, i) => {
    const a = ((rotate + (360 * i) / sides) * Math.PI) / 180;
    return [cx + Math.cos(a) * rad, cy + Math.sin(a) * rad] as [number, number];
  });
}

/** Cog outline path: `teeth` trapezoid teeth between `root` and `outer` radius. */
export function cogPath(
  cx: number,
  cy: number,
  root: number,
  outer: number,
  teeth: number,
  rotate = 0,
): string {
  const parts: string[] = [];
  const step = (Math.PI * 2) / teeth;
  for (let i = 0; i < teeth; i += 1) {
    const a = i * step + (rotate * Math.PI) / 180;
    const pts: [number, number, number][] = [
      [root, a - step * 0.3, 0],
      [outer, a - step * 0.17, 0],
      [outer, a + step * 0.17, 0],
      [root, a + step * 0.3, 0],
    ];
    for (const [rad, ang] of pts) {
      parts.push(
        `${parts.length === 0 ? "M" : "L"}${r2(cx + Math.cos(ang) * rad)} ${r2(cy + Math.sin(ang) * rad)}`,
      );
    }
  }
  return `${parts.join(" ")} Z`;
}

/** Thick round-capped stroke letters for short words (W, I, L, D, F, R, E). */
export function letters(
  word: string,
  x: number,
  y: number,
  h: number,
  width: number,
  colour: string,
): string {
  const w = h * 0.62;
  const gap = h * 0.22;
  let cursor = x;
  const out: string[] = [];
  for (const ch of word) {
    const L = (pts: [number, number][]) =>
      polyline(
        pts.map(([u, v]) => [cursor + u * w, y + v * h]),
        { stroke: colour, width },
      );
    switch (ch) {
      case "W":
        out.push(
          L([
            [0, 0],
            [0.22, 1],
            [0.5, 0.35],
            [0.78, 1],
            [1, 0],
          ]),
        );
        cursor += w * 1.25;
        break;
      case "I":
        out.push(
          L([
            [0.1, 0],
            [0.1, 1],
          ]),
        );
        cursor += w * 0.25;
        break;
      case "L":
        out.push(
          L([
            [0, 0],
            [0, 1],
            [0.8, 1],
          ]),
        );
        cursor += w * 0.8;
        break;
      case "D":
        out.push(
          path(
            `M${r2(cursor)} ${r2(y)} L${r2(cursor)} ${r2(y + h)} L${r2(cursor + w * 0.35)} ${r2(y + h)} Q${r2(cursor + w * 1.05)} ${r2(y + h)} ${r2(cursor + w * 1.05)} ${r2(y + h / 2)} Q${r2(cursor + w * 1.05)} ${r2(y)} ${r2(cursor + w * 0.35)} ${r2(y)} Z`,
            { stroke: colour, width },
          ),
        );
        cursor += w * 1.05;
        break;
      case "F":
        out.push(
          L([
            [0.75, 0],
            [0, 0],
            [0, 1],
          ]),
          L([
            [0, 0.48],
            [0.6, 0.48],
          ]),
        );
        cursor += w * 0.75;
        break;
      case "E":
        out.push(
          L([
            [0.75, 0],
            [0, 0],
            [0, 1],
            [0.75, 1],
          ]),
          L([
            [0, 0.5],
            [0.6, 0.5],
          ]),
        );
        cursor += w * 0.75;
        break;
      case "R":
        out.push(
          path(
            `M${r2(cursor)} ${r2(y + h)} L${r2(cursor)} ${r2(y)} L${r2(cursor + w * 0.45)} ${r2(y)} Q${r2(cursor + w * 0.9)} ${r2(y)} ${r2(cursor + w * 0.9)} ${r2(y + h * 0.27)} Q${r2(cursor + w * 0.9)} ${r2(y + h * 0.54)} ${r2(cursor + w * 0.45)} ${r2(y + h * 0.54)} L${r2(cursor)} ${r2(y + h * 0.54)} M${r2(cursor + w * 0.45)} ${r2(y + h * 0.54)} L${r2(cursor + w * 0.9)} ${r2(y + h)}`,
            { stroke: colour, width },
          ),
        );
        cursor += w * 0.9;
        break;
      default:
        throw new Error(`No glyph for "${ch}"`);
    }
    cursor += gap;
  }
  return out.join("");
}
