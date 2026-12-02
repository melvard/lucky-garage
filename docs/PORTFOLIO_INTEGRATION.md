# Portfolio Integration

How to put the game on a static website. There are two ways to embed it. Both use the same build (`apps/game/dist`) and work offline after the first visit.

| Way           | Host page needs                              | Isolation                                    | Host can                                                  |
| ------------- | -------------------------------------------- | -------------------------------------------- | --------------------------------------------------------- |
| Web Component | one `<script type="module">` and one element | shadow root (styles), own worker and storage | set attributes, receive the game handle, listen to events |
| Iframe        | one `<iframe>`                               | separate document                            | choose options through the URL; nothing at run time       |

The working example is `apps/portfolio-example/`: a plain HTML page with no build step of its own that embeds the game both ways.

```bash
pnpm build:portfolio
```

```bash
pnpm serve
```

Then open http://localhost:8080/.

## 1. Copy the build

`pnpm build` (or `pnpm --filter @lucky-garage/game build`) writes `apps/game/dist/`:

```text
index.html               standalone page, also the iframe target
lucky-garage.js          embed bundle (stable name)
assets/                  hashed chunks, the game service's Web Worker, atlases, fonts
sw.js                    offline cache for this folder
precache-manifest.json   the files sw.js caches, with the build's content version
*.map                    source maps (optional, not cached)
```

Copy the whole folder anywhere under your site, for example to `/game/`. All paths inside it are relative, so any folder name works.

**Same origin.** The game starts its local service in a module Web Worker, and browsers load worker scripts only from the page's own origin. Serve the game folder from the same origin as the host page. A CDN or another domain does not work for the Web Component. An iframe may point to another origin, because there the game page and its files share their own origin.

**HTTP, not `file://`.** Module workers, IndexedDB and service workers need `http(s)://` or `localhost`. Opening `index.html` from disk is not supported (ADR-0009).

## 2. Web Component

```html
<script type="module" src="game/lucky-garage.js"></script>

<lucky-garage-game storage-namespace="portfolio" muted></lucky-garage-game>
```

Importing `lucky-garage.js` defines `<lucky-garage-game>`. Give the element a size (it fills its box; it picks the landscape or portrait layout from the box's shape):

```css
lucky-garage-game {
  display: block;
  aspect-ratio: 16 / 9;
}
```

| Attribute           | Values                  | Default   | Live |
| ------------------- | ----------------------- | --------- | ---- |
| `muted`             | present / absent        | absent    | yes  |
| `storage-namespace` | name                    | `default` | no   |
| `reduced-motion`    | `auto`, `true`, `false` | `auto`    | no   |
| `mode`              | `demo`, `educational`   | `demo`    | no   |

Keep `mode` at `demo` on a public page: `educational` lets any script on the page call the service's debug requests (fault injection). It exists for the platform page.

Events on the element:

- `ready` — `detail` is the game handle (below).
- `game-error` — `detail` is the error; the game could not start.

Lifecycle: the element starts an instance when it is connected and destroys it when it is removed. Adding it again starts a new instance on the same storage, which resumes a round that was in progress. `element.ready` resolves with the current handle (or null).

The handle (docs/ARCHITECTURE.md §8):

```js
el.addEventListener("ready", (event) => {
  const game = event.detail;
  game.on("round", (round) => console.log(round.id, round.winCoins));
  game.on("state", (snapshot) => console.log(snapshot.state));
  // game.pause(), game.resume(), game.setMuted(true), game.spin(), …
});
```

In `demo` mode `game.service` and `game.debug` are null: the host page gets no configuration or wallet access.

### Without the custom element

```js
import { createGame } from "./game/lucky-garage.js";

const game = await createGame({ container: document.querySelector("#slot"), muted: true });
// …
await game.destroy();
```

## 3. Iframe

```html
<iframe
  src="game/index.html?ns=portfolio-iframe&muted"
  title="Lucky Garage (fictional-credit slot demo)"
  loading="lazy"
  style="width: 100%; aspect-ratio: 16 / 9; border: 0"
></iframe>
```

| Parameter          | Effect                                                        |
| ------------------ | ------------------------------------------------------------- |
| `ns=<name>`        | storage namespace (letters, digits, `_`, `-`; up to 40)       |
| `muted`            | start muted                                                   |
| `motion=reduced`   | reduced motion; `motion=full` overrides the system preference |
| `sw=off`           | do not register the game folder's own service worker (see §4) |
| `mode=educational` | debug requests allowed (platform use; avoid on a public page) |
| `inspector`        | open the bare trace log under the game                        |

The iframe needs no `allow` attributes. A `sandbox` attribute would have to include both `allow-scripts` and `allow-same-origin` (workers, IndexedDB), which together give the framed same-origin page full access again, so it adds nothing here.

## 4. Offline

Details in [OFFLINE_BUILD.md](OFFLINE_BUILD.md). In short:

- The game folder has its own `sw.js`, which the standalone page registers. It caches the game folder only.
- A host page that wants itself to work offline too needs a service worker at its own scope that caches its files and the game's. The example's build script does that (`scripts/build-portfolio.mjs`): one worker at the site root caches the host page and `game/`. It passes `sw=off` to its iframe so the game folder does not register a second worker that would cache the same files again.

## 5. Several games on one page

Each instance has its own shadow root, worker, IndexedDB database (`lucky-garage:<namespace>`), Pixi application with its own WebGL context, and audio context. Give each a different `storage-namespace`, or they share one wallet. Browsers limit the number of live WebGL contexts (Chromium: 16), so a page with many games should mount them on demand.

## 6. Verification

| What                                                   | How                                                                                                                                            | Result (M10)                                                                                                                                                          |
| ------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Both embeds start and play                             | Portfolio example in the desktop app's browser pane (Chromium), production build via `scripts/serve.mjs --isolate`                             | Web Component and iframe each played a round; no console errors                                                                                                       |
| Offline after the first load                           | Server stopped, page reloaded                                                                                                                  | Page, both games and a round in each worked from the cache                                                                                                            |
| 50 mount/destroy cycles                                | Script on the example page: 50 × add element → `ready` → remove, counting WebGL contexts (via `getContext`), live workers, DOM nodes, font set | 50 contexts created, at most 1 alive, 0 alive after; 0 workers alive; DOM nodes and fonts unchanged; JS heap 12.9 MB after 10 cycles, 13.6 MB after 50 (no forced GC) |
| Same, automated, with `measureUserAgentSpecificMemory` | `e2e/portfolio.spec.ts`                                                                                                                        | written; not run (no Playwright browser installed)                                                                                                                    |
| Server: types, cache headers, traversal, isolation     | `tests/build/serve.test.ts`                                                                                                                    | pass                                                                                                                                                                  |

The heap figure is indicative: the browser pane exposes neither a forced garbage collection nor `measureUserAgentSpecificMemory`, so `performance.memory` was read after a pause. It did not grow steadily (14.1 MB after 30 cycles, 13.6 MB after 50). The e2e spec uses the precise API, which measures after a collection.

Not covered by the cycle check: the audio context (created only on a user gesture; `destroy` closes it) and IndexedDB connections (they live in the worker, which is terminated).
