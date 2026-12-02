// @ts-check
import js from "@eslint/js";
import { defineConfig } from "eslint/config";
import globals from "globals";
import tseslint from "typescript-eslint";
import { SCOPE, WORKSPACES } from "./tooling/architecture.mjs";

/**
 * Module boundaries (docs/ARCHITECTURE.md §2, ADR-0017).
 *
 * For every workspace, all other workspace packages that are not listed in
 * its `allow` list are forbidden imports, including `import type`. Deep
 * imports into another package's internals are forbidden everywhere.
 */
const names = Object.keys(WORKSPACES);

/** @returns {import("eslint").Linter.Config} */
const boundaryRule = (
  /** @type {string} */ name,
  /** @type {readonly string[]} */ allow,
  /** @type {string[]} */ files,
  /** @type {string} */ label,
) => {
  const forbidden = names.filter((other) => other !== name && !allow.includes(other));
  return {
    name: label,
    files,
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            ...forbidden.map((other) => ({
              group: [`${SCOPE}/${other}`, `${SCOPE}/${other}/*`],
              message: `Architecture boundary: "${name}" may not depend on "${other}". Allowed: ${
                allow.length > 0 ? allow.join(", ") : "none"
              }. See tooling/architecture.mjs.`,
            })),
            {
              group: [`${SCOPE}/*/*`],
              message: "Import other packages only through their public entry point.",
            },
          ],
        },
      ],
    },
  };
};

/** @type {import("eslint").Linter.Config[]} */
const boundaryConfigs = Object.entries(WORKSPACES).flatMap(([name, workspace]) => {
  const { dir, allow } = workspace;
  const entries = Object.entries(workspace.entryAllow ?? {});
  return [
    boundaryRule(name, allow, [`${dir}/**/*.{ts,tsx,js,mjs}`], `lucky-garage/boundaries/${name}`),
    // Later configs override earlier ones for the same rule: single-file exceptions.
    ...entries.map(([file, extra]) =>
      boundaryRule(
        name,
        [...allow, ...extra],
        [`${dir}/${file}`],
        `lucky-garage/boundaries/${name}/${file}`,
      ),
    ),
  ];
});

export default defineConfig(
  {
    name: "lucky-garage/ignores",
    ignores: ["**/node_modules/", "**/dist/", "coverage/", "playwright-report/", "test-results/"],
  },
  js.configs.recommended,
  ...tseslint.configs.strictTypeChecked,
  ...tseslint.configs.stylisticTypeChecked,
  {
    name: "lucky-garage/language",
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      "@typescript-eslint/consistent-type-imports": "error",
      "@typescript-eslint/switch-exhaustiveness-check": "error",
      "@typescript-eslint/restrict-template-expressions": ["error", { allowNumber: true }],
      "@typescript-eslint/no-unused-vars": [
        "error",
        { ignoreRestSiblings: true, argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
      // Conflicts with no-non-null-assertion (strict preset), which we keep:
      // indexed reads in hot loops use an explicit `as number` instead of `!`.
      "@typescript-eslint/non-nullable-type-assertion-style": "off",
      eqeqeq: ["error", "always"],
      "no-console": ["error", { allow: ["warn", "error"] }],
    },
  },
  {
    name: "lucky-garage/node-tooling",
    files: ["*.{js,mjs,ts}", "scripts/**", "tooling/**", "tests/**", "e2e/**"],
    ignores: ["tooling/service-worker/**"],
    languageOptions: { globals: globals.node },
    rules: { "no-console": "off" },
  },
  {
    name: "lucky-garage/browser-scripts",
    files: ["apps/portfolio-example/*.js"],
    languageOptions: { globals: globals.browser },
  },
  {
    // Tests build deliberately malformed inputs (e.g. invalid configs), which
    // requires untyped JSON access. Production code keeps the strict rules.
    name: "lucky-garage/tests",
    files: ["packages/*/test/**", "tests/**", "e2e/**"],
    rules: {
      "@typescript-eslint/no-unsafe-assignment": "off",
      "@typescript-eslint/no-unsafe-member-access": "off",
      "@typescript-eslint/no-unsafe-call": "off",
      "@typescript-eslint/no-unsafe-return": "off",
      "@typescript-eslint/no-unsafe-argument": "off",
      "@typescript-eslint/no-non-null-assertion": "off",
    },
  },
  ...boundaryConfigs,
  {
    // Outcomes must come only from the injected Rng and must not depend on time
    // (ADR-0011): forbid ambient randomness and clocks in the math engine.
    name: "lucky-garage/math-determinism",
    files: ["packages/math/src/**/*.ts"],
    rules: {
      "no-restricted-properties": [
        "error",
        { object: "Math", property: "random", message: "Use the injected Rng interface." },
        { object: "Date", property: "now", message: "The math engine must be time-independent." },
        {
          object: "performance",
          property: "now",
          message: "The math engine must be time-independent.",
        },
      ],
      "no-restricted-globals": [
        "error",
        { name: "Date", message: "The math engine must be time-independent." },
        { name: "crypto", message: "Seeds are supplied by the service; use the injected Rng." },
      ],
    },
  },
);
