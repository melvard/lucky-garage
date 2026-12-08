# Architecture Inspector

The inspector is the **Inspector** tab of the platform page (`pnpm platform`). It shows the live game beside a panel that observes it: what the client is doing, what crosses the transport, what the service decides and records. It can also inject faults and run recovery demonstrations against the real game.

It exists only on the platform page, where the game runs in `educational` mode. The embeddable game (`demo` mode, the default) has no service handle, no debug hooks, and its service refuses every `debug.*` request (`DEBUG_DISABLED`).

## Panels

| Panel       | Shows                                                                                                                                                                                                                                                    | Source                                                    |
| ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| Faults      | Nine recovery scenarios with expectations and results; manual fault controls                                                                                                                                                                             | scenario runner, `debug.fault`                            |
| Timeline    | Every client transition, transport diagnostic and service event in order; filter by source, pause, expand to raw JSON                                                                                                                                    | game trace                                                |
| Requests    | Each request joined with its response (client round trip) and the service's handling (time, error code, replayed from the idempotency store)                                                                                                             | transport diagnostics + `request.handled` events          |
| State       | Client presentation machine and the service round machine with the current state highlighted; recent transitions; session and balances                                                                                                                   | trace, controller snapshot                                |
| Rounds      | Recent rounds: transitions, spins (stops, wins, scatters), feature, ledger entries; operator void                                                                                                                                                        | `history.list`, `ledger.list`                             |
| Wallet      | Ledger entries and the consistency check                                                                                                                                                                                                                 | `ledger.list`, `history.list`                             |
| Config      | Active version, the version the game is using, all versions                                                                                                                                                                                              | `config.list`, controller snapshot                        |
| Performance | Page frame rate, WebGL draw calls per frame (now, mean, peak and a graph over the last 1,000 frames; ADR-0061), JS heap (Chromium only), timeouts, ignored responses, faults fired; latency p50/p95/max per request type                                 | `requestAnimationFrame`, `GameDebug.renderStats()`, trace |
| Draw calls  | One frame captured on request: every WebGL draw and clear with its shader, textures bound, blend mode, render target and mask; why each draw needed its own call; a slider through the screen after each call, with the changed area outlined (ADR-0062) | `GameDebug.captureFrame()`                                |

The inspector reads the service's records again after every ledger entry, terminal round transition, configuration activation and return to `IDLE` (debounced 100 ms). These reads are ordinary read-only requests and appear in the request log.

## Observation

The game publishes a **trace** (`GameHandle.on("trace")`): client state transitions, transport diagnostics (`sent`, `received` with latency, `timeout`, `ignored`) and service push events (`round.transition`, `ledger.entry`, `config.activated`, `fault.triggered`, `request.handled`). The last 500 entries are buffered, so a subscriber that arrives late, such as the inspector after a restart, also sees start-up.

`InspectorLog` (packages/tools/src/inspector/log.ts) turns the trace into a bounded timeline (1,000 entries), a request table keyed by request id (300), the live state of recent rounds (30) and latency samples (200 per request type). It is plain data with unit tests; the React views only read it.

## Faults

| Fault                | Where                                       | Effect                                                                                              |
| -------------------- | ------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `drop-response`      | service host                                | Request processed, response not sent                                                                |
| `delay-response`     | service host                                | Response sent after `delayMs`                                                                       |
| `duplicate-response` | service host                                | Response sent twice                                                                                 |
| `storage-failure`    | store decorator                             | Next readwrite transaction aborts at commit                                                         |
| `wallet-unavailable` | service (debit authorisation)               | Next debit refused; round `REJECTED`                                                                |
| duplicate request    | client port (`RequestDuplicator`, ADR-0052) | Next `round.play` sent twice: same body and idempotency key, separate request id                    |
| page refresh         | platform game host (ADR-0053)               | Game view, controller, transport and service worker destroyed and created again on the same storage |

The service-side faults were introduced in M3 (LOCAL_SERVICE_PROTOCOL.md §8). M9 adds the two client-side moves.

## Scenarios

Each scenario requires an idle game (no autoplay, balance at least one stake), clears all faults, arms one fault or makes one disruptive move, plays an ordinary round through the game, and checks its expectations and then the consistency of wallet and rounds. Faults are cleared again afterwards, so a scenario never leaves anything armed for normal play.

| Scenario                 | Injected                                                         | Must hold afterwards                                                                         |
| ------------------------ | ---------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Interrupted response     | `drop-response` ×1                                               | One client timeout; the retry is answered from the idempotency store; the round is closed    |
| Slow response (timeout)  | `delay-response` ×1, timeout + 800 ms                            | One timeout; retry replayed; the late original arrives and is ignored                        |
| Duplicate request        | `round.play` sent twice                                          | Service handles two requests, replays one; the copy's response is ignored                    |
| Duplicate response       | `duplicate-response` ×1                                          | The second copy is ignored                                                                   |
| Failed transaction       | `storage-failure` ×1                                             | First attempt fails with `STORAGE_FAILURE` (rolled back); the retry commits (not a replay)   |
| Wallet refuses the debit | `wallet-unavailable` ×1                                          | Player sees `WALLET_UNAVAILABLE`; balance unchanged; the service recorded a `REJECTED` round |
| Refresh mid-round        | Restart while the result is being presented                      | The new game goes through `RECOVERING`, completes the same round with the same outcome       |
| Session restore          | Restart while idle                                               | Same session, same balance, nothing to recover                                               |
| Invalid configuration    | `config.save` with a 2-stop strip and a payline outside the grid | `CONFIG_INVALID`; no version stored; active configuration unchanged                          |

In every case the round count, debit count and balance are then verified by the consistency check, so "one debit" is not a separate expectation.

### Consistency check

`checkConsistency` (packages/tools/src/inspector/consistency.ts) verifies, from the service's records:

1. **Ledger chain:** consecutive sequence numbers; each `balanceAfter` equals the previous one plus the amount; signs match the kind (debits negative).
2. **Balance:** the session balance equals the last entry's `balanceAfter`.
3. **Rounds match the ledger:** `REJECTED` → no entries; `FEATURE_ACTIVE` → one debit of the stake, nothing paid; `SETTLED`/`CLOSED` → one debit of the stake and credits equal to the win (at most one); `VOIDED` → one debit and one refund of the stake.
4. **At most one open round.**
5. **Client agrees:** the client is `IDLE`, shows the service's balance, and no round is open.

It works on any window of consecutive ledger entries (rounds older than the window are not judged). Unit tests feed it broken ledgers (wrong running balance, a gap, a double debit, a missing credit, a credited rejection, a missing refund, two open rounds, a client with a stale balance) and require each to be detected.

### Operator void

A round in `DEBIT_RECORDED`, `OUTCOME_RECORDED` or `FEATURE_ACTIVE` can be voided from the Rounds panel (`debug.voidRound`, refunds the stake). The button is enabled only while the client is in `ERROR`, so the inspector cannot pull a round from under a presentation in progress.

## Verification

| What                                    | How                                                                    | Result (M9)                                                          |
| --------------------------------------- | ---------------------------------------------------------------------- | -------------------------------------------------------------------- |
| Each scenario through the real boundary | `tests/integration/inspector.test.ts` (fake IndexedDB, MessageChannel) | 9/9 pass, plus idle precondition and plain-session check             |
| Consistency check detects faults        | `packages/tools/test/inspector.test.ts`                                | pass                                                                 |
| Views render                            | `packages/tools/test/inspector-ui.test.ts`                             | pass                                                                 |
| Each scenario in the browser            | Platform page, dev and production builds, run from the inspector       | 9/9 passed, no console errors, no requests outside the page's origin |
| Each scenario, automated browser        | `e2e/inspector.spec.ts`                                                | written; not run (no Playwright browser installed)                   |

Durations in the browser are dominated by the 5 s request timeout (interrupted response about 8.6 s, slow response about 7.2 s) and by the round presentation. In a hidden browser tab, animation frames are throttled and scenarios take much longer; they still complete.

## Limits

- Local isolation demonstrates the architecture; it is not a security boundary. Anyone with the page can call the service's debug requests in educational mode.
- Fault counters are mirrored locally from `fault.triggered` events (there is no status request). Faults are not persisted: a restart (new worker) clears them.
- A restart does not reload the page's own scripts; it recreates everything the game owns (view, controller, transport, worker), which is what matters for recovery.
- Not covered: crash of the worker mid-transaction (IndexedDB guarantees the rollback; tested in M3 at store level), multiple tabs on one session, clock skew.

## Files

| Path                                          | Contents                                                   |
| --------------------------------------------- | ---------------------------------------------------------- |
| `packages/tools/src/inspector/target.ts`      | `InspectorTarget`: what the inspector needs from a game    |
| `packages/tools/src/inspector/log.ts`         | `InspectorLog`                                             |
| `packages/tools/src/inspector/consistency.ts` | `checkConsistency`                                         |
| `packages/tools/src/inspector/scenarios.ts`   | `SCENARIOS`, `runScenario`, `checkTarget`                  |
| `packages/tools/src/inspector/model.ts`       | `InspectorModel` (headless state and actions)              |
| `packages/tools/src/inspector/ui/`            | React panels, `mountInspector`                             |
| `packages/client/src/request-duplicator.ts`   | Client-side duplicate request                              |
| `packages/client/src/trace.ts`                | `TraceEntry`                                               |
| `apps/platform/src/game-host.ts`              | Restartable game host (`InspectorTarget` for the platform) |
