/**
 * The laboratory reads configurations from the service. Its report's config
 * SHA-256 is computed over JSON.stringify of what the service returns, so the
 * service must keep the key order of the bundled JSON; then the laboratory
 * reproduces the committed report's `config.sha256` (lab.test.ts checks the
 * exact figures).
 */
import { canonicalConfigJson } from "@lucky-garage/domain";
import { describe, expect, it } from "vitest";
import { BASE_SEED, IDBFactory, connectPage, fixedEntropy, startService } from "./harness.js";

describe("configurations read by the laboratory", () => {
  it("keep the bundled JSON's key order through the service", async () => {
    const service = await startService({
      factory: new IDBFactory(),
      entropy: fixedEntropy(BASE_SEED),
    });
    const page = connectPage(service);
    const list = await page.client.configList();
    const snapshot = await page.client.configGet(list.activeHash);
    expect(JSON.stringify(snapshot.config)).toBe(JSON.stringify(canonicalConfigJson()));
    page.close();
    service.store.close();
  });
});
