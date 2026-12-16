import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["packages/*/test/**/*.test.ts", "tests/**/*.test.ts"],
    environment: "node",
    // CI runners are shared and slower, and coverage instrumentation slows CPU-bound lab tests further.
    testTimeout: process.env["CI"] ? 30_000 : 5_000,
    coverage: {
      provider: "v8",
      include: ["packages/*/src/**/*.ts"],
      reporter: ["text", "html"],
    },
  },
});
