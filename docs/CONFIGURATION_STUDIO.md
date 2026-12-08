# Configuration studio

The studio edits game configurations within fixed bounds, validates them, shows their exact RTP, and saves and activates versions in the local service. It is part of the platform page (`apps/platform`, `pnpm platform`), next to the game. Decisions: ADR-0041 to ADR-0045.

It is a bounded editor, not an optimiser: every parameter has a fixed range, and the studio never searches for parameter values or steers RTP towards a target.

## 1. Workflow

```text
 edit draft ──► validate (every edit) ──► math report (worker, debounced)
     ▲                                          │
     │ load version / import JSON               ▼
     │                                   Save version  ─► immutable, SHA-256-identified
     │                                          │
     └──────── Versions: history, diff ◄────────┤
                                                ▼
                                   Activate (refused while a round is open)
                                                │ config.activated event
                                                ▼
                         game adopts the version for its next round
```

| Concept            | Meaning                                                                                                                                                                                 |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Draft**          | The configuration being edited. Local to the studio, kept in the page's storage so a reload does not lose it. Never affects play.                                                       |
| **Saved version**  | Stored by the service (`config.save`), identified by the SHA-256 of its canonical JSON, immutable. The newest 20 studio versions are kept, plus the bundled default and the active one. |
| **Active version** | The one the service uses to decide new rounds (`config.activate`).                                                                                                                      |

The header always says which: "unsaved changes", "equals a saved version (not active)" or "equals the active version".

## 2. Gates

Buttons are disabled with the reason shown underneath (`StudioModel.gates()`):

| Action       | Enabled when                                                                                                           |
| ------------ | ---------------------------------------------------------------------------------------------------------------------- |
| Save version | the draft has changes and no errors (warnings are allowed and stored with the version)                                 |
| Activate     | the draft is saved and unchanged, has no errors, is not already active, its math report is ready, and no round is open |

The service enforces the same rules on its side: `config.save` refuses invalid configurations (`CONFIG_INVALID`) and `config.activate` refuses while any round is open (`CONFIG_LOCKED`). The studio's gates are for clarity; the service is authoritative.

## 3. Editors and parameter metadata

Every editable parameter has metadata in [`params.ts`](../packages/tools/src/studio/params.ts): type, range (from the domain `LIMITS`, the same bounds the schema enforces), unit, explanation, the parameters it interacts with, and its config path. Fields show the range, an "About this parameter" explanation, and the validation issues located under their path. Numeric input is clamped to the range when committed (blur or Enter); list editors respect their length limits. A draft therefore always has the configuration's structure; cross-field problems (a missing award, scatters too close, a duplicate payline) are allowed in the draft and reported, so they can be fixed.

| Section     | Edits                                                                                                                                                                                                                                 |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| General     | id, version number, title, description                                                                                                                                                                                                |
| Symbols     | name, tier and description. Ids and kinds are fixed: every symbol needs artwork, and the rules need exactly one wild and one scatter. A configuration with a symbol the game has no art for is refused (`studio.symbol-without-art`). |
| Reel strips | base and free-spin sets, per reel: change, insert or remove positions (10–120); window preview at any stop with circular wrap; occurrence counts per reel; scatter spacing                                                            |
| Paylines    | interactive 5 × 3 grid per line; add (fresh id, first unused pattern) and remove (1–50 lines); duplicate patterns and ids are reported                                                                                                |
| Paytable    | line pays per symbol and match count; scatter pays                                                                                                                                                                                    |
| Free spins  | trigger count, awards per scatter count, multiplier, retrigger cap, sticky wilds (on/off, off by default)                                                                                                                             |
| Stake       | coin values (ascending), default, credit decimals                                                                                                                                                                                     |

All edit operations are pure functions in [`draft.ts`](../packages/tools/src/studio/draft.ts), unit- and property-tested.

## 4. Math report

Recomputed after each valid edit, in a Web Worker (about 0.3 s for the canonical configuration), with stale results discarded:

- RTP (exact fraction and percentage), split into base game and free spins;
- how often the feature triggers, and the expected free spins per feature;
- advisory notes (RTP above 100% or below 85%, an unreachable feature). Notes never block activation.

The method is exact and does not depend on strip length: base and free spins analytically, the feature as a Markov chain with Wald's identity (`analyticRound`, [MATHEMATICAL_MODEL.md §11](MATHEMATICAL_MODEL.md)). It agrees exactly with exhaustive enumeration (tested on a toy model and against the committed canonical report). Variance, hit frequency and the full distribution need enumeration and belong to the laboratory (M8).

**Sticky wilds are estimated, not exact** ([ADR-0060](DECISIONS.md)). Held wilds make each free spin depend on the ones before it, so neither Wald's identity nor the enumeration applies to the feature. With the option on, the report keeps the base game exact and simulates the feature from a fixed seed (30,000 features, stratified by award; `estimateStickyRound`), shows the RTP as "≈" with a 95% confidence interval and no exact fraction, and takes about 1–2 s. The laboratory shows a notice that its exact free-spins and round figures do not apply; its Monte Carlo holds the wilds and is the reference for such a version. On the canonical free reels (three wilds on each of reels 2–5) held wilds pile up quickly: RTP rises to roughly 790%, so the option needs wild-light free reels to be playable.

## 5. Versions, diff, restore

- **History:** every saved version with title, number, hash, time, source, warnings and badges for "active" and "draft base".
- **Load into draft:** any version, including the bundled default ("Load bundled default into draft"). Restoring means loading a version and activating it.
- **Diff:** any version against the draft, or two versions against each other. The diff ([`diff.ts`](../packages/tools/src/studio/diff.ts)) is grouped by section, one line per change (`~ car × 5: 500 → 400`). Reel strips are compared as sequences (longest common subsequence), so inserting one symbol reads as one insertion, not as a change at every later position.

## 6. Import and export

- **Export:** the draft as JSON (download or shown in a text area).
- **Import:** a file or pasted text. Text over 1 MB or invalid JSON is refused; JSON without the configuration's structure (schema errors, unknown keys) is refused and the draft is unchanged. Structurally valid JSON with cross-field errors is loaded into the draft, with the errors listed.
- Export → import is lossless (tested: equal objects and identical text).

## 7. Effect on the game

Activation emits `config.activated`. The game controller then:

- stops autoplay (reason `config`), so a run never continues under different rules;
- when idle, loads the new version (`config.get`) and adopts it: paytable, strips and coin values (the coin value falls back to the new default if it is no longer offered);
- for every round, presents it with the configuration it was decided with (`round.configHash`), loading it first if needed. A round in progress is never affected, because activation is refused while one is open.

## 8. Code

| Module                                                                             | Role                                                                                                       |
| ---------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `tools/src/studio/model.ts`                                                        | `StudioModel`: draft, validation, report, versions, save/activate, gates. Headless; React only renders it. |
| `draft.ts`, `params.ts`, `strips.ts`, `diff.ts`, `io.ts`, `checks.ts`, `report.ts` | pure logic                                                                                                 |
| `report-worker.ts`, `report-client.ts`                                             | report computation off the main thread                                                                     |
| `ui/*.tsx`                                                                         | React views; styles scoped under `.lgs-root`                                                               |
| `apps/platform/src/main.ts`                                                        | composition: one game (educational mode) and the studio share its service client                           |

Tests: `packages/tools/test/studio-core.test.ts` (logic), `studio-ui.test.ts` (server-rendered views), `tests/integration/studio.test.ts` (the workflow against the real service and game controller), `e2e/studio.spec.ts` (browser; written, not yet run, see the M7 report).
