# Lucky Garage — Product Specification

## Context

A self-contained, offline-capable slot game engineering platform for a software engineering portfolio. It must show command of commercial iGaming architecture (math model, RGS responsibilities, state machines), browser rendering craft, and internal tooling. Fictional credits only: no real money, payments, external services or analytics.

Status: **Approved 2026-12-02** (Phase 1). Subsequent phases are gated separately:

1. On approval: create `~/Documents/lucky-garage/` with `git init`, write this spec to `docs/PRODUCT_SPECIFICATION.md` and the decisions to `docs/DECISIONS.md` (ADR-0001…), and nothing else.
2. Present the Phase 2 architecture proposal (alternatives, module boundaries, directory tree, dependency list with dev/build/runtime split, state machines, service protocol, embed contract). Wait for approval.
3. Present the Phase 3 roadmap (milestones, deliverables, verification). Wait for approval.
4. Only then begin Phase 4 (foundation). No implementation code before that.

## Decisions from discovery

| Area         | Decision                                                                                                                                                                                                                                                                                                      |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Audience     | iGaming studios and general frontend/game roles equally; all four products get real depth                                                                                                                                                                                                                     |
| Format       | 5×3, 20 fixed paylines, left-to-right, wild, scatter, free spins with multiplier and capped retrigger                                                                                                                                                                                                         |
| Theme        | **Lucky Garage**: original 1930s rubber-hose cartoon style, garage/mechanical motif, hand-drawn textures, humorous tone. Original characters only; no imitation of any existing cartoon or game                                                                                                               |
| Art          | Original vector art authored in code (SVG → build-time atlases), consistent ink-outline style. Free web assets only for supporting material (fonts, paper/grain textures, SFX, music), CC0 or OFL only, each recorded in `ATTRIBUTION.md` with source and licence. Each download needs the user's explicit OK |
| Animation    | In-house bone rig on PixiJS (part hierarchy, data-defined keyframe clips, rope meshes for rubber-hose limbs). No Spine, no GSAP                                                                                                                                                                               |
| Characters   | One mechanic mascot reacting to spin/win/feature; high-value symbols have idle + win clips; low-value symbols use squash-and-stretch                                                                                                                                                                          |
| Studio scope | Bounded editing: drafts of reels, paylines, paytable, feature parameters within fixed limits; activation requires schema validation plus recomputed math report; shipped default is the canonical documented model                                                                                            |
| Stack        | TypeScript (strict), PixiJS (game), React (tools only), Vite, Zod (schemas → types + JSON Schema), IndexedDB, Web Workers, Vitest, Playwright, pnpm workspace                                                                                                                                                 |
| Service      | Local RGS runs in a Web Worker behind a `Transport` interface (in-process transport for unit tests)                                                                                                                                                                                                           |
| Charts       | Small in-house SVG chart components, no chart library                                                                                                                                                                                                                                                         |
| Offline      | Static build served by any static host or a bundled one-command local server; service worker for offline after first load. `file://` is explicitly unsupported and documented                                                                                                                                 |
| Embedding    | Primary: framework-neutral ES module + Web Component (Shadow DOM). Fallback: iframe page. Host site is static HTML; example portfolio page is plain HTML                                                                                                                                                      |
| Location     | `~/Documents/lucky-garage`, own git repository                                                                                                                                                                                                                                                                |

Defaults assumed (not objected to; can be vetoed in Phase 2):

- RTP ≈ 96%, medium volatility, hit frequency ≈ 28–32%, strips of 30–45 stops per reel.
- Seedable PRNG behind an `Rng` interface, seed recorded per round, `crypto.getRandomValues` as default seed source; documented as not a certified RNG.
- Separate free-spin reel set; retrigger cap makes the feature a finite Markov chain with exact expectation.
- Turbo mode and bounded autoplay (max 50, stops on feature). No bonus-buy, no gamble feature.
- Exact RTP computed two ways (brute-force enumeration in a worker, analytical per-line calculation) that cross-check; Monte Carlo up to 10⁸ rounds on a worker pool with confidence intervals.
- Config versions are content-hashed; last ~20 kept; diff between any two.
- Fault injection only from the inspector, never in embedded demo mode.
- GitHub Actions CI: lint, typecheck, Vitest, Playwright, including an offline/no-external-request check.
- Docs per section 16 of the brief, written alongside each phase.

## Product scope

**A. Playable game.** Lucky Garage slot rendered in PixiJS: reels, mascot, win presentation, free-spins mode, turbo, autoplay, audio, responsive desktop/mobile layout, reduced-motion mode, clear "fictional credits" labelling. Presents only the authoritative outcome: no engineered near-misses, no celebration of net losses, no urgency mechanics.

**B. Mathematical laboratory.** Symbol/stop distributions, visible-window inspection, payout distribution, exact RTP breakdown (per symbol, per line count, base vs. feature), variance, standard deviation, hit frequency, free-spin state transitions, theoretical vs. simulated with confidence intervals, formula explanations, exportable validation report. All heavy work in workers.

**C. Configuration studio.** General settings, symbol inspector, reel strip editor (indexed, circular wrap, window preview, occurrence stats), payline editor (interactive grid, duplicate/invalid detection), paytable editor, feature rules forms, per-parameter metadata (type, range, explanation, dependencies, validation state), JSON import/export, draft vs. active, version history, diff, restore default, no activation during an active round.

**D. Architecture inspector.** Event timeline, client and service state, round inspector, request/response log, wallet transactions, active config version, performance metrics, recovery and fault-injection demonstrations (timeout, duplicate request, interrupted response, refresh mid-round, invalid config, failed transaction, session restore). Optional; never affects normal play.

Proposed symbol set (finalised in `GAME_RULES.md`): high — vintage car, mechanic's toolbox, piston, gear; low — spark plug, oil can, wrench, tyre, nut; wild — "Lucky" horseshoe-magnet; scatter — checkered-flag fuel pump.

## Constraints

- No network requests at runtime; all assets, fonts and dependencies bundled.
- Math module has no dependency on rendering, React, storage or the DOM.
- Game client reaches math only through the service interface.
- No adaptive or player-specific outcome logic; no optimiser for profitability or retention.
- No global CSS or JS leakage from the embed; repeated mount/unmount must not leak.
- Documentation states that local service isolation shows architectural boundaries, not server-grade security.

## Acceptance criteria

1. Production build runs with networking disabled; Playwright asserts zero external requests.
2. Exact enumeration and analytical RTP agree to floating-point tolerance; Monte Carlo result falls within its stated confidence interval of the exact value.
3. Every math concept in section 7 of the brief has documentation, a worked example and tests.
4. Client and service state machines reject invalid transitions; transition history is visible in the inspector; transitions are covered by tests.
5. Each listed failure scenario can be triggered from the inspector and ends in a consistent wallet and round state; refresh mid-round recovers the round.
6. Duplicate spin requests with the same idempotency key produce one debit and one outcome.
7. A studio draft cannot be activated if validation fails or a round is open; import/export round-trips losslessly; diff is human-readable.
8. Game is usable at 360 px wide portrait and on desktop, honours `prefers-reduced-motion`, and controls are keyboard-accessible.
9. The game embeds in the example static HTML page via Web Component and via iframe, independent of studio and lab, and survives 50 mount/destroy cycles without growing retained resources.
10. `ATTRIBUTION.md` lists every third-party asset with licence; all are CC0 or OFL.
11. All documents in section 16 of the brief exist and match the implementation; ADRs record significant decisions.
12. Milestone reports state only tests that were actually run, with results.

## Verification of this step

After approval: confirm `~/Documents/lucky-garage/docs/PRODUCT_SPECIFICATION.md` and `docs/DECISIONS.md` exist and match this document, and that no source code was created. Then deliver the Phase 2 architecture proposal in chat for review.
