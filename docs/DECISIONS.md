# Architecture Decision Records

Format: each ADR states context, decision, consequences. Status is one of Accepted, Proposed, Superseded.

---

## ADR-0001 — Game format: 5×3, 20 fixed paylines

**Status:** Accepted (2026-12-02, discovery)

**Context.** The math laboratory must demonstrate exact outcome enumeration, and the studio must include a payline editor.

**Decision.** 5 reels × 3 rows, 20 fixed left-to-right paylines, wild, scatter, free spins with multiplier and capped retrigger.

**Consequences.** Covers every required math concept. Base game is exactly enumerable (~10⁸ stop combinations for 30–45 stop strips). Rules out cascades and variable reel heights, which would make exact RTP intractable.

---

## ADR-0002 — Theme and art: original "Lucky Garage", code-authored vector art

**Status:** Accepted

**Context.** Assets must be original or appropriately licensed and bundled locally. A consistent style matters more than asset quantity.

**Decision.** Original 1930s rubber-hose cartoon style with a garage/mechanical motif. Characters, symbols and frame are authored as SVG in the repository and rasterised into texture atlases at build time. Third-party assets are limited to supporting material (fonts, paper/grain textures, SFX, music), CC0 or OFL only, recorded in `ATTRIBUTION.md`. Each download is confirmed with the project owner first.

**Consequences.** Full licence control and stylistic consistency. Art effort is concentrated in a small symbol set plus one mascot. No characters or designs imitating existing cartoons or games.

---

## ADR-0003 — Skeletal animation: in-house bone rig, no Spine

**Status:** Accepted

**Context.** Spine runtimes require a paid Spine editor licence, and Spine project files need the Spine editor to author.

**Decision.** A small rig system on PixiJS: part hierarchy with parent-child transforms, keyframe clips defined as data, rope meshes for rubber-hose limbs.

**Consequences.** No licence dependency; deterministic and unit-testable; a visible engineering showcase. Fewer features than Spine (no IK solver or mesh deformation editor beyond what is built).

---

## ADR-0004 — Animation sequencing without GSAP

**Status:** Accepted

**Context.** Reel and win presentation need sequenced tweens. Determinism helps testing.

**Decision.** An in-house timeline driven by the PixiJS ticker, with injectable clock.

**Consequences.** One fewer runtime dependency; animation can be stepped frame by frame in tests. More code to write for easing and sequencing.

---

## ADR-0005 — Local RGS runs in a Web Worker

**Status:** Accepted

**Context.** The client must talk to an authoritative service through a defined interface, and failure scenarios (timeout, interrupted response, duplicate request) must be demonstrable.

**Decision.** The service runs in a dedicated Web Worker and is reached via a `Transport` interface using structured messages. An in-process transport implements the same interface for unit tests.

**Consequences.** A real serialisation and concurrency boundary; failures are genuine rather than simulated in the same call stack. Documented as an architectural boundary only, not a security boundary.

---

## ADR-0006 — Persistence in IndexedDB

**Status:** Accepted

**Context.** Round recovery after a page refresh requires that debit and outcome records are written atomically.

**Decision.** IndexedDB, accessed only from the local service's Web Worker, for sessions, wallet ledger, rounds and configuration versions.

**Consequences.** Atomic multi-store transactions make recovery truthful. Slightly more complex API than localStorage; wrapped behind a repository interface.

---

## ADR-0007 — Technology stack

**Status:** Accepted

**Decision.** TypeScript (strict), PixiJS for the game, React for the tools UI only, Vite, Zod as single source for types/validation/JSON Schema, Vitest, Playwright, pnpm workspace with lint-enforced package boundaries, in-house SVG charts.

**Consequences.** The embeddable game bundle has no React. Workspace packages make module boundaries explicit and enforceable.

---

## ADR-0008 — Bounded configuration editing

**Status:** Accepted

**Context.** The brief requires both a fixed documented model and editors.

**Decision.** The shipped configuration is the canonical documented model. Studio edits create drafts within fixed bounds; activation requires schema validation and a recomputed math report, and is blocked while a round is open.

**Consequences.** Studio remains a real tool without turning into a payout optimiser. The renderer only supports the fixed grid shape.

---

## ADR-0009 — Offline delivery: static build plus service worker

**Status:** Accepted

**Decision.** Static files served by any host or a bundled one-command local server; a service worker caches the build for offline use after first load. `file://` is unsupported and documented as such.

**Consequences.** ES modules, Web Workers and IndexedDB work normally.

---

## ADR-0010 — Embedding: Web Component primary, iframe fallback

**Status:** Accepted

**Context.** The host portfolio site is static HTML.

**Decision.** Framework-neutral ES module (`createGame`) wrapped in a custom element with Shadow DOM; an iframe page as a zero-integration fallback.

**Consequences.** No global CSS/JS leakage; explicit mount/destroy lifecycle; the game is embeddable without the studio or lab.

---

## ADR-0011 — Outcomes are decided only by the service

**Status:** Accepted (2026-12-02, architecture)

**Decision.** `math` is a dependency of `service` and `tools` only. The game client (`render`, `embed`) cannot import it and reaches outcomes solely through the `Transport`. Tools use `math` for analysis, never for settlement.

**Consequences.** A single authority for outcomes, enforced by lint and tsconfig rules.

---

## ADR-0012 — Integer money and exact rational RTP

**Status:** Accepted

**Decision.** Monetary values are `bigint` minor units. Theoretical RTP, hit frequency and expectations are computed as exact rationals and converted to floats only for display.

**Consequences.** No rounding drift in the ledger; the "exact" RTP really is exact and can be pinned in a golden test. Slightly more verbose arithmetic.

---

## ADR-0013 — Client follows service state; service owns configuration

**Status:** Accepted

**Decision.** The service loads, validates and versions configurations and is the source of truth for round state. The client receives an immutable hashed config snapshot per session and resynchronises on connect.

**Consequences.** Recovery after refresh is a query. The brief's client-side "Configuration Loader" is removed.

---

## ADR-0014 — Accessible DOM control layer over the canvas HUD

**Status:** Accepted

**Decision.** HUD visuals are drawn in PixiJS; a visually hidden DOM button layer in the shadow root mirrors every control for keyboard and screen-reader access.

**Consequences.** Meets keyboard accessibility criteria for a canvas game at the cost of keeping two control representations in sync.

---

## ADR-0015 — Hand-written state machines and IndexedDB wrapper; fast-check for property tests

**Status:** Accepted

**Context.** XState and `idb` were considered.

**Decision.** State machines are small typed transition tables; the IndexedDB wrapper is hand-written behind repository interfaces. `fast-check` is added as a dev dependency for property-based math tests.

**Consequences.** Less runtime code and more visible engineering in the portfolio; we own the correctness of both, covered by tests.

---

## ADR-0016 — Toolchain baseline: Node 24 LTS, pnpm, TypeScript 6.0

**Status:** Accepted (2026-12-02, M0)

**Context.** Vitest 5 requires Node ≥ 22.12 and ESLint 10 requires Node ≥ 20.19. TypeScript 7.0 (the native compiler) is the latest release, but `typescript-eslint` supports TypeScript only up to 6.0.

**Decision.** Target Node 24 LTS (`.nvmrc`, `engines: >=22.12`), pnpm via the `packageManager` field, and TypeScript pinned to `~6.0.3`.

**Consequences.** Type-aware linting works. Moving to TypeScript 7 is deferred until `typescript-eslint` supports it; tracked in `KNOWN_LIMITATIONS.md`.

---

## ADR-0017 — Boundary enforcement with built-in ESLint rules and pnpm strictness

**Status:** Accepted (2026-12-02, M0). Amends ADR-0007.

**Context.** ADR-0007 named `eslint-plugin-boundaries`. Its v7 API is new, and classifying workspace imports that resolve through pnpm symlinks would need an extra resolver.

**Decision.** Allowed dependencies are defined once in `tooling/architecture.mjs`. ESLint's built-in `no-restricted-imports` rules are generated from it per package (type-only imports and deep imports included). Each `package.json` declares exactly the allowed workspace dependencies, so pnpm's strict `node_modules` makes undeclared imports unresolvable. A test checks the map, package manifests and ESLint behaviour agree. The math package additionally forbids `Math.random`, `Date`, `performance.now` and `crypto`.

**Consequences.** Two independent enforcement layers and no extra dependency. Relative imports that climb out of a package (`../../other/src`) are not caught by these rules; this is listed as a known limitation.

---

## ADR-0018 — Compiled integer model and coin units

**Status:** Accepted (2026-12-02, M1)

**Context.** Exact enumeration in M2 evaluates ~10⁸ outcomes. String lookups per symbol would dominate the cost. Money must never be floating point.

**Decision.** `compileModel(validatedConfig)` maps symbol ids to integer indices and stores strips, paylines and pays in typed arrays. All engine results are integer **coins** (1 coin = line bet; total bet = number of paylines). Conversion to `bigint` minor units happens only at settlement in the service. The math engine accepts only the branded `ValidatedConfig` type.

**Consequences.** Mathematical identity is separate from presentation (ids and art). Unvalidated input cannot reach the engine at compile time. Results are mapped back to `SymbolId`s for display.

---

## ADR-0019 — Executable documentation for the mathematical model

**Status:** Accepted (2026-12-02, M1)

**Decision.** Worked examples in `docs/MATHEMATICAL_MODEL.md` are written as `json worked-example` blocks and executed by `packages/math/test/docs-examples.test.ts` against the canonical model.

**Consequences.** Documentation cannot silently drift from the engine. Changing the paytable or strips requires updating the examples in the same change.

---

## ADR-0020 — Canonical v1 rule choices

**Status:** Accepted (2026-12-02, M1)

**Decision.**

- Wild appears on all five reels (one per base strip), so the documented wild-run pay is reachable in play.
- A line pays the higher of the wild-run pay and the substituted-symbol pay; ties report the substituted symbol.
- Scatters interrupt line runs and are never substituted by wilds.
- Strip validation requires scatters to be at least `rows` positions apart, so each reel shows at most one scatter.
- The free-spins multiplier (×2) applies to line and scatter wins. Retriggers are capped at 3 per feature; capped triggers still pay their scatter win.

**Consequences.** Rules are fully specified in `GAME_RULES.md` and `MATHEMATICAL_MODEL.md`. Strip composition and exact pays remain open to tuning in M2.

---

## ADR-0021 — Exact analysis by two independent methods; slow check separated

**Status:** Accepted (2026-12-02, M2)

**Context.** The lab and the documentation must present exact theoretical figures, and they must be verifiable rather than asserted.

**Decision.**

- Expectations are computed by exhaustive enumeration of every stop vector and, independently, analytically from per-reel symbol counts. The two must be equal as exact fractions.
- Variance, hit frequency and distributions come from enumeration; the free-spins feature is an exact Markov chain over (spins remaining, retriggers used).
- Monte Carlo (100,000,000 rounds, 40 fixed-seed streams) must contain the exact RTP and base RTP within its 99.9% interval.
- Results are written to a deterministic report (`docs/reports/<id>-v<version>.json/.md`) by `pnpm math:report`. `pnpm test:exact` (~40 s, run in CI) recomputes it and requires byte equality. The default `pnpm test` stays fast: it proves the methods agree on a small toy configuration, and it checks that the committed report matches the current configuration (SHA-256) and the analytic expectations.
- Node-side tools run TypeScript through `tsx`. esbuild's install script is denied (`allowBuilds: esbuild: false`); its platform binary ships as an optional dependency.

**Consequences.** The published RTP is a theorem about the configuration, cross-checked three ways. Changing the configuration without regenerating the report fails the fast test suite.

---

## ADR-0022 — Definitions of hit frequency and volatility bands

**Status:** Accepted (2026-12-02, M2)

**Decision.** A round is a hit if it pays a win or awards free spins. Volatility bands use σ of the round win per stake: low < 4, medium 4–10, high 10–20, very high ≥ 20.

**Consequences.** Hit frequency is exact without assumptions about the paytable. The bands are a project convention, stated wherever they are shown.

---

## ADR-0023 — Canonical v1 tuning

**Status:** Accepted (2026-12-02, M2)

**Decision.** Symbol counts per reel were set by hand in `packages/math/tools/strip-spec.canonical-v1.json`, with reels 1–3 favouring different low symbols to reduce hit frequency; the paytable from M1 is unchanged. Result: RTP 96.1684%, hit frequency 31.56%, σ 5.94 (medium), free spins 1 in 196.5 rounds.

**Consequences.** Meets the targets (RTP ≈ 96%, hit frequency 28–32%, medium volatility). No automated optimiser was used (ADR-0008).

---

## ADR-0024 — Step-wise rounds with persisted generator state; credit at settlement

**Status:** Accepted (2026-12-02, M3)

**Context.** A free-spins feature can last dozens of spins. The client must be able to show each spin as it is decided, and a refresh in the middle must resume the same feature.

**Decision.**

- `round.play` plays the base spin. Each free spin is a separate `round.freeSpin` request. Each round gets a fresh Xoshiro128\*\* state from `crypto.getRandomValues`, and the service stores the generator state after every spin.
- The total win is credited once, when the round settles. A round that is still open has paid nothing.
- The generator state never leaves the service.

**Consequences.** A restart resumes the feature exactly. Stepping through a round reproduces `playRound` for the same seed, which is tested. Voiding an open round needs only a stake refund. The balance shown during a feature does not yet include its wins; the presentation shows the running feature win separately.

---

## ADR-0025 — Business failures are committed outcomes; idempotency stores them

**Status:** Accepted (2026-12-02, M3)

**Decision.**

- Inside a transaction, rejections (insufficient funds, invalid stake, wrong state, wallet refused) are returned as values. They are committed together with their audit records (a `REJECTED` round) and the idempotency entry.
- Thrown errors (storage failures, invariant violations) abort the transaction. Nothing is stored under the key, so a retry runs the request again.
- Events are published only after commit, and not for replays.
- `SESSION_NOT_FOUND` is thrown, not stored, so unknown session ids never create idempotency records.

**Consequences.** Repeating a key always returns the first outcome, success or failure. A failure part-way through can never leave a debit without its round, a round without its debit, or an event for work that was rolled back.

---

## ADR-0026 — Where faults are injected

**Status:** Accepted (2026-12-02, M3)

**Decision.**

- Transport faults (drop, duplicate, delay) live in `ServiceHost`, after the service has handled the request.
- `storage-failure` is a store decorator that aborts the next readwrite transaction at commit.
- `wallet-unavailable` is consumed at the single debit-authorisation point.
- One `FaultController` is shared by all three. It cannot be armed when faults are disabled (`allowFaults: false` in embedded demo mode), and the host refuses all `debug.*` requests then.
- "Invalid config", "refresh mid-round" and "interrupted round" are demonstrated with real operations (a rejected `config.save`, a new page with the resume token, `debug.voidRound`), not special faults.

**Consequences.** Apart from the wallet hook, the service logic has no fault branches. Every fault exercises the real recovery path: a timeout, a replay, a rollback, a rejection.

---

## ADR-0027 — One port transport for worker and in-process use

**Status:** Accepted (2026-12-02, M3)

**Context.** The architecture planned two transports: one for the worker and one in-process.

**Decision.** There is one `PortTransport` over any `MessagePort`-like object. In-process use (tests, tools) connects it to `serveOnPort` through a `MessageChannel`, instead of a second transport that calls the host directly.

**Consequences.** Tests exercise the real structured-clone boundary and the asynchronous delivery that the worker has, including bigint money. There is one fewer implementation to keep consistent.

---

## ADR-0028 — Configuration version identity

**Status:** Accepted (2026-12-02, M3)

**Decision.**

- The service identifies configuration versions by SHA-256 of canonical JSON, with object keys sorted recursively and no whitespace. Saving identical content twice yields the same version.
- Activation is refused while any round is open.
- The bundled configuration is seeded as the first version and is never pruned.

**Consequences.** Key order in imported JSON does not create spurious versions. Note: the M2 math report records SHA-256 of the configuration's source-order JSON (`JSON.stringify`), so the report hash and the service hash of the same configuration differ. Both are stable. Aligning them requires regenerating the report; this is planned for M8, when the lab displays both.

---

## ADR-0029 — `embed` is the composition root; only its worker entry imports `service`

**Status:** Accepted (2026-12-02, M4)

**Context.** The service runs in a Web Worker, and something must bundle the worker's code. The architecture forbade `embed` from importing `service`. Vite only bundles workers referenced by a relative `new URL("./file", import.meta.url)`, so the worker entry has to live in the package that creates the worker.

**Decision.**

- `embed/src/worker.ts` calls `startServiceWorker(self, …)` from `service`. It is the only file in `embed` allowed to import `service`. `tooling/architecture.mjs` gained `entryAllow` for per-file exceptions, the generated ESLint rules and the boundary tests honour it, and a test checks that any other `embed` file importing `service` is rejected.
- `embed` also depends on `domain`, for protocol types and credit formatting.
- The service compiles with the DOM library instead of WebWorker, because `embed` type-checks the service sources with DOM types. The service uses only APIs common to both.

**Consequences.** The game still reaches the service only through messages. The exception is one file, named in one place and checked by tests.

---

## ADR-0030 — The balance display holds back a settled win until the round-end presentation

**Status:** Accepted (2026-12-02, M4)

**Context.** A base-game round settles in the same transaction that decides it, so the play response already contains the credited balance. Showing it at once would reveal the result before the reels stop.

**Decision.** `displayBalance(snapshot)` (client) subtracts a settled round's win while the result is being revealed (`REQUESTING` … `FEATURE_OUTRO`, `RECOVERING`). The win appears together with the round-end presentation in `AWAITING_ACK`. The authoritative balance is unchanged, and the Pixi HUD and the accessible text both use the display value.

**Consequences.** The reels, the balance and the screen-reader announcements reveal the result at the same moment. A test plays base and feature rounds over the real boundary and checks that no snapshot shows the win early.

---

## ADR-0031 — Honest reel motion and win presentation

**Status:** Accepted (2026-12-02, M4)

**Decision.**

- Reels scroll through the real configured strip, in strip order, and stop exactly on the service's stops.
- Spin timing is the same for every outcome: a fixed duration, a fixed left-to-right stagger and no anticipation slowdown. A third scatter does not slow the reels.
- Wins are classified relative to the stake. `none` shows nothing. A win at or below the stake is labelled "Returned …" without effects. Only a win above the stake is labelled a win, and "Big win" needs at least 10× the stake.
- With reduced motion, spins are about 3× shorter, the banners do not fade and the big-win pulse is off.

**Consequences.** The brief forbids misleading near-misses, false win celebrations and artificial urgency; these rules make that concrete and tested (`reel-motion.test.ts`, `presentation-rules.test.ts`). Anticipation effects common in commercial slots are deliberately absent.

---

## ADR-0032 — Vertical-slice presentation choices

**Status:** Accepted (2026-12-02, M4)

**Decision.**

- Placeholder symbol art is drawn in code (a coloured tile with a label) and cached as textures per configuration. M5 replaces it (since M5 it is only the fallback for symbol ids without authored art).
- Text uses the system font stack until the bundled fonts arrive (M5).
- The HUD is drawn in Pixi. A DOM layer in the shadow root mirrors it: Spin and the bet buttons, hidden until focused; a polite live region with spin and round descriptions; and visible notices for retry, refill and errors. Space or Enter on the focused game spins.
- `?motion=reduced|full` on the game page overrides the system preference, for demos and tests.

**Consequences.** Keyboard and screen-reader users have the same controls as pointer users from the first slice. Retry and refill are always visible to touch users, because they are DOM elements rather than hidden mirrors.

---

## ADR-0033 — `render` depends on `art` for generated assets

**Status:** Accepted (2026-12-02, M5)

**Context.** ARCHITECTURE §2 listed `art` as "build-time only". The renderer still needs the atlas frames, sizes and asset URLs that the build produces.

**Decision.** `render` may import `@lucky-garage/art` (boundary map: `render → domain, client, art`). The runtime entry of `art` (`src/index.ts`) exports only data: the generated `MANIFEST`, `ASSET_URLS`, `FONTS` and `symbolFrame()`. The SVG sources and the pipeline are separate modules (`./pipeline` export) that the browser bundle never imports; the rasteriser is a dev dependency.

**Consequences.** Frame coordinates are typed from the generated manifest, so a missing frame is a type or test failure rather than a runtime surprise. `art` itself still depends on no workspace package.

---

## ADR-0034 — resvg rasteriser, committed generated assets

**Status:** Accepted (2026-12-02, M5)

**Alternatives.** (a) sharp/libvips: native binary, output varies with the libvips version and system fonts. (b) Headless Chromium: heavy, not installed (Playwright download was declined), GPU-dependent anti-aliasing. (c) Rasterise in the browser at load time: no build step, but slower start-up and output varies by browser. (d) **resvg-js**, a pure-Rust SVG renderer with prebuilt binaries.

**Decision.** (d), pinned exactly at 2.6.2, system fonts disabled, no `<text>` in sources. Generated PNGs and `manifest.ts` are committed; a test rebuilds in memory and requires byte equality with them.

**Consequences.** `pnpm build` and the game need no rasteriser; only art changes do. The determinism claim rests on one pinned renderer version; upgrading resvg means rebuilding and reviewing the art. Prebuilt resvg binaries are platform-specific; this was verified on macOS arm64 only.

---

## ADR-0035 — Bundled OFL fonts, renamed subsets, document-global registration

**Status:** Accepted (2026-12-02, M5)

**Decision.** Titan One (display) and Atkinson Hyperlegible (text, chosen for legibility of numbers), both SIL OFL 1.1, downloaded with the owner's approval. They are subset to Latin, converted to WOFF and renamed: the OFL forbids a modified version from using a Reserved Font Name, and Titan One reserves "Titan". At runtime they are registered with `FontFace` under prefixed family names (`lucky-garage-display`, `lucky-garage-text`) and never removed.

**Consequences.** No system-font dependence in the HUD, about 39 KiB in total. Fonts are the one thing the embed adds to the host document (a shadow root cannot scope `@font-face`); prefixed names prevent clashes and idempotent registration keeps repeated mounts from adding faces (checked with 10 mount/destroy cycles in the browser: still 3 faces).

---

## ADR-0036 — Lint runs with a 4 GiB heap

**Status:** Accepted (2026-12-02, M5)

**Context.** Typed linting (`projectService`) keeps one TypeScript program per tsconfig; with 20 projects, three of which include Pixi's types, ESLint passed Node's default ~2.2 GiB heap and crashed during M5.

**Decision.** `pnpm lint` runs ESLint as `node --max-old-space-size=4096 …`, which works on every OS without shell-specific environment syntax.

**Consequences.** CI runners need about 3 GiB free for lint. If the workspace keeps growing, the alternative is linting per package.

---

## ADR-0037 — In-house bone rig: flat sprites from a pure solver, hose limbs as rope meshes

**Status:** Accepted (2026-12-02, M6)

**Alternatives.** (a) Spine or DragonBones runtime: proven, but a licence (Spine), an editor workflow and a large runtime for one character. (b) A Pixi container hierarchy that mirrors the bones. (c) **A pure data model and solver, rendered as flat sprites.**

**Decision.** (c). Rigs and clips are JSON-shaped data; `solveRig` composes matrices without Pixi; `RigView` sets each sprite's transform from its world matrix and updates `MeshRope` points for limbs. Rubber-hose limbs bow out by a closed-form Bézier that keeps their apparent length. A `ClipPlayer` with a looping base clip and one-shot clips advances only by `advance(dt)`.

**Consequences.** The whole rig is unit-testable (validation, rest pose after every clip, limb end points, frame-rate independence) and deterministic. Draw order is a per-part `z`, not tree order. No inverse kinematics or mesh deformation of parts: enough for the rubber-hose style, not for realistic characters.

---

## ADR-0038 — Pacing presets; turbo is a uniformly shorter pace

**Status:** Accepted (2026-12-02, M6)

**Decision.** All presentation durations come from one of three constant presets (`normal`, `turbo`, `reduced`); reduced motion overrides turbo. No duration is a function of the outcome, the stake or the history.

**Consequences.** "Fast play" cannot become a vehicle for outcome-dependent timing, and the rule is testable by inspection of one table. Turbo keeps the same order of events (reels stop left to right, wins shown after the stop).

---

## ADR-0039 — Synthesised audio with fair-play rules

**Status:** Accepted (2026-12-02, M6)

**Alternatives.** CC0 sound packs (each download needs approval and attribution) or **runtime synthesis**.

**Decision.** Sounds are data (oscillators, seeded noise, envelopes, filters) played with Web Audio; no files. A loss is silent, a returned stake gets a neutral tick, celebrations follow the win tiers, and nothing sounds while reels move except the identical start and stop sounds.

**Consequences.** Zero third-party audio and about 3 KiB of code. The sound is deliberately simple; richer music would need a later, approved CC0 source.

---

## ADR-0040 — Bounded autoplay in the controller

**Status:** Accepted (2026-12-02, M6)

**Decision.** Autoplay lives in `GameController`, not the renderer: 1…50 rounds, each an ordinary round through the same service calls and presentation. It stops after a feature round, on a refused bet, on any error, on a hidden page or `pause()`, and when the player stops it; it never restarts by itself and offers no loss or win limits to configure (there is nothing to optimise for in a fictional-credit demo). Manual spins are refused while it runs.

**Consequences.** Stop conditions are tested across the real service boundary. The UI exposes one fixed run length (10); the API allows 1…50.

---

## ADR-0041 — The studio's math report uses Wald's identity, not enumeration

**Status:** Accepted (2026-12-02, M7)

**Context.** The specification requires a recomputed math report before activation. Exhaustive enumeration takes about 17 s for the canonical strips (36⁵ stop vectors) and grows with the fifth power of strip length (120⁵ ≈ 2.5 × 10¹⁰ at the limit), so it cannot run on every edit.

**Decision.** The studio reports RTP from `analyticRound`: analytic base and free-spin expectations, and E[N_a] from the feature Markov chain, combined by Wald's identity. Exact rationals, about 0.3 s, in a Web Worker, debounced, stale results discarded.

**Consequences.** Exact RTP on every edit at any strip length, cross-checked against enumeration in tests. Variance, hit frequency and distributions are not in the studio report; the laboratory (M8) computes them with enumeration on a worker pool.

---

## ADR-0042 — Headless studio model; React only renders

**Status:** Accepted (2026-12-02, M7)

**Decision.** All studio behaviour (draft edits, validation, report scheduling, gates, save/activate, diff, import/export) lives in plain TypeScript (`StudioModel` and pure modules). React components read it through `useSyncExternalStore` and call its methods.

**Consequences.** The workflow is tested against the real service and game controller without a DOM; views get server-render smoke tests only. No DOM test library is added. Browser interaction is covered by the e2e spec.

---

## ADR-0043 — The platform's tools share the game's service client

**Status:** Accepted (2026-12-02, M7)

**Alternatives.** (a) A second worker for the tools: two services on one IndexedDB database would race. (b) The tools import `service` directly: breaks the boundary that only the worker entry starts the service. (c) **`GameHandle.service`**: the game's `ServiceClient`.

**Decision.** (c), available only in `educational` mode; `demo` (the embeddable portfolio game) returns null, so a host page gets no configuration access. One worker, one wallet, one configuration store.

**Consequences.** The studio and the game see the same state, and activation events reach the game directly. The inspector (M9) will use the same handle.

---

## ADR-0044 — The game adopts an activated configuration by hash

**Status:** Accepted (2026-12-02, M7)

**Decision.** On `config.activated` the controller stops autoplay (reason `config`) and, when idle, loads the version with `config.get`. Before presenting any round it checks `round.configHash` against its configuration and loads that version if they differ, so a round is always shown with the strips and paytable it was decided with.

**Consequences.** No session reopen is needed; the coin value falls back to the new default if it is no longer offered. Activation is refused while a round is open (service rule), so a round never changes configuration mid-way.

---

## ADR-0045 — The symbol set is fixed in the studio

**Status:** Accepted (2026-12-02, M7)

**Decision.** Symbol ids and kinds cannot be added, removed or changed in the studio; names, tiers and descriptions can. Imported configurations with symbols that have no artwork are refused (`studio.symbol-without-art`; the platform passes the art manifest's ids).

**Consequences.** Every activatable configuration can be drawn. New symbols remain a code change (art plus configuration), which matches how real studios add them.

---

## ADR-0046 — One report builder for the CLI and the laboratory

**Status:** Accepted (2026-12-02, M8)

**Alternatives.** (a) The laboratory formats its own report: two schemas drift apart. (b) **Move the report assembly from `packages/math/tools/report.ts` into the math package (`buildMathReport`, `renderMathReportMarkdown`) and use it from both.**

**Decision.** (b). The Monte Carlo section is optional (`null` when no simulation finished). The SHA-256 of the configuration is passed in, so the math package stays free of Node and Web APIs.

**Consequences.** A laboratory export of the canonical version has the committed report's exact sections; a golden test enforces it. `pnpm math:report` output is unchanged (regenerated with no diff).

---

## ADR-0047 — A worker pool per run, and an in-process worker for tests

**Status:** Accepted (2026-12-02, M8)

**Alternatives.** (a) A long-lived pool: idle workers hold memory while the user plays, and cancelling a task mid-way needs cooperative checks in hot loops. (b) **Create the workers for one run and terminate them when it ends or is cancelled.**

**Decision.** (b). Pool size is cores − 1, between 1 and 8. The worker logic is a plain function (`createLabHandler`); `inProcessWorker()` runs it behind the same message interface.

**Consequences.** Cancel is immediate (terminate) and leaks nothing. Start-up costs about one configuration compile per worker, small next to a run. Unit tests cover pool, merging and model in Node without a browser.

---

## ADR-0048 — Monte Carlo streams have fixed seeds and merge in seed order

**Status:** Accepted (2026-12-02, M8)

**Decision.** A run of n rounds is 40 streams of ⌈n / 40⌉ rounds with Xoshiro128\*\* seeds 1000–1039, the scheme of `pnpm math:report`. The page merges stream results strictly in seed order, holding back any stream that finishes early, and records one convergence point per merged stream.

**Consequences.** The curve and the result do not depend on pool size or timing (tested with pools of 1 and 3), and a 10⁸ laboratory run reproduces the committed report exactly. Rounds are rounded up to a multiple of 40. Fixed seeds make runs reproducible, not more accurate: a different seed set gives a different, equally valid estimate.

---

## ADR-0049 — RTP breakdown by attribution and Wald scaling; no exact round distribution

**Status:** Accepted (2026-12-02, M8)

**Decision.** Each line win is attributed to the (symbol, count) whose pay it is, mirroring `lineWinOf`; free-spin components are scaled by E[free spins per round] and the multiplier. The exact payout distribution is computed for single spins (from the enumeration); the round distribution (base spin plus feature) is shown from Monte Carlo in fixed win ranges.

**Alternatives for the round distribution.** Exact convolution over every free-spin sequence: possible in principle, but the state space (spins remaining × retriggers × accumulated win) is large and the result adds little to the exact mean and variance.

**Consequences.** Breakdown components sum exactly to the RTP (tested). The round-win chart is labelled as simulated.

---

## ADR-0050 — In-house SVG charts with a validated palette and table views

**Status:** Accepted (2026-12-02, M8)

**Decision.** Three chart components (horizontal stacked bars, columns, convergence line with interval band) in `packages/tools/src/lab/ui/charts.tsx`. Categorical colours come from a fixed order and were checked with a colour-vision and contrast validator. Every chart has hover tooltips and a table view with the same numbers.

**Consequences.** No chart dependency (product specification: "Small in-house SVG chart components"). Two colours are below 3:1 contrast on white; value labels and table views carry the information. Dark mode is not provided (the tools have a single light theme).

---

## ADR-0051 — The inspector observes through the trace and acts only through debug requests

**Status:** Accepted (2026-12-02, M9)

**Decision.** The inspector reads the game's trace (client transitions, transport diagnostics, service events) and the service's records (`ledger.list`, `history.list`, `config.list`). It changes things only through `debug.*` requests, the client-side duplicator and the platform's restart. Its model is headless (`InspectorModel`); React renders it, like the studio and the laboratory.

**Consequences.** The game has no inspector code paths; normal play behaves the same with or without the inspector. The inspector's reads are visible in the request log. Faults are cleared before and after every scenario; the operator void is enabled only while the client is in `ERROR`.

---

## ADR-0052 — Duplicate requests are injected on the client's port

**Status:** Accepted (2026-12-02, M9)

**Alternatives.** (a) A service-side fault that processes a request twice: it would not exercise the transport or the client's handling of a stray response. (b) **Wrap the client's end of the port (`RequestDuplicator`) and resend the next matching request with a new request id.**

**Decision.** (b), installed only in `educational` mode. The copy has the same body and idempotency key, as a double submit would.

**Consequences.** The service must replay the first outcome (tested: two `round.play` handled, one replayed, one debit) and the client must ignore the copy's response (`ignored`, `duplicate-or-late`). Request ids stay within the protocol's 64 characters.

---

## ADR-0053 — A page refresh is simulated by restarting the game in place

**Status:** Accepted (2026-12-02, M9)

**Alternatives.** (a) Reload the page: the inspector would lose its own state, and an automated check would need to survive the reload. (b) **Destroy the game (view, controller, transport, service worker) and create it again with the same storage namespace and resume token.**

**Decision.** (b), by the platform's `GameHost`. Tools hold the host, not the game handle, so their service access and subscriptions survive the restart.

**Consequences.** Everything that holds round state is new after the restart; only IndexedDB and the resume token carry over, as with a real reload. The page's scripts themselves are not reloaded (documented limit). Real reloads remain covered by the M3 integration tests (new service on the same database).

---

## ADR-0054 — Recovery is verified by a ledger consistency check

**Status:** Accepted (2026-12-02, M9)

**Decision.** After every scenario, `checkConsistency` verifies the ledger chain, the balance, the ledger effects each round's final state implies, at most one open round, and that the idle client agrees with the service. Scenario-specific expectations (timeouts, replays, ignored copies, recovered state) are checked in addition.

**Consequences.** "Consistent final state" (roadmap, M9) is a defined, tested property rather than a visual impression. The same check is available on demand in the Wallet panel. It judges only rounds inside the ledger window it reads (200 entries in the inspector, 500 after a scenario).

---

## ADR-0055 — Handwritten service worker generated at build time

**Status:** Accepted (2026-12-03, M10)

**Alternatives.** (a) `vite-plugin-pwa` / Workbox, listed in the architecture proposal: a new third-party download with a large surface (runtime caching strategies, manifest generation) for a single precache. (b) **A small worker in the repository (`tooling/service-worker/sw.ts`) and a Vite plugin that appends the build's file list and content version.**

**Decision.** (b). The worker's types are stripped with Node's built-in `stripTypeScriptTypes`; no compiler or library is added. It precaches every output file except source maps, serves GET requests for those URLs cache-first, and has no `skipWaiting`: a new version activates only when no page of the old one is open.

**Consequences.** About 80 lines to read and test (`tests/build/offline.test.ts` runs the generated worker in a sandbox). No dependency was downloaded. A running game never mixes chunks from two builds; the price is that an update waits until its tabs are closed. `stripTypeScriptTypes` is experimental in Node 24 (documented in OFFLINE_BUILD.md).

---

## ADR-0056 — The embed bundle is a second entry of the game build

**Status:** Accepted (2026-12-03, M10)

**Alternatives.** (a) A Vite library build of `packages/embed`: library mode inlines every asset (atlases, fonts) as base64 and duplicates the worker and Pixi chunks of the page build. (b) **One application build with two entries, `index.html` and `lucky-garage.js`, sharing chunks and assets; the embed entry keeps a stable file name and its exports (`preserveEntrySignatures: "exports-only"`).**

**Decision.** (b). Importing `lucky-garage.js` defines `<lucky-garage-game>` and exports `createGame` and `defineGameElement`.

**Consequences.** The iframe page and the Web Component load the same files, so one cache serves both. Host pages reference a fixed name; it is served with `no-cache` (scripts/serve.mjs) while hashed chunks stay immutable. The bundle must be same-origin with the host page, because the game's module worker must be.

---

## ADR-0057 — A host page that caches the game passes `sw=off` to its iframe

**Status:** Accepted (2026-12-03, M10)

**Problem.** A service worker controls only pages under its folder. The portfolio page at `/` needs its own worker to work offline, and the game page at `/game/` registers one too, so both would cache the same 2.5 MB.

**Decision.** The example's build generates one root worker that caches the host page and `game/`, and its iframe URL carries `sw=off`, which makes the game page skip its own registration. Standalone visits to the game page still register the game's worker.

**Consequences.** One cache per site in the example. A host that skips the parameter still works, with a duplicate cache.

---

## ADR-0058 — Reel motion blur from speed, with a real-time filter

**Status:** Accepted (2026-12-03)

**Alternatives.** (a) Pre-blurred symbol textures swapped in at speed, the classic approach: a second atlas set (about 1 MB more) and a visible switch between sharp and blurred art. (b) **A vertical Gaussian blur pass per reel whose strength follows the reel's current speed.**

**Decision.** (b). Speed comes from the spin's own easing (`reelSpeed`), so the blur is a function of the timing alone and shows nothing about the outcome. It starts above 10 symbols per second, is capped at 10% of the cell height, and fades out over the last 12% of each reel's spin, so every stop is read sharp. Off with reduced motion.

**Consequences.** Five extra filter passes on the GPU while reels are fast, none at rest. The spin tween now runs on raw progress and applies the easing itself, which also lets the view compute the speed. Tests cover the onset, cap, monotonicity, fade-out for any travel distance, and sharp stops at every pace.

---

## ADR-0059 — Sparky, a Rive character, replaces Sprocket; the rig stays as the fallback

**Status:** Accepted (2026-12-03)

**Problem.** Sprocket on the in-house rig (ADR-0037) reads as robotic: every key eases to a stop, parts move in sync, clip changes are hard cuts and the idle loop repeats exactly. The rig has no mesh deformation and no blending.

**Alternatives.** (a) Extend the in-house rig with meshes, blending and a curve editor. (b) Spine: a licence and its own editor. (c) **Rive: bones, weighted meshes, curve keys and a state machine with blended transitions, authored in the Rive editor and played by its MIT web runtime.**

**Decision.** (c). Sparky, a spark-plug character designed by the project owner (parts generated by the owner, see ATTRIBUTION.md), is rigged and animated in Rive and exported as `packages/art/rive/sparky.riv`. The game drives the file's `sparky` state machine only through its `Sparky` view model (two booleans, five triggers; `render/src/mascot/sparky.ts`). `RiveMascot` draws into an OffscreenCanvas shown as a Pixi texture; `RigMascot` wraps the old rig unchanged. `GameView` talks to either through `MascotView`. It loads Sparky without blocking the game; if Rive cannot load, Sprocket is shown. `?mascot=rig` (or `mascot="rig"` on the element) chooses Sprocket.

**Consequences.**

- The runtime (`@rive-app/canvas`, pinned to 2.55.1 so its JavaScript and WASM match) and the `.riv` are bundled, hashed and precached. Its CDN defaults for the WASM and its fallback are switched off, and the asset CDN is disabled. The game build's precache grows from about 2.5 MB to 6.7 MB (24 files): WASM 2.4 MB, `.riv` 1.5 MB, runtime JS 0.36 MB, loaded in a separate chunk.
- The file is exported on Rive's free plan, so the runtime shows a Rive splash card in the mascot's place for about 5 seconds after each load. The owner accepted this. A paid plan and a re-export remove it; it is not hidden by the game.
- Rive runs its own animation loop, so Sparky's timing is not driven by the game ticker. This is cosmetic: which reaction plays is still decided only by `presentRoundEnd` and the feature banners. The texture is re-uploaded every frame (720 × 960).
- The fair-presentation rules are unchanged and also hold in the file: one spin pose for every spin, no reaction to a loss, reactions only after the reels stop, and with reduced motion a still pose and no reactions.
- The Rive editor document is the source; the `.riv` must be re-exported after edits. `test/mascot.test.ts` checks that the file contains the names the game drives.

---

## ADR-0060 — Optional sticky wilds in free spins, with an estimated RTP

**Status:** Accepted (2026-12-03)

**Problem.** The owner wants wilds that stay in place during free spins as a studio option. Every exact figure in the project (the studio report, the laboratory's enumeration, `test:exact`) relies on free spins being independent, identically distributed spins. Held wilds break that: each free spin depends on which cells the earlier ones filled.

**Alternatives.** (a) Exact analysis over held-wild layouts: 2^15 layouts, each needing its own enumeration of 33.5 million windows. Far too slow for the studio. (b) A simpler rule that stays exact, such as a wild locking its whole reel (2^5 layouts). (c) **Cell-by-cell sticky wilds, with the feature estimated by simulation and labelled as an estimate.**

**Decision.** (c), off by default. `features.freeSpins.stickyWilds` is optional in the schema, so absent means off and earlier configurations keep their hash (canonical v1 is unchanged). Every wild visible after a free spin joins the feature state's `sticky` set, which only grows; the next spin is evaluated with the wild placed on those cells (`evaluateSpin(…, sticky)`). Base-game wilds are not held. The service persists the set in `FeatureView.sticky` and each free spin's held cells in `SpinRecord.sticky`, so a resumed feature continues exactly. The studio report keeps the base game exact and estimates the feature (`estimateStickyRound`: fixed seed, stratified by award, 95% confidence interval); the laboratory warns that its exact feature figures do not apply, and its Monte Carlo holds the wilds.

**Consequences.**

- A sticky version has no exact RTP and cannot be held to the exact-RTP gate; the canonical configuration is unaffected.
- Presentation follows the fairness rules: a held wild is drawn on a still tile over its cell from the start of the spin it applies to, and newly landed wilds join the held set only after the reels stop. Screen readers hear how many wilds are held.
- On the canonical free reels the option raises RTP to roughly 790%, which the studio flags (RTP above 100%). Using it in earnest needs wild-light free reels.
- The estimator is checked against the exact model: with nothing held it reproduces the canonical RTP within its confidence interval. A property test checks that the fast held-wild evaluator matches `evaluateSpin`, and a service test checks that a stepped, persisted feature matches the reference round.

---

## ADR-0061 — The inspector shows WebGL draw calls per frame

**Status:** Accepted (2026-12-07)

**Problem.** The owner wants the inspector to show draw calls, the usual first measure of renderer cost. Pixi 8 does not report them, and the inspector may not import `render` (ADR-0051): it observes the game through the trace and the platform's game host.

**Alternatives.** (a) A browser extension or Spector.js: not offline, not in the page. (b) Pixi internals (batcher counters): private API that changes between versions. (c) **Wrap the WebGL context's draw methods and count them per frame.**

**Decision.** (c). `render/src/render-stats.ts` wraps `drawArrays`, `drawElements` and their instanced forms as own properties of the game's context, and a ticker listener at `UPDATE_PRIORITY.UTILITY` (after Pixi renders at `LOW`) closes each frame. `DrawCallMeter` keeps the last 1,000 frames and reports them with the last frame, the mean and the peak; the panel graphs them (frames ago against draw calls, with a crosshair tooltip and a table view counting frames per draw-call count). `GameView` measures only when `measureDrawCalls` is set, which `createGame` does in educational mode; the embeddable demo is not instrumented. The figures reach the inspector through `GameDebug.renderStats()`, the platform's `GameHost` and an optional `InspectorTarget.renderStats()`, typed by shape in `tools` so the boundary is unchanged. The Performance panel polls it twice a second.

**Consequences.**

- Only WebGL is measured; with another renderer the panel says "not measured". The game asks Pixi for WebGL.
- Sparky (Rive) draws on its own 2D canvas; WebGL sees it as one textured sprite, so his cost is not in the count. Textures Pixi renders outside a frame (fallback symbol tiles) count towards the next frame.
- The wrappers cost one function call per draw call and are removed when the view is destroyed.

---

## ADR-0062 — A step-through draw-call debugger in the inspector

**Status:** Accepted (2026-12-07)

**Problem.** Counting draw calls (ADR-0061) shows how many there are, not which ones or why. The owner wants to see each draw call of a frame and watch the frame being built. External WebGL debuggers (Spector.js, browser extensions) are third-party downloads and not part of the offline build.

**Alternatives.** (a) Spector.js. (b) A list of calls only. (c) **A list of calls plus a preview of the screen after each, recorded by the game itself.**

**Decision.** (c). `render/src/frame-capture.ts` renders one frame on request (`app.render()`, outside the ticker) with `drawArrays`, `drawElements`, their instanced forms and `clear` wrapped. Before each call it records the shader program, the textures bound to the program's samplers, the blend mode (named as Pixi's modes), the framebuffer (screen or offscreen), and whether a stencil or scissor mask is active. After each call that reaches the screen it copies the canvas into a preview at most 480 px wide and outlines the pixels that changed. Each draw also says why it could not join the previous one: render target, shader, textures, blend or mask changed, or none of these (the batch was full, or the geometry or uniforms changed). Wrappers are stacked and restored exactly, so the draw-call counter survives a capture, and the capture's own render is not counted as a game frame. The inspector's "Draw calls" tab captures, steps through the calls with a slider, and lists them; the capture reaches it through `GameDebug.captureFrame()`, the platform's `GameHost` and an optional `InspectorTarget.captureFrame()`, typed by shape in `tools`.

**Consequences.**

- Educational mode only; the embeddable demo exposes no debug handle.
- A capture takes one slow frame (typically 100–200 ms: state queries and a canvas copy per call). The game may visibly hitch once.
- Shader and texture ids are numbered within one capture. Pixi's batch shader has up to 16 texture slots, and slots a call does not use still hold earlier textures, so "textures bound" can list more than the call samples and can report a texture change that did not matter.
- Sparky is drawn by Rive on its own 2D canvas; in the capture he is one textured quad.
- Offscreen draws (filters, render textures) leave the screen preview unchanged until the result is drawn to the screen.

## ADR-0063 — A "Try Scatter" testing aid on the platform

**Status:** Accepted (2026-12-17)

**Problem.** Free spins trigger about once in 196 rounds. Testing the feature's presentation (scatter highlight, intro, free spins, sticky wilds, outro) by spinning until it happens is slow.

**Alternatives.** (a) Spin until it happens. (b) Let the client choose the reel stops. (c) **The service picks the seed: it draws seeds from entropy and keeps the first whose base spin triggers.**

**Decision.** (c). `debug.forceScatter` (refused unless debug requests are allowed, like fault injection) arms the next debited `round.play`. The outcome stays inside the service and remains a real spin of the configured reels, reproducible from its seed; the client never chooses stops. The round record carries `forced: "scatter"`, and the inspector's Rounds panel shows it as a badge. The platform's Play view has a large **Try Scatter** button that arms the aid and spins; it is enabled only while the game is idle, so the aid never waits for a later spin.

**Consequences.**

- Educational mode (the platform) only. The embeddable demo refuses all `debug.*` requests and has no button.
- Forced rounds are not representative play: the Lab's figures come from the math, not from round history, so they are unaffected, but a reader of the history should treat `forced` rounds as tests.
- The stake is debited normally and wins are paid normally, in fictional credits.
- The fair-presentation rules are unchanged: the game is told nothing in advance, so there is still no anticipation during the spin.

## ADR-0064 — Free-spin ("ultimate") mode: push-in, wind and a dusk garage

**Status:** Accepted (2026-12-17)

**Problem.** The free-spin feature looked like the base game with a banner on top. Winning the feature should feel like a change of scene.

**Alternatives.** (a) Keep the banner only. (b) A separate full scene with its own art for free spins. (c) **One intro sequence and a mode drawn over the existing scene: a camera push-in on the reels while cartoon wind circles the screen with a whoosh, then dusk falls over the garage and gold light runs around the reel frame until the feature ends.**

**Decision.** (c), with no new bitmap art:

- **Intro:** it starts the moment the last reel of the triggering base spin stops, alongside the scatter highlight, and `presentFeatureIntro` waits for it to finish (a resumed feature plays it from there instead). Over `introMs` (1300 ms, turbo 650 ms), the stage zooms up to 1.14× about the reels' centre and back (`zoomAbout`), wind streaks surge and settle to a breeze, and halfway through the scene fades into free-spin mode. The new `featureWind` sound (three band-passed noise gusts over a rising swell, synthesised like every other sound) plays with it, then the existing fanfare and banner follow.
- **Free-spin mode:** a dusk tint (`#2a1458` at 45%) over the wall, a pulsing gold frame around the reels and a gold title with an ink outline. The gust settles into a light breeze that fades out over 250 ms as soon as the first free spin starts, so no wind moves while reels spin. The mode survives resizes and leaves after the "FEATURE COMPLETE" banner by fading back to daylight.
- **Wind** (`wind.ts`, pure and unit-tested): seeded streaks orbit an ellipse matching the canvas, mostly one way with a counter-gust in every five, each drawn as an ink-edged cream stroke that tapers from head to tail.

**Consequences.**

- Fair presentation is unchanged. The sequence starts only after the reels stop on a trigger the player can already see. During free spins only the frame light remains, a constant decoration that never changes with what the reels are about to show, a reel stopping, or a win or loss; the wind is gone before any reel moves.
- Reduced motion: no zoom and no wind; the scene switches straight to the free-spin colours (the sound still plays unless muted).
- Cost: one extra `Graphics` redrawn per frame only while wind is visible (the intro, until the first free spin starts), and two static layers whose alpha changes.
