import { describe, expect, it } from "vitest";
import { PACKAGE_NAME } from "../src/index.js";

describe("@lucky-garage/service", () => {
  it("exposes its package identity", () => {
    expect(PACKAGE_NAME).toBe("@lucky-garage/service");
  });
});
