import { mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildArt } from "../src/pipeline.js";
import { nodeDeps } from "./render.js";

/** Renders every generated asset into packages/art/generated/. */
const out = join(dirname(fileURLToPath(import.meta.url)), "..", "generated");
mkdirSync(out, { recursive: true });
const started = performance.now();
const { files, manifestSource, layout } = buildArt(nodeDeps);
for (const name of readdirSync(out)) rmSync(join(out, name));
for (const [name, bytes] of files) writeFileSync(join(out, name), bytes);
writeFileSync(join(out, "manifest.ts"), manifestSource);
const kb = (n: number) => `${(n / 1024).toFixed(0)} KiB`;
const log = (line: string) => process.stdout.write(`${line}\n`);
log(`atlas ${layout.width}×${layout.height} (1x), ${Object.keys(layout.frames).length} frames`);
for (const [name, bytes] of files) log(`  ${name.padEnd(28)} ${kb(bytes.length)}`);
log(`done in ${((performance.now() - started) / 1000).toFixed(1)} s`);
