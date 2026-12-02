/**
 * Offline build (docs/OFFLINE_BUILD.md, ADR-0055): the precache list and
 * version, and the generated service worker's behaviour, run in a sandbox
 * with an in-memory Cache Storage.
 */
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";
import {
  contentVersion,
  isPrecached,
  precacheConfig,
  serviceWorkerSource,
} from "../../tooling/offline.mjs";

describe("precache list", () => {
  it("leaves out source maps, the worker and the manifest", () => {
    expect(isPrecached("assets/a-1.js")).toBe(true);
    expect(isPrecached("index.html")).toBe(true);
    expect(isPrecached("assets/a-1.js.map")).toBe(false);
    expect(isPrecached("sw.js")).toBe(false);
    expect(isPrecached("precache-manifest.json")).toBe(false);
  });

  it("versions by content, independent of order", () => {
    const a: [string, string][] = [
      ["index.html", "<html>"],
      ["assets/x.js", "x"],
    ];
    const v = contentVersion(a);
    expect(v).toMatch(/^[0-9a-f]{16}$/);
    expect(contentVersion([...a].reverse())).toBe(v);
    expect(
      contentVersion([
        ["index.html", "<html>"],
        ["assets/x.js", "y"],
      ]),
    ).not.toBe(v);
    expect(contentVersion([["index.html", "<html>"]])).not.toBe(v);
    // A path/content boundary cannot be shifted to give the same hash.
    expect(contentVersion([["ab", "c"]])).not.toBe(contentVersion([["a", "bc"]]));
  });

  it("builds a sorted config with the prefix", () => {
    const config = precacheConfig(
      [
        ["z.js", "1"],
        ["a.js", "2"],
        ["a.js.map", "{}"],
      ],
      "p",
    );
    expect(config.files).toEqual(["a.js", "z.js"]);
    expect(config.prefix).toBe("p");
  });
});

// ── Service worker in a sandbox ─────────────────────────────────────────────

type Handler = (event: unknown) => void;
interface FakeRequest {
  readonly method: string;
  readonly url: string;
  readonly mode: string;
}

function sandbox(files: string[], existingCaches: string[] = []) {
  const SCOPE = "http://localhost:8080/demo/";
  const handlers = new Map<string, Handler>();
  const store = new Map<string, Map<string, string>>();
  for (const name of existingCaches) store.set(name, new Map());
  const fetched: string[] = [];
  let claimed = false;
  const cacheFor = (name: string) => {
    let entries = store.get(name);
    if (!entries) store.set(name, (entries = new Map()));
    const map = entries;
    return {
      addAll: async (requests: { url: string; cache: string }[]) => {
        for (const request of requests) {
          expect(request.cache).toBe("reload");
          fetched.push(request.url);
          map.set(request.url, `cached:${request.url}`);
        }
        await Promise.resolve();
      },
      match: (key: string) => Promise.resolve(map.get(key)),
    };
  };
  const context = {
    URL,
    Request: class {
      constructor(
        readonly url: string,
        readonly init: { cache: string },
      ) {}
      get cache() {
        return this.init.cache;
      }
    },
    self: {
      registration: { scope: SCOPE },
      clients: {
        claim: () => {
          claimed = true;
          return Promise.resolve();
        },
      },
      addEventListener: (type: string, handler: Handler) => handlers.set(type, handler),
    },
    caches: {
      open: (name: string) => Promise.resolve(cacheFor(name)),
      keys: () => Promise.resolve([...store.keys()]),
      delete: (name: string) => Promise.resolve(store.delete(name)),
    },
    fetch: (request: FakeRequest) => {
      fetched.push(request.url);
      return Promise.resolve(`network:${request.url}`);
    },
  };
  const config = { version: "v2", prefix: "lg", files };
  runInNewContext(serviceWorkerSource(config), context);

  const lifecycle = async (type: string) => {
    let pending: Promise<unknown> = Promise.resolve();
    handlers.get(type)?.({ waitUntil: (p: Promise<unknown>) => (pending = p) });
    await pending;
  };
  const request = async (url: string, method = "GET", mode = "cors") => {
    const answer: { response: Promise<unknown> | null } = { response: null };
    handlers.get("fetch")?.({
      request: { url, method, mode },
      respondWith: (p: Promise<unknown>) => (answer.response = p),
    });
    return answer.response === null ? null : ((await answer.response) as string);
  };
  return { SCOPE, store, fetched, lifecycle, request, claimed: () => claimed };
}

describe("service worker", () => {
  const FILES = ["index.html", "lucky-garage.js", "assets/a-1.js"];

  it("precaches every file relative to its scope, bypassing the HTTP cache", async () => {
    const sw = sandbox(FILES);
    await sw.lifecycle("install");
    expect(sw.fetched.sort()).toEqual(FILES.map((f) => `${sw.SCOPE}${f}`).sort());
    expect([...(sw.store.get("lg-v2")?.keys() ?? [])]).toHaveLength(3);
  });

  it("on activation removes only its own older caches and claims the page", async () => {
    const sw = sandbox(FILES, ["lg-v1", "lg-v0", "other-app"]);
    await sw.lifecycle("install");
    await sw.lifecycle("activate");
    expect([...sw.store.keys()].sort()).toEqual(["lg-v2", "other-app"]);
    expect(sw.claimed()).toBe(true);
  });

  it("serves precached files from the cache, ignoring the query string", async () => {
    const sw = sandbox(FILES);
    await sw.lifecycle("install");
    sw.fetched.length = 0;
    expect(await sw.request(`${sw.SCOPE}assets/a-1.js`)).toBe(`cached:${sw.SCOPE}assets/a-1.js`);
    expect(await sw.request(`${sw.SCOPE}index.html?mode=educational#x`, "GET", "navigate")).toBe(
      `cached:${sw.SCOPE}index.html`,
    );
    expect(sw.fetched).toEqual([]);
  });

  it("maps a directory navigation to its index.html", async () => {
    const sw = sandbox(FILES);
    await sw.lifecycle("install");
    expect(await sw.request(sw.SCOPE, "GET", "navigate")).toBe(`cached:${sw.SCOPE}index.html`);
    // Not for subresource requests.
    expect(await sw.request(sw.SCOPE)).toBeNull();
  });

  it("leaves other requests to the network", async () => {
    const sw = sandbox(FILES);
    await sw.lifecycle("install");
    expect(await sw.request(`${sw.SCOPE}index.html`, "POST")).toBeNull();
    expect(await sw.request(`${sw.SCOPE}assets/a-1.js.map`)).toBeNull();
    expect(await sw.request("http://localhost:8080/index.html")).toBeNull(); // outside scope
    expect(await sw.request("http://example.test/demo/index.html")).toBeNull(); // other origin
  });

  it("falls back to the network when a precached entry is missing", async () => {
    const sw = sandbox(FILES); // not installed: empty cache
    expect(await sw.request(`${sw.SCOPE}lucky-garage.js`)).toBe(
      `network:${sw.SCOPE}lucky-garage.js`,
    );
  });
});
