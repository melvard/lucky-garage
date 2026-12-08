# Lucky Garage

A self-contained, offline-capable slot game engineering platform built as a software engineering portfolio project. It uses **fictional credits only**: there is no real money, payment, deposit, withdrawal or external casino service.

<p align="center">
  <img src="docs/images/spin-sparky.gif" alt="A round of Lucky Garage: the reels spin with motion blur and stop sharp, winning lines are outlined and Sparky, the spark-plug mascot, celebrates once the reels stop" width="720" />
</p>

The platform consists of four connected products:

| Product                 | Purpose                                                                                                |
| ----------------------- | ------------------------------------------------------------------------------------------------------ |
| Playable game           | Polished 5×3, 20-line slot in an original 1930s rubber-hose "Lucky Garage" style, rendered with PixiJS |
| Mathematical laboratory | Exact RTP, variance and hit-frequency analysis, Monte Carlo verification with confidence intervals     |
| Configuration studio    | Visual editing, validation, versioning and diffing of game configurations                              |
| Architecture inspector  | Live view of events, state machines, service requests and fictional wallet transactions                |

> **Status:** M10 complete: [portfolio integration](docs/PORTFOLIO_INTEGRATION.md): embed bundle `lucky-garage.js` and iframe page from one build, a plain HTML example page that embeds both (`pnpm build:portfolio && pnpm serve`), a handwritten service worker for [offline use after the first visit](docs/OFFLINE_BUILD.md), and a one-command local server. M9: [architecture inspector](docs/ARCHITECTURE_INSPECTOR.md) beside the live game on the platform page (Inspector tab): event timeline, request/response log, client and service state machines, round inspector, wallet ledger with a consistency check, configuration, performance, and nine fault and recovery scenarios (interrupted and slow responses, duplicate request and response, failed transaction, refused debit, refresh mid-round, session restore, invalid configuration). M8: [mathematical laboratory](docs/MATHEMATICAL_LABORATORY.md) on the platform page (Lab tab): exact enumeration on a worker pool (~5 s), RTP breakdown, distributions, window inspector, free-spin Markov view, Monte Carlo up to 10⁸ rounds with convergence and confidence intervals, formula panels, report export. M7: [configuration studio](docs/CONFIGURATION_STUDIO.md) on the platform page (`pnpm platform`): bounded editors with parameter metadata, validation, exact RTP report, save/activate, history, diff, import/export. M6: presentation ([Sparky the mascot, rigged and animated in Rive, with Sprocket on an in-house bone rig as the fallback, symbol animation, effects, synthesised audio, turbo, bounded autoplay](docs/PRESENTATION.md)). M5: original art pipeline (SVG sources → deterministic atlases, bundled OFL fonts; [rendering pipeline](docs/RENDERING_PIPELINE.md), [attribution](ATTRIBUTION.md)). M4: playable vertical slice (PixiJS reels, accessible controls, responsive layout, `createGame()` and `<lucky-garage-game>`, bare inspector log). M3: local game service ([protocol](docs/LOCAL_SERVICE_PROTOCOL.md), [state machines](docs/STATE_MACHINES.md)). M2: exact mathematical model (RTP 96.1684%, [report](docs/reports/lucky-garage.canonical-v1.md)). See [docs/ROADMAP.md](docs/ROADMAP.md).

## Screenshots

| Game (desktop)                                                                            | Game (phone, 390 px)                                                                              |
| ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| ![The game in landscape layout with Sparky beside the reels](docs/images/game-sparky.jpg) | ![The game in portrait layout with Sparky beside the balance](docs/images/game-mobile-sparky.jpg) |

**Architecture inspector** beside the live game, after the "duplicate request" fault scenario passed:

![Architecture inspector with fault and recovery scenarios](docs/images/inspector-sparky.jpg)

**Configuration studio** (reel strip editor, window preview, live exact math report) and **mathematical laboratory** (exact enumeration, RTP breakdown by symbol):

![Configuration studio](docs/images/studio.png)

![Mathematical laboratory: overview after the exact run](docs/images/lab-overview.png)

![Mathematical laboratory: RTP contribution by symbol, base game vs free spins](docs/images/lab-breakdown.png)

**Portfolio example**: a plain HTML page embedding the built game as a Web Component and as an iframe:

![Portfolio example page](docs/images/portfolio-sparky.jpg)

## Quick start

```bash
pnpm install
pnpm dev            # game page, http://localhost:5173
pnpm platform       # game + inspector + studio + lab, http://localhost:5174
pnpm build:portfolio && pnpm serve   # portfolio example, http://localhost:8080
```

## Requirements

- Node.js 24 LTS (minimum 22.12; see `.nvmrc`)
- pnpm (version pinned in `package.json` → `packageManager`)

## Commands

| Command          | Purpose                                                             |
| ---------------- | ------------------------------------------------------------------- |
| `pnpm install`   | Install dependencies                                                |
| `pnpm dev`       | Run the game page in development mode                               |
| `pnpm build`     | Build the game as static files                                      |
| `pnpm lint`      | ESLint, including architecture boundary rules                       |
| `pnpm typecheck` | Type-check every package (production and test projects separately)  |
| `pnpm test`      | Unit and architecture tests (Vitest)                                |
| `pnpm test:e2e`  | Browser tests (Playwright), failing on any external network request |
| `pnpm verify`    | Format check, lint, typecheck and unit tests                        |

## Repository layout

```text
packages/
  domain/   shared types and schemas
  math/     pure mathematical engine (no DOM, no clock, no ambient randomness)
  service/  local game service running in a Web Worker
  client/   service transport, client and presentation state machine
  render/   PixiJS game presentation
  embed/    createGame() and <lucky-garage-game>
  tools/    React studio, laboratory and inspector
  art/      original art sources and asset build scripts
apps/
  game/     standalone game page, iframe target and embed bundle
  platform/ game with inspector, studio and laboratory
  portfolio-example/  plain HTML host page embedding the built game
tooling/    architecture boundary map, offline build plugin and service worker
scripts/    type-check runner, local server, portfolio build
tests/      cross-package architecture tests
e2e/        Playwright tests
docs/       specification, architecture, decisions and roadmap
```

Allowed dependencies between packages are defined once in [`tooling/architecture.mjs`](tooling/architecture.mjs) and enforced by ESLint, pnpm's strict `node_modules`, and tests in `tests/architecture`.

## Documentation

- [Product specification](docs/PRODUCT_SPECIFICATION.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Decisions (ADRs)](docs/DECISIONS.md)
- [Roadmap](docs/ROADMAP.md)
- [Game rules](docs/GAME_RULES.md) and [mathematical model](docs/MATHEMATICAL_MODEL.md)
- [Local service protocol](docs/LOCAL_SERVICE_PROTOCOL.md) and [state machines](docs/STATE_MACHINES.md)
- [Configuration studio](docs/CONFIGURATION_STUDIO.md), [mathematical laboratory](docs/MATHEMATICAL_LABORATORY.md) and [architecture inspector](docs/ARCHITECTURE_INSPECTOR.md)
- [Portfolio integration](docs/PORTFOLIO_INTEGRATION.md) and [offline build](docs/OFFLINE_BUILD.md)

## Responsible design

This is an educational demonstration. Outcomes come only from a documented, fixed probability model; there is no adaptive or player-specific outcome logic, no near-miss engineering and no engagement optimisation. The local service demonstrates architectural boundaries but does not provide the security guarantees of a real remote server.

## How this was built

I designed and directed Lucky Garage. Most of the code and documentation was written by Claude (Anthropic's AI assistant, through Claude Code), working from my instructions.

**What I did**

- Chose the concept, scope and feature list, and decided what to build next.
- Set the non-negotiable rules the code had to follow:
  - fictional credits only;
  - no network calls;
  - no anticipation, loss reactions or near-miss effects.
- Made the design decisions recorded in [docs/DECISIONS.md](docs/DECISIONS.md), choosing between the options proposed to me.
- Designed Sparky, the mascot, and drew his concept sheet.
- Reviewed the running game, asked for changes, and accepted or rejected the results.

**What AI did**

- **Claude:**
  - wrote most of the TypeScript, the tests and the docs;
  - wrote the SVG art sources for the symbols, backgrounds and the original mascot Sprocket;
  - wrote the in-house animation rig.
- **Google Gemini:** generated Sparky's production parts from my concept sheet (see [ATTRIBUTION.md](ATTRIBUTION.md)).

**How the work was kept honest**

AI-written code is only as trustworthy as its checks, so every change has to pass `pnpm verify`:

- formatting, lint and strict type checks;
- architecture-boundary tests;
- about 780 unit tests;
- an exact RTP calculation, which must match the documented 96.17%.

Each significant decision has an ADR explaining what was chosen and why.
