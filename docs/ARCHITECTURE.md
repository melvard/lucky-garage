# Lucky Garage — Architecture

Status: **Approved 2026-12-02** (Phase 2). Decisions are recorded in [DECISIONS.md](DECISIONS.md).

## 1. Overview

The platform is a pnpm workspace of small packages with a strict, lint-enforced dependency direction. The **local game service** (an RGS stand-in) runs in a Web Worker, owns configuration, wallet and rounds, and is the only component that settles outcomes. The **game client** follows the service's authoritative state and presents it. The **tools** (studio, lab, inspector) analyse configurations with the pure math package and observe the client and service through typed event channels.

```text
              ┌──────────────── apps/platform ────────────────┐
              │   tools (React): studio · lab · inspector     │
              └───────┬──────────────┬────────────────────────┘
                      │ analysis     │ observe / control
                      ▼              ▼
 apps/game ──► embed ──► render (PixiJS) ──► client ──Transport──► service (Web Worker)
                                              │                      │      │
                                              └────── domain ◄───────┘    math
                                                         ▲                  │
                                                         └──────────────────┘
```

| Choice                     | Decision                                                                                                | Reason                                                       |
| -------------------------- | ------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| Where math runs            | Inside the service only; tools import it for analysis, never for settlement                             | Single authority for outcomes                                |
| Client knowledge of rounds | Service is the source of truth; client follows                                                          | Recovery after refresh is a query, not a reconciliation      |
| Events                     | Typed channels per layer, explicit unsubscribe                                                          | Inspector stays decoupled; no leaks on destroy               |
| App structure              | One tools app with routes plus a separate lightweight game entry                                        | Embeddable game bundle stays small and React-free            |
| Configuration ownership    | Service loads, validates and versions configs; client receives an immutable hashed snapshot per session | Client cannot drift from the config used to evaluate a round |

## 2. Packages and dependency rules

```text
packages/
  domain/   Zod schemas, types, branded IDs, Result type, errors          → zod
  math/     strips, windows, paylines, evaluation, features, RNG,
            exact analysis, enumeration, Monte Carlo                      → domain
  service/  sessions, wallet ledger, rounds, idempotency, recovery,
            fault injection, IndexedDB repositories, worker entry         → domain, math
  client/   Transport, ServiceClient, presentation state machine, events  → domain
  render/   PixiJS game: reels, rig, timeline, audio, HUD, layout         → domain, client, art, pixi.js
  embed/    createGame() and <lucky-garage-game> custom element           → domain, client, render
            (src/worker.ts only: → service; ADR-0029)
  tools/    React studio, lab, inspector, SVG charts                      → domain, math, client, react
  art/      SVG sources, atlas build, generated atlases and fonts         → (none; runtime entry is data only, ADR-0033)
apps/
  game/                standalone and iframe page                         → embed
  platform/            game + inspector (M9) + studio (M7) + lab (M8)     → embed, tools
  portfolio-example/   plain HTML host page using the built embed bundle
```

Enforced rules (generated `no-restricted-imports` rules plus pnpm strict dependencies, CI-gated; ADR-0017):

- `math` has no DOM, Pixi, React or IndexedDB access. Its `tsconfig` uses `lib: ["ES2023"]` without DOM types.
- `render` and `embed` never import `math`, and reach the service only through `client`'s `Transport`. The single exception is `embed/src/worker.ts`, the Web Worker entry that starts the service; it is the only file in `embed` allowed to import `service`, enforced by a per-file lint rule (ADR-0029).
- `tools` may import `math` for analysis; round settlement still goes through `client`.
- `render` imports only the data entry of `art` (manifest, asset URLs, fonts); the SVG sources and the rasteriser never reach the browser bundle (ADR-0033, [RENDERING_PIPELINE.md](RENDERING_PIPELINE.md)).

## 3. Domain model

Authoritative definitions: [packages/domain/src/config/schema.ts](../packages/domain/src/config/schema.ts). Summary:

```ts
type SymbolId = Brand<string, "SymbolId">;

interface GameConfig {
  schemaVersion: 1;
  id: string;
  version: number;
  title: string;
  description: string;
  grid: { reels: 5; rows: 3 };
  symbols: SymbolDef[]; // kind: "regular" | "wild" | "scatter"
  reelSets: { base: ReelStrip[]; free: ReelStrip[] }; // 5 circular strips each
  paylines: { id: number; rows: number[] }[]; // row index per reel
  paytable: {
    lines: Record<SymbolId, Partial<Record<"1" | "2" | "3" | "4" | "5", number>>>; // × line bet
    scatter: Partial<Record<"1" | "2" | "3" | "4" | "5", number>>; // × total bet
  };
  features: {
    freeSpins: { triggerCount: number; awards: Partial<Record<...>>; multiplier: number; maxRetriggers: number };
  };
  stake: { coinValues: number[]; defaultCoinValue: number; creditDecimals: number }; // minor units
}

type ValidatedConfig = Brand<GameConfig, "ValidatedConfig">; // only type the math engine accepts
```

- The content hash (SHA-256 of canonical JSON) belongs to the **configuration version record** kept by the service (M3), not to the authored config: hashing needs `crypto.subtle`, which the math package may not use.
- The bet is one coin per payline; there is no separate "lines" setting.
- Validation is two-stage: Zod schema (structure, bounds) then semantic rules with stable issue codes (`validateConfig`).

- Money: integer minor units as `bigint` (`Minor`). No floating-point money anywhere.
- Theoretical figures: exact rationals (bigint numerator/denominator), converted to float only for display.
- Zod schemas are the single source; TypeScript types are inferred and JSON Schema is generated from them.

## 4. Math engine

- `compileModel(config) → Model` translates symbol ids into integer indices and typed arrays; all evaluation runs on the compiled model (ADR-0018).
- `evaluateSpin(model, mode, stops) → SpinResult`: pure and deterministic; returns window, line wins, scatter result and multiplier. The free-spins feature is a separate pure state machine (`startFreeSpins`, `applyFreeSpin`).
- `Rng` interface; `Xoshiro128**` implementation; each round records `{ seed, draws }` for exact replay. Seeds come from `crypto.getRandomValues`. Not a certified RNG.
- Exact base RTP computed two independent ways that must agree exactly:
  1. analytical per-line counting from per-reel symbol occurrence (milliseconds);
  2. brute-force enumeration of all stop combinations on a worker pool (seconds).
- Free spins: exact per-spin expectation on the free reel set; spin count with capped retrigger solved as a finite Markov chain. Feature RTP combines trigger probability, expected spins, per-spin expectation and multiplier, with retrigger probability carried in the chain states so dependent quantities stay consistent.
- Variance: exact for the base game; feature contribution via the law of total variance over the chain. Monte Carlo cross-checks with confidence intervals; documentation labels each figure as exact or estimated.
- Laboratory (M8): analytic pass, exhaustive enumeration and Monte Carlo on a per-run Web Worker pool; seeded streams merged in order; export through the same report builder as `pnpm math:report`. See [MATHEMATICAL_LABORATORY.md](MATHEMATICAL_LABORATORY.md).
- Inspector (M9): observes the game's trace and the service's records; injects faults through debug requests, a client-side request duplicator and an in-place game restart; checks wallet and round consistency after each scenario. See [ARCHITECTURE_INSPECTOR.md](ARCHITECTURE_INSPECTOR.md).

## 5. Local service protocol

Specified in [LOCAL_SERVICE_PROTOCOL.md](LOCAL_SERVICE_PROTOCOL.md). In summary:

- Versioned envelopes (`protocol: 1`) over `postMessage`; requests are validated with Zod on arrival, and the client validates everything it receives.
- Requests: `session.open`, `round.play`, `round.freeSpin`, `round.complete`, `wallet.refill`, `history.list`, `ledger.list`, `config.list|get|save|activate`, and `debug.fault|clearFaults|voidRound|forceScatter` (refused in embedded demo mode).
- Idempotency: `(sessionId, idempotencyKey)` maps to the stored outcome (success or business failure). Replays return it unchanged and never debit twice (ADR-0025).
- One storage transaction per request covers the idempotency record, session, round and ledger. A failed write rolls back entirely.
- Free spins are played one request per spin, with the generator state persisted in the round. Wins are credited once, at settlement (ADR-0024).
- Fault injection: transport faults in the host, storage failure in a store decorator, wallet refusal at the debit hook (ADR-0026).
- One `PortTransport` serves both the worker and in-process use through a `MessageChannel` (ADR-0027).
- Local isolation demonstrates an architectural boundary only. It provides none of the security guarantees of a remote server.

## 6. State machines

Specified in [STATE_MACHINES.md](STATE_MACHINES.md). Both are typed transition tables that throw on any pair not in the table and record every transition with its time and cause.

**Service round**

```text
CREATED → VALIDATED → DEBIT_RECORDED → OUTCOME_RECORDED → SETTLED → CLOSED
                                            └→ FEATURE_ACTIVE ⟲ (per free spin) → SETTLED
CREATED | VALIDATED → REJECTED                                  (no debit made)
DEBIT_RECORDED | OUTCOME_RECORDED | FEATURE_ACTIVE → VOIDED     (operator; stake refunded)
```

`SETTLED` but not `CLOSED` means the client has not acknowledged presentation; recovery presents it again.

**Client presentation**

```text
BOOT → LOADING_ASSETS → CONNECTING → IDLE → REQUESTING → PRESENTING → AWAITING_ACK → IDLE
CONNECTING → RECOVERING → PRESENTING | FEATURE_INTRO           (service reports an open round)
PRESENTING → FEATURE_INTRO → FEATURE_REQUESTING ⇄ FEATURE_PRESENTING → FEATURE_OUTRO → AWAITING_ACK
REQUESTING → IDLE                                              (bet rejected, nothing to present)
any → ERROR(recoverable | fatal); ERROR(recoverable) → CONNECTING
```

Spin input is accepted only in `IDLE`. Animation reads the authoritative result and never alters it.

## 7. Rendering

- PixiJS v8, WebGL renderer (WebGPU opt-in), resolution `min(devicePixelRatio, 2)`.
- Layers: background, reels, frame, mascot, fx, ui.
- Reels: masked columns of four pooled cells per reel; motion from the deterministic in-house timeline on the Pixi ticker. No motion blur (the art reads well at reel speed).
- Atlases: SVG → PNG at 1× and 2× with resvg, a deterministic shelf packer, one atlas for symbols, frame, mascot parts and effects ([RENDERING_PIPELINE.md](RENDERING_PIPELINE.md), ADR-0034). Fonts subsetted and bundled.
- Layout: logical 1920×1080 landscape and 1080×1920 portrait; scaled to the container via `ResizeObserver`.
- Mascot, symbol animation, effects, audio, turbo and autoplay: [PRESENTATION.md](PRESENTATION.md) (ADR-0037 to ADR-0040; Sparky in Rive with the rig as fallback, ADR-0059).
- Reduced motion: shortened spins, no particles or symbol clips, mascot holds static poses, turbo unavailable.
- Audio: synthesised with Web Audio (no audio files); one context per instance, created on the first gesture, closed on destroy.
- Accessibility: HUD is drawn in Pixi and mirrored by a visually hidden DOM control layer in the shadow root for keyboard and screen-reader use.

## 8. Embedding contract

```ts
createGame(opts: {
  container: HTMLElement;
  mode?: "demo" | "educational";      // educational allows fault injection (inspector)
  muted?: boolean;
  reducedMotion?: "auto" | boolean;   // auto follows prefers-reduced-motion
  turbo?: boolean;                    // start in turbo (ignored with reduced motion)
  storageNamespace?: string;          // isolates the IndexedDB database and resume token
  createWorker?: () => Worker;        // custom worker bundle location
}): Promise<GameHandle>;

interface GameHandle {
  readonly mode; readonly muted; readonly snapshot: ControllerSnapshot;
  readonly turbo;
  pause(): void;                      // also stops autoplay ("paused")
  resume(): void; setMuted(muted: boolean): void; setTurbo(on: boolean): void;
  spin(): Promise<boolean>;           // same rules as the button: only when idle, not during autoplay
  startAutoplay(count: number): Promise<AutoplayStopReason | null>; // 1…50; null if refused
  stopAutoplay(): void;
  readonly service: ServiceClient | null; // educational mode only: for the platform's tools
  on(event: "ready" | "state" | "round" | "error" | "trace", cb): Unsubscribe;
  destroy(): Promise<void>;
}
```

- `<lucky-garage-game mode="demo" muted storage-namespace="…" reduced-motion="auto|true|false">` mounts on connect (event `ready`, detail: the handle; or `game-error`) and destroys on disconnect. The element class is created by `defineGameElement()`, so importing the package without a DOM is safe.
- Each instance owns a shadow root (styles cannot leak in or out), a dedicated worker, an IndexedDB database `lucky-garage:<namespace>` and a Pixi application.
- `trace` replays the last 500 entries to a new subscriber, so an inspector attached after start-up sees the whole history.
- The worker bundle resolves relative to `import.meta.url`; the app build emits it as a separate ES module.
- `destroy` tears down in reverse order: controller, transport (rejecting pending requests), worker, keyboard listener, resize observer, visibility listener, Pixi application, audio context, atlas textures, host element.
- A hidden page (`visibilitychange`) stops autoplay; it does not restart by itself.
- A `config.activated` event stops autoplay and makes the game adopt the new version for its next round; every round is presented with the configuration it was decided with (`round.configHash`). See [CONFIGURATION_STUDIO.md](CONFIGURATION_STUDIO.md) §7.
- Iframe fallback: the `apps/game` page (query parameters `ns`, `muted`, `motion`, `sw`, `mode`, `inspector`).
- Embed bundle: `lucky-garage.js`, a second entry of the game build with a stable name; importing it defines the element (ADR-0056). It must be served from the host page's origin. Integration guide: [PORTFOLIO_INTEGRATION.md](PORTFOLIO_INTEGRATION.md); offline cache and local server: [OFFLINE_BUILD.md](OFFLINE_BUILD.md) (ADR-0055, ADR-0057).
- `configUrl` from the original proposal is dropped: configuration versions are managed by the service and the studio, not passed by the host page.

## 9. Dependencies

| Category       | Packages                                                                                                                                             |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Runtime        | `pixi.js` (its bundled agent `skills/` are denied in pnpm permissions), `zod`; `react`, `react-dom` in tools only                                    |
| Build-time     | `vite`, `typescript`, `sharp`, atlas packer, `subset-font`; service worker handwritten (ADR-0055)                                                    |
| Dev / test     | `vitest`, `@vitest/coverage-v8`, `fast-check`, `fake-indexeddb`, `@playwright/test`, `eslint`, `typescript-eslint`, `prettier`, `zod-to-json-schema` |
| Bundled assets | atlases, subsetted OFL fonts, synthesised or CC0 audio, `ATTRIBUTION.md`                                                                             |

Not used: GSAP, Spine, chart libraries, XState/Redux, CSS frameworks, router libraries, `idb` (IndexedDB wrapper is handwritten).

## 10. Testing layers

| Layer   | Approach                                                                                                                                                 |
| ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| math    | unit + property-based (`fast-check`); exact methods cross-checked on a toy config; `pnpm test:exact` recomputes the committed exact report byte for byte |
| service | in-process transport + `fake-indexeddb`; every fault, idempotency, recovery after simulated restart                                                      |
| client  | all valid and invalid state transitions                                                                                                                  |
| render  | timeline stepping and layout math in Vitest; visual snapshots in Playwright                                                                              |
| e2e     | offline run with request guard, play, refresh mid-round, studio export/import, lab report, 50× embed mount/destroy                                       |
