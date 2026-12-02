import { defineConfig } from "vite";
import { offlinePlugin } from "../../tooling/offline.mjs";

export default defineConfig({
  base: "./",
  build: { target: "es2022", sourcemap: true },
  worker: { format: "es" },
  plugins: [offlinePlugin({ prefix: "lucky-garage-platform" })],
  server: { port: 5174, strictPort: true },
  preview: { port: 4174, strictPort: true },
});
