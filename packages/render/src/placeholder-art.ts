import { Container, Graphics, Text } from "pixi.js";
import type { Renderer, Texture } from "pixi.js";
import type { SymbolDef } from "@lucky-garage/domain";

/**
 * Fallback symbol art: a rounded tile with a short label, drawn once per
 * configuration. Since M5 the authored atlas covers every canonical symbol,
 * so these tiles appear only for ids without authored art (e.g. a studio
 * draft that adds a symbol); such ids get a colour from their tier.
 */

const PALETTE: Record<string, { fill: number; label: string }> = {
  car: { fill: 0xc0392b, label: "CAR" },
  toolbox: { fill: 0xd35400, label: "TOOL\nBOX" },
  piston: { fill: 0x8e44ad, label: "PIS\nTON" },
  gear: { fill: 0x2c7fb8, label: "GEAR" },
  plug: { fill: 0x16a085, label: "PLUG" },
  oilcan: { fill: 0x7f8c2d, label: "OIL" },
  wrench: { fill: 0x5d6d7e, label: "WRE\nNCH" },
  tyre: { fill: 0x34495e, label: "TYRE" },
  nut: { fill: 0x95a5a6, label: "NUT" },
  wild: { fill: 0xf1c40f, label: "WILD" },
  scatter: { fill: 0xe67e22, label: "FUEL" },
};

const TIER_FILL = { high: 0x9b2d20, low: 0x2e4053, special: 0xb7950b } as const;
export const INK = 0x1d1a16;
export const PAPER = 0xf4ead5;

export function symbolStyle(symbol: SymbolDef): { fill: number; label: string } {
  return (
    PALETTE[symbol.id] ?? {
      fill: TIER_FILL[symbol.tier],
      label: symbol.name.slice(0, 4).toUpperCase(),
    }
  );
}

export function drawSymbolTexture(
  renderer: Renderer,
  symbol: SymbolDef,
  size: { width: number; height: number },
): Texture {
  const { fill, label } = symbolStyle(symbol);
  const pad = 10;
  const tile = new Graphics()
    .roundRect(pad, pad, size.width - 2 * pad, size.height - 2 * pad, 28)
    .fill({ color: fill })
    .stroke({ width: 8, color: INK });
  if (symbol.kind !== "regular") {
    tile
      .roundRect(pad + 14, pad + 14, size.width - 2 * pad - 28, size.height - 2 * pad - 28, 18)
      .stroke({ width: 5, color: PAPER });
  }
  const text = new Text({
    text: label,
    style: {
      fontFamily: "system-ui, -apple-system, 'Segoe UI', sans-serif",
      fontSize: label.includes("\n") ? 44 : 52,
      fontWeight: "900",
      fill: PAPER,
      align: "center",
      stroke: { color: INK, width: 6 },
      lineHeight: 50,
    },
  });
  text.anchor.set(0.5);
  text.position.set(size.width / 2, size.height / 2);
  const root = new Container();
  root.addChild(tile, text);
  const texture = renderer.generateTexture({
    target: root,
    resolution: Math.min(globalThis.devicePixelRatio || 1, 2),
  });
  root.destroy({ children: true });
  return texture;
}
