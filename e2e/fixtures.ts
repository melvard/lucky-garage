import { test as base, expect } from "@playwright/test";

/** Hosts the application is allowed to contact: only the local static server. */
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/**
 * Every e2e test runs behind this guard. Any request to a non-local host is
 * aborted and recorded, and the test fails afterwards. This enforces the
 * "no runtime network dependency" requirement (spec acceptance criterion 1).
 */
export const test = base.extend<{ externalRequests: string[] }>({
  externalRequests: [
    async ({ context }, use) => {
      const external: string[] = [];
      await context.route("**/*", async (route) => {
        const url = new URL(route.request().url());
        const isLocal =
          url.protocol === "data:" || url.protocol === "blob:" || LOCAL_HOSTS.has(url.hostname);
        if (isLocal) {
          await route.continue();
        } else {
          external.push(url.href);
          await route.abort("blockedbyclient");
        }
      });
      await use(external);
      expect(external, "the app must not contact external hosts").toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };
