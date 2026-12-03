/**
 * @packageDocumentation
 * Original Lucky Garage art. Runtime exports are the generated manifest
 * (atlas frames, sizes, hashes) and URLs of the generated images; the SVG
 * sources and the build pipeline are exported for tools and tests and never
 * run in the browser. See docs/RENDERING_PIPELINE.md.
 */
import { MANIFEST } from "../generated/manifest.js";

export const PACKAGE_NAME = "@lucky-garage/art" as const;

export { MANIFEST };
export type AtlasScale = (typeof MANIFEST.atlas.scales)[number];
export type AtlasFrameId = keyof typeof MANIFEST.atlas.frames;
export interface AtlasFrame {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/**
 * Bundled image URLs. `new URL(…, import.meta.url)` is the standard pattern
 * that Vite (and other bundlers) rewrite to hashed local assets; in Node it
 * resolves to file:// URLs. Nothing here is fetched from the network.
 */
export const ASSET_URLS = {
  atlas: {
    1: new URL("../generated/atlas-1x.png", import.meta.url).href,
    2: new URL("../generated/atlas-2x.png", import.meta.url).href,
  },
  grain: new URL("../generated/grain.png", import.meta.url).href,
  background: {
    landscape: new URL("../generated/background-landscape.png", import.meta.url).href,
    portrait: new URL("../generated/background-portrait.png", import.meta.url).href,
  },
} as const satisfies {
  atlas: Record<AtlasScale, string>;
  grain: string;
  background: Record<"landscape" | "portrait", string>;
};

/**
 * Rive runtime files (ADR-0059), bundled like the images above. `sparky` is
 * the mascot: rig, animations and the `sparky` state machine, with the
 * owner-provided part images embedded. Exported from the Rive editor; the
 * parts it was built from are in `rive/sparky/` (see ATTRIBUTION.md).
 */
export const RIVE_URLS = {
  sparky: new URL("../rive/sparky.riv", import.meta.url).href,
} as const;

/** Atlas frame of a symbol, or undefined for ids without authored art (e.g. studio drafts). */
export function symbolFrame(symbolId: string): AtlasFrame | undefined {
  const frames: Readonly<Record<string, AtlasFrame>> = MANIFEST.atlas.frames;
  return frames[`symbol/${symbolId}`];
}

/** Symbol ids that have authored art; the studio refuses configurations using others. */
export const SYMBOL_IDS: readonly string[] = Object.keys(MANIFEST.atlas.frames)
  .filter((id) => id.startsWith("symbol/"))
  .map((id) => id.slice("symbol/".length));

/**
 * Bundled font subsets (SIL OFL 1.1, renamed per the licence's Reserved Font
 * Name rule; see ATTRIBUTION.md). Family names are prefixed so they cannot
 * clash with a host page's fonts when registered on `document.fonts`.
 */
export const FONTS = [
  {
    family: "lucky-garage-display",
    weight: "400",
    url: new URL("../fonts/lg-display-regular.woff", import.meta.url).href,
  },
  {
    family: "lucky-garage-text",
    weight: "400",
    url: new URL("../fonts/lg-text-regular.woff", import.meta.url).href,
  },
  {
    family: "lucky-garage-text",
    weight: "700",
    url: new URL("../fonts/lg-text-bold.woff", import.meta.url).href,
  },
] as const;
