# Lucky Garage — Implementation Roadmap

Status: **Approved 2026-12-02** (Phase 3).

Strategy: build a thin end-to-end slice first, then widen. Each milestone ends with a report covering completed work, files, decisions, tests actually executed with results, known issues and remaining work.

| # | Milestone | Deliverables | Verified when |
|---|---|---|---|
| M0 | Foundation | pnpm workspace with package stubs; strict tsconfigs (`math` without DOM types); ESLint boundary rules; Prettier; Vitest; Playwright; GitHub Actions CI; README skeleton | `pnpm lint && pnpm typecheck && pnpm test` pass; a deliberate `render → math` import fails lint |
| M1 | Domain and math core | Zod schemas, branded types, `Minor`, rationals; strips, windows, paylines, wild/scatter evaluation, paytable, Xoshiro RNG, `evaluateSpin`; canonical config v1; `MATHEMATICAL_MODEL.md`, `GAME_RULES.md` | Unit and property tests for each concept; worked examples in docs match test fixtures |
| M2 | Exact analysis and tuning | Analytical per-line RTP, brute-force enumeration, free-spin Markov chain, variance, hit frequency, Monte Carlo with confidence intervals; canonical config tuned to ≈96% RTP, medium volatility, 28–32% hit frequency | Both exact methods agree exactly; 10⁷ Monte Carlo inside its CI; golden RTP test |
| M3 | Local service and client | Worker service: sessions, ledger, rounds, idempotency, recovery, fault injection, IndexedDB layer; Transport (worker + in-process); ServiceClient; both state machines; event channels; `LOCAL_SERVICE_PROTOCOL.md`, `STATE_MACHINES.md` | Fault, duplicate-key and restart tests on `fake-indexeddb`; every transition tested; ledger always balances |
| M4 | Vertical slice | Minimal Pixi game with placeholder art, HUD + DOM accessibility layer, responsive layout, `createGame` + custom element, bare inspector log | Playwright: offline round with zero external requests, refresh mid-round recovers, usable at 360 px |
| M5 | Art pipeline and symbols | SVG → atlas build; original symbols, frame, background; font subsetting; `ATTRIBUTION.md`; `RENDERING_PIPELINE.md` | Deterministic atlas build; owner approves visual snapshots; each third-party download approved first |
| M6 | Animation and presentation | Timeline; bone rig with rope limbs; mascot; symbol clips; free-spins intro/outro; effects; audio; turbo, autoplay, reduced motion | Deterministic timeline tests; desktop and mobile visual review; FPS profiled under CPU throttling |
| M7 | Configuration studio | Tools shell; symbol, reel, payline, paytable, feature editors with parameter metadata; validation; import/export; history; diff; draft/active | Validation and diff unit tests; e2e export → edit → import; activation blocked on invalid draft or open round |
| M8 | Mathematical laboratory | Worker pool; distributions, RTP breakdown, variance, hit frequency, payout distribution, Markov view, convergence with CIs, formula panels, report export; SVG charts | Lab exact figures equal M2 golden values; 10⁸ Monte Carlo keeps UI responsive |
| M9 | Architecture inspector | Timeline, state, round, request/response, transactions, config, performance panels; recovery and fault controls | e2e triggers each fault and asserts consistent final state |
| M10 | Integration | Iframe page, embed bundle, `portfolio-example/`, service worker, local server script; `PORTFOLIO_INTEGRATION.md`, `OFFLINE_BUILD.md` | Example embeds both ways; 50 mount/destroy cycles without heap or WebGL context growth; offline after first load |
| M11 | QA and delivery | Full test pass, coverage, performance profile, accessibility pass, remaining docs, final README and portfolio write-up | Every acceptance criterion mapped to a named test or documented manual check |

## Risks

- Critical path is M1 → M4; the slice exposes integration problems before art investment.
- Art quality (M5–M6): symbols are reviewed early in M5 before animation work.
- Math tuning (M2): may need several reel-strip iterations; M2 tooling makes it measurable.
- M7, M8 and M9 are independent after M4 and can run in parallel.
