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

/** @type {Readonly<Record<string, { dir: string; allow: readonly string[] }>>} */
export const WORKSPACES = Object.freeze({
  domain: { dir: "packages/domain", allow: [] },
  math: { dir: "packages/math", allow: ["domain"] },
  service: { dir: "packages/service", allow: ["domain", "math"] },
  client: { dir: "packages/client", allow: ["domain"] },
  render: { dir: "packages/render", allow: ["domain", "client"] },
  embed: { dir: "packages/embed", allow: ["client", "render"] },
  tools: { dir: "packages/tools", allow: ["domain", "math", "client"] },
  art: { dir: "packages/art", allow: [] },
  game: { dir: "apps/game", allow: ["embed"] },
});
