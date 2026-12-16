# Local Service Protocol

The local game service is a stand-in for a remote game server (RGS). It runs in a Web Worker in the app, and in-process over a `MessageChannel` in tests and tools. It is the **only** component that decides and settles outcomes. The client sends requests, presents what the service returns, and never computes a result itself.

> **Not a security boundary.** Running the service in a worker shows where the boundary between client and server sits. It gives none of the guarantees of a real server: the player controls the browser, the worker, its code and its IndexedDB database. Credits are fictional.

Source: `packages/domain/src/protocol/` (messages, records, error codes), `packages/service/src/` (implementation), `packages/client/src/transport.ts` and `service-client.ts` (client side).

## 1. Transport and envelopes

Every message is a plain, structured-clone-safe object with `protocol: 1`. Money is `bigint` (minor units) and crosses `postMessage` and IndexedDB unchanged.

```ts
// client → service
{ protocol: 1, kind: "request", reqId: string, body: ServiceRequest }

// service → client
{ protocol: 1, kind: "response", reqId, ok: true,  body }
{ protocol: 1, kind: "response", reqId, ok: false, error: { code, message, retryable } }
{ protocol: 1, kind: "event", event: ServiceEvent }

// worker start-up only
{ protocol: 1, kind: "init", dbName: string, allowFaults: boolean }   // client → worker, once
{ protocol: 1, kind: "ready" }                                         // worker → client
```

- The service validates the envelope, then the body, with Zod. A wrong `protocol` gets `PROTOCOL_MISMATCH`; a malformed body gets `INVALID_REQUEST`. A message that is not a request envelope cannot be answered (there is no `reqId`) and is ignored.
- The client validates everything it receives. Unknown or malformed messages, foreign protocol versions, and responses whose `reqId` is not pending (duplicates and late arrivals) are ignored and reported as transport diagnostics.
- Each request has a client-side timeout (default 5 s). `close()` rejects all pending requests with `TRANSPORT_CLOSED`.
- `dbName` isolates embedded instances (the `storageNamespace` option). `allowFaults: false` (embedded demo mode) refuses every `debug.*` request.

## 2. Requests

| Type                 | Fields                                    | Idempotent by            | Response body                             |
| -------------------- | ----------------------------------------- | ------------------------ | ----------------------------------------- |
| `session.open`       | `resumeToken?`                            | (read or create)         | `{ session, config, openRound, resumed }` |
| `round.play`         | `sessionId, idempotencyKey, coinValue`    | key                      | `{ round, balance }`                      |
| `round.freeSpin`     | `sessionId, roundId, idempotencyKey`      | key                      | `{ round, balance }`                      |
| `round.complete`     | `sessionId, roundId`                      | naturally (CLOSED stays) | `{ round, balance }`                      |
| `wallet.refill`      | `sessionId, idempotencyKey`               | key                      | `{ balance, entry }`                      |
| `history.list`       | `sessionId, limit?` (≤ 200, newest first) | read-only                | `{ rounds }`                              |
| `ledger.list`        | `sessionId, limit?` (≤ 500, oldest first) | read-only                | `{ entries, balance }`                    |
| `config.list`        | —                                         | read-only                | `{ versions, activeHash }`                |
| `config.get`         | `hash`                                    | read-only                | `{ summary, config }`                     |
| `config.save`        | `config` (untrusted JSON)                 | content hash             | `{ summary, issues }`                     |
| `config.activate`    | `hash`                                    | naturally                | `{ config }`                              |
| `debug.fault`        | `fault: { kind, times, delayMs? }`        | —                        | `{ enabled, pending }`                    |
| `debug.clearFaults`  | —                                         | —                        | `{ enabled, pending }`                    |
| `debug.voidRound`    | `sessionId, roundId`                      | naturally (VOIDED stays) | `{ round, balance }`                      |
| `debug.forceScatter` | —                                         | —                        | `{ armed }`                               |

- `coinValue` is the line bet in minor units and must be one of the active configuration's `stake.coinValues`. The stake is `coinValue × 20` (one coin per payline).
- `round.play` uses the configuration that is active at that moment. The round records its `configHash` and `configVersion`, and its free spins use the same configuration.
- `session.open` with an unknown token creates a new session (`resumed: false`). A new session receives a recorded grant of 1,000 credits.
- `wallet.refill` adds another 1,000 credits, only when no round is open and the balance cannot cover the minimum bet.
- `config.save` validates the configuration (schema, then semantic rules) and stores it as a new version identified by the SHA-256 of its canonical JSON (keys sorted). It never activates it. The newest 20 studio versions are kept; the bundled and the active version are never pruned.

## 3. Records

`RoundView` (what clients see):

```ts
{
  id, sessionId, configHash, configVersion,
  state: RoundState, history: { from, to, event, at }[],
  coinValue: Minor, stake: Minor, stakeCoins: 20,
  spins: SpinRecord[],          // index 0 = base spin, then one per free spin
  feature: { awarded, played, remaining, retriggers, winCoins } | null,
  winCoins: number, win: Minor, // base + feature so far
  createdAt, updatedAt,
  reason?: { code, message },   // REJECTED or VOIDED
}
```

`SpinRecord` carries `mode`, `stops`, `window[reel][row]`, line wins with positions, the scatter result, the multiplier, `winCoins`, `win`, and for free spins `retrigger` (`none | applied | capped`) and `added`.

The persisted round additionally holds the generator state (`rng: { seed, state, draws }`). It never leaves the service: a client that could read the state during a feature could predict its remaining spins.

`LedgerEntry`: `{ id, sessionId, seq, kind: grant | debit | credit | refund, amount (signed), balanceAfter, roundId, at }`. The ledger is append-only; `seq` is contiguous per session.

## 4. Round processing

Each mutating request is **one storage transaction** covering the idempotency record, the session, the round and the ledger.

**`round.play`**

1. Look up `(sessionId, idempotencyKey)`. Same request → return the stored outcome unchanged (`replayed`); different request → `IDEMPOTENCY_CONFLICT`.
2. Session must exist and have no open round (`ROUND_IN_PROGRESS`).
3. `CREATED`. Coin value not allowed → `REJECTED` (`INVALID_STAKE`).
4. `VALIDATED`. Balance below the stake → `REJECTED` (`INSUFFICIENT_FUNDS`). Wallet refuses (injected fault) → `REJECTED` (`WALLET_UNAVAILABLE`).
5. Debit ledger entry → `DEBIT_RECORDED`.
6. Seed a fresh Xoshiro128\*\* state from `crypto.getRandomValues`, draw the base spin → `OUTCOME_RECORDED`.
7. Scatter trigger → `FEATURE_ACTIVE` (the generator state is stored). Otherwise credit the win (if any) → `SETTLED`.
8. Store round, session (`openRoundId`) and the outcome under the idempotency key; commit.

**`round.freeSpin`**: restores the generator from the stored state, draws one free spin, applies the free-spins state machine (multiplier, retrigger cap) and stores the new state. When no spins remain, the total round win is credited once and the round becomes `SETTLED`.

**`round.complete`**: the client has shown the result. `SETTLED → CLOSED` and the session's open round is cleared. Completing a `CLOSED` round returns it unchanged.

**Credit at settlement.** Wins are credited once, when the round settles, not per spin. A round that is still open has paid nothing, so voiding it refunds exactly the stake, and the balance shown during a feature is the balance after the stake.

**Replay equivalence.** Stepping through a round spin by spin, with the generator state persisted between spins, produces exactly the outcome of `playRound` with the same seed (tested, including across a restart).

## 5. Errors

| Code                   | Retryable | Meaning                                                                          |
| ---------------------- | :-------: | -------------------------------------------------------------------------------- |
| `INVALID_REQUEST`      |           | Body does not match the schema                                                   |
| `PROTOCOL_MISMATCH`    |           | Unsupported protocol version                                                     |
| `SESSION_NOT_FOUND`    |           | Unknown session (nothing stored)                                                 |
| `ROUND_IN_PROGRESS`    |           | Another round is open                                                            |
| `ROUND_NOT_FOUND`      |           | Unknown round or round of another session                                        |
| `ROUND_STATE`          |           | Action not allowed in the round's state                                          |
| `INSUFFICIENT_FUNDS`   |           | Balance below the stake; round `REJECTED`                                        |
| `INVALID_STAKE`        |           | Coin value not offered; round `REJECTED`                                         |
| `IDEMPOTENCY_CONFLICT` |           | Key reused for a different request                                               |
| `CONFIG_INVALID`       |           | Validation failed; the message lists the first issue codes                       |
| `CONFIG_NOT_FOUND`     |           | Unknown configuration hash                                                       |
| `CONFIG_LOCKED`        |           | Activation while any round is open                                               |
| `REFILL_NOT_ALLOWED`   |           | Balance still covers the minimum bet, or a round is open                         |
| `DEBUG_DISABLED`       |           | Debug requests refused (demo mode)                                               |
| `STORAGE_FAILURE`      |    yes    | The transaction failed and was rolled back; nothing happened                     |
| `WALLET_UNAVAILABLE`   |           | Wallet refused the debit; round `REJECTED`, nothing debited                      |
| `TIMEOUT`              |    yes    | Client-side: no response in time. The request may or may not have been processed |
| `TRANSPORT_CLOSED`     |           | Client-side: transport closed                                                    |
| `INTERNAL`             |           | Unexpected error; the transaction was rolled back                                |

**Business failures are committed outcomes.** Rejections are returned as values and committed with the records they produce (the `REJECTED` round) and the idempotency entry, so repeating the same key returns the same error. Unexpected exceptions and storage failures abort the transaction instead: nothing is written and nothing is stored under the key, so a retry runs the request again.

**Events follow commits.** Service events are published only after their transaction commits, and never for a replayed response.

## 6. Retry policy (client)

`ServiceClient` creates one idempotency key per player action and reuses it for every retry of that action. It retries only retryable failures (`TIMEOUT`, `STORAGE_FAILURE`), at most 3 attempts in total, with exponential backoff (200 ms, 400 ms). A `TIMEOUT` is ambiguous (the service may have committed), which is exactly why retries must reuse the key: the second attempt then returns the first attempt's stored outcome instead of debiting again.

After the attempts are exhausted the controller enters `ERROR (recoverable)`. `retry()` reopens the session and resumes any open round from the service's state.

## 7. Push events

| Event              | When                                                                                 |
| ------------------ | ------------------------------------------------------------------------------------ |
| `round.transition` | Every committed round state change (`from`, `to`, `event`, `at`)                     |
| `ledger.entry`     | Every committed ledger entry                                                         |
| `config.activated` | A configuration version became active                                                |
| `fault.triggered`  | An injected fault fired                                                              |
| `request.handled`  | After each request: type, ok/error code, duration, whether the response was replayed |

The client also emits local transport diagnostics (`sent`, `received` with latency, `timeout`, `ignored`) for the inspector's request log.

## 8. Fault injection

Faults are armed with `debug.fault { kind, times, delayMs? }` and consumed where they apply. Business logic is the same with or without them; the only fault check inside the service is the wallet authorisation hook.

| Fault                | Applied by                    | Effect                                      | Expected end state                                          |
| -------------------- | ----------------------------- | ------------------------------------------- | ----------------------------------------------------------- |
| `drop-response`      | host                          | Request processed, response not sent        | Client times out, retries the same key, gets the replay     |
| `duplicate-response` | host                          | Response sent twice                         | Client delivers the first, ignores the second               |
| `delay-response`     | host                          | Response delayed by `delayMs`               | As a drop if past the timeout; the late original is ignored |
| `storage-failure`    | store decorator               | Next readwrite transaction aborts at commit | Nothing written; client retries; one debit                  |
| `wallet-unavailable` | service (debit authorisation) | Round `REJECTED` before any debit           | Balance unchanged; player can spin again                    |

Transport faults never apply to `debug.*` requests. A duplicate _request_ is injected on the client side instead (`RequestDuplicator`, educational mode only): the next `round.play` is sent twice with the same idempotency key, and the service must replay the first outcome. Further scenarios use real operations rather than special faults: an invalid configuration is a rejected `config.save`; a refresh mid-round is a new page with the same resume token; an interrupted round can be voided by the operator (`debug.voidRound`, refunding the stake).

`debug.forceScatter` is a testing aid, not a fault (ADR-0063). It arms the next debited `round.play`: the service draws seeds from entropy as usual but rejects them until the base spin lands enough scatters to trigger free spins, then plays that spin normally. The round is marked `forced: "scatter"`, its seed replays it exactly, and the stake is debited as for any round. A round rejected before the debit leaves it armed. If no triggering seed turns up within 200,000 draws (a configuration whose base reels cannot trigger), the round is played with an ordinary seed and is not marked. The architecture inspector runs each of these as a scenario and checks the final state ([ARCHITECTURE_INSPECTOR.md](ARCHITECTURE_INSPECTOR.md)).

## 9. Storage

IndexedDB, version 1, handwritten wrapper (`packages/service/src/store/indexeddb.ts`). Object stores: `sessions` (index `resumeToken`, unique), `rounds` (index `[sessionId, createdAt]`), `ledger` (index `[sessionId, seq]`, unique), `idempotency`, `configs`, `meta` (active configuration hash).

One transaction spans all stores. Inside a transaction the service awaits only IndexedDB requests, so the transaction stays active; hashing and other asynchronous work happens before it starts. An in-memory store with the same semantics (staged copy, serialised transactions) backs unit tests; both pass the same contract test suite.
