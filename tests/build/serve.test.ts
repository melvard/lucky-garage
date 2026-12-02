/** Local static server (scripts/serve.mjs). */
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  cacheControl,
  createStaticServer,
  parseArgs,
  resolveRequestPath,
} from "../../scripts/serve.mjs";

describe("resolveRequestPath", () => {
  const root = "/srv/site";
  it("maps paths inside the root", () => {
    expect(resolveRequestPath(root, "/")).toBe("/srv/site");
    expect(resolveRequestPath(root, "/game/index.html")).toBe("/srv/site/game/index.html");
    expect(resolveRequestPath(root, "/a%20b.js")).toBe("/srv/site/a b.js");
    expect(resolveRequestPath(root, "/..data")).toBe("/srv/site/..data");
  });
  it("refuses paths that leave the root", () => {
    for (const path of [
      "/../etc/passwd",
      "/game/../../x",
      "/%2e%2e/x",
      "/a%00b",
      "/a%5c..%5cb",
      "/%E0%A4%A",
    ])
      expect(resolveRequestPath(root, path), path).toBeNull();
  });
});

describe("cacheControl and arguments", () => {
  it("caches hashed assets forever and revalidates everything else", () => {
    expect(cacheControl("assets/a-1.js")).toContain("immutable");
    expect(cacheControl("game/assets/a-1.png")).toContain("immutable");
    expect(cacheControl("sw.js")).toBe("no-cache");
    expect(cacheControl("game/lucky-garage.js")).toBe("no-cache");
    expect(cacheControl("index.html")).toBe("no-cache");
  });
  it("parses options", () => {
    expect(parseArgs([])).toEqual({
      dir: "apps/portfolio-example/dist",
      port: 8080,
      isolate: false,
    });
    expect(parseArgs(["out", "--port", "9000", "--isolate"])).toEqual({
      dir: "out",
      port: 9000,
      isolate: true,
    });
    expect(() => parseArgs(["--port", "x"])).toThrow();
    expect(() => parseArgs(["--nope"])).toThrow();
  });
});

describe("server", () => {
  let dir: string;
  let base: string;
  let isolatedBase: string;
  const servers: ReturnType<typeof createStaticServer>[] = [];

  const listen = async (isolate: boolean): Promise<string> => {
    const server = createStaticServer({ root: dir, isolate });
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    return `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
  };
  const get = (url: string, method = "GET") =>
    new Promise<{ status: number; headers: Record<string, unknown>; body: string }>(
      (resolve, reject) => {
        const req = request(url, { method }, (res) => {
          let body = "";
          res.setEncoding("utf8");
          res.on("data", (chunk: string) => (body += chunk));
          res.on("end", () => {
            resolve({ status: res.statusCode ?? 0, headers: res.headers, body });
          });
        });
        req.on("error", reject);
        req.end();
      },
    );

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), "lg-serve-"));
    await mkdir(join(dir, "game/assets"), { recursive: true });
    await writeFile(join(dir, "index.html"), "<p>host</p>");
    await writeFile(join(dir, "game/index.html"), "<p>game</p>");
    await writeFile(join(dir, "game/assets/a-1.js"), "export {};");
    await writeFile(join(dir, "game/assets/f.woff"), "w");
    base = await listen(false);
    isolatedBase = await listen(true);
  });
  afterAll(async () => {
    for (const server of servers) server.close();
    await rm(dir, { recursive: true, force: true });
  });

  it("serves files with their type and cache policy", async () => {
    const page = await get(`${base}/`);
    expect(page.status).toBe(200);
    expect(page.body).toBe("<p>host</p>");
    expect(page.headers["content-type"]).toBe("text/html; charset=utf-8");
    expect(page.headers["cache-control"]).toBe("no-cache");
    const script = await get(`${base}/game/assets/a-1.js`);
    expect(script.headers["content-type"]).toBe("text/javascript; charset=utf-8");
    expect(script.headers["cache-control"]).toContain("immutable");
    expect((await get(`${base}/game/assets/f.woff`)).headers["content-type"]).toBe("font/woff");
    expect(page.headers["cross-origin-embedder-policy"]).toBeUndefined();
  });

  it("redirects a directory without a slash and serves its index", async () => {
    const redirect = await get(`${base}/game?ns=x`);
    expect(redirect.status).toBe(301);
    expect(redirect.headers["location"]).toBe("/game/?ns=x");
    expect((await get(`${base}/game/`)).body).toBe("<p>game</p>");
  });

  it("answers 404, 400 and 405", async () => {
    expect((await get(`${base}/missing.js`)).status).toBe(404);
    // The URL parser already folds `%2e%2e` segments, so this stays inside the root…
    expect((await get(`${base}/%2e%2e/%2e%2e/etc/passwd`)).status).toBe(404);
    // …but encoded slashes survive it and are caught by resolveRequestPath.
    expect((await get(`${base}/game%2f..%2f..%2fetc%2fpasswd`)).status).toBe(400);
    expect((await get(`${base}/`, "POST")).status).toBe(405);
    const head = await get(`${base}/`, "HEAD");
    expect(head.status).toBe(200);
    expect(head.body).toBe("");
  });

  it("sends the isolation headers when asked", async () => {
    const page = await get(`${isolatedBase}/`);
    expect(page.headers["cross-origin-opener-policy"]).toBe("same-origin");
    expect(page.headers["cross-origin-embedder-policy"]).toBe("require-corp");
  });
});
