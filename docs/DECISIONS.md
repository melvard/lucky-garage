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
