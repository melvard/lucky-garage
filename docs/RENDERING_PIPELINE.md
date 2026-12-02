# Rendering Pipeline

How the Lucky Garage art goes from source code to pixels. Decisions: ADR-0033 (render depends on art), ADR-0034 (resvg and committed generated assets), ADR-0035 (fonts).

## 1. Sources: art as code

All art is original and authored as TypeScript functions that return SVG markup, in `packages/art/src/sources/`:

| File         | Contents                                                                                                                               |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------- |
| `kit.ts`     | Palette, ink width, primitives, pie-cut eyes, grins, starbursts, cogs, stroke lettering, and the two shared filters (wobble and grain) |
| `symbols.ts` | The 11 symbols, each in a 256 × 224 box (the reel cell's aspect ratio)                                                                 |
| `scenery.ts` | The nine-slice reel frame (192 × 192, 64 px corners), the seamless grain tile and the landscape and portrait garage backgrounds        |

**Style rules.** Thick ink outline (7 px at 1x) with round joins; flat print colours with one darker cel-shade shape and one white "shine" stroke; pie-cut eyes on the four high symbols, the wild and the scatter; a ground shadow under each symbol. Two SVG filters give the printed look: `wobble` (`feTurbulence` + `feDisplacementMap`, a few pixels) makes lines hand-drawn, and `grain` adds sparse ink speckle inside the shape. Each item has its own turbulence seed, so no two wobble alike, but each is fixed.

**No text in SVG.** The two words on the specials (WILD, FREE) are drawn as strokes, so the rasteriser needs no fonts and the result cannot depend on installed system fonts.

## 2. Build: `pnpm art:build`

`packages/art/src/pipeline.ts` (`buildArt`) is pure: it receives `render(svg) → PNG bytes` and `hash(bytes) → hex`. `packages/art/tools/build.ts` calls it with resvg and SHA-256 and writes `packages/art/generated/`:

| File               | Size         | Contents                                                                        |
| ------------------ | ------------ | ------------------------------------------------------------------------------- |
| `atlas-1x.png`     | ~220 KiB     | 11 symbols + frame, 1044 × 688                                                  |
| `atlas-2x.png`     | ~650 KiB     | the same at 2088 × 1376                                                         |
| `grain.png`        | ~125 KiB     | 256 × 256 seamless grain (`stitchTiles`)                                        |
| `background-*.png` | ~160–220 KiB | garage wall at half the logical resolution (960 × 540, 540 × 960)               |
| `manifest.ts`      | —            | atlas size and frames (1x units), symbol and frame sizes, SHA-256 of every file |

**Packing.** A small shelf packer (`src/atlas/pack.ts`): fixed input order, integer positions in 1x units, 4 px padding, so the 2x atlas is the same layout doubled. The atlas is one SVG document in which each item is a nested `<svg>` (which clips it to its frame), rendered once per scale.

**Determinism.** resvg is a pure-Rust renderer; with system fonts disabled and no text, the same SVG gives the same bytes. `packages/art/test/build.test.ts` builds twice in memory and compares bytes, then compares the build with the committed `generated/` files (so a forgotten `pnpm art:build` fails CI).

**Size trade-off.** Dense per-pixel grain tripled the PNG size (2x atlas 1.9 MiB); the grain is therefore sparse speckle (0.65 MiB), and the background gets fine texture from the tiled grain overlay instead.

## 3. Runtime

`@lucky-garage/art` exports `MANIFEST`, `ASSET_URLS`, `FONTS` and `symbolFrame(id)`. URLs use `new URL("../generated/…", import.meta.url)`, which Vite turns into hashed files in `dist/assets/`; nothing is fetched from another origin.

`packages/render/src/art-assets.ts`:

- `chooseAtlasScale(renderer.resolution × layout.scale)`: the 2x atlas when one logical pixel covers more than 1.1 device pixels, else 1x. Chosen once per mount.
- `loadArt(scale)` decodes the four images and creates this view's own `ImageSource`s (atlas at `resolution = scale`, so frames stay in 1x units; backgrounds at `resolution = 0.5`; grain with `repeat` addressing). The global Pixi `Assets` cache is not used, so `destroy()` frees exactly what the view loaded.
- `ensureFonts()` registers the three `FontFace`s on `document.fonts` once (fonts are document-global, a shadow root cannot scope them); later mounts reuse them.

`GameView` uses them as follows:

- **Background:** the orientation's wall sprite, cover-fitted to the whole canvas including the letterbox, plus a `TilingSprite` of the grain at 22 % alpha.
- **Reel frame:** a `NineSliceSprite` at 0.75 scale above the reels, with a paper backing below them. The frame's window is transparent so the stretched centre slice never smears texture.
- **Symbols:** atlas textures, fitted into the cell keeping their aspect ratio (portrait cells are square). Symbol ids without authored art (e.g. a studio draft that adds a symbol) fall back to the coded tiles in `placeholder-art.ts`.
- **Text:** title, banners and buttons in `lucky-garage-display`; numbers and labels in `lucky-garage-text` (400 and 700).

## 4. Review and approval

`pnpm --filter @lucky-garage/art contact-sheet` writes [`docs/art/contact-sheet.png`](art/contact-sheet.png): every symbol in paytable order (car, toolbox, piston, gear, plug, oil can, wrench, tyre, nut, wild, scatter), the frame and both backgrounds. This sheet and in-game screenshots are what the owner approves.

## 5. Fonts

Subsets are produced once by `packages/art/tools/fonts/subset.sh` from the approved downloads (ATTRIBUTION.md lists their hashes) and committed. The script pins `SOURCE_DATE_EPOCH`, so re-running it reproduces the same bytes. WOFF (zlib) is used instead of WOFF2 so no Brotli module is needed; each file is about 13 KiB.
