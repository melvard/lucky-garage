# Mathematical Laboratory

The laboratory is the read-only analysis tool on the platform page (`pnpm platform`, **Lab** tab). It analyses one saved configuration version at a time. It never changes the service: it reads versions with `config.list` and `config.get` through the game's service client, like the studio (ADR-0043).

Everything heavy runs in Web Workers. The page thread only merges results and draws.

| Section          | Shows                                                                                                                                                    | Source                        |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------- |
| Overview         | RTP, base / free split, trigger rate (analytic, automatic); hit frequency, σ, volatility band, largest base win (exact run); the enumeration cross-check | analytic pass, exact run      |
| RTP breakdown    | Contribution of every pay (symbol × match count, scatter) to the round RTP, base vs free spins; chart and full table                                     | analytic pass                 |
| Distributions    | Symbol stops per reel and reel set; exact base-spin payout distribution; simulated round-win distribution                                                | model, exact run, Monte Carlo |
| Window inspector | Stops per reel → visible window → the same `evaluateSpin` result the service computes                                                                    | model (page thread, instant)  |
| Free spins       | The feature's Markov chain: outcome classes, E[N] and E[F] per initial award, distribution of spins played and of retriggers used                        | analytic pass                 |
| Monte Carlo      | 10⁶ / 10⁷ / 10⁸ rounds; convergence of the estimate with its 95% interval against the exact RTP; z-score; simulated vs exact table                       | Monte Carlo                   |
| Formulas         | The definitions behind every figure                                                                                                                      | static                        |
| Report           | The validation report as JSON or Markdown, same schema as `pnpm math:report`                                                                             | exact run (+ Monte Carlo)     |

## Computations

Selecting a version cancels any running work and starts the **analytic pass** in one worker (about 0.5 s on the default configuration): `analyticRound`, `rtpBreakdown`, the free-spin outcome classes and the feature distribution for each initial award. All of it is exact rational arithmetic.

The **exact run** splits the base and free stop spaces into ranges (`enumerationTasks`) and enumerates them on the pool. The page merges the per-range win histograms (`HistogramMerger`) and sends them to one worker that computes the exact round statistics (`exactStatistics`). On an 8-core machine with 7 workers the default configuration takes about 5 s (17 s single-threaded). The overview then checks that the enumeration RTP equals the analytic RTP as rationals.

**Monte Carlo** plays complete rounds in 40 independent Xoshiro128\*\* streams with seeds 1000–1039, each of ⌈rounds / 40⌉ rounds. Results are merged in seed order, whatever order the workers finish in, so the convergence curve and the final estimate do not depend on the pool size or on timing (ADR-0048). With 10⁸ rounds this is exactly the committed report's simulation. Each finished stream is merged at once, but the view is redrawn at most every 50 ms (and once more at the end with the exact final figures), because streams finish in bursts and one re-render per stream kept the main thread busy.

Measured on the canonical configuration in the platform page (dev and production builds, 8 cores, pool of 7):

| Run               | Time   | Result                                                                                              |
| ----------------- | ------ | --------------------------------------------------------------------------------------------------- |
| Exact enumeration | 4.8 s  | RTP 96.1684%, hit frequency 31.56%, σ 5.938: equal to `docs/reports/lucky-garage.canonical-v1.json` |
| Monte Carlo 10⁸   | 12.3 s | RTP 96.0666% (95%: 95.951–96.182%), z = −1.72, largest round win 909× bet: equal to the report      |

During the 10⁸ run a 20 ms timer on the page thread was late by at most 19 ms (0 of 1,029 ticks late by more than 50 ms). The browser pane was not in the foreground during that measurement, so the figure is indicative only; the e2e spec `e2e/lab.spec.ts` repeats the check in a visible page (limit 100 ms).

### Worker pool

`runPool` (packages/tools/src/lab/pool.ts) creates its workers for one run and terminates them when the run finishes, fails or is cancelled (ADR-0047). Each worker receives the configuration once (`init`), validates and compiles it, and then receives tasks one at a time. Enumeration histograms come back as transferred `Float64Array`s, not copies.

The worker logic is a plain function, `createLabHandler(config)`. `inProcessWorker()` runs it on the calling thread behind the same message interface, so the unit tests exercise the pool, the merging and the model without a browser.

Cancelling terminates the workers immediately; the run's promise rejects with `LabCancelled` and the section shows "Cancelled". Selecting another version cancels every run and discards late results by generation number.

## RTP breakdown

Each line win is attributed to the (symbol, match count) whose pay it is: `attributedLineWin` follows `lineWinOf` exactly, including the rule that a wild line competes with the substituted symbol (a property test checks that both agree on random windows). Scatter pays are attributed to the scatter count.

Free-spin pays enter the round RTP through Wald's identity (MATHEMATICAL_MODEL.md, "RTP without enumeration"):

```text
contribution(free, pay) = E[free spins per round] · multiplier · E[pay per free spin] / B
```

The components sum exactly to the round RTP; a test checks this on the canonical model and against enumeration on a toy model.

## Feature distribution

`featureDistribution(classes, R, a)` propagates probability forward over the states (spins remaining, retriggers used, spins played so far), starting from (a, 0, 0). It returns P(total spins played = s) and P(retriggers used = r). Its mean equals E[N_a] from the moment recursion, which a test checks. Win distributions of the feature are not computed: they need a convolution over every free-spin sequence. The feature's mean and variance are exact (MATHEMATICAL_MODEL.md, §11), and the simulated round-win distribution shows the shape.

## Charts

Charts are small in-house SVG components (packages/tools/src/lab/ui/charts.tsx), no chart library:

- categorical colours in a fixed order (#257de0, #f47230, #00b894); the set passes a colour-vision check (worst adjacent ΔE 12.6 under deuteranopia, 28.1 normal vision). Orange and aqua are below 3:1 contrast on white, so every chart has value labels or a table view;
- bars at most 24 px thick with a 4 px rounded data end and a square baseline; a 2 px gap between stacked segments; 2 px lines; a 10%-opacity interval band;
- one value axis, hairline grid, text in ink colours (never the series colour), a legend for two or more series;
- a hover tooltip on every bar (hit target at least 24 px) and a crosshair on the convergence line;
- a "Table view" with the same numbers under every chart.

## Validation report

The report is built by `buildMathReport` in the math package, the same function `pnpm math:report` uses (ADR-0046). The laboratory's export therefore has the same schema and the same exact figures. A test (`packages/tools/test/lab.test.ts`, "golden") runs the laboratory's exact pipeline on the canonical configuration and requires every exact section to equal the committed report.

The Monte Carlo section is included only when a simulation finished. Its seeds and round count are recorded in the report.

## Limits

- The laboratory analyses saved versions only; the studio's draft report covers unsaved edits.
- The exact round payout distribution is not computed (see Feature distribution).
- Floating-point figures (σ, Monte Carlo) are estimates of exact rationals and are labelled as such; RTP and its components are exact.
- Local workers demonstrate how heavy analysis is kept off the page thread. They are not an isolation or security boundary.

## Files

| Path                                                 | Contents                                                      |
| ---------------------------------------------------- | ------------------------------------------------------------- |
| `packages/math/src/report.ts`                        | `buildMathReport`, Markdown rendering                         |
| `packages/math/src/analysis/breakdown.ts`            | `attributedLineWin`, `rtpBreakdown`                           |
| `packages/math/src/analysis/feature-distribution.ts` | `featureDistribution`                                         |
| `packages/tools/src/lab/protocol.ts`                 | Worker messages                                               |
| `packages/tools/src/lab/handler.ts`                  | Worker logic                                                  |
| `packages/tools/src/lab/pool.ts`                     | `runPool`, `inProcessWorker`, `createLabWorker`               |
| `packages/tools/src/lab/runs.ts`                     | Task splitting, histogram merge, convergence tracker          |
| `packages/tools/src/lab/model.ts`                    | `LabModel` (headless state, runs, report)                     |
| `packages/tools/src/lab/ui/`                         | React views and SVG charts, `mountLab`                        |
| `packages/tools/test/lab.test.ts`, `lab-ui.test.ts`  | Pool, model, golden report, determinism, views                |
| `e2e/lab.spec.ts`                                    | Browser: exact run, export, responsiveness during Monte Carlo |
