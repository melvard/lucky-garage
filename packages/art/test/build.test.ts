import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ASSET_URLS, MANIFEST, symbolFrame } from "../src/index.js";
import { buildArt } from "../src/pipeline.js";
import { SYMBOLS } from "../src/sources/symbols.js";
import { nodeDeps } from "../tools/render.js";

const generated = (name: string) => new URL(`../generated/${name}`, import.meta.url);

// Rendering the atlases takes a few seconds, longer when the whole suite runs in parallel.
describe("art build", { timeout: 30_000 }, () => {
  const first = buildArt(nodeDeps);

  it("is deterministic: two in-memory builds are byte-identical", () => {
    const second = buildArt(nodeDeps);
    expect([...second.files.keys()]).toEqual([...first.files.keys()]);
    for (const [name, bytes] of first.files)
      expect(
        Buffer.compare(Buffer.from(second.files.get(name) ?? []), Buffer.from(bytes)),
        name,
      ).toBe(0);
    expect(second.manifestSource).toBe(first.manifestSource);
  });

  it("matches the committed generated/ files (run `pnpm art:build` after changing art)", () => {
    expect(readFileSync(generated("manifest.ts"), "utf8")).toBe(first.manifestSource);
    for (const [name, bytes] of first.files) {
      expect(nodeDeps.hash(readFileSync(generated(name))), name).toBe(nodeDeps.hash(bytes));
    }
  });

  it("has an atlas frame for every authored symbol and the frame", () => {
    for (const s of SYMBOLS) expect(symbolFrame(s.id), s.id).toBeDefined();
    expect(symbolFrame("unknown")).toBeUndefined();
    expect(MANIFEST.atlas.frames.frame).toMatchObject({
      w: MANIFEST.frame.size,
      h: MANIFEST.frame.size,
    });
  });

  it("exposes only local asset URLs", () => {
    const urls = [
      ASSET_URLS.atlas[1],
      ASSET_URLS.atlas[2],
      ASSET_URLS.grain,
      ASSET_URLS.background.landscape,
      ASSET_URLS.background.portrait,
    ];
    for (const u of urls) expect(u.startsWith("file://")).toBe(true);
  });
});
