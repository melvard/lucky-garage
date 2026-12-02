import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { C } from "../src/sources/kit.js";
import { BACKGROUND_SIZE, backgroundSvg, frameSvg } from "../src/sources/scenery.js";
import { SYMBOLS, SYMBOL_H, SYMBOL_W, symbolSvg } from "../src/sources/symbols.js";
import { nodeDeps } from "./render.js";

/**
 * Review sheet for visual approval (docs/art/contact-sheet.png): every
 * symbol at 1x on paper in paytable order, the frame, and both backgrounds
 * scaled down. Not used at runtime.
 */
const inner = (svg: string) => {
  const open = /^<svg[^>]*\bviewBox="([^"]+)"[^>]*>/.exec(svg);
  if (!open?.[1]) throw new Error("SVG without viewBox");
  return { viewBox: open[1], body: svg.slice(open[0].length, svg.lastIndexOf("</svg>")) };
};
const place = (svg: string, x: number, y: number, w: number, h: number) => {
  const s = inner(svg);
  return `<svg x="${x}" y="${y}" width="${w}" height="${h}" viewBox="${s.viewBox}">${s.body}</svg>`;
};

const cols = 6;
const gap = 16;
const cellW = SYMBOL_W + gap;
const cellH = SYMBOL_H + gap;
const width = cols * cellW + gap;
const parts: string[] = [];
const tiles = [...SYMBOLS.map((s) => symbolSvg(s)), frameSvg()];
tiles.forEach((svg, i) => {
  const x = gap + (i % cols) * cellW;
  const y = gap + Math.floor(i / cols) * cellH;
  parts.push(
    `<rect x="${x}" y="${y}" width="${SYMBOL_W}" height="${SYMBOL_H}" rx="12" fill="${C.paper}" stroke="${C.paperShade}" stroke-width="2"/>`,
  );
  const w = i < SYMBOLS.length ? SYMBOL_W : SYMBOL_H;
  parts.push(place(svg, x + (SYMBOL_W - w) / 2, y, w, SYMBOL_H));
});
const bgY = gap + 2 * cellH;
const land = BACKGROUND_SIZE.landscape;
const lw = 2 * cellW + SYMBOL_W;
const lh = Math.round((lw * land.height) / land.width);
const ph = lh;
const pw = Math.round((ph * land.height) / land.width);
parts.push(place(backgroundSvg("landscape"), gap, bgY, lw, lh));
parts.push(place(backgroundSvg("portrait"), gap * 2 + lw, bgY, pw, ph));
const height = bgY + lh + gap;
const doc = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><rect width="${width}" height="${height}" fill="#d9ccb0"/>${parts.join("")}</svg>`;
const out = join(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "..",
  "docs",
  "art",
  "contact-sheet.png",
);
writeFileSync(out, nodeDeps.render(doc));
process.stdout.write(`wrote ${out}\n`);
