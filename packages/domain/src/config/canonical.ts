import canonicalJson from "./canonical.v1.json";
import { assertValidConfig } from "./validate.js";
import type { ValidatedConfig } from "./validate.js";

/**
 * The canonical, documented educational model shipped with the game
 * (docs/MATHEMATICAL_MODEL.md, docs/GAME_RULES.md). Validated at load time; a
 * broken bundled config fails immediately rather than at the first spin.
 */
export const CANONICAL_CONFIG: ValidatedConfig = assertValidConfig(canonicalJson);

/** Untyped copy of the canonical JSON, e.g. for "restore default" in the studio. */
export function canonicalConfigJson(): unknown {
  return JSON.parse(JSON.stringify(canonicalJson)) as unknown;
}
