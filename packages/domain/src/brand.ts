/**
 * Nominal ("branded") typing helper. A `Brand<string, "SymbolId">` is a string
 * at runtime but is not assignable from a plain string at compile time, which
 * prevents mixing up identifiers of different kinds.
 */
declare const brand: unique symbol;
export type Brand<T, Name extends string> = T & { readonly [brand]: Name };
