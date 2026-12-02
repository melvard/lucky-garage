/**
 * @packageDocumentation
 * React configuration studio, mathematical laboratory and architecture inspector.
 * The studio's logic (`./studio`) is plain TypeScript; React only renders it.
 */
export const PACKAGE_NAME = "@lucky-garage/tools" as const;
export * from "./studio/index.js";
export * from "./lab/index.js";
export * from "./inspector/index.js";
