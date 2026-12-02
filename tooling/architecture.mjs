// @ts-check
/**
 * Single source of truth for workspace module boundaries.
 *
 * Each key is a workspace package (under packages/ or apps/); its value lists
 * the only other workspace packages it may import. The ESLint configuration is
 * generated from this map, and tests/architecture verifies that every
 * package.json declares exactly these workspace dependencies.
 *
 * See docs/ARCHITECTURE.md §2 and ADR-0011 / ADR-0017.
 */

export const SCOPE = "@lucky-garage";

/**
 * `entryAllow` grants extra dependencies to single files only. The embed
 * package is the composition root: its worker entry (and nothing else in it)
 * starts the service inside the Web Worker. See ADR-0029.
 *
 * @type {Readonly<Record<string, { dir: string; allow: readonly string[]; entryAllow?: Readonly<Record<string, readonly string[]>> }>>}
 */
export const WORKSPACES = Object.freeze({
  domain: { dir: "packages/domain", allow: [] },
  math: { dir: "packages/math", allow: ["domain"] },
  service: { dir: "packages/service", allow: ["domain", "math"] },
  client: { dir: "packages/client", allow: ["domain"] },
  render: { dir: "packages/render", allow: ["domain", "client", "art"] },
  embed: {
    dir: "packages/embed",
    allow: ["domain", "client", "render"],
    entryAllow: { "src/worker.ts": ["service"] },
  },
  tools: { dir: "packages/tools", allow: ["domain", "math", "client"] },
  art: { dir: "packages/art", allow: [] },
  game: { dir: "apps/game", allow: ["embed"] },
  platform: { dir: "apps/platform", allow: ["embed", "tools"] },
  "portfolio-example": { dir: "apps/portfolio-example", allow: [] },
});
