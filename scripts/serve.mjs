// @ts-check
/**
 * One-command local static server for the built pages (docs/OFFLINE_BUILD.md).
 * Node built-ins only. Binds to 127.0.0.1: `localhost` is a secure context,
 * so service workers, module workers and IndexedDB work without HTTPS.
 *
 *   node scripts/serve.mjs [dir] [--port 8080] [--isolate]
 *
 * `dir` defaults to apps/portfolio-example/dist. `--isolate` adds the
 * cross-origin isolation headers (COOP/COEP), which Chromium requires for
 * `performance.measureUserAgentSpecificMemory()` (used by the mount/destroy
 * memory check). It is a development server: no TLS, no compression, no
 * range requests.
 */
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

/** @type {Readonly<Record<string, string>>} */
export const MIME_TYPES = Object.freeze({
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".map": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
});

/**
 * Cache policy. Hashed files under `assets/` never change; everything else
 * (pages, `sw.js`, the stable `lucky-garage.js`) is revalidated every time,
 * so a new build is picked up and the service worker sees its update.
 *
 * @param {string} path relative, `/`-separated
 */
export function cacheControl(path) {
  return /(^|\/)assets\//.test(path) ? "public, max-age=31536000, immutable" : "no-cache";
}

/**
 * Maps a request path to a file inside `root`, or null when it would leave
 * the root (`..`, encoded separators, NUL).
 *
 * @param {string} root absolute directory
 * @param {string} urlPath the request URL's path
 */
export function resolveRequestPath(root, urlPath) {
  let decoded;
  try {
    decoded = decodeURIComponent(urlPath);
  } catch {
    return null;
  }
  if (decoded.includes("\0") || decoded.includes("\\")) return null;
  const target = resolve(root, `./${decoded}`);
  const rel = relative(root, target);
  if (rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel)) return null;
  return target;
}

/**
 * @param {{ root: string; isolate?: boolean }} options
 * @returns {import("node:http").Server}
 */
export function createStaticServer({ root, isolate = false }) {
  const base = resolve(root);
  return createServer((request, response) => {
    void (async () => {
      const headers = {
        "X-Content-Type-Options": "nosniff",
        ...(isolate
          ? {
              "Cross-Origin-Opener-Policy": "same-origin",
              "Cross-Origin-Embedder-Policy": "require-corp",
            }
          : {}),
      };
      if (request.method !== "GET" && request.method !== "HEAD") {
        response.writeHead(405, { ...headers, Allow: "GET, HEAD" }).end();
        return;
      }
      const url = new URL(request.url ?? "/", "http://localhost");
      let file = resolveRequestPath(base, url.pathname);
      if (file === null) {
        response.writeHead(400, headers).end("Bad request");
        return;
      }
      let info = await stat(file).catch(() => null);
      if (info?.isDirectory()) {
        if (!url.pathname.endsWith("/")) {
          response.writeHead(301, { ...headers, Location: `${url.pathname}/${url.search}` }).end();
          return;
        }
        file = join(file, "index.html");
        info = await stat(file).catch(() => null);
      }
      if (!info?.isFile()) {
        response
          .writeHead(404, { ...headers, "Content-Type": MIME_TYPES[".txt"] })
          .end("Not found");
        return;
      }
      const rel = relative(base, file).split(sep).join("/");
      response.writeHead(200, {
        ...headers,
        "Content-Type": MIME_TYPES[extname(file).toLowerCase()] ?? "application/octet-stream",
        "Content-Length": info.size,
        "Cache-Control": cacheControl(rel),
      });
      if (request.method === "HEAD") response.end();
      else createReadStream(file).pipe(response);
    })().catch(() => {
      if (!response.headersSent) response.writeHead(500);
      response.end();
    });
  });
}

/** @param {readonly string[]} argv */
export function parseArgs(argv) {
  let dir = "apps/portfolio-example/dist";
  let port = 8080;
  let isolate = false;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--port") {
      port = Number(argv[(i += 1)]);
      if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error("Invalid --port");
    } else if (arg === "--isolate") isolate = true;
    else if (arg !== undefined && !arg.startsWith("--")) dir = arg;
    else throw new Error(`Unknown option ${String(arg)}`);
  }
  return { dir, port, isolate };
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { dir, port, isolate } = parseArgs(process.argv.slice(2));
  const root = resolve(dir);
  const info = await stat(root).catch(() => null);
  if (!info?.isDirectory()) {
    console.error(`${root} does not exist. Build first: pnpm build:portfolio`);
    process.exit(1);
  }
  const server = createStaticServer({ root, isolate });
  server.listen(port, "127.0.0.1", () => {
    const address = server.address();
    const actual = typeof address === "object" ? (address?.port ?? port) : port;
    console.log(`Serving ${root}`);
    console.log(`  http://localhost:${actual}/${isolate ? "  (cross-origin isolated)" : ""}`);
  });
}
