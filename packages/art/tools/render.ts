import { createHash } from "node:crypto";
import { Resvg } from "@resvg/resvg-js";
import type { BuildDeps } from "../src/pipeline.js";

/** Node dependencies of the pipeline: resvg with system fonts off (no text is used), SHA-256. */
export const nodeDeps: BuildDeps = {
  render: (svg) =>
    new Resvg(svg, { font: { loadSystemFonts: false }, shapeRendering: 2, imageRendering: 0 })
      .render()
      .asPng(),
  hash: (bytes) => createHash("sha256").update(bytes).digest("hex"),
};
