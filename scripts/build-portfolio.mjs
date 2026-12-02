// @ts-check
/**
 * Builds the portfolio example (docs/PORTFOLIO_INTEGRATION.md):
 *
 *   apps/portfolio-example/dist/
 *     index.html, styles.css, main.js   the host page, copied as written
 *     game/                             the complete game build (apps/game/dist)
 *     sw.js, precache-manifest.json     offline cache for host page + game
 *
 * The host page's service worker covers `game/` too, so the embedded game
 * works offline after the first visit. Run after the game build
 * (`pnpm build:portfolio` does both).
 */
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  MANIFEST_FILE,
  SW_FILE,
  precacheConfig,
  serviceWorkerSource,
} from "../tooling/offline.mjs";

const repo = fileURLToPath(new URL("..", import.meta.url));
const source = join(repo, "apps/portfolio-example");
const gameDist = join(repo, "apps/game/dist");
const out = join(source, "dist");
const HOST_FILES = ["index.html", "styles.css", "main.js"];

/** @type {{ files: string[] }} */
let gameManifest;
try {
  /** @type {unknown} */
  const parsed = JSON.parse(await readFile(join(gameDist, MANIFEST_FILE), "utf8"));
  gameManifest = /** @type {{ files: string[] }} */ (parsed);
} catch {
  console.error("apps/game/dist is missing or incomplete. Run: pnpm build:portfolio");
  process.exit(1);
}

await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
for (const file of HOST_FILES) await cp(join(source, file), join(out, file));
await cp(gameDist, join(out, "game"), { recursive: true });

/** @type {[string, Uint8Array][]} */
const entries = [];
for (const file of [...HOST_FILES, ...gameManifest.files.map((f) => `game/${f}`)])
  entries.push([file, await readFile(join(out, file))]);
const config = precacheConfig(entries, "lucky-garage-portfolio");
await writeFile(join(out, SW_FILE), serviceWorkerSource(config));
await writeFile(join(out, MANIFEST_FILE), `${JSON.stringify(config, null, 2)}\n`);

const bytes = entries.reduce((sum, [, data]) => sum + data.byteLength, 0);
console.log(
  `Portfolio example → ${out}\n  ${String(config.files.length)} files precached (${(bytes / 1e6).toFixed(2)} MB), version ${config.version}`,
);
