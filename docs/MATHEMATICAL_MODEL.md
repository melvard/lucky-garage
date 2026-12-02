# Lucky Garage — Mathematical Model

This document defines the educational probability model behind Lucky Garage, states every rule as a formula or algorithm, and links each concept to its implementation and tests. Player-facing rules are in [GAME_RULES.md](GAME_RULES.md).

|               |                                                                                                                                      |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Configuration | `lucky-garage.canonical`, version 1: [packages/domain/src/config/canonical.v1.json](../packages/domain/src/config/canonical.v1.json) |
| Engine        | [packages/math](../packages/math/src)                                                                                                |
| Status        | **Final (M2).** Exact figures: [docs/reports/lucky-garage.canonical-v1.md](reports/lucky-garage.canonical-v1.md).                    |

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
| car     |      2 |   2 |   2 |   3 |   3 |      3 |   3 |   3 |   3 |   3 |
| toolbox |      3 |   3 |   3 |   3 |   3 |      3 |   3 |   3 |   3 |   3 |
| piston  |      3 |   4 |   3 |   3 |   4 |      4 |   3 |   3 |   3 |   3 |
| gear    |      4 |   3 |   4 |   3 |   3 |      4 |   4 |   4 |   4 |   4 |
| plug    |      5 |   3 |   5 |   5 |   5 |      4 |   3 |   3 |   3 |   3 |
| oilcan  |      3 |   6 |   4 |   5 |   4 |      4 |   3 |   3 |   3 |   3 |
| wrench  |      5 |   3 |   5 |   4 |   4 |      3 |   3 |   3 |   3 |   3 |
| tyre    |      3 |   6 |   3 |   5 |   4 |      3 |   3 |   3 |   3 |   3 |
| nut     |      6 |   4 |   5 |   3 |   4 |      2 |   3 |   3 |   3 |   3 |
| wild    |      1 |   1 |   1 |   1 |   1 |      1 |   3 |   3 |   3 |   3 |
| scatter |      1 |   1 |   1 |   1 |   1 |      1 |   1 |   1 |   1 |   1 |

The counts are chosen by hand in [strip-spec.canonical-v1.json](../packages/math/tools/strip-spec.canonical-v1.json). The order of symbols on each strip is produced by `pnpm --filter @lucky-garage/math build-strips`, a seeded shuffle that rejects arrangements with identical neighbours or with scatters or wilds closer than 3 positions. Reels 1–3 deliberately favour different low symbols (for example, nut on reel 1 and oilcan/tyre on reel 2), which lowers the chance of three-of-a-kind and therefore the hit frequency.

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
      ["toolbox", "toolbox", "plug", "oilcan", "tyre"],
      ["scatter", "piston", "piston", "wrench", "oilcan"],
      ["car", "nut", "toolbox", "gear", "plug"]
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

## 11. Expected value, RTP, volatility and hit frequency

Let _W_ be the total coins won in a round (base spin plus any free spins) and _B_ = 20 the stake in coins.

| Measure                         | Definition                                                                           |
| ------------------------------- | ------------------------------------------------------------------------------------ |
| Expected value                  | _E[W] = Σ_w w · P(W = w)_                                                            |
| RTP (theoretical return)        | _RTP = E[W] / B_                                                                     |
| Base / feature split            | _E[W] = E[W_base] + Σ_a P(award a) · E[F_a]_                                         |
| Variance                        | _Var(W/B) = E[(W/B)²] − RTP²_                                                        |
| Volatility (standard deviation) | _σ = √Var(W/B)_, in units of the stake                                               |
| Hit frequency                   | _P(W_base > 0 or free spins awarded)_: the round pays something or awards free spins |

**Volatility bands** used in this project (by σ per round, × stake): low < 4, medium 4–10, high 10–20, very high ≥ 20. These are a documented convention for this project, not an industry standard.

### Results (exact)

| Measure                                 | Value                                                                |
| --------------------------------------- | -------------------------------------------------------------------- |
| **RTP**                                 | **96.1684%**                                                         |
| — base game                             | 71.7090% (exact: E[W_base] = 3387475/236196 coins)                   |
| — free spins                            | 24.4594%                                                             |
| Hit frequency                           | 31.56%                                                               |
| Free spins triggered                    | 1 in 196.5 rounds (8 spins: 605/124416; 12: 55/248832; 20: 1/248832) |
| Expected free spins per trigger         | 8.691                                                                |
| Expected win per free spin (×2 applied) | 58001725/524288 ≈ 110.63 coins                                       |
| Retrigger probability per free spin     | 0.7124%                                                              |
| σ per round (× stake)                   | 5.938 (**medium**)                                                   |
| Largest base spin win                   | 5,515 coins (275.75 × bet)                                           |

The full report with every exact fraction is generated at [docs/reports/lucky-garage.canonical-v1.json](reports/lucky-garage.canonical-v1.json) ([readable version](reports/lucky-garage.canonical-v1.md)). Exact RTP and variance are fractions with hundreds of digits, because free-spin probabilities have denominator 32⁵ = 2²⁵ and the feature compounds them over up to 80 spins.

### Method 1: exhaustive enumeration

All 60,466,176 base and 33,554,432 free stop vectors are evaluated ([enumerate.ts](../packages/math/src/analysis/enumerate.ts)), using an allocation-free evaluator ([tables.ts](../packages/math/src/analysis/tables.ts)). A property test checks it against `evaluateSpin` on random stops. The result is an exact histogram `count[scatterCount][win]`. Its sums Σw and Σw² per class are taken in `bigint`. The work is split by reel-1 stop and runs on worker threads; it takes about 6 s on 8 cores.

### Method 2: analytic expectation

Each reel stops uniformly on a circular strip, so the symbol in **any fixed row** of reel _r_ has the same distribution, _c_r(x)/L_r_. Reels are independent, so every payline has the same expected win:

```text
E[line] = Σ_{x₁…x₅} lineWin(x₁…x₅) · Π_r c_r(x_r) / L_r            (11⁵ weighted tuples)
E[spin] = m · ( 20 · E[line] + Σ_k P(K = k) · scatterPay(k) · B )
```

Linearity of expectation makes this correct even though paylines share positions. _K_, the number of visible scatters, is a sum of independent per-reel indicators with _P = 3·c_r(scatter)/L_r_; its distribution is a convolution over the reels. See [analytic.ts](../packages/math/src/analysis/analytic.ts).

**Both methods must agree exactly**, as fractions. The report tool fails otherwise. A consequence worth noting: **expected values depend only on symbol counts, not on strip order.** Strip order changes how symbols line up across rows of the same reel, so it affects variance and hit frequency but never RTP. A test checks this on reversed strips.

### Free spins: a Markov chain

State _(n, r)_ = (spins remaining, retriggers used). Free spins are grouped into classes _j_ by the spins they would add (0, 8, 12, 20). Each class has _p_j_, _S1_j = E[w·1{j}]_ and _S2_j = E[w²·1{j}]_ from the free enumeration.

```text
E[F(n,r)]  = Σ_j  S1_j + p_j · E[F(next)]
E[F(n,r)²] = Σ_j  S2_j + 2·S1_j·E[F(next)] + p_j · E[F(next)²]
next = (n − 1 + award_j, r + 1) if award_j > 0 and r < 3, else (n − 1, r)
```

The second line holds because, given _j_, the spin's win and the rest of the feature are independent. The chain terminates because every step lowers _n_ or raises _r_ ≤ 3. It is solved bottom-up in exact rationals ([feature-chain.ts](../packages/math/src/analysis/feature-chain.ts)). Tests check it against a hand-computed chain and against the closed form _E[F] = aμ_, _E[F²] = a·E[w²] + a(a−1)μ²_ when retriggers are off.

### Combining base and feature

Given the base spin's scatter class, _W_base_ and the feature win are independent:

```text
E[W]  = (1/N) Σ_k [ ΣW_b,k + n_k · E[F_{a_k}] ]
E[W²] = (1/N) Σ_k [ ΣW_b,k² + 2 · ΣW_b,k · E[F_{a_k}] + n_k · E[F_{a_k}²] ]
```

See [exact.ts](../packages/math/src/analysis/exact.ts).

### RTP without enumeration (studio)

RTP alone needs no joint distribution. The number of free spins played, _N_a_, is a stopping time for the i.i.d. sequence of free spins (whether spin _i + 1_ is played depends only on spins _1…i_), so by Wald's identity

```text
E[F_a] = E[N_a] · E[free spin win]
E[W]   = E[base spin] + Σ_k P(K = k) · E[F_{a_k}],      RTP = E[W] / B
```

_E[N_a]_ is the Markov chain above with _w = 1_ and the free-mode scatter classes from the analytic convolution; _E[base spin]_ and _E[free spin win]_ come from Method 2. This takes about 0.3 s regardless of strip length, so the configuration studio recomputes it on every edit. It agrees exactly with the enumeration (tested on the toy model and against the committed canonical report). It does not give variance or hit frequency. See [analytic-round.ts](../packages/math/src/analysis/analytic-round.ts).

### RTP breakdown and feature distribution (laboratory)

The RTP splits exactly into contributions per (mode, symbol, match count) and per scatter count. Base components are E[pay] / B over the base stop space. Free components use the same Wald argument as above: E[free spins per round] · multiplier · E[pay per free spin] / B. They sum to the round RTP exactly (tested).

The number of free spins played from an award _a_ has a finite distribution: forward propagation over (spins remaining, retriggers used, spins played) gives P(N_a = s) and P(retriggers = r). Its mean equals E[N_a]. For the canonical model with award 8: P(no retrigger) = 94.44%, so N = 8 with that probability. See [MATHEMATICAL_LABORATORY.md](MATHEMATICAL_LABORATORY.md).

### Method 3: Monte Carlo (estimate)

With _N_ simulated rounds, sample mean _x̄_ and sample standard deviation _s_ of _W/B_:

```text
standard error   SE = s / √N
95% interval     x̄ ± 1.96 · SE              (hit frequency: Wilson score interval)
```

A simulation estimate is evidence, not proof: it differs from the exact value by sampling noise of order _SE_. The report simulates 100,000,000 rounds in 40 independent Xoshiro128** streams with fixed seeds. It requires the exact RTP and the exact base RTP to lie within the 99.9% interval (|z| ≤ 3.29). Current result: RTP 96.0666% ± 0.1158%, so the exact value has z = −1.72. Base game z = −0.02.

**Skew matters.** Round wins are heavily right-skewed: rare features pay over 900 × bet. A finite sample usually contains fewer of those rare wins than average, so simulated RTP tends to come out slightly low, and the normal approximation behind the interval is only approximate. An earlier 10,000,000-round run gave z = −2.74; a 100,000,000-round run with different seeds gave z = −0.62. This is why the report uses 100 million rounds and a 99.9% threshold.

The simulator ([monte-carlo.ts](../packages/math/src/analysis/monte-carlo.ts)) uses the fast evaluator but consumes random numbers exactly like `playRound`. A test confirms that both produce identical rounds from the same stream.

### Reproducing the figures

```bash
pnpm math:report      # recompute and write docs/reports/*.json and *.md (~40 s)
pnpm test:exact       # recompute and fail if the committed report differs
```

The laboratory (`pnpm platform`, Lab tab) runs the same enumeration and simulation on a worker pool and exports the same report.

The fast test suite also fails if the committed report was produced from a different configuration (SHA-256), or if its expectations differ from the analytic method.

## 12. Random number generation

Outcomes are drawn through the `Rng` interface ([rng.ts](../packages/math/src/rng.ts)):

- `Xoshiro128StarStar` (Blackman & Vigna) produces 32-bit integers. Its state of four 32-bit words is serialisable, so a recorded state reproduces a round exactly.
- `nextInt(L)` uses **rejection sampling**. Draws in the incomplete top block of size 2³² mod _L_ are discarded, so each stop has probability exactly 1/_L_, with no modulo bias.
- Seeds will be drawn from `crypto.getRandomValues` by the local service (M3). The math package itself is barred, by lint and its TypeScript configuration, from using `Math.random`, `Date`, `performance.now` or `crypto`.

_Tests:_ `rng.test.ts` covers reference outputs (11520, 0, 5927040 from state [1, 2, 3, 4]), determinism, state round-trips, rejection sampling and uniformity.

## 13. Concept map

| Concept                                        | Implementation                                 | Tests                                                   |
| ---------------------------------------------- | ---------------------------------------------- | ------------------------------------------------------- |
| Symbol definitions                             | `domain/config/schema.ts`, `math/model.ts`     | `model.test.ts`, `validate.test.ts`                     |
| Reel strips                                    | `schema.ts` (`ReelStripSchema`), `validate.ts` | `validate.test.ts`                                      |
| Reel stops                                     | `window.ts`, `round.ts` (`drawStops`)          | `window.test.ts`, `round.test.ts`                       |
| Visible windows                                | `window.ts`                                    | `window.test.ts`, docs examples                         |
| Probability distributions                      | `probability.ts`, `rational.ts`                | `probability.test.ts`, `rational.test.ts`               |
| Paylines                                       | `lines.ts`                                     | `lines.test.ts`, `validate.test.ts`                     |
| Paytables                                      | `model.ts`, `lines.ts`, `spin.ts`              | `lines.test.ts`, `spin.test.ts`                         |
| Wild symbols                                   | `lines.ts`                                     | `lines.test.ts` (including a property test)             |
| Scatter symbols                                | `spin.ts`                                      | `spin.test.ts`                                          |
| Multipliers                                    | `spin.ts`                                      | `spin.test.ts`, docs examples                           |
| Bonus states                                   | `feature.ts`                                   | `feature.test.ts`                                       |
| Retriggers                                     | `feature.ts`                                   | `feature.test.ts`                                       |
| Expected value, RTP, volatility, hit frequency | `analysis/exact.ts`, `analysis/analytic.ts`    | `analysis.test.ts`, `report.test.ts`, `pnpm test:exact` |
| Outcome enumeration                            | `analysis/enumerate.ts`, `analysis/tables.ts`  | `analysis.test.ts`                                      |
| Monte Carlo                                    | `analysis/monte-carlo.ts`, `round.ts`          | `analysis.test.ts`, `round.test.ts`                     |

Every `json worked-example` block in this document is executed by `packages/math/test/docs-examples.test.ts`. If the rules or configuration change, the documentation fails the build until it is updated.
