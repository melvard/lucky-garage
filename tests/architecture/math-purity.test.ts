/**
 * The math package must not see DOM, Web Worker or Node globals: its
 * tsconfig uses `lib: ["ES2023"]` and `types: []` (ADR-0011). This test
 * compiles probe sources against the real math tsconfig to prove it.
 */
import { join } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const mathDir = join(import.meta.dirname, "../../packages/math");

function diagnosticsFor(source: string): string[] {
  const configPath = join(mathDir, "tsconfig.json");
  const parsed = ts.getParsedCommandLineOfConfigFile(
    configPath,
    {},
    {
      ...ts.sys,
      onUnRecoverableConfigFileDiagnostic: (d) => {
        throw new Error(ts.flattenDiagnosticMessageText(d.messageText, "\n"));
      },
    },
  );
  if (!parsed) throw new Error("Could not parse packages/math/tsconfig.json");

  const probe = join(mathDir, "src", "__probe__.ts");
  const host = ts.createCompilerHost(parsed.options);
  const getSourceFile = host.getSourceFile.bind(host);
  host.getSourceFile = (fileName, languageVersion, ...rest) =>
    fileName === probe
      ? ts.createSourceFile(fileName, source, languageVersion)
      : getSourceFile(fileName, languageVersion, ...rest);
  host.fileExists = (
    (fileExists) => (f: string) =>
      f === probe || fileExists(f)
  )(host.fileExists.bind(host));

  const program = ts.createProgram({ rootNames: [probe], options: parsed.options, host });
  return ts
    .getPreEmitDiagnostics(program)
    .map((d) => ts.flattenDiagnosticMessageText(d.messageText, "\n"));
}

describe("math package type environment", () => {
  it("compiles plain ES2023 code", () => {
    expect(diagnosticsFor("export const xs = [3, 1, 2].toSorted();\n")).toEqual([]);
  });

  it.each([
    ["DOM", "export const el = document.body;\n", "document"],
    ["Web Worker", "export const post = postMessage;\n", "postMessage"],
    ["Node", "export const env = process.env;\n", "process"],
  ])("does not expose %s globals", (_label, source, name) => {
    const messages = diagnosticsFor(source);
    expect(messages.some((m) => m.includes(`Cannot find name '${name}'`))).toBe(true);
  });
});
