import type { GameConfig, ValidationIssue } from "@lucky-garage/domain";

/**
 * Studio-only rules on top of domain validation. The game can draw only
 * symbols it has artwork for, so a configuration that introduces an unknown
 * symbol id is rejected by the studio even though the math would accept it.
 * The set of known ids is passed in by the platform (tools does not depend
 * on the art package).
 */
export function studioIssues(
  config: GameConfig,
  knownSymbolIds: ReadonlySet<string> | null,
): ValidationIssue[] {
  if (knownSymbolIds === null) return [];
  const issues: ValidationIssue[] = [];
  config.symbols.forEach((symbol, i) => {
    if (!knownSymbolIds.has(symbol.id)) {
      issues.push({
        code: "studio.symbol-without-art",
        severity: "error",
        path: ["symbols", i, "id"],
        message: `Symbol "${symbol.id}" has no artwork in this game, so it cannot be shown.`,
      });
    }
  });
  return issues;
}
