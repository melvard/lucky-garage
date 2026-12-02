/**
 * @packageDocumentation
 * Shared domain layer: configuration schemas and validation, branded
 * identifiers, fictional-credit money and result types. No runtime
 * dependencies other than Zod; usable from every other package.
 */
export type { Brand } from "./brand.js";
export { err, ok } from "./result.js";
export type { Result } from "./result.js";
export { ZERO, addMinor, formatCredits, minor, scaleMinor, subMinor } from "./money.js";
export type { Minor } from "./money.js";
export {
  FreeSpinsRulesSchema,
  GameConfigSchema,
  LIMITS,
  LinePayEntrySchema,
  MatchCountSchema,
  PaylineSchema,
  PaytableSchema,
  ReelSetSchema,
  ReelStripSchema,
  ScatterPayEntrySchema,
  StakeSchema,
  SymbolDefSchema,
  SymbolIdSchema,
  SymbolKindSchema,
  SymbolTierSchema,
} from "./config/schema.js";
export type {
  FreeSpinsRules,
  GameConfig,
  GameMode,
  LinePayEntry,
  MatchCount,
  Payline,
  Paytable,
  ReelSet,
  ReelStrip,
  ScatterPayEntry,
  Stake,
  SymbolDef,
  SymbolId,
  SymbolKind,
  SymbolTier,
} from "./config/schema.js";
export {
  assertValidConfig,
  minCircularGap,
  semanticIssues,
  validateConfig,
} from "./config/validate.js";
export type {
  IssueSeverity,
  ValidatedConfig,
  ValidationIssue,
  ValidationResult,
} from "./config/validate.js";
export { CANONICAL_CONFIG, canonicalConfigJson } from "./config/canonical.js";
export * from "./protocol/index.js";
