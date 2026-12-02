// @ts-check
/**
 * Type-checks every TypeScript project in the workspace.
 *
 * Each package has two projects: `tsconfig.json` (production sources, with the
 * package's restricted `lib`, e.g. no DOM types for `math`) and
 * `test/tsconfig.json` (tests, with DOM and Node types). Checking them
 * separately keeps test-only globals out of production code.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";

const require = createRequire(import.meta.url);
const tsc = require.resolve("typescript/bin/tsc");

/** @type {string[]} */
const projects = ["tsconfig.json", "tooling/service-worker/tsconfig.json"];
for (const root of ["packages", "apps"]) {
  if (!existsSync(root)) continue;
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    for (const rel of ["tsconfig.json", "test/tsconfig.json", "tools/tsconfig.json"]) {
      const path = join(root, entry.name, rel);
      if (existsSync(path)) projects.push(path);
    }
  }
}

let failed = 0;
for (const project of projects) {
  const result = spawnSync(process.execPath, [tsc, "--noEmit", "-p", project], {
    stdio: "inherit",
  });
  const ok = result.status === 0;
  if (!ok) failed += 1;
  console.log(`${ok ? "✓" : "✗"} ${project}`);
}

console.log(`\n${projects.length - failed}/${projects.length} projects type-check cleanly.`);
process.exit(failed === 0 ? 0 : 1);
