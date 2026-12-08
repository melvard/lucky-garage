# Lucky Garage — Game Rules

These are the player-facing rules of the canonical configuration (`lucky-garage.canonical`, version 1). The mathematical background is in [MATHEMATICAL_MODEL.md](MATHEMATICAL_MODEL.md).

> **Fictional credits only.** Lucky Garage is an educational demonstration. Credits have no monetary value and cannot be bought, won or withdrawn.

> **Theoretical return (RTP): 96.17%.** Over a very large number of rounds, the game returns on average 96.17% of the amounts staked; any individual session can differ greatly. About 31.6% of rounds pay a win or award free spins, and free spins are triggered on average once every 197 rounds. These figures are computed exactly ([report](reports/lucky-garage.canonical-v1.md)).

## Overview

- 5 reels, 3 rows, 20 fixed paylines.
- Bet = 20 coins (one per payline). The coin value is selectable: 0.01, 0.02, 0.05, 0.10, 0.20 or 0.50 credits. Default 0.05, so the default bet is 1.00 credit.
- Every spin's outcome is decided by the game service before the reels stop. Animations only show that outcome.

## Paylines

- Lines pay left to right, starting on the leftmost reel, for consecutive matching symbols.
- Only the highest win per payline is paid. Wins on different paylines are added.
- `■` marks the row a payline passes through on each reel.

```text
1        2        3        4        5
·····    ■■■■■    ·····    ■···■    ··■··
■■■■■    ·····    ·····    ·■·■·    ·■·■·
·····    ·····    ■■■■■    ··■··    ■···■

6        7        8        9        10
■■···    ···■■    ·■■■·    ·····    ·■···
··■··    ··■··    ■···■    ■···■    ■·■·■
···■■    ■■···    ·····    ·■■■·    ···■·

11       12       13       14       15
···■·    ■·■·■    ·····    ··■··    ·····
■·■·■    ·■·■·    ·■·■·    ■■·■■    ■■·■■
·■···    ·····    ■·■·■    ·····    ··■··

16       17       18       19       20
■···■    ·····    ■·■·■    ·■·■·    ■···■
·■■■·    ·■■■·    ·····    ·····    ·····
·····    ■···■    ·■·■·    ■·■·■    ·■■■·
```

## Paytable

Line pays are in coins per winning line (multiples of the coin value).

| Symbol           | Kind |   3 |   4 |    5 |
| ---------------- | ---- | --: | --: | ---: |
| Lucky Magnet     | Wild | 100 | 500 | 4000 |
| Vintage Roadster | High | 100 | 400 | 2000 |
| Toolbox          | High |  60 | 200 | 1000 |
| Piston           | High |  40 | 160 |  500 |
| Gear             | High |  30 | 100 |  400 |
| Spark Plug       | Low  |  20 |  60 |  200 |
| Oil Can          | Low  |  15 |  50 |  160 |
| Wrench           | Low  |  10 |  40 |  120 |
| Tyre             | Low  |  10 |  30 |  100 |
| Hex Nut          | Low  |  10 |  20 |   80 |

Scatter pays are multiples of the **total bet**, anywhere in the window:

| Fuel Pump (scatter) |   3 |   4 |   5 |
| ------------------- | --: | --: | --: |
| Pay × total bet     |   4 |  20 |  80 |
| Free spins awarded  |   8 |  12 |  20 |

## Wild: Lucky Magnet

- Substitutes for every regular symbol on a payline.
- Does **not** substitute for the scatter.
- A run of wilds from the leftmost reel also pays as Lucky Magnet. When a line could pay either as wilds or as the symbol the wilds substitute for, the higher pay is awarded.

## Scatter: Fuel Pump

- Pays anywhere in the window, independently of paylines.
- At most one Fuel Pump can appear on each reel.
- A Fuel Pump interrupts a payline: wilds do not substitute for it, and symbols after it do not continue the line.

## Free spins

- 3, 4 or 5 Fuel Pumps in the base game award 8, 12 or 20 free spins.
- Free spins use their own reel strips with more wilds and high symbols.
- **Every win during free spins is multiplied by 2**, including scatter pays.
- 3 or more Fuel Pumps during free spins add more free spins (8, 12 or 20). This can happen at most **3 times** per feature; further triggers during the same feature pay their scatter win but add no spins.
- Free spins are played at the bet of the spin that triggered them and cost nothing extra.
- The feature ends when no free spins remain.

### Optional: sticky wilds

A configuration can turn on **sticky wilds** in the studio (off in the published game). With it on, every Lucky Magnet that lands during free spins stays in place for the rest of the feature: later free spins show the wild on that cell whatever the reel stops on, and it takes part in every line, as any wild does. A held wild on a cell also means no Fuel Pump can show there. Wilds from the spin that triggered the feature are not held, and held wilds are cleared when the feature ends. The game shows held wilds on a gold-rimmed tile that stays still while the reels spin beneath it ([ADR-0060](DECISIONS.md)).

## Fair-play statement

- All outcomes come from a fixed, documented probability model. Nothing adapts to the player, the session, the balance or the time.
- Reel animations never show a different result from the decided outcome, and there are no staged "near misses".
- If a round is interrupted (for example by closing the page), it is restored and completed exactly as decided when the game is opened again.
- Animation, sound and timing never depend on the outcome: every spin takes the same time at a given pace, there is no slowdown or sound that builds suspense, a spin without a win is silent and uncelebrated, and a win that does not exceed the stake gets a neutral acknowledgement, not a celebration.
- A configuration change made in the studio applies from the next round. It cannot be activated while a round is open, so a round in progress always finishes under the rules it started with, and autoplay stops when the configuration changes.
- Turbo shortens every animation by the same fixed amounts. Autoplay is limited to 50 rounds per run, stops after any round with free spins, when a bet is refused, on any error and when the game is hidden, and must be restarted by the player.
