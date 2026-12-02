/**
 * Offline cache (docs/OFFLINE_BUILD.md, ADR-0055). Precaches every file of
 * one build at install and answers matching requests from that cache. The
 * build step (tooling/offline.mjs) strips the types and prepends
 * `const PRECACHE = {…}` with the build's file list and content version.
 *
 * Updates: a changed build changes the version and therefore `sw.js`, so the
 * browser installs the new worker in the background. It activates (and
 * removes the old cache) only once no page of the old build is open, so a
 * running game never mixes files of two builds. No `skipWaiting`.
 */

interface PrecacheConfig {
  /** Content hash of the build. */
  readonly version: string;
  /** Cache name prefix; caches with this prefix and another version are removed. */
  readonly prefix: string;
  /** Paths relative to the worker's scope. */
  readonly files: readonly string[];
}

declare const PRECACHE: PrecacheConfig;

const sw = self as unknown as ServiceWorkerGlobalScope;
const CACHE = `${PRECACHE.prefix}-${PRECACHE.version}`;
const scope = sw.registration.scope;
const PRECACHED = new Set(PRECACHE.files.map((file) => new URL(file, scope).href));

/**
 * The cache key for a request, or null when the request is not served from
 * the precache (other methods, other origins, paths outside the build).
 * Query strings are ignored (`index.html?mode=…`); a navigation to a
 * directory means its `index.html`.
 */
function cacheKey(request: Request): string | null {
  if (request.method !== "GET") return null;
  const url = new URL(request.url);
  url.search = "";
  url.hash = "";
  if (request.mode === "navigate" && url.pathname.endsWith("/")) url.pathname += "index.html";
  return PRECACHED.has(url.href) ? url.href : null;
}

sw.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) =>
      // `reload` bypasses the HTTP cache, so the precache holds exactly this build.
      cache.addAll([...PRECACHED].map((url) => new Request(url, { cache: "reload" }))),
    ),
  );
});

sw.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) {
        if (key.startsWith(`${PRECACHE.prefix}-`) && key !== CACHE) await caches.delete(key);
      }
      // First install: take control of the page that registered the worker.
      await sw.clients.claim();
    })(),
  );
});

sw.addEventListener("fetch", (event) => {
  const key = cacheKey(event.request);
  if (key === null) return;
  event.respondWith(
    caches
      .open(CACHE)
      .then((cache) => cache.match(key))
      .then((cached) => cached ?? fetch(event.request)),
  );
});
