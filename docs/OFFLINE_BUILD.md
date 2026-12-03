# Offline Build

The builds are static files. After the first visit over HTTP they work without a network: a service worker caches every file of the build and answers from that cache. Nothing is ever fetched from another host (e2e request guard, `e2e/fixtures.ts`).

## Builds

| Command                | Output                         | Contents                                                        |
| ---------------------- | ------------------------------ | --------------------------------------------------------------- |
| `pnpm build`           | `apps/game/dist/`              | standalone/iframe page, embed bundle `lucky-garage.js`, `sw.js` |
| `pnpm build:platform`  | `apps/platform/dist/`          | platform page (game, inspector, studio, lab), `sw.js`           |
| `pnpm build:portfolio` | `apps/portfolio-example/dist/` | example host page, `game/` (the game build), root `sw.js`       |

Every build writes `precache-manifest.json` next to `sw.js`: the cached files and the build's content version.

## Serving

```bash
pnpm serve
```

`scripts/serve.mjs` is a small static server on Node built-ins (no dependencies). It binds to `127.0.0.1`; `localhost` counts as a secure context, so service workers, module workers and IndexedDB work without HTTPS.

```bash
node scripts/serve.mjs apps/game/dist --port 8081
```

- Directory: first argument, default `apps/portfolio-example/dist`. Port: `--port`, default 8080.
- `--isolate` adds `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp`. Chromium's `performance.measureUserAgentSpecificMemory()` needs this (used by the mount/destroy check). The game runs the same either way: all its files are same-origin.
- Cache headers: `assets/` (hashed names) are immutable; everything else, including `sw.js` and `lucky-garage.js`, is `no-cache`, so a new build is seen at once. Use the same policy on any other host.
- Requests that would leave the directory are refused (400). GET and HEAD only. It is a development server: no TLS, compression or range requests.

Any static host works the same way. `file://` does not (ADR-0009): module workers, IndexedDB and service workers are unavailable there.

## The service worker

Source: `tooling/service-worker/sw.ts`. The Vite plugin `offlinePlugin` (`tooling/offline.mjs`) runs after each build's bundle is complete, strips the worker's types with Node's built-in `stripTypeScriptTypes`, and prepends the precache configuration. No service-worker library is used (ADR-0055).

- **Precache:** every output file except source maps, `sw.js` and the manifest. Game build: 24 files, about 6.7 MB, of which the Rive runtime and Sparky are 4.3 MB (ADR-0059).
- **Install:** fetches all of them with `cache: "reload"` (bypassing the HTTP cache) into the cache `<prefix>-<version>`. If any file fails, installation fails and the previous version stays in charge.
- **Fetch:** GET requests for a precached URL are answered from the cache. The query string is ignored (`index.html?mode=…`) and a navigation to a directory means its `index.html`. All other requests go to the network untouched.
- **Activate:** deletes the caches with the same prefix and another version, then takes control of open pages (`clients.claim()`; this matters only on the first install).
- **Version:** the first 16 hex digits of a SHA-256 over all cached paths and contents. Any change in the build changes `sw.js`, which is how the browser notices an update.

### Updates

The new worker installs in the background and then **waits**: it activates only when no page of the old version is open. There is no `skipWaiting`. A running game therefore never loads a lazily imported chunk (for example a Pixi renderer) from a different build than the one it started with. The cost: a new version is used only after all its tabs were closed; a reload of the only tab is not always enough. This was checked in the browser: after a rebuild the new worker was `installed` (waiting), the old one still active, both caches present.

### Scopes

A worker controls pages under its own folder.

| Worker              | Registered by                          | Caches                    |
| ------------------- | -------------------------------------- | ------------------------- |
| `game/sw.js`        | the game page, unless it has `?sw=off` | the game folder           |
| `<platform>/sw.js`  | the platform page                      | the platform build        |
| `<portfolio>/sw.js` | the example host page                  | the host page and `game/` |

The example host page registers the root worker and gives its iframe `sw=off`, so the game files are not cached twice. Inside the root scope the root worker also serves the iframe and the game's Web Worker scripts.

Development servers (`pnpm dev`, `pnpm platform`) register no worker: an old cached build would hide source changes.

## Verification

| What                                     | How                                                                         | Result (M10)                                                                                                                              |
| ---------------------------------------- | --------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Precache list, version, worker behaviour | `tests/build/offline.test.ts` (worker run in a sandbox with a fake cache)   | pass                                                                                                                                      |
| Manifest covers the build                | Game build output compared with its manifest                                | every file except `sw.js`, the manifest and `.map` files listed                                                                           |
| Offline after first load                 | Portfolio example, server stopped, page reloaded                            | page, Web Component and iframe started; a round played in each; no console errors                                                         |
| Update waits                             | Rebuild, reload with the old worker active                                  | new worker `installed` (waiting), old one active, two caches                                                                              |
| Platform offline                         | Platform production build, server stopped, `#lab` opened, exact run started | page loaded from the cache (29 files, 3.1 MB); exact enumeration ran on the worker pool in 6.5 s, hit frequency 31.56%, cross-check equal |
| Automated offline run                    | `e2e/portfolio.spec.ts` (`context.setOffline(true)`, reload, play)          | written; not run (no Playwright browser installed)                                                                                        |

## Limits

- The first visit needs the server. A browser that clears site data (private windows, storage pressure) also removes the cache.
- `stripTypeScriptTypes` is marked experimental in Node 24 and prints a warning during builds. If it changes, the worker source can be written in plain JavaScript with JSDoc types instead.
- A service worker is a cache, not a security boundary. Anyone can clear it or read it in developer tools.
