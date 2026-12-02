import {
  C,
  burst,
  circle,
  cogPath,
  ellipse,
  filterDefs,
  grin,
  groundShadow,
  inked,
  letters,
  path,
  pieEye,
  polygon,
  rect,
  regular,
  shine,
} from "./kit.js";

/**
 * Original symbol art. Each symbol is drawn into a SYMBOL_W × SYMBOL_H box
 * (the reel cell's aspect ratio) and returned as the inner SVG markup.
 * High symbols are "living" rubber-hose objects with pie-cut eyes; low
 * symbols are plain objects; specials sit on a starburst and carry a word.
 *
 * No text elements: the two words (WILD, FREE) are drawn as strokes so the
 * build needs no font.
 */

export const SYMBOL_W = 256;
export const SYMBOL_H = 224;

/** Eye ellipses [cx, cy, rx, ry] in symbol space, for blinking lids in the renderer. */
export type Eye = readonly [number, number, number, number];

const EYES = {
  car: [
    [132, 88, 13, 14],
    [162, 88, 13, 14],
  ],
  toolbox: [
    [98, 132, 16, 19],
    [158, 132, 16, 19],
  ],
  piston: [
    [104, 98, 14, 17],
    [152, 98, 14, 17],
  ],
  gear: [
    [104, 96, 15, 18],
    [152, 96, 15, 18],
  ],
  wild: [
    [88, 88, 12, 15],
    [168, 88, 12, 15],
  ],
  scatter: [
    [102, 82, 10, 13],
    [130, 82, 10, 13],
  ],
} as const satisfies Record<string, readonly Eye[]>;

const eyes = (id: keyof typeof EYES, look: readonly [number, number]): string =>
  EYES[id].map(([cx, cy, rx, ry]) => pieEye(cx, cy, rx, ry, look)).join("");

export interface SymbolArt {
  readonly id: string;
  /** Eyes that blink (living symbols only). */
  readonly eyes?: readonly Eye[];
  /** Lid colour: the skin around the eyes. */
  readonly lid?: string;
  /** Turbulence seed, so every symbol's wobble is different but fixed. */
  readonly seed: number;
  readonly draw: (p: string) => string;
}

const car = (): string =>
  [
    groundShadow(128, 196, 104),
    // body
    path(
      "M30 150 Q28 112 62 104 L92 100 Q104 62 140 60 L170 60 Q196 62 206 100 L222 108 Q238 116 236 150 Z",
      { fill: C.red },
    ),
    path("M40 148 Q42 128 64 120 L220 122 Q232 130 230 148 Z", {
      fill: C.redDark,
      stroke: null,
      extra: 'opacity="0.55"',
    }),
    // windscreen = eyes
    path("M104 100 Q112 74 138 72 L168 72 Q188 74 194 100 Z", { fill: C.white, width: 5 }),
    eyes("car", [0.25, 0.2]),
    // grille grin
    grin(52, 96, 128, 10),
    // headlamp
    circle(224, 120, 12, { fill: C.mustard, width: 5 }),
    shine("M28 136 Q32 116 56 110", 5),
    shine("M140 66 L166 66", 5),
    // wheels
    circle(78, 160, 28, { fill: C.rubber }),
    circle(78, 160, 12, { fill: C.steel, width: 5 }),
    circle(188, 160, 28, { fill: C.rubber }),
    circle(188, 160, 12, { fill: C.steel, width: 5 }),
  ].join("");

const toolbox = (): string =>
  [
    groundShadow(128, 198, 96),
    path("M88 64 Q88 36 128 36 Q168 36 168 64", { width: 12 }),
    path("M88 64 Q88 36 128 36 Q168 36 168 64", { stroke: C.steel, width: 5 }),
    rect(38, 62, 180, 40, 12, { fill: C.orange }),
    rect(32, 98, 192, 96, 14, { fill: C.red }),
    path("M42 186 L214 186 L214 140 Q170 156 42 150 Z", {
      fill: C.redDark,
      stroke: null,
      extra: 'opacity="0.45"',
    }),
    rect(112, 90, 32, 18, 4, { fill: C.mustard, width: 5 }),
    eyes("toolbox", [0.2, 0.15]),
    grin(96, 160, 162, 9),
    shine("M44 74 L120 74", 5),
    shine("M40 112 L40 168", 5),
  ].join("");

const piston = (): string =>
  [
    groundShadow(128, 200, 70),
    // connecting rod
    rect(112, 128, 32, 58, 8, { fill: C.steelDark }),
    circle(128, 188, 16, { fill: C.steel }),
    circle(128, 188, 6, { fill: C.ink, stroke: null }),
    // crown
    path("M64 46 Q64 26 128 26 Q192 26 192 46 L196 138 Q196 148 184 148 L72 148 Q60 148 60 138 Z", {
      fill: C.purple,
    }),
    path("M64 58 L192 58 M63 72 L193 72", { width: 6 }),
    path("M178 80 L192 82 L194 136 Q194 144 184 144 L168 144 Q186 120 178 80 Z", {
      fill: C.purpleDark,
      stroke: null,
      extra: 'opacity="0.6"',
    }),
    eyes("piston", [0.2, 0.25]),
    path("M108 126 Q128 140 148 126", { width: 6 }),
    shine("M72 46 Q74 34 110 32", 5),
    shine("M70 84 L70 132", 5),
  ].join("");

const gear = (): string =>
  [
    groundShadow(128, 202, 76),
    path(cogPath(128, 108, 72, 94, 10, 9), { fill: C.blue }),
    circle(128, 108, 72, { fill: C.blue, stroke: null }),
    path(
      "M172 158 A66 66 0 0 0 194 108 L200 108 A72 72 0 0 1 128 180 L128 174 A66 66 0 0 0 172 158 Z",
      { fill: C.blueDark, stroke: null, extra: 'opacity="0.55"' },
    ),
    circle(128, 108, 72, { width: 6 }),
    eyes("gear", [0.15, 0.2]),
    grin(100, 156, 128, 9),
    shine("M74 90 Q82 56 116 46", 6),
  ].join("");

const plug = (): string =>
  [
    groundShadow(128, 204, 46),
    // terminal
    rect(116, 10, 24, 20, 5, { fill: C.steel }),
    // ceramic insulator
    path("M104 30 L152 30 L158 96 L98 96 Z", { fill: C.white }),
    path("M100 52 L156 52 M101 70 L155 70", { width: 5 }),
    // hex
    polygon(
      [
        [88, 96],
        [168, 96],
        [176, 112],
        [168, 128],
        [88, 128],
        [80, 112],
      ],
      { fill: C.teal },
    ),
    path("M128 96 L128 128", { width: 5 }),
    // thread
    rect(104, 128, 48, 50, 4, { fill: C.steel }),
    path("M104 140 L152 136 M104 152 L152 148 M104 164 L152 160", { width: 4 }),
    path("M120 178 L120 196 L140 196", { width: 7 }),
    shine("M110 38 L112 88", 5),
    shine("M90 104 L104 104", 4),
  ].join("");

const oilcan = (): string =>
  [
    groundShadow(116, 200, 82),
    // spout
    path("M150 92 L232 40 L238 50 L164 112 Z", { fill: C.steel }),
    // handle
    path("M48 86 Q14 90 22 132 Q28 160 48 156", { width: 12 }),
    path("M48 86 Q14 90 22 132 Q28 160 48 156", { stroke: C.olive, width: 5 }),
    // body
    path("M46 110 Q46 84 108 82 Q170 84 170 110 L178 182 Q178 194 110 194 Q38 194 38 182 Z", {
      fill: C.olive,
    }),
    ellipse(108, 84, 46, 12, { fill: C.oliveDark, width: 6 }),
    rect(96, 62, 24, 20, 4, { fill: C.mustard, width: 5 }),
    path("M44 140 L174 140", { width: 5 }),
    // drop
    path("M236 64 Q246 82 236 88 Q226 82 236 64 Z", { fill: C.ink, width: 4 }),
    shine("M54 116 L52 176", 6),
  ].join("");

const wrench = (): string =>
  [
    groundShadow(128, 200, 92),
    `<g transform="rotate(-35 128 110)">`,
    path("M62 96 L194 96 Q202 96 202 104 L202 116 Q202 124 194 124 L62 124 Z", { fill: C.steel }),
    // open jaw
    path("M190 82 Q238 72 246 100 L222 104 L222 116 L246 120 Q238 148 190 138 Q176 110 190 82 Z", {
      fill: C.steel,
    }),
    // ring end
    circle(52, 110, 36, { fill: C.steel }),
    circle(52, 110, 16, { fill: C.paper }),
    shine("M80 102 L184 102", 5),
    `</g>`,
  ].join("");

const tyre = (): string =>
  [
    groundShadow(128, 204, 86),
    circle(128, 110, 88, { fill: C.rubber }),
    circle(128, 110, 88, {
      stroke: C.rubberDark,
      width: 14,
      extra: 'stroke-dasharray="10 14" opacity="0.9"',
    }),
    circle(128, 110, 88, { width: 7 }),
    circle(128, 110, 50, { fill: C.mustard }),
    circle(128, 110, 30, { fill: C.steel }),
    ...regular(128, 110, 40, 5, -90).map(([x, y]) =>
      circle(x, y, 5, { fill: C.ink, stroke: null }),
    ),
    circle(128, 110, 9, { fill: C.ink, stroke: null }),
    shine("M56 70 Q76 36 116 28", 7, 0.5),
  ].join("");

const nut = (): string =>
  [
    groundShadow(128, 200, 80),
    polygon(regular(128, 108, 88, 6, 0), { fill: C.brass }),
    polygon(
      regular(128, 108, 88, 6, 0)
        .slice(0, 3)
        .concat([[128, 108]]),
      { fill: C.brassDark, stroke: null, extra: 'opacity="0.5"' },
    ),
    polygon(regular(128, 108, 88, 6, 0), { width: 7 }),
    circle(128, 108, 38, { fill: C.paper }),
    circle(128, 108, 38, { stroke: C.brassDark, width: 6, extra: 'stroke-dasharray="6 9"' }),
    circle(128, 108, 38, { width: 6 }),
    shine("M60 80 L88 34", 6),
  ].join("");

const wild = (p: string): string =>
  [
    `<defs><radialGradient id="${p}glow"><stop offset="0" stop-color="${C.white}"/><stop offset="1" stop-color="${C.mustard}"/></radialGradient></defs>`,
    burst(128, 106, 72, 96, 14, `url(#${p}glow)`),
    // horseshoe magnet
    path(
      "M70 40 L70 112 Q70 166 128 166 Q186 166 186 112 L186 40 L150 40 L150 112 Q150 132 128 132 Q106 132 106 112 L106 40 Z",
      { fill: C.red },
    ),
    rect(70, 24, 36, 26, 4, { fill: C.steel }),
    rect(150, 24, 36, 26, 4, { fill: C.steel }),
    ...EYES.wild.map(
      ([cx, cy, rx, ry]) =>
        ellipse(cx, cy, rx, ry, { fill: C.white, width: 5 }) +
        ellipse(cx + 3, cy + 4, 7, 10, { fill: C.ink, stroke: null }),
    ),
    path("M112 150 Q128 160 144 150", { stroke: C.white, width: 5 }),
    shine("M80 60 L80 110", 6),
    // sparks
    path("M44 30 L56 44 M212 30 L200 44 M36 72 L52 74 M220 72 L204 74", { width: 6 }),
    // word
    rect(56, 172, 144, 44, 14, { fill: C.ink, stroke: null }),
    letters("WILD", 72, 180, 28, 7, C.mustard),
  ].join("");

const scatter = (): string =>
  [
    burst(128, 104, 68, 94, 12, C.teal, 15),
    // pump body
    rect(70, 34, 92, 140, 16, { fill: C.red }),
    // globe
    circle(116, 32, 26, { fill: C.white }),
    path("M96 28 L136 28", { width: 4 }),
    // dial window = face
    rect(82, 60, 68, 62, 12, { fill: C.paper, width: 6 }),
    ...EYES.scatter.map(
      ([cx, cy, rx, ry]) =>
        ellipse(cx, cy, rx, ry, { fill: C.white, width: 4 }) +
        ellipse(cx + 2, cy + 4, 5, 8, { fill: C.ink, stroke: null }),
    ),
    path("M102 106 Q116 116 130 106", { width: 5 }),
    // hose + nozzle
    path("M162 70 Q206 70 204 120 Q202 150 186 150", { stroke: C.rubber, width: 12 }),
    path("M162 70 Q206 70 204 120 Q202 150 186 150", { width: 4, extra: 'opacity="0.35"' }),
    rect(170, 140, 26, 32, 6, { fill: C.steel }),
    // checkered flag band
    ...Array.from({ length: 8 }, (_, i) =>
      rect(72 + i * 11, 128, 11, 11, 0, { fill: i % 2 === 0 ? C.ink : C.white, stroke: null }),
    ),
    ...Array.from({ length: 8 }, (_, i) =>
      rect(72 + i * 11, 139, 11, 11, 0, { fill: i % 2 === 1 ? C.ink : C.white, stroke: null }),
    ),
    rect(70, 34, 92, 140, 16, { width: 7 }),
    shine("M78 46 L78 118", 5),
    // word
    rect(56, 176, 144, 42, 14, { fill: C.ink, stroke: null }),
    letters("FREE", 70, 184, 26, 7, C.mustard),
  ].join("");

export const SYMBOLS: readonly SymbolArt[] = [
  { id: "car", seed: 11, draw: car, eyes: EYES.car, lid: C.red },
  { id: "toolbox", seed: 12, draw: toolbox, eyes: EYES.toolbox, lid: C.red },
  { id: "piston", seed: 13, draw: piston, eyes: EYES.piston, lid: C.purple },
  { id: "gear", seed: 14, draw: gear, eyes: EYES.gear, lid: C.blue },
  { id: "plug", seed: 15, draw: plug },
  { id: "oilcan", seed: 16, draw: oilcan },
  { id: "wrench", seed: 17, draw: wrench },
  { id: "tyre", seed: 18, draw: tyre },
  { id: "nut", seed: 19, draw: nut },
  { id: "wild", seed: 20, draw: wild, eyes: EYES.wild, lid: C.red },
  { id: "scatter", seed: 21, draw: scatter, eyes: EYES.scatter, lid: C.paper },
];

/** Full SVG for one symbol at `scale` (1 = 256×224). */
export function symbolSvg(art: SymbolArt, scale = 1): string {
  const p = `s-${art.id}-`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${SYMBOL_W * scale}" height="${SYMBOL_H * scale}" viewBox="0 0 ${SYMBOL_W} ${SYMBOL_H}">${filterDefs(p, art.seed)}${inked(p, art.draw(p))}</svg>`;
}
