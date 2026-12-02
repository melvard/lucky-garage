/**
 * Verifies that module boundaries (docs/ARCHITECTURE.md §2) are enforced by
 * tooling, not just documented:
 *
 * 1. every workspace is registered in tooling/architecture.mjs;
 * 2. every package.json declares exactly its allowed workspace dependencies,
 *    so pnpm's strict node_modules rejects undeclared imports;
 * 3. ESLint rejects forbidden imports and accepts allowed ones.
 */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { ESLint } from "eslint";
import { describe, expect, it } from "vitest";
import { SCOPE, WORKSPACES } from "../../tooling/architecture.mjs";

const root = join(import.meta.dirname, "../..");

interface PackageJson {
  name: string;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
}

function readPackageJson(dir: string): PackageJson {
  return JSON.parse(readFileSync(join(root, dir, "package.json"), "utf8")) as PackageJson;
}

function workspaceDependencies(pkg: PackageJson): string[] {
  const all = { ...pkg.dependencies, ...pkg.devDependencies };
  return Object.keys(all)
    .filter((dep) => dep.startsWith(`${SCOPE}/`))
    .map((dep) => dep.slice(SCOPE.length + 1))
    .sort();
}

describe("workspace registry", () => {
  it("registers every directory under packages/ and apps/", () => {
    const onDisk = ["packages", "apps"].flatMap((group) =>
      readdirSync(join(root, group), { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((entry) => `${group}/${entry.name}`),
    );
    const registered = Object.values(WORKSPACES).map((w) => w.dir);
    expect(onDisk.sort()).toEqual(registered.sort());
  });

  it.each(Object.entries(WORKSPACES))(
    "%s declares exactly its allowed workspace dependencies",
    (name, workspace) => {
      const { dir, allow } = workspace;
      const extra = Object.values(workspace.entryAllow ?? {}).flat();
      const pkg = readPackageJson(dir);
      expect(pkg.name).toBe(`${SCOPE}/${name}`);
      expect(workspaceDependencies(pkg)).toEqual([...new Set([...allow, ...extra])].sort());
    },
  );
});

describe("ESLint boundary rules", () => {
  const eslint = new ESLint({ cwd: root });

  async function boundaryErrors(filePath: string, code: string): Promise<string[]> {
    const [result] = await eslint.lintText(code, { filePath: join(root, filePath) });
    return (result?.messages ?? [])
      .filter((m) => m.ruleId === "no-restricted-imports")
      .map((m) => m.message);
  }

  it("rejects render importing math (the client must go through the service)", async () => {
    const errors = await boundaryErrors(
      "packages/render/src/index.ts",
      'export { PACKAGE_NAME } from "@lucky-garage/math";\n',
    );
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('"render" may not depend on "math"');
  });

  it("rejects type-only imports across a forbidden boundary", async () => {
    const errors = await boundaryErrors(
      "packages/embed/src/index.ts",
      'import type { PACKAGE_NAME } from "@lucky-garage/service";\nexport type T = typeof PACKAGE_NAME;\n',
    );
    expect(errors).toHaveLength(1);
  });

  it("rejects deep imports into another package's internals", async () => {
    const errors = await boundaryErrors(
      "packages/render/src/index.ts",
      'export { PACKAGE_NAME } from "@lucky-garage/client/src/index";\n',
    );
    expect(errors.some((m) => m.includes("public entry point"))).toBe(true);
  });

  it("lets only the embed worker entry import the service", async () => {
    const code = 'export { startServiceWorker } from "@lucky-garage/service";\n';
    expect(await boundaryErrors("packages/embed/src/worker.ts", code)).toEqual([]);
    const elsewhere = await boundaryErrors("packages/embed/src/create-game.ts", code);
    expect(elsewhere).toHaveLength(1);
    expect(elsewhere[0]).toContain('"embed" may not depend on "service"');
  });

  it("accepts render importing client", async () => {
    const errors = await boundaryErrors(
      "packages/render/src/index.ts",
      'export { PACKAGE_NAME } from "@lucky-garage/client";\n',
    );
    expect(errors).toEqual([]);
  });
}, 60_000);
