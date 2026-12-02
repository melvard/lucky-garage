import { validateConfig } from "@lucky-garage/domain";
import type { GameConfig, ValidationIssue } from "@lucky-garage/domain";

/**
 * JSON import and export. Export is the configuration as plain JSON (two-space
 * indentation, trailing newline); importing an export gives back an equal
 * configuration (lossless round trip, tested).
 *
 * Import accepts any text but loads it into the draft only if it has the
 * configuration's structure. Cross-field errors (e.g. a missing award) are
 * allowed into the draft so they can be fixed in the editors; they still
 * block saving and activation.
 */

/** Imports larger than this are refused before parsing. */
export const MAX_IMPORT_BYTES = 1_000_000;

export function exportConfig(config: GameConfig): string {
  return `${JSON.stringify(config, null, 2)}\n`;
}

export type ImportResult =
  | { readonly ok: true; readonly config: GameConfig; readonly issues: readonly ValidationIssue[] }
  | { readonly ok: false; readonly issues: readonly ValidationIssue[] };

const issue = (code: string, message: string): ValidationIssue => ({
  code,
  severity: "error",
  path: [],
  message,
});

export function importConfig(text: string): ImportResult {
  if (new TextEncoder().encode(text).length > MAX_IMPORT_BYTES) {
    return {
      ok: false,
      issues: [issue("import.too-large", `Files over ${MAX_IMPORT_BYTES} bytes are refused.`)],
    };
  }
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    return { ok: false, issues: [issue("import.json", `Not valid JSON: ${detail}`)] };
  }
  const result = validateConfig(value);
  if (result.ok) return { ok: true, config: result.config, issues: result.issues };
  if (result.issues.some((i) => i.code.startsWith("schema."))) {
    return { ok: false, issues: result.issues };
  }
  // Structurally valid with cross-field errors: loadable as a draft.
  return { ok: true, config: value as GameConfig, issues: result.issues };
}
