# Attribution

Every third-party asset bundled with Lucky Garage. Each is CC0 or SIL OFL 1.1 and was downloaded only after the project owner approved it (ADR-0002).

Everything not listed here is original to this repository: all symbols, the reel frame, the backgrounds and the paper grain are generated from the SVG sources in `packages/art/src/sources/` (see [docs/RENDERING_PIPELINE.md](docs/RENDERING_PIPELINE.md)).

## Fonts

| Bundled file (packages/art/fonts/) | Family at runtime      | Original                      | Author / copyright                                    | Licence     | Source                                                                                        |
| ---------------------------------- | ---------------------- | ----------------------------- | ----------------------------------------------------- | ----------- | --------------------------------------------------------------------------------------------- |
| `lg-display-regular.woff`          | `lucky-garage-display` | Titan One Regular             | © 2011 Rodrigo Fuenzalida, Reserved Font Name "Titan" | SIL OFL 1.1 | `github.com/google/fonts/blob/main/ofl/titanone/TitanOne-Regular.ttf`                         |
| `lg-text-regular.woff`             | `lucky-garage-text`    | Atkinson Hyperlegible Regular | © 2020 Braille Institute of America, Inc.             | SIL OFL 1.1 | `github.com/google/fonts/blob/main/ofl/atkinsonhyperlegible/AtkinsonHyperlegible-Regular.ttf` |
| `lg-text-bold.woff`                | `lucky-garage-text`    | Atkinson Hyperlegible Bold    | © 2020 Braille Institute of America, Inc.             | SIL OFL 1.1 | `github.com/google/fonts/blob/main/ofl/atkinsonhyperlegible/AtkinsonHyperlegible-Bold.ttf`    |

Licence texts: [`packages/art/fonts/OFL-titan-one.txt`](packages/art/fonts/OFL-titan-one.txt), [`packages/art/fonts/OFL-atkinson-hyperlegible.txt`](packages/art/fonts/OFL-atkinson-hyperlegible.txt).

**Modifications.** The bundled files are subsets (Basic Latin, Latin-1 and a few punctuation marks, hinting removed) converted to WOFF by [`packages/art/tools/fonts/subset.sh`](packages/art/tools/fonts/subset.sh). Because a subset is a modified version under the OFL, the internal family names are changed ("LG Display", "LG Text"); in particular the Reserved Font Name "Titan" is not used for the modified Titan One. The fonts are not sold on their own.

**Downloaded originals** (2026-12-02, SHA-256, kept outside the repository):

| File                             | Bytes  | SHA-256                                                            |
| -------------------------------- | ------ | ------------------------------------------------------------------ |
| TitanOne-Regular.ttf             | 55 712 | `563ff6de179bbd44bcd7d2a6c448d6dc3bf935834237cf1250e506e65cd86ff1` |
| AtkinsonHyperlegible-Regular.ttf | 54 348 | `7fb917c89019896d0b52ee84b7cbb3304c18cb90b19a62f5e32712bd23e97669` |
| AtkinsonHyperlegible-Bold.ttf    | 55 256 | `5a3b0c8cc8ca545155150b4512a1fa248298df121c50d6557e651e61fbdab92f` |

## Build-time tools (not bundled)

- [`@resvg/resvg-js`](https://github.com/thx/resvg-js) 2.6.2 (MPL-2.0) rasterises the SVG sources during `pnpm art:build`. None of its code ships in the game.
- fontTools `pyftsubset` (MIT), used once for the font subsets above.
