import { ImageSource, Rectangle, Texture } from "pixi.js";
import type { TextureSource } from "pixi.js";
import { ASSET_URLS, FONTS, MANIFEST, symbolFrame } from "@lucky-garage/art";
import type { AtlasScale } from "@lucky-garage/art";

/**
 * Loads the generated art for one GameView instance. Textures are created
 * from this instance's own image sources (no global Pixi `Assets` cache), so
 * `destroy()` frees exactly what this view loaded and repeated mount/unmount
 * leaves nothing behind.
 */

export type Orientation = "landscape" | "portrait";

export interface ArtAssets {
  readonly scale: AtlasScale;
  /** Atlas texture for an authored symbol id; undefined for ids without art. */
  symbol(id: string): Texture | undefined;
  /** Any atlas frame by id (mascot parts, effects); undefined if absent. */
  frame(id: string): Texture | undefined;
  /** Atlas texture of the nine-slice reel frame. */
  readonly reelFrame: Texture;
  readonly grain: Texture;
  readonly background: Readonly<Record<Orientation, Texture>>;
  destroy(): void;
}

export type ImageLoader = (url: string) => Promise<HTMLImageElement | ImageBitmap>;

export const loadImage: ImageLoader = async (url) => {
  const img = new Image();
  img.decoding = "async";
  img.src = url;
  await img.decode();
  return img;
};

/**
 * Picks the atlas resolution: the 2x atlas when one logical pixel covers
 * more than ~1.1 device pixels (HiDPI screens, large windows), else 1x.
 */
export function chooseAtlasScale(devicePixelsPerLogical: number): AtlasScale {
  return devicePixelsPerLogical > 1.1 ? 2 : 1;
}

/** Image resolution relative to the logical size (backgrounds are rendered at half size). */
const BACKGROUND_RESOLUTION = 0.5;

export async function loadArt(
  scale: AtlasScale,
  load: ImageLoader = loadImage,
): Promise<ArtAssets> {
  const [atlasImg, grainImg, landImg, portImg] = await Promise.all([
    load(ASSET_URLS.atlas[scale]),
    load(ASSET_URLS.grain),
    load(ASSET_URLS.background.landscape),
    load(ASSET_URLS.background.portrait),
  ]);
  const sources: TextureSource[] = [];
  const source = (resource: HTMLImageElement | ImageBitmap, resolution: number, repeat = false) => {
    const s = new ImageSource({
      resource,
      resolution,
      scaleMode: "linear",
      autoGenerateMipmaps: !repeat,
      addressMode: repeat ? "repeat" : "clamp-to-edge",
    });
    sources.push(s);
    return s;
  };
  const atlas = source(atlasImg, scale);
  const textures = new Map<string, Texture>();
  const frameTexture = (id: string, f: { x: number; y: number; w: number; h: number }) => {
    const t = new Texture({ source: atlas, frame: new Rectangle(f.x, f.y, f.w, f.h) });
    textures.set(id, t);
    return t;
  };
  const reelFrame = frameTexture("frame", MANIFEST.atlas.frames.frame);
  const frames: Readonly<Record<string, { x: number; y: number; w: number; h: number }>> =
    MANIFEST.atlas.frames;
  const grain = new Texture({ source: source(grainImg, 1, true) });
  const background = {
    landscape: new Texture({ source: source(landImg, BACKGROUND_RESOLUTION) }),
    portrait: new Texture({ source: source(portImg, BACKGROUND_RESOLUTION) }),
  };
  let destroyed = false;
  return {
    scale,
    reelFrame,
    grain,
    frame(id) {
      const existing = textures.get(id);
      if (existing) return existing;
      const f = frames[id];
      return f === undefined ? undefined : frameTexture(id, f);
    },
    background,
    symbol(id) {
      const existing = textures.get(`symbol/${id}`);
      if (existing) return existing;
      const f = symbolFrame(id);
      return f === undefined ? undefined : frameTexture(`symbol/${id}`, f);
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      for (const t of [...textures.values(), grain, background.landscape, background.portrait])
        t.destroy(false);
      textures.clear();
      for (const s of sources) s.destroy();
      for (const img of [atlasImg, grainImg, landImg, portImg]) if ("close" in img) img.close();
    },
  };
}

export const DISPLAY_FONT = `${FONTS[0].family}, system-ui, sans-serif`;
export const TEXT_FONT = `${FONTS[1].family}, system-ui, sans-serif`;

/**
 * Registers the bundled fonts on the document once. Fonts are document-global
 * by nature (a shadow root cannot scope them), so they are added idempotently
 * and never removed: repeated mounts reuse the same three FontFace objects.
 */
export async function ensureFonts(fonts: FontFaceSet = document.fonts): Promise<void> {
  const present = new Set<string>();
  fonts.forEach((face) => present.add(`${face.family.replace(/"/g, "")}/${face.weight}`));
  await Promise.all(
    FONTS.map(async ({ family, weight, url }) => {
      if (present.has(`${family}/${weight}`)) return;
      const face = new FontFace(family, `url(${url}) format("woff")`, { weight, display: "block" });
      fonts.add(face);
      await face.load();
    }),
  );
}
