import { defineConfig } from "vite";
import { offlinePlugin } from "../../tooling/offline.mjs";

/** Stable name of the embed bundle (docs/PORTFOLIO_INTEGRATION.md). */
const EMBED_ENTRY = "lucky-garage";

export default defineConfig({
  // Relative base so the build works from any static path or subfolder.
  base: "./",
  build: {
    target: "es2022",
    sourcemap: true,
    rolldownOptions: {
      // Two entries share one set of chunks and assets: the standalone/iframe
      // page and the embed bundle for host pages (ADR-0056).
      input: { index: "index.html", [EMBED_ENTRY]: "src/lucky-garage.ts" },
      // Keep the embed bundle's exports (an app build may otherwise drop them).
      preserveEntrySignatures: "exports-only",
      output: {
        entryFileNames: (chunk) =>
          chunk.name === EMBED_ENTRY ? `${EMBED_ENTRY}.js` : "assets/[name]-[hash].js",
      },
    },
  },
  // The service worker is an ES module with code splitting (zod, math, service).
  worker: { format: "es" },
  plugins: [offlinePlugin({ prefix: "lucky-garage-game" })],
  server: { port: 5173, strictPort: true },
  preview: { port: 4173, strictPort: true },
});
