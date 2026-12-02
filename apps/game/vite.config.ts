import { defineConfig } from "vite";

export default defineConfig({
  // Relative base so the build works from any static path or subfolder.
  base: "./",
  build: {
    target: "es2022",
    sourcemap: true,
  },
  // The service worker is an ES module with code splitting (zod, math, service).
  worker: { format: "es" },
  server: { port: 5173, strictPort: true },
  preview: { port: 4173, strictPort: true },
});
