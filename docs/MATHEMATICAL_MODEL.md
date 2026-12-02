# Lucky Garage — Mathematical Model

This document defines the educational probability model behind Lucky Garage, states every rule as a formula or algorithm, and links each concept to its implementation and tests. Player-facing rules are in [GAME_RULES.md](GAME_RULES.md).

|               |                                                                                                                                      |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Configuration | `lucky-garage.canonical`, version 1: [packages/domain/src/config/canonical.v1.json](../packages/domain/src/config/canonical.v1.json) |
| Engine        | [packages/math](../packages/math/src)                                                                                                |
| Status        | **M1 draft.** Rules and engine are final. Reel strips are a draft, and exact analysis (RTP, variance, enumeration) arrives in M2.    |

> **Scope.** This is a fixed, documented, educational model using fictional credits. It is not a certified gaming system, and its random number generator is not a certified gaming RNG. The model has no adaptive behaviour: no player-, session-, balance- or time-dependent probabilities, and no engagement optimisation.

---

## 1. Units

| Quantity      | Unit                                             | Canonical value                                |
| ------------- | ------------------------------------------------ | ---------------------------------------------- |
| Line bet      | 1 **coin**                                       | —                                              |
| Total bet _B_ | coins                                            | 20 (one coin per payline)                      |
| Win _W_       | coins, always an integer                         | —                                              |
| Coin value    | integer **minor units** of fictional credit      | 1, 2, 5, 10, 20, 50 (2 decimals → 0.01 … 0.50) |
| Money         | `bigint` minor units = win in coins × coin value | —                                              |

All engine results are integer coins. Conversion to money happens only at settlement, in the local service, using exact `bigint` arithmetic (ADR-0012).

## 2. Symbols: mathematical identity vs. presentation

The engine works on symbol **indices** produced by `compileModel()`. Each index maps to a `SymbolDef` (id, display name, kind). Art, animation and sound are attached by the renderer to the **id**; none of them can affect a result.

| Index | Id        | Kind    | Tier    |
| ----: | --------- | ------- | ------- |
|     0 | `car`     | regular | high    |
|     1 | `toolbox` | regular | high    |
|     2 | `piston`  | regular | high    |
|     3 | `gear`    | regular | high    |
|     4 | `plug`    | regular | low     |
|     5 | `oilcan`  | regular | low     |
|     6 | `wrench`  | regular | low     |
|     7 | `tyre`    | regular | low     |
|     8 | `nut`     | regular | low     |
|     9 | `wild`    | wild    | special |
|    10 | `scatter` | scatter | special |

_Implementation:_ `compileModel` in [model.ts](../packages/math/src/model.ts). _Tests:_ `model.test.ts`.

## 3. Reel strips and reel stops

A **reel strip** of reel _r_ is an ordered, circular sequence of _Lᵣ_ symbols. Position 0 follows position _Lᵣ − 1_.

A **reel stop** _sᵣ ∈ {0, …, Lᵣ − 1}_ is the strip position shown in the **top row**. The rows below show the following positions, wrapping around the end of the strip:

```text
visible(r, row) = strip_r[(s_r + row) mod L_r]        row ∈ {0, 1, 2}
```

Each reel stops independently and uniformly:

```text
P(s_r = i) = 1 / L_r
```

The canonical game has two **reel sets**: base (_L_ = 36 on every reel) and free spins (_L_ = 32 on every reel). Symbol occurrences per reel:

| Symbol  | Base 1 |   2 |   3 |   4 |   5 | Free 1 |   2 |   3 |   4 |   5 |
| ------- | -----: | --: | --: | --: | --: | -----: | --: | --: | --: | --: |
| car     |      2 |   2 |   2 |   2 |   2 |      3 |   3 |   3 |   3 |   3 |
| toolbox |      3 |   3 |   3 |   3 |   3 |      3 |   3 |   3 |   3 |   3 |
| piston  |      3 |   3 |   3 |   3 |   3 |      4 |   3 |   3 |   3 |   3 |
| gear    |      4 |   3 |   3 |   3 |   3 |      4 |   4 |   4 |   4 |   4 |
| plug    |      4 |   4 |   4 |   4 |   4 |      4 |   3 |   3 |   3 |   3 |
| oilcan  |      5 |   4 |   4 |   4 |   4 |      4 |   3 |   3 |   3 |   3 |
| wrench  |      5 |   5 |   5 |   5 |   5 |      3 |   3 |   3 |   3 |   3 |
| tyre    |      4 |   5 |   5 |   5 |   5 |      3 |   3 |   3 |   3 |   3 |
| nut     |      4 |   5 |   5 |   5 |   5 |      2 |   3 |   3 |   3 |   3 |
| wild    |      1 |   1 |   1 |   1 |   1 |      1 |   3 |   3 |   3 |   3 |
| scatter |      1 |   1 |   1 |   1 |   1 |      1 |   1 |   1 |   1 |   1 |

**Validation rules** (`validateConfig`, [validate.ts](../packages/domain/src/config/validate.ts)) include `reel.unknown-symbol` and `reel.scatter-spacing`. The second requires any two scatters on a strip to be at least 3 positions apart (circularly), so a reel never shows more than one scatter.

_Implementation:_ `stripWindow`, `windowAt`, `normalizeStop` in [window.ts](../packages/math/src/window.ts). _Tests:_ `window.test.ts` (including the property _window(s + L) = window(s)_).

### Worked example: stops to window

Stops `[0, 5, 10, 20, 35]` on the base reels. Reel 5 is stopped at its last position (35), so its window wraps to positions 35, 0 and 1.

```json worked-example
{
  "name": "Reel stops to visible window (with wrap-around on reel 5)",
  "mode": "base",
  "stops": [0, 5, 10, 20, 35],
  "expect": {
    "rows": [
      ["car", "nut", "wrench", "nut", "scatter"],
      ["wrench", "plug", "oilcan", "gear", "oilcan"],
      ["piston", "piston", "wrench", "piston", "nut"]
    ],
    "lineWins": [],
    "scatter": { "count": 1, "pay": 0, "freeSpinsAwarded": 0 },
    "multiplier": 1,
    "totalWin": 0
  }
}
```

## 4. Probability distributions

For a symbol _x_ that occupies _cᵣ(x)_ positions of reel _r_:

```text
P(x visible in a given row of reel r) = c_r(x) / L_r
```

A full **stop vector** _(s₁, …, s₅)_ has probability

```text
P(s₁, …, s₅) = 1 / (L₁ · L₂ · L₃ · L₄ · L₅)
```

The sample space is finite and every stop vector is equally likely:

| Reel set   |     Stop vectors |
| ---------- | ---------------: |
| Base       | 36⁵ = 60,466,176 |
| Free spins | 32⁵ = 33,554,432 |

This makes the base game **exactly enumerable** (section 11). Probabilities are computed as exact fractions (`Rational`, [rational.ts](../packages/math/src/rational.ts)). For example, P(car in a row of base reel 1) = 2/36 = 1/18.

_Implementation:_ [probability.ts](../packages/math/src/probability.ts). _Tests:_ `probability.test.ts` checks that per-reel probabilities sum to exactly 1.

## 5. Paylines

A payline is a sequence of row indices, one per reel (row 0 = top). The canonical game has 20 fixed paylines; see the diagrams in [GAME_RULES.md](GAME_RULES.md#paylines).

|  Id | Rows      |  Id | Rows      |  Id | Rows      |  Id | Rows      |
| --: | --------- | --: | --------- | --: | --------- | --: | --------- |
|   1 | 1 1 1 1 1 |   6 | 0 0 1 2 2 |  11 | 1 2 1 0 1 |  16 | 0 1 1 1 0 |
|   2 | 0 0 0 0 0 |   7 | 2 2 1 0 0 |  12 | 0 1 0 1 0 |  17 | 2 1 1 1 2 |
|   3 | 2 2 2 2 2 |   8 | 1 0 0 0 1 |  13 | 2 1 2 1 2 |  18 | 0 2 0 2 0 |
|   4 | 0 1 2 1 0 |   9 | 1 2 2 2 1 |  14 | 1 1 0 1 1 |  19 | 2 0 2 0 2 |
|   5 | 2 1 0 1 2 |  10 | 1 0 1 2 1 |  15 | 1 1 2 1 1 |  20 | 0 2 2 2 0 |

Validation: `payline.duplicate-id` and `payline.duplicate-pattern`. Row ranges are enforced by the schema.

### Line evaluation algorithm

For payline ℓ with symbols _x₁ … x₅_ along the line:

1. **Wild run.** _w_ = number of consecutive wilds from reel 1. `wildPay = pay(wild, w)`, or 0 if _w_ = 0.
2. **Substituted symbol.** If _w_ < 5, the target is _t = x₍w+1₎_. If _t_ is a scatter, `symbolPay = 0`. Otherwise extend the run while _xᵢ = t_ or _xᵢ_ is wild, giving count _n_; `symbolPay = pay(t, n)`.
3. **Line win** = max(`wildPay`, `symbolPay`). On a tie, the substituted symbol is reported.

Here `pay(x, n)` is the paytable value for _n_ of a kind (0 if undefined). Only one win is paid per line, and line wins are summed across lines.

_Implementation:_ `evaluateLine` in [lines.ts](../packages/math/src/lines.ts). _Tests:_ `lines.test.ts`.

## 6. Paytable

Line pays in coins (multiples of the line bet):

| Symbol  |   3 |   4 |    5 |
| ------- | --: | --: | ---: |
| wild    | 100 | 500 | 4000 |
| car     | 100 | 400 | 2000 |
| toolbox |  60 | 200 | 1000 |
| piston  |  40 | 160 |  500 |
| gear    |  30 | 100 |  400 |
| plug    |  20 |  60 |  200 |
| oilcan  |  15 |  50 |  160 |
| wrench  |  10 |  40 |  120 |
| tyre    |  10 |  30 |  100 |
| nut     |  10 |  20 |   80 |

Scatter pays, as multiples of the total bet: 3 → 4, 4 → 20, 5 → 80.

Validation: `paytable.unknown-symbol` and `paytable.scatter-on-line` are errors. `paytable.never-pays` and `paytable.non-monotonic` (more of a kind paying less) are warnings.

### Worked example: a simple line win

```json worked-example
{
  "name": "Three Vintage Roadsters on payline 1",
  "mode": "base",
  "rows": [
    ["plug", "oilcan", "wrench", "tyre", "nut"],
    ["car", "car", "car", "gear", "plug"],
    ["nut", "tyre", "oilcan", "wrench", "gear"]
  ],
  "expect": {
    "lineWins": [{ "paylineId": 1, "symbol": "car", "count": 3, "pay": 100 }],
    "scatter": { "count": 0, "pay": 0, "freeSpinsAwarded": 0 },
    "multiplier": 1,
    "totalWin": 100
  }
}
```

## 7. Wild substitution

The wild substitutes for every **regular** symbol and never for the scatter. A wild run starting on reel 1 also pays on its own. The line pays the better of the two interpretations (section 5).

**Property (tested):** in the canonical paytable the wild pays at least as much as any regular symbol for each count ≥ 3. Because of this, replacing a regular symbol on a line with a wild never lowers that line's win. This is a property of _this_ paytable, not of the rules in general.

### Worked example: wild substitutes

```json worked-example
{
  "name": "Wild on reel 2 substitutes for the Vintage Roadster",
  "mode": "base",
  "rows": [
    ["plug", "oilcan", "wrench", "tyre", "nut"],
    ["car", "wild", "car", "gear", "plug"],
    ["nut", "tyre", "oilcan", "wrench", "gear"]
  ],
  "expect": {
    "lineWins": [{ "paylineId": 1, "symbol": "car", "count": 3, "pay": 100 }],
    "scatter": { "count": 0, "pay": 0, "freeSpinsAwarded": 0 },
    "multiplier": 1,
    "totalWin": 100
  }
}
```

### Worked example: wild run beats the substituted symbol

On payline 1 (`wild wild wild nut nut`), the wild-run pay is 3 wilds = 100 and the substituted pay is 5 nuts = 80, so the line pays 100 as wilds. Each payline is evaluated independently, so the three wilds also complete wins on six other lines that pass through them.

```json worked-example
{
  "name": "Wild run (100) beats five substituted nuts (80); wilds also complete other lines",
  "mode": "base",
  "rows": [
    ["gear", "oilcan", "wrench", "tyre", "plug"],
    ["wild", "wild", "wild", "nut", "nut"],
    ["piston", "tyre", "oilcan", "wrench", "gear"]
  ],
  "expect": {
    "lineWins": [
      { "paylineId": 1, "symbol": "wild", "count": 3, "pay": 100 },
      { "paylineId": 10, "symbol": "oilcan", "count": 3, "pay": 15 },
      { "paylineId": 11, "symbol": "tyre", "count": 4, "pay": 30 },
      { "paylineId": 14, "symbol": "wrench", "count": 3, "pay": 10 },
      { "paylineId": 15, "symbol": "oilcan", "count": 3, "pay": 15 },
      { "paylineId": 16, "symbol": "gear", "count": 3, "pay": 30 },
      { "paylineId": 17, "symbol": "piston", "count": 3, "pay": 40 }
    ],
    "scatter": { "count": 0, "pay": 0, "freeSpinsAwarded": 0 },
    "multiplier": 1,
    "totalWin": 240
  }
}
```

### Worked example: substituted symbol beats the wild run

The same window with `car car` on reels 4–5. Five substituted cars (2000) beat three wilds (100).

```json worked-example
{
  "name": "Five substituted Vintage Roadsters (2000) beat a three-wild run (100)",
  "mode": "base",
  "rows": [
    ["gear", "oilcan", "wrench", "tyre", "plug"],
    ["wild", "wild", "wild", "car", "car"],
    ["piston", "tyre", "oilcan", "wrench", "gear"]
  ],
  "expect": {
    "lineWins": [
      { "paylineId": 1, "symbol": "car", "count": 5, "pay": 2000 },
      { "paylineId": 10, "symbol": "oilcan", "count": 3, "pay": 15 },
      { "paylineId": 11, "symbol": "tyre", "count": 4, "pay": 30 },
      { "paylineId": 14, "symbol": "wrench", "count": 3, "pay": 10 },
      { "paylineId": 15, "symbol": "oilcan", "count": 3, "pay": 15 },
      { "paylineId": 16, "symbol": "gear", "count": 3, "pay": 30 },
      { "paylineId": 17, "symbol": "piston", "count": 3, "pay": 40 }
    ],
    "scatter": { "count": 0, "pay": 0, "freeSpinsAwarded": 0 },
    "multiplier": 1,
    "totalWin": 2140
  }
}
```

## 8. Scatter

Scatters are evaluated **independently of paylines**. With _k_ scatters anywhere in the window:

```text
scatterWin = scatterPay(k) × B          (B = 20 coins)
freeSpins  = awards(k)  if k ≥ 3, else 0
```

A scatter interrupts payline runs (section 5, step 2).

### Worked example: a scatter interrupts a line

```json worked-example
{
  "name": "Scatter on reel 3 breaks the Roadster line",
  "mode": "base",
  "rows": [
    ["plug", "oilcan", "wrench", "tyre", "nut"],
    ["car", "car", "scatter", "car", "car"],
    ["nut", "tyre", "oilcan", "wrench", "gear"]
  ],
  "expect": {
    "lineWins": [],
    "scatter": { "count": 1, "pay": 0, "freeSpinsAwarded": 0 },
    "multiplier": 1,
    "totalWin": 0
  }
}
```

### Worked example: three scatters trigger free spins

3 scatters pay 4 × 20 = 80 coins and award 8 free spins.

```json worked-example
{
  "name": "Three scatters: 80 coins and 8 free spins",
  "mode": "base",
  "rows": [
    ["scatter", "oilcan", "wrench", "tyre", "nut"],
    ["gear", "plug", "scatter", "toolbox", "plug"],
    ["nut", "tyre", "oilcan", "wrench", "scatter"]
  ],
  "expect": {
    "lineWins": [],
    "scatter": { "count": 3, "pay": 80, "freeSpinsAwarded": 8 },
    "multiplier": 1,
    "totalWin": 80
  }
}
```

_Implementation:_ `evaluateScatter` in [spin.ts](../packages/math/src/spin.ts). _Tests:_ `spin.test.ts`.

## 9. Multipliers

During free spins every win is multiplied by _m_ = 2:

```text
W_spin = m × (Σ line wins + scatterWin)          m = 1 in the base game
```

### Worked example: the multiplier

```json worked-example
{
  "name": "The same three Roadsters in free spins pay 100 × 2",
  "mode": "free",
  "rows": [
    ["plug", "oilcan", "wrench", "tyre", "nut"],
    ["car", "car", "car", "gear", "plug"],
    ["nut", "tyre", "oilcan", "wrench", "gear"]
  ],
  "expect": {
    "lineWins": [{ "paylineId": 1, "symbol": "car", "count": 3, "pay": 100 }],
    "scatter": { "count": 0, "pay": 0, "freeSpinsAwarded": 0 },
    "multiplier": 2,
    "totalWin": 200
  }
}
```

Line-win `pay` values are reported before the multiplier. `totalWin` includes it.

## 10. Bonus states, retriggers and termination

The free-spins feature is a pure state machine ([feature.ts](../packages/math/src/feature.ts)):

```text
state = (phase, awarded, played, remaining, retriggers, totalWin)

start(a):        (active, a, 0, a, 0, 0)
apply(spin):     remaining ← remaining − 1
                 if spin awards k > 0 spins:
                     if retriggers < R:  remaining += k, awarded += k, retriggers += 1   ("applied")
                     else:                no spins added                               ("capped")
                 played += 1, totalWin += W_spin
                 phase ← complete if remaining = 0
apply on complete → FeatureStateError
```

The canonical cap is _R_ = 3 retriggers. Termination is guaranteed: at most _(1 + R) × max awards_ = 4 × 20 = 80 free spins. Free spins use the free reel set. Retriggers still pay their scatter win when capped.

_Tests:_ `feature.test.ts` covers start, retrigger applied and capped, the terminal state, rejecting base-mode spins, and the property that random award sequences always terminate with `played = awarded`.

A **round** is one base spin plus, if triggered, the whole feature (`playRound` in [round.ts](../packages/math/src/round.ts)):

```text
W_round = W_base + Σ W_free_i
```

## 11. Expected value, RTP, volatility and hit frequency (definitions)

Let _W_ be the total coins won in a round and _B_ = 20 the stake in coins.

| Measure                         | Definition                                                |
| ------------------------------- | --------------------------------------------------------- |
| Expected value                  | _E[W] = Σ_w w · P(W = w)_                                 |
| RTP (theoretical return)        | _RTP = E[W] / B_                                          |
| Base / feature split            | _E[W] = E[W_base] + P(trigger) · E[W_feature \| trigger]_ |
| Variance                        | _Var(W/B) = E[(W/B)²] − RTP²_                             |
| Volatility (standard deviation) | _σ = √Var(W/B)_, in units of the stake                    |
| Hit frequency                   | _P(W > 0)_, probability that a round returns any win      |

### Exact calculation (M2)

- **Base game:** exact by enumerating all 36⁵ stop vectors, and independently by a per-line analytical count; the two must agree exactly.
- **Feature:** the expected win of one free spin is exact by enumerating the 32⁵ free stop vectors. The number of spins under capped retriggers forms a finite Markov chain over _(remaining, retriggers)_, solved exactly.
- All quantities are computed as `Rational`s and pinned by a golden test.

### Monte Carlo (M2)

With _N_ simulated rounds, sample mean _x̄_ and sample standard deviation _s_ of _W/B_:

```text
standard error   SE = s / √N
95% interval     x̄ ± 1.96 · SE
```

A simulation estimate is evidence, not proof: it differs from the exact value by sampling noise of order _SE_. M2 checks that the exact RTP lies inside the simulated interval.

### Draft figures (M1, estimates only)

From 1,000,000 simulated rounds with seed 42 on the draft strips. These are **not** final values.

| Measure                         | Estimate                        |
| ------------------------------- | ------------------------------- |
| RTP                             | ≈ 93.85% (95% interval ± 1.11%) |
| of which base game / free spins | ≈ 70.3% / 23.5%                 |
| Hit frequency                   | ≈ 33.0%                         |
| Free spins trigger              | ≈ 1 in 199 rounds               |
| σ per round (× stake)           | ≈ 5.7                           |

Tuning targets for M2: RTP ≈ 96%, hit frequency 28–32%, medium volatility.

## 12. Random number generation

Outcomes are drawn through the `Rng` interface ([rng.ts](../packages/math/src/rng.ts)):

- `Xoshiro128StarStar` (Blackman & Vigna) produces 32-bit integers. Its state of four 32-bit words is serialisable, so a recorded state reproduces a round exactly.
- `nextInt(L)` uses **rejection sampling**. Draws in the incomplete top block of size 2³² mod _L_ are discarded, so each stop has probability exactly 1/_L_, with no modulo bias.
- Seeds will be drawn from `crypto.getRandomValues` by the local service (M3). The math package itself is barred, by lint and its TypeScript configuration, from using `Math.random`, `Date`, `performance.now` or `crypto`.

_Tests:_ `rng.test.ts` covers reference outputs (11520, 0, 5927040 from state [1, 2, 3, 4]), determinism, state round-trips, rejection sampling and uniformity.

## 13. Concept map

| Concept                                        | Implementation                                 | Tests                                       |
| ---------------------------------------------- | ---------------------------------------------- | ------------------------------------------- |
| Symbol definitions                             | `domain/config/schema.ts`, `math/model.ts`     | `model.test.ts`, `validate.test.ts`         |
| Reel strips                                    | `schema.ts` (`ReelStripSchema`), `validate.ts` | `validate.test.ts`                          |
| Reel stops                                     | `window.ts`, `round.ts` (`drawStops`)          | `window.test.ts`, `round.test.ts`           |
| Visible windows                                | `window.ts`                                    | `window.test.ts`, docs examples             |
| Probability distributions                      | `probability.ts`, `rational.ts`                | `probability.test.ts`, `rational.test.ts`   |
| Paylines                                       | `lines.ts`                                     | `lines.test.ts`, `validate.test.ts`         |
| Paytables                                      | `model.ts`, `lines.ts`, `spin.ts`              | `lines.test.ts`, `spin.test.ts`             |
| Wild symbols                                   | `lines.ts`                                     | `lines.test.ts` (including a property test) |
| Scatter symbols                                | `spin.ts`                                      | `spin.test.ts`                              |
| Multipliers                                    | `spin.ts`                                      | `spin.test.ts`, docs examples               |
| Bonus states                                   | `feature.ts`                                   | `feature.test.ts`                           |
| Retriggers                                     | `feature.ts`                                   | `feature.test.ts`                           |
| Expected value, RTP, volatility, hit frequency | M2                                             | M2                                          |
| Outcome enumeration                            | M2                                             | M2                                          |
| Monte Carlo                                    | M2 (`playRound` is the round simulator)        | `round.test.ts`                             |

Every `json worked-example` block in this document is executed by `packages/math/test/docs-examples.test.ts`. If the rules or configuration change, the documentation fails the build until it is updated.
