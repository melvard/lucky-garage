# Presentation: animation, effects, audio, turbo, autoplay

M6 turns the vertical slice into a presented game. Everything here sits in `packages/render` (and autoplay in `packages/client`); none of it can change an outcome, and none of its timing depends on one. Decisions: ADR-0037 (rig), ADR-0038 (pacing and turbo), ADR-0039 (audio), ADR-0040 (autoplay), ADR-0059 (Sparky in Rive).

## 1. Fair-presentation rules

| Rule                                                                                                                                       | Where it is enforced                                                                        |
| ------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------- |
| Reels travel the real strip and stop exactly on the service's stops                                                                        | `reel-motion.ts` (ADR-0031), tests                                                          |
| Every duration is a constant of the pace (normal, turbo, reduced), never of the outcome                                                    | `pacing.ts`; `presentation-fx.test.ts`                                                      |
| No anticipation: no slowdown, sound, mascot clip or effect while reels are moving that depends on what is coming                           | `GameView.presentSpin` sets the same spin base and sounds for every spin                    |
| Loss: no sound, no mascot reaction, no particles                                                                                           | `soundForOutcome("none") === null`; mascot reaction table in `presentRoundEnd`              |
| Win ≤ stake ("returned"): neutral nod and tick, no celebration                                                                             | `winPresentation`, `SOUNDS.returned`, clip `nod`                                            |
| Win and big win (≥ 10× stake) celebrate after the reels have stopped                                                                       | `presentRoundEnd`                                                                           |
| Free-spin mode starts once the trigger has landed and all reels stopped; wind fades before any free spin moves, frame light stays constant | `presentSpin` starts `enterUltimate` after the stops; `windFading` at spin start (ADR-0064) |
| Counting animations end on the exact amount                                                                                                | `presentFeatureOutro` count-up sets the final value explicitly                              |
| Cosmetic randomness (particles) is seeded by the round id, separate from the game RNG                                                      | `effects.ts` (`cosmeticRandom`, `seedFrom`)                                                 |
| Motion blur depends only on the reel's speed (the timing), never on the outcome, and every stop is drawn sharp                             | `motionBlurStrength`, `reelSpeed`; `reel-motion.test.ts` (ADR-0058)                         |

## 2. Bone rig (`render/src/rig/`)

- **Data model** (`types.ts`): parts with a parent, rest transform, atlas frame, anchor and draw order; limbs joining two parts; clips made of keyframe tracks per part and property (`x, y, rotation, scaleX, scaleY, alpha`), with named easings including `step` for blinks and mouth swaps. Rigs and clips are plain data and validated (`validateRig`, `validateClip`): unknown parts, unsorted keys, keys outside the clip and looping tracks that do not close are reported.
- **Solver** (`solve.ts`): composes 2D affine matrices down the hierarchy (parents before children) and accumulates alpha. Pure, no Pixi.
- **Rubber-hose limbs**: `hosePoints` builds a quadratic Bézier between the two joints whose control point bows out sideways when the joints come closer than the limb's length, so arms and legs bend like hoses instead of shortening. Endpoints are exact; fully stretched it is straight (property-tested).
- **Player** (`player.ts`): a looping base clip (idle, or the spin loop) plus one-shot clips on top; time advances only through `advance(dt)`, so it is frame-rate independent and reproducible. With reduced motion it holds each clip's `poster` pose (one-shots at most 600 ms) instead of animating.
- **Pixi binding** (`pixi-rig.ts`): flat sprites under one container, each sprite's transform set from its world matrix; limbs are `MeshRope`s whose points are updated in place, with round ink caps. Textures belong to the atlas; `destroy()` removes only display objects.

### Sparky, the mascot (`mascot/`, ADR-0059)

Sparky, a spark plug with a bandana, is rigged and animated in Rive (`packages/art/rive/sparky.riv`) and played by the Rive web runtime. The rig: 19 bones; head and body are meshes weighted to the spine and head bones, with the face weighted jointly so it bends with the head; rubber-hose arms and legs are vector strokes bound to three-bone chains; cap, gloves, shoes and the bandana knot follow their bones with overlap.

The game drives the `sparky` state machine only through the `Sparky` view model (`mascot/sparky.ts`):

| Layer   | States                                                        | Inputs                                                                                         |
| ------- | ------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| Base    | `idle` (4 s loop, offset parts) ↔ `spin` (1 s loop) → `still` | `spinning`; `reducedMotion` → still                                                            |
| Blink   | `blink` (irregular, 3.3 s)                                    | none                                                                                           |
| Actions | `rest` → one-shot → `rest`                                    | triggers `win`, `bigWin`, `featureIntro`, `featureOutro`, `nod`, ignored while `reducedMotion` |

| Game call                   | Input                           | Sparky                                        |
| --------------------------- | ------------------------------- | --------------------------------------------- |
| spin starts / reels stopped | `spinning` true / false         | cranking grin, the same for every spin / idle |
| win ≤ stake                 | `nod`                           | small nod                                     |
| win > stake                 | `win`                           | jump with squash and follow-through, laugh    |
| win ≥ 10× stake             | `bigWin`                        | two jumps, open hands, laugh                  |
| free spins start / end      | `featureIntro` / `featureOutro` | points up ("idea") / thumbs-up and a hop      |
| reduced motion              | `reducedMotion`                 | still pose, no reactions                      |

Transitions blend over 150–250 ms. There is no input for a loss, a near miss or anticipation. On Rive's free plan the runtime shows a Rive splash card for about 5 s after loading. If Rive cannot load (no OffscreenCanvas, missing WASM, a file that lacks the inputs), Sprocket is shown instead; `?mascot=rig` chooses him.

### Sprocket, the fallback mascot (`rig/mascot.ts`)

An original rubber-hose mechanic: 19 parts (head, eyes, lids, two mouths, torso, gloves, boots and pivots), four hose limbs. Clips:

| Clip                            | When                   | Notes                                                |
| ------------------------------- | ---------------------- | ---------------------------------------------------- |
| `idle` (loop)                   | between spins          | breathing, head sway, a blink every 2.4 s            |
| `spin` (loop)                   | while reels move       | cranks an imaginary handle; identical for every spin |
| `nod`                           | win ≤ stake            | neutral                                              |
| `win`                           | win > stake            | hop, arms up, open mouth                             |
| `bigWin`                        | win ≥ 10× stake        | two hops, waving                                     |
| `featureIntro` / `featureOutro` | free spins start / end | dance; wave                                          |

Placement: landscape in the left gutter, standing on the HUD line; portrait in the HUD's left column, below the balance (BET sits under WIN in the right column to make room), at 0.62 scale. Sparky's `SPARKY.scale` (artboard → rig units) is 0.38, so he stands a little taller than Sprocket did.

## 3. Symbols and effects

- Each reel cell is `root → body (clip transform) → fitted (aspect fit) → sprite + eyelids`.
- Win clips (`symbol-clips.ts`, same clip format): high symbols hop, squash on landing and wiggle; low symbols squash and stretch; wild and scatter grow and rock. Only symbols in a paid line or a paying scatter animate.
- Living symbols (the four high symbols, wild, scatter) blink: lids drawn from eye positions exported by the art build (`MANIFEST.symbolEyes`). Each cell blinks 140 ms per 3.7 s at a phase given by its position, so the grid never blinks together; no blinking while reels move or with reduced motion.
- Motion blur: each reel is its own container with a vertical blur pass (`BlurFilterPass`, quality 4, at the screen's resolution). Its strength follows the reel's speed, measured from the eased spin progress: none below 10 symbols per second, rising to 10% of the drawn cell height at 35 symbols per second, and fading to zero over the last 12% of the reel's spin, so stops and the settle after them are sharp. The filter is attached only while the reel is blurred; a resting reel costs nothing. Normal and turbo pace only (none with reduced motion).
- Win lines draw in over 280 ms (140 ms turbo, instant reduced).
- Particles (`effects.ts`): star sparkles at winning cells and around the feature banner, a coin shower for a big win; at most 80 alive; off with reduced motion.
- Free-spin mode (ADR-0064, `wind.ts`): the moment the last reel lands on a trigger, the camera pushes in on the reels while cartoon wind streaks circle the screen (with the `featureWind` gust sound); dusk falls over the garage, the title turns gold and gold light pulses around the reel frame. The wind settles to a breeze and fades out as the first free spin starts; the dusk and frame light stay until the "FEATURE COMPLETE" banner, then daylight returns. With reduced motion only the colours change.

## 4. Pacing and turbo (`pacing.ts`)

|                                        | normal           | turbo           | reduced      |
| -------------------------------------- | ---------------- | --------------- | ------------ |
| Reel 1 spin / stagger per reel         | 900 / 180 ms     | 420 / 70 ms     | 250 / 60 ms  |
| Hold after a winning spin / other spin | 1100 / 150 ms    | 550 / 60 ms     | 500 / 150 ms |
| Feature banner (plus fades)            | 1600 (+2×250) ms | 900 (+2×150) ms | 700 ms       |
| Free-spin intro (push-in and wind)     | 1300 ms          | 650 ms          | none         |
| Motion (clips, particles, blinks)      | yes              | yes             | no           |

Reduced motion overrides turbo, and the turbo button is disabled then.

## 5. Audio (`audio/`)

All sounds are synthesised at runtime from small data descriptions (`sounds.ts`): oscillators and seeded noise with short envelopes and filters. There are no audio files, so nothing needs licensing or downloading. The `AudioContext` is created on the first user gesture (spin or any HUD button), never while muted, and closed on destroy. Sounds: click, spin start, reel stop (per reel, at the same moment for every spin), returned tick, win, big win, feature intro (a wind gust, then a fanfare) and outro. Losses are silent.

## 6. Autoplay (`client/src/controller.ts`)

`startAutoplay(count)` runs 1…50 ordinary rounds (`MAX_AUTOPLAY = 50`) from IDLE, with a 400 ms pause between rounds. It stops by itself:

| Reason      | When                                                                               |
| ----------- | ---------------------------------------------------------------------------------- |
| `completed` | the count is used up                                                               |
| `player`    | Stop pressed (the current round finishes normally)                                 |
| `feature`   | a round that played free spins has finished                                        |
| `rejected`  | a bet was refused (e.g. insufficient funds, wallet unavailable); it is not retried |
| `error`     | any error, including a lost connection                                             |
| `paused`    | the page became hidden or the host called `pause()`                                |

While autoplay runs, manual spins and bet changes are refused. The AUTO button starts 10 rounds and turns into `STOP n`; the screen reader hears why autoplay stopped. Tested across the real service boundary in `tests/integration/autoplay.test.ts`.

## 7. Performance

Measured in the Browser pane on this Mac (Apple Silicon, Chromium), 1280 × 760 at resolution 2, by stepping the view by hand and timing `tick + render` per frame (CPU time; GPU work is asynchronous and not included):

| Phase                                | avg     | p95    | max    |
| ------------------------------------ | ------- | ------ | ------ |
| Idle (mascot breathing, blinks)      | 0.13 ms | 0.3 ms | 1.7 ms |
| Spinning (5 reels, mascot spin loop) | 0.12 ms | 0.5 ms | 1.6 ms |

That leaves wide headroom against the 16.7 ms frame budget even at a 6× CPU slowdown (about 3 ms p95 extrapolated). **Not yet done:** a frame-rate profile under real DevTools CPU throttling. The pane was not visible during M6 (a hidden page throttles `requestAnimationFrame`), so real frame-rate numbers could not be taken; this is carried to M11 together with the Playwright run.
